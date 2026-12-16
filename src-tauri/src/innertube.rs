use crate::models::{HomeSection, RadioBatchResult, Track};
use futures_util::StreamExt;
use regex::Regex;
use reqwest::Client;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::RwLock;

const SW_JS_URL: &str = "https://music.youtube.com/sw.js_data";
const PLAYER_API_URL: &str = "https://music.youtube.com/youtubei/v1/player?prettyPrint=false";
const SEARCH_API_URL: &str = "https://music.youtube.com/youtubei/v1/search?prettyPrint=false";
const BROWSE_API_URL: &str = "https://music.youtube.com/youtubei/v1/browse?prettyPrint=false";
const NEXT_API_URL: &str = "https://music.youtube.com/youtubei/v1/next?prettyPrint=false";

pub(crate) const USER_AGENT_VISIONOS: &str =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
const USER_AGENT_IOS: &str =
    "com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)";
const USER_AGENT_ANDROID_VR: &str =
    "com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip";
const USER_AGENT_WEB: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0";
const FALLBACK_VISITOR_DATA: &str = "CgtWV3I3ekdTX2RGZyiAh5DXBjIKCgJJRBIEGgAgG2KqAgqnAkN0b0JD";

#[derive(Clone)]
pub struct CachedStreamEntry {
    pub url: String,
    pub user_agent: String,
}

#[derive(Clone)]
pub struct InnerTubeClient {
    pub http: Client,
    pub visitor_data: Arc<RwLock<Option<String>>>,
    pub video_id_cache: Arc<RwLock<HashMap<String, String>>>,
    pub atv_video_ids: Arc<RwLock<HashSet<String>>>,
    pub stream_url_map: Arc<RwLock<HashMap<String, CachedStreamEntry>>>,
    pub proxy_port: Arc<RwLock<u16>>,
}

impl InnerTubeClient {
    pub fn new() -> Self {
        let http = Client::builder()
            .timeout(std::time::Duration::from_secs(20))
            .build()
            .unwrap_or_else(|_| Client::new());

        Self {
            http,
            visitor_data: Arc::new(RwLock::new(None)),
            video_id_cache: Arc::new(RwLock::new(HashMap::new())),
            atv_video_ids: Arc::new(RwLock::new(HashSet::new())),
            stream_url_map: Arc::new(RwLock::new(HashMap::new())),
            proxy_port: Arc::new(RwLock::new(0)),
        }
    }

    pub async fn start_audio_proxy(&self) {
        let listener = match TcpListener::bind("127.0.0.1:0").await {
            Ok(l) => l,
            Err(_) => return,
        };
        let port = match listener.local_addr() {
            Ok(addr) => addr.port(),
            Err(_) => return,
        };
        *self.proxy_port.write().await = port;

        let client = Client::builder()
            .timeout(std::time::Duration::from_secs(300))
            .build()
            .unwrap_or_else(|_| Client::new());
        let innertube_for_proxy = self.clone();

        tokio::spawn(async move {
            loop {
                let (mut socket, _) = match listener.accept().await {
                    Ok(pair) => pair,
                    Err(_) => continue,
                };
                let innertube = innertube_for_proxy.clone();
                let http_clone = client.clone();
                tokio::spawn(async move {
                    let mut buf = vec![0u8; 8192];
                    let n = match socket.read(&mut buf).await {
                        Ok(n) if n > 0 => n,
                        _ => return,
                    };
                    let req_str = String::from_utf8_lossy(&buf[..n]);
                    let mut lines = req_str.lines();
                    let first_line = lines.next().unwrap_or("");
                    let parts: Vec<&str> = first_line.split_whitespace().collect();
                    if parts.len() < 2 {
                        return;
                    }
                    let method = parts[0];
                    let path = parts[1];

                    if method == "OPTIONS" {
                        let resp = "HTTP/1.1 204 No Content\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, HEAD, OPTIONS\r\nAccess-Control-Allow-Headers: Range, Content-Type\r\n\r\n";
                        let _ = socket.write_all(resp.as_bytes()).await;
                        return;
                    }

                    // Extract ?id=<video_id>
                    let video_id = path
                        .split('?')
                        .nth(1)
                        .and_then(|q| {
                            q.split('&').find_map(|kv| {
                                let mut sp = kv.splitn(2, '=');
                                if sp.next() == Some("id") {
                                    sp.next().map(|s| s.to_string())
                                } else {
                                    None
                                }
                            })
                        })
                        .unwrap_or_default();

                    if video_id.is_empty() {
                        let resp = "HTTP/1.1 400 Bad Request\r\nAccess-Control-Allow-Origin: *\r\nContent-Length: 0\r\n\r\n";
                        let _ = socket.write_all(resp.as_bytes()).await;
                        return;
                    }

                    let mut entry = {
                        let guard = innertube.stream_url_map.read().await;
                        guard.get(&video_id).cloned()
                    };

                    if entry.is_none() {
                        if let Some((fresh_url, ua, _, _)) = innertube.resolve_direct_stream(&video_id).await {
                            entry = Some(CachedStreamEntry {
                                url: fresh_url,
                                user_agent: ua,
                            });
                        }
                    }

                    let Some(current_entry) = entry else {
                        let resp = "HTTP/1.1 404 Not Found\r\nAccess-Control-Allow-Origin: *\r\nContent-Length: 0\r\n\r\n";
                        let _ = socket.write_all(resp.as_bytes()).await;
                        return;
                    };

                    // Extract Range header if present
                    let mut range_header: Option<String> = None;
                    for line in lines {
                        if line.to_ascii_lowercase().starts_with("range:") {
                            if let Some((_, val)) = line.split_once(':') {
                                range_header = Some(val.trim().to_string());
                            }
                        }
                    }

                    let send_upstream = |target: &CachedStreamEntry| {
                        let mut req_builder = http_clone
                            .get(&target.url)
                            .header("User-Agent", &target.user_agent);
                        if let Some(ref r) = range_header {
                            req_builder = req_builder.header("Range", r);
                        }
                        req_builder.send()
                    };

                    let mut upstream = match send_upstream(&current_entry).await {
                        Ok(r) => r,
                        Err(_) => {
                            let resp = "HTTP/1.1 502 Bad Gateway\r\nAccess-Control-Allow-Origin: *\r\nContent-Length: 0\r\n\r\n";
                            let _ = socket.write_all(resp.as_bytes()).await;
                            return;
                        }
                    };

                    // If the signed CDN URL expired or was rejected (403/404/410/etc.), re-resolve once and retry.
                    if !upstream.status().is_success() {
                        if let Some((fresh_url, ua, _, _)) = innertube.resolve_direct_stream(&video_id).await {
                            let refreshed = CachedStreamEntry {
                                url: fresh_url,
                                user_agent: ua,
                            };
                            if let Ok(r2) = send_upstream(&refreshed).await {
                                upstream = r2;
                            }
                        }
                    }

                    let status = upstream.status();
                    if !status.is_success() {
                        let code = status.as_u16();
                        let reason = status.canonical_reason().unwrap_or("Bad Gateway");
                        let resp = format!(
                            "HTTP/1.1 {code} {reason}\r\nAccess-Control-Allow-Origin: *\r\nCache-Control: no-store\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
                        );
                        let _ = socket.write_all(resp.as_bytes()).await;
                        return;
                    }

                    let status_line = if status.as_u16() == 206 {
                        "HTTP/1.1 206 Partial Content"
                    } else {
                        "HTTP/1.1 200 OK"
                    };

                    let content_type = upstream
                        .headers()
                        .get("content-type")
                        .and_then(|v| v.to_str().ok())
                        .unwrap_or("audio/webm")
                        .to_string();
                    let content_length = upstream
                        .headers()
                        .get("content-length")
                        .and_then(|v| v.to_str().ok())
                        .map(|s| s.to_string());
                    let content_range = upstream
                        .headers()
                        .get("content-range")
                        .and_then(|v| v.to_str().ok())
                        .map(|s| s.to_string());

                    let mut header_str = format!(
                        "{status_line}\r\nAccess-Control-Allow-Origin: *\r\nAccept-Ranges: bytes\r\nCache-Control: no-store\r\nContent-Type: {content_type}\r\n"
                    );
                    if let Some(cl) = content_length {
                        header_str.push_str(&format!("Content-Length: {cl}\r\n"));
                    }
                    if let Some(cr) = content_range {
                        header_str.push_str(&format!("Content-Range: {cr}\r\n"));
                    }
                    header_str.push_str("Connection: close\r\n\r\n");

                    if socket.write_all(header_str.as_bytes()).await.is_err() {
                        return;
                    }

                    if method == "HEAD" {
                        return;
                    }

                    let mut byte_stream = upstream.bytes_stream();
                    while let Some(chunk_res) = byte_stream.next().await {
                        match chunk_res {
                            Ok(bytes) => {
                                if socket.write_all(&bytes).await.is_err() {
                                    break;
                                }
                            }
                            Err(_) => break,
                        }
                    }
                });
            }
        });
    }

    pub async fn get_visitor_data(&self) -> String {
        if let Some(cached) = self.visitor_data.read().await.clone() {
            return cached;
        }
        if let Ok(resp) = self
            .http
            .get(SW_JS_URL)
            .header("User-Agent", USER_AGENT_WEB)
            .send()
            .await
        {
            if let Ok(text) = resp.text().await {
                if let Ok(re) = Regex::new(r"Cgt[A-Za-z0-9_-]{20,}") {
                    if let Some(m) = re.find(&text) {
                        let visitor = m.as_str().to_string();
                        *self.visitor_data.write().await = Some(visitor.clone());
                        return visitor;
                    }
                }
            }
        }
        FALLBACK_VISITOR_DATA.to_string()
    }

    async fn resolve_direct_stream(
        &self,
        video_id: &str,
    ) -> Option<(String, String, String, Option<u64>)> {
        let visitor = self.get_visitor_data().await;
        let clients = [
            (
                USER_AGENT_VISIONOS,
                json!({
                    "clientName": "VISIONOS",
                    "clientVersion": "0.1",
                    "osName": "visionOS",
                    "osVersion": "1.3.21O771",
                    "deviceMake": "Apple",
                    "deviceModel": "RealityDevice14,1",
                    "gl": "ID",
                    "hl": "en",
                    "visitorData": visitor
                }),
            ),
            (
                USER_AGENT_IOS,
                json!({
                    "clientName": "IOS",
                    "clientVersion": "20.10.4",
                    "osName": "iOS",
                    "osVersion": "18.3.2.22D82",
                    "deviceMake": "Apple",
                    "deviceModel": "iPhone16,2",
                    "gl": "ID",
                    "hl": "en",
                    "visitorData": visitor
                }),
            ),
            (
                USER_AGENT_ANDROID_VR,
                json!({
                    "clientName": "ANDROID_VR",
                    "clientVersion": "1.60.19",
                    "osName": "Android",
                    "osVersion": "12L",
                    "deviceMake": "Oculus",
                    "deviceModel": "Quest 3",
                    "gl": "ID",
                    "hl": "en",
                    "visitorData": visitor
                }),
            ),
        ];

        for (user_agent, client_ctx) in clients {
            let body = json!({
                "context": {
                    "client": client_ctx
                },
                "videoId": video_id
            });

            let Ok(resp) = self
                .http
                .post(PLAYER_API_URL)
                .header("User-Agent", user_agent)
                .header("Content-Type", "application/json")
                .json(&body)
                .send()
                .await
            else {
                continue;
            };

            let Ok(root) = resp.json::<Value>().await else {
                continue;
            };

            let status = root
                .get("playabilityStatus")
                .and_then(|p| p.get("status"))
                .and_then(|s| s.as_str());
            if status != Some("OK") {
                continue;
            }

            let Some(formats) = root
                .get("streamingData")
                .and_then(|s| s.get("adaptiveFormats"))
                .and_then(|a| a.as_array())
            else {
                continue;
            };

            let Some(chosen) = select_best_audio_format(formats) else {
                continue;
            };

            let Some(direct_url) = chosen.get("url").and_then(|u| u.as_str()) else {
                continue;
            };
            let direct_url = direct_url.to_string();

            self.stream_url_map.write().await.insert(
                video_id.to_string(),
                CachedStreamEntry {
                    url: direct_url.clone(),
                    user_agent: user_agent.to_string(),
                },
            );

            let content_length = chosen.get("contentLength").and_then(|v| {
                v.as_u64()
                    .or_else(|| v.as_str().and_then(|s| s.parse::<u64>().ok()))
            });
            let mime = chosen.get("mimeType").and_then(|m| m.as_str()).unwrap_or("");
            let ext = if mime.contains("mp4") || mime.contains("m4a") {
                "m4a"
            } else if mime.contains("webm") {
                "webm"
            } else if mime.contains("ogg") || mime.contains("opus") {
                "opus"
            } else {
                "m4a"
            };

            return Some((
                direct_url,
                user_agent.to_string(),
                ext.to_string(),
                content_length,
            ));
        }

        None
    }

    async fn resolve_video_id(&self, track: &Track) -> Option<String> {
        let direct_yt = track.youtube_id.as_ref().and_then(|id| {
            if id.len() == 11 {
                Some(id.clone())
            } else {
                None
            }
        });

        if let Some(yt_id) = direct_yt {
            let is_atv = self.atv_video_ids.read().await.contains(&yt_id);
            if is_atv {
                Some(yt_id)
            } else {
                Some(self.find_best_video_id(track).await.unwrap_or(yt_id))
            }
        } else {
            self.find_best_video_id(track).await
        }
    }

    pub async fn resolve_stream_url(&self, video_id: &str) -> Option<String> {
        let (direct_url, _, _, _) = self.resolve_direct_stream(video_id).await?;

        let mut port = *self.proxy_port.read().await;
        if port == 0 {
            for _ in 0..10 {
                tokio::time::sleep(std::time::Duration::from_millis(50)).await;
                port = *self.proxy_port.read().await;
                if port > 0 {
                    break;
                }
            }
        }
        if port > 0 {
            Some(format!("http://127.0.0.1:{port}/stream?id={video_id}"))
        } else {
            Some(direct_url)
        }
    }

    pub async fn resolve_track_stream(&self, track: &Track) -> Option<(String, String)> {
        let video_id = self.resolve_video_id(track).await?;
        let url = self.resolve_stream_url(&video_id).await?;
        Some((url, video_id))
    }

    pub async fn resolve_download_stream(
        &self,
        track: &Track,
    ) -> Option<(String, String, String, Option<u64>)> {
        let video_id = self.resolve_video_id(track).await?;
        let (direct_url, _, ext, content_length) = self.resolve_direct_stream(&video_id).await?;
        Some((direct_url, video_id, ext, content_length))
    }

    async fn find_best_video_id(&self, track: &Track) -> Option<String> {
        let cache_key = format!("{}|{}", track.title.to_lowercase(), track.artist.to_lowercase());
        if let Some(cached) = self.video_id_cache.read().await.get(&cache_key).cloned() {
            return Some(cached);
        }

        let query = format!("{} {}", clean_track_title(&track.title), clean_artist(&track.artist));
        let results = self.search_tracks(&query, 3).await;
        if let Some(first) = results.first() {
            let vid = first.youtube_id.clone().unwrap_or_else(|| first.id.clone());
            if !vid.is_empty() {
                self.video_id_cache.write().await.insert(cache_key, vid.clone());
                self.atv_video_ids.write().await.insert(vid.clone());
                return Some(vid);
            }
        }

        if track.id.len() == 11 && !track.id.contains('-') {
            return Some(track.id.clone());
        }
        track.youtube_id.clone().filter(|id| id.len() == 11)
    }

    pub async fn search_tracks(&self, query: &str, limit: usize) -> Vec<Track> {
        if query.trim().is_empty() {
            return Vec::new();
        }
        let body = json!({
            "context": {
                "client": {
                    "clientName": "WEB_REMIX",
                    "clientVersion": "1.20260707.12.00",
                    "gl": "ID",
                    "hl": "id"
                }
            },
            "query": query,
            "params": "EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D"
        });

        let Ok(resp) = self
            .http
            .post(SEARCH_API_URL)
            .header("User-Agent", USER_AGENT_WEB)
            .header("Referer", "https://music.youtube.com/")
            .header("X-YouTube-Client-Name", "67")
            .header("X-YouTube-Client-Version", "1.20260707.12.00")
            .json(&body)
            .send()
            .await
        else {
            return Vec::new();
        };

        let Ok(root) = resp.json::<Value>().await else {
            return Vec::new();
        };

        let Some(items) = root
            .pointer("/contents/tabbedSearchResultsRenderer/tabs/0/tabRenderer/content/sectionListRenderer/contents/0/musicShelfRenderer/contents")
            .and_then(|c| c.as_array())
        else {
            return Vec::new();
        };

        let mut tracks = Vec::new();
        for item_elem in items {
            let Some(item) = item_elem.get("musicResponsiveListItemRenderer") else {
                continue;
            };
            let Some(video_id) = item
                .pointer("/playlistItemData/videoId")
                .and_then(|v| v.as_str())
            else {
                continue;
            };
            let Some(flex_cols) = item.get("flexColumns").and_then(|f| f.as_array()) else {
                continue;
            };
            if flex_cols.len() < 2 {
                continue;
            }

            let raw_title = flex_cols[0]
                .pointer("/musicResponsiveListItemFlexColumnRenderer/text/runs/0/text")
                .and_then(|t| t.as_str())
                .unwrap_or("Unknown Track");

            let artist_runs = flex_cols[1]
                .pointer("/musicResponsiveListItemFlexColumnRenderer/text/runs")
                .and_then(|r| r.as_array());

            let artist = artist_runs
                .and_then(|r| r.first())
                .and_then(|first| first.get("text"))
                .and_then(|t| t.as_str())
                .unwrap_or("Unknown Artist");

            let album = artist_runs
                .and_then(|r| r.get(2))
                .and_then(|third| third.get("text"))
                .and_then(|t| t.as_str())
                .unwrap_or("");

            let duration_text = artist_runs
                .and_then(|r| r.last())
                .and_then(|last| last.get("text"))
                .and_then(|t| t.as_str())
                .unwrap_or("");
            let duration_ms = parse_duration_ms(duration_text);

            let raw_image = item
                .pointer("/thumbnail/musicThumbnailRenderer/thumbnail/thumbnails")
                .and_then(|t| t.as_array())
                .and_then(|arr| arr.last())
                .and_then(|last| last.get("url"))
                .and_then(|u| u.as_str());

            let image = raw_image.map(upscale_yt_image);
            let mvt = extract_music_video_type(item);

            if !is_official_release(mvt.as_deref(), raw_image, raw_title, !album.is_empty()) {
                continue;
            }

            self.atv_video_ids.write().await.insert(video_id.to_string());

            tracks.push(Track {
                id: video_id.to_string(),
                title: clean_track_title(raw_title),
                artist: artist.to_string(),
                album: album.to_string(),
                duration_ms,
                image,
                youtube_id: Some(video_id.to_string()),
                is_playable: true,
                ..Default::default()
            });

            if tracks.len() >= limit {
                break;
            }
        }

        tracks
    }

    pub async fn get_radio_tracks(
        &self,
        seed: &Track,
        continuation: Option<String>,
    ) -> RadioBatchResult {
        let video_id = if let Some(yt) = seed.youtube_id.as_ref().filter(|s| s.len() == 11) {
            yt.clone()
        } else if seed.id.len() == 11
            && seed.id.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
        {
            seed.id.clone()
        } else {
            match self.find_best_video_id(seed).await {
                Some(v) => v,
                None => return RadioBatchResult::default(),
            }
        };

        let endpoint_body = if let Some(cont) = continuation.filter(|c| !c.trim().is_empty()) {
            json!({
                "context": {
                    "client": {
                        "clientName": "WEB_REMIX",
                        "clientVersion": "1.20260707.12.00",
                        "gl": "ID",
                        "hl": "id"
                    }
                },
                "continuation": cont
            })
        } else {
            let init_body = json!({
                "context": {
                    "client": {
                        "clientName": "WEB_REMIX",
                        "clientVersion": "1.20260707.12.00",
                        "gl": "ID",
                        "hl": "id"
                    }
                },
                "videoId": video_id,
                "isAudioOnly": true
            });

            let Ok(init_res) = self
                .http
                .post(NEXT_API_URL)
                .header("User-Agent", USER_AGENT_WEB)
                .header("Referer", "https://music.youtube.com/")
                .header("X-YouTube-Client-Name", "67")
                .header("X-YouTube-Client-Version", "1.20260707.12.00")
                .json(&init_body)
                .send()
                .await
            else {
                return RadioBatchResult::default();
            };

            let Ok(init_root) = init_res.json::<Value>().await else {
                return RadioBatchResult::default();
            };

            let queue_contents = init_root
                .pointer("/contents/singleColumnMusicWatchNextResultsRenderer/tabbedRenderer/watchNextTabbedResultsRenderer/tabs/0/tabRenderer/content/musicQueueRenderer/content/playlistPanelRenderer/contents")
                .and_then(|c| c.as_array());

            let mut automix_playlist_id: Option<String> = None;
            let mut automix_params: Option<String> = None;

            if let Some(contents) = queue_contents {
                for elem in contents {
                    if let Some(ep) = elem.pointer(
                        "/automixPreviewVideoRenderer/content/automixPlaylistVideoRenderer/navigationEndpoint/watchPlaylistEndpoint",
                    ) {
                        automix_playlist_id = ep
                            .get("playlistId")
                            .and_then(|p| p.as_str())
                            .map(|s| s.to_string());
                        automix_params = ep
                            .get("params")
                            .and_then(|p| p.as_str())
                            .map(|s| s.to_string());
                        if automix_playlist_id.is_some() {
                            break;
                        }
                    }
                }
            }

            if let Some(pid) = automix_playlist_id {
                let mut obj = json!({
                    "context": {
                        "client": {
                            "clientName": "WEB_REMIX",
                            "clientVersion": "1.20260707.12.00",
                            "gl": "ID",
                            "hl": "id"
                        }
                    },
                    "playlistId": pid
                });
                if let Some(p) = automix_params {
                    obj["params"] = Value::String(p);
                }
                obj
            } else {
                json!({
                    "context": {
                        "client": {
                            "clientName": "WEB_REMIX",
                            "clientVersion": "1.20260707.12.00",
                            "gl": "ID",
                            "hl": "id"
                        }
                    },
                    "videoId": video_id,
                    "playlistId": format!("RDAMVM{video_id}"),
                    "isAudioOnly": true
                })
            }
        };

        let Ok(res) = self
            .http
            .post(NEXT_API_URL)
            .header("User-Agent", USER_AGENT_WEB)
            .header("Referer", "https://music.youtube.com/")
            .header("X-YouTube-Client-Name", "67")
            .header("X-YouTube-Client-Version", "1.20260707.12.00")
            .json(&endpoint_body)
            .send()
            .await
        else {
            return RadioBatchResult::default();
        };

        let Ok(root) = resp_to_json(res).await else {
            return RadioBatchResult::default();
        };

        let panel = root
            .pointer("/continuationContents/playlistPanelContinuation")
            .or_else(|| {
                root.pointer("/contents/singleColumnMusicWatchNextResultsRenderer/tabbedRenderer/watchNextTabbedResultsRenderer/tabs/0/tabRenderer/content/musicQueueRenderer/content/playlistPanelRenderer")
            });

        let Some(panel_obj) = panel else {
            return RadioBatchResult::default();
        };

        let next_continuation = panel_obj
            .pointer("/continuations/0/nextRadioContinuationData/continuation")
            .or_else(|| panel_obj.pointer("/continuations/0/nextContinuationData/continuation"))
            .and_then(|c| c.as_str())
            .map(|s| s.to_string());

        let mut tracks = Vec::new();
        if let Some(contents) = panel_obj.get("contents").and_then(|c| c.as_array()) {
            for item_elem in contents {
                let Some(renderer) = item_elem.get("playlistPanelVideoRenderer") else {
                    continue;
                };
                let Some(vid) = renderer.get("videoId").and_then(|v| v.as_str()) else {
                    continue;
                };
                if vid == video_id {
                    continue;
                }
                let raw_title = renderer
                    .pointer("/title/runs/0/text")
                    .and_then(|t| t.as_str())
                    .unwrap_or("Unknown Track");

                let byline_runs = renderer
                    .pointer("/longBylineText/runs")
                    .or_else(|| renderer.pointer("/shortBylineText/runs"))
                    .and_then(|r| r.as_array());

                let artist = byline_runs
                    .and_then(|r| r.first())
                    .and_then(|f| f.get("text"))
                    .and_then(|t| t.as_str())
                    .unwrap_or("Unknown Artist");

                let album = byline_runs
                    .and_then(|r| r.get(2))
                    .and_then(|f| f.get("text"))
                    .and_then(|t| t.as_str())
                    .unwrap_or("");

                let dur_text = renderer
                    .pointer("/lengthText/runs/0/text")
                    .and_then(|t| t.as_str())
                    .unwrap_or("");
                let duration_ms = parse_duration_ms(dur_text);

                let raw_image = renderer
                    .pointer("/thumbnail/thumbnails")
                    .and_then(|t| t.as_array())
                    .and_then(|arr| arr.last())
                    .and_then(|l| l.get("url"))
                    .and_then(|u| u.as_str());

                let mvt = extract_music_video_type(renderer);
                if !is_official_release(mvt.as_deref(), raw_image, raw_title, !album.is_empty()) {
                    continue;
                }

                self.atv_video_ids.write().await.insert(vid.to_string());

                tracks.push(Track {
                    id: vid.to_string(),
                    title: clean_track_title(raw_title),
                    artist: artist.to_string(),
                    album: album.to_string(),
                    duration_ms,
                    image: raw_image.map(upscale_yt_image),
                    youtube_id: Some(vid.to_string()),
                    is_playable: true,
                    ..Default::default()
                });
            }
        }

        RadioBatchResult {
            tracks,
            continuation: next_continuation,
        }
    }

    pub async fn get_home_sections(&self) -> Vec<HomeSection> {
        let visitor = self.get_visitor_data().await;
        let body = json!({
            "context": {
                "client": {
                    "clientName": "WEB_REMIX",
                    "clientVersion": "1.20260707.12.00",
                    "gl": "ID",
                    "hl": "id",
                    "visitorData": visitor
                }
            },
            "browseId": "FEmusic_home"
        });

        let Ok(res) = self
            .http
            .post(BROWSE_API_URL)
            .header("User-Agent", USER_AGENT_WEB)
            .header("Referer", "https://music.youtube.com/")
            .header("X-YouTube-Client-Name", "67")
            .header("X-YouTube-Client-Version", "1.20260707.12.00")
            .json(&body)
            .send()
            .await
        else {
            return Vec::new();
        };

        let Ok(root) = res.json::<Value>().await else {
            return Vec::new();
        };

        let Some(sections) = root
            .pointer("/contents/singleColumnBrowseResultsRenderer/tabs/0/tabRenderer/content/sectionListRenderer/contents")
            .and_then(|c| c.as_array())
        else {
            return Vec::new();
        };

        let mut out = Vec::new();
        for sec in sections {
            let Some(carousel) = sec.get("musicCarouselShelfRenderer") else {
                continue;
            };
            let title = carousel
                .pointer("/header/musicCarouselShelfBasicHeaderRenderer/title/runs/0/text")
                .and_then(|t| t.as_str())
                .unwrap_or("")
                .trim();
            if title.is_empty() {
                continue;
            }
            let Some(contents) = carousel.get("contents").and_then(|c| c.as_array()) else {
                continue;
            };

            let mut tracks = Vec::new();
            for item_elem in contents {
                if let Some(item) = item_elem.get("musicResponsiveListItemRenderer") {
                    let Some(vid) = item
                        .pointer("/playlistItemData/videoId")
                        .and_then(|v| v.as_str())
                    else {
                        continue;
                    };
                    let Some(flex_cols) = item.get("flexColumns").and_then(|f| f.as_array()) else {
                        continue;
                    };
                    if flex_cols.len() < 2 {
                        continue;
                    }
                    let raw_title = flex_cols[0]
                        .pointer("/musicResponsiveListItemFlexColumnRenderer/text/runs/0/text")
                        .and_then(|t| t.as_str())
                        .unwrap_or("");
                    if raw_title.is_empty() {
                        continue;
                    }
                    let artist = flex_cols[1]
                        .pointer("/musicResponsiveListItemFlexColumnRenderer/text/runs/0/text")
                        .and_then(|t| t.as_str())
                        .unwrap_or("Unknown Artist");
                    let raw_image = item
                        .pointer("/thumbnail/musicThumbnailRenderer/thumbnail/thumbnails")
                        .and_then(|t| t.as_array())
                        .and_then(|arr| arr.last())
                        .and_then(|l| l.get("url"))
                        .and_then(|u| u.as_str());
                    let mvt = extract_music_video_type(item);
                    if !is_official_release(mvt.as_deref(), raw_image, raw_title, true) {
                        continue;
                    }
                    tracks.push(Track {
                        id: vid.to_string(),
                        title: clean_track_title(raw_title),
                        artist: artist.to_string(),
                        image: raw_image.map(upscale_yt_image),
                        youtube_id: Some(vid.to_string()),
                        is_playable: true,
                        ..Default::default()
                    });
                }
            }

            if !tracks.is_empty() {
                out.push(HomeSection {
                    title: title.to_string(),
                    tracks,
                });
            }
        }
        out
    }
}

async fn resp_to_json(res: reqwest::Response) -> Result<Value, reqwest::Error> {
    res.json::<Value>().await
}

fn extract_music_video_type(node: &Value) -> Option<String> {
    let s = node.to_string();
    if s.contains("MUSIC_VIDEO_TYPE_ATV") {
        Some("MUSIC_VIDEO_TYPE_ATV".to_string())
    } else if s.contains("MUSIC_VIDEO_TYPE_OMV") {
        Some("MUSIC_VIDEO_TYPE_OMV".to_string())
    } else if s.contains("MUSIC_VIDEO_TYPE_UGC") {
        Some("MUSIC_VIDEO_TYPE_UGC".to_string())
    } else {
        None
    }
}

fn is_official_release(
    mvt: Option<&str>,
    image_url: Option<&str>,
    raw_title: &str,
    has_album: bool,
) -> bool {
    if mvt == Some("MUSIC_VIDEO_TYPE_OMV") || mvt == Some("MUSIC_VIDEO_TYPE_UGC") {
        return false;
    }
    if let Some(img) = image_url {
        if img.contains("i.ytimg.com") || img.contains("/vi/") {
            return false;
        }
    }
    let lower = raw_title.to_lowercase();
    for noise in [
        "official music video",
        "official video",
        "video clip",
        "live session",
        "live performance",
        "lyric video",
        "visualizer",
    ] {
        if lower.contains(noise) {
            return false;
        }
    }
    if mvt == Some("MUSIC_VIDEO_TYPE_ATV") {
        return true;
    }
    if let Some(img) = image_url {
        let is_square = img.contains("googleusercontent.com") || img.contains("ggpht.com");
        return is_square && has_album;
    }
    false
}

pub fn upscale_yt_image(raw: &str) -> String {
    if let Ok(re1) = Regex::new(r#"=w\d+-h\d+[^"'\s]*"#) {
        let s = re1.replace_all(raw, "=w1024-h1024").to_string();
        if let Ok(re2) = Regex::new(r#"=s\d+[^"'\s]*"#) {
            return re2.replace_all(&s, "=w1024-h1024").to_string();
        }
        return s;
    }
    raw.to_string()
}

pub fn clean_track_title(raw: &str) -> String {
    let mut s = raw.trim().to_string();
    if let Ok(re) = Regex::new(
        r"(?i)\s*[\(\[]\s*(official\s*(music\s*)?video|official\s*audio|lyric\s*video|audio|hd|hq|remastered[^)\]]*)\s*[\)\]]",
    ) {
        s = re.replace_all(&s, "").trim().to_string();
    }
    if s.is_empty() {
        raw.trim().to_string()
    } else {
        s
    }
}

pub fn clean_artist(raw: &str) -> String {
    raw.split(&[',', '&'][..])
        .next()
        .unwrap_or(raw)
        .replace("- Topic", "")
        .trim()
        .to_string()
}

fn parse_duration_ms(text: &str) -> Option<i64> {
    let parts: Vec<i64> = text
        .trim()
        .split(':')
        .filter_map(|p| p.trim().parse::<i64>().ok())
        .collect();
    match parts.as_slice() {
        [m, s] => Some((m * 60 + s) * 1000),
        [h, m, s] => Some((h * 3600 + m * 60 + s) * 1000),
        _ => None,
    }
}

/// Picks the highest-quality native audio stream from InnerTube `adaptiveFormats`.
/// ponytail: keeps native container (webm/m4a/opus) without remuxing/transcoding; add ffmpeg/remux only if tags/WAV output are requested later.
fn select_best_audio_format<'a>(formats: &'a [Value]) -> Option<&'a Value> {
    formats
        .iter()
        .filter(|f| {
            let mime = f.get("mimeType").and_then(|m| m.as_str()).unwrap_or("");
            let url = f.get("url").and_then(|u| u.as_str()).unwrap_or("");
            mime.starts_with("audio/") && !url.is_empty()
        })
        .max_by_key(|f| {
            let is_default_lang = f
                .get("audioTrack")
                .and_then(|t| t.get("audioIsDefault"))
                .and_then(|b| b.as_bool())
                .unwrap_or(true);
            let mime = f.get("mimeType").and_then(|m| m.as_str()).unwrap_or("");
            let is_standard_codec = !mime.contains("ac-3") && !mime.contains("ec-3");
            let is_drc = f
                .get("isDrc")
                .and_then(|b| b.as_bool())
                .unwrap_or(false)
                || f.get("xtags")
                    .and_then(|x| x.as_str())
                    .map(|x| x.contains("drc=1"))
                    .unwrap_or(false);
            let itag = f.get("itag").and_then(|i| i.as_i64()).unwrap_or(0);
            let is_opus = mime.contains("opus") || matches!(itag, 249 | 250 | 251 | 774);
            let bitrate = f
                .get("averageBitrate")
                .and_then(|b| b.as_i64())
                .filter(|&b| b > 0)
                .or_else(|| f.get("bitrate").and_then(|b| b.as_i64()))
                .unwrap_or(0);
            let quality_score = if is_opus {
                bitrate + bitrate / 6
            } else {
                bitrate
            };
            (is_default_lang, is_standard_codec, !is_drc, quality_score, is_opus, bitrate)
        })
}

#[cfg(test)]
mod audio_format_tests {
    use super::select_best_audio_format;
    use serde_json::json;

    #[test]
    fn picks_opus_251_over_aac_140_and_skips_drc_and_dubbed() {
        let formats = vec![
            json!({ "itag": 140, "mimeType": "audio/mp4; codecs=\"mp4a.40.2\"", "averageBitrate": 129000, "url": "https://a/140" }),
            json!({ "itag": 251, "mimeType": "audio/webm; codecs=\"opus\"", "averageBitrate": 135000, "url": "https://a/251" }),
            json!({ "itag": 251, "mimeType": "audio/webm; codecs=\"opus\"", "averageBitrate": 160000, "isDrc": true, "url": "https://a/251-drc" }),
            json!({ "itag": 774, "mimeType": "audio/webm; codecs=\"opus\"", "averageBitrate": 256000, "audioTrack": { "audioIsDefault": false }, "url": "https://a/dub" }),
        ];
        let best = select_best_audio_format(&formats).unwrap();
        assert_eq!(best["url"], "https://a/251");
    }

    #[test]
    fn picks_256k_aac_141_over_160k_opus_251() {
        let formats = vec![
            json!({ "itag": 251, "mimeType": "audio/webm; codecs=\"opus\"", "averageBitrate": 155000, "url": "https://a/251" }),
            json!({ "itag": 141, "mimeType": "audio/mp4; codecs=\"mp4a.40.2\"", "averageBitrate": 256000, "url": "https://a/141" }),
        ];
        let best = select_best_audio_format(&formats).unwrap();
        assert_eq!(best["url"], "https://a/141");
    }
}
