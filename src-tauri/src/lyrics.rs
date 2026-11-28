use crate::innertube::{clean_artist, clean_track_title};
use crate::models::{LyricLine, LyricWord, LyricsResult, Track};
use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use regex::Regex;
use reqwest::Client;
use serde_json::Value;

const MIN_GAP_MS: i64 = 4_000;

#[derive(Clone)]
pub struct LyricsClient {
    pub http: Client,
}

impl LyricsClient {
    pub fn new() -> Self {
        let http = Client::builder()
            .user_agent("Blexsy/1.0 (+https://blek.my.id)")
            .timeout(std::time::Duration::from_millis(4200))
            .build()
            .unwrap_or_else(|_| Client::new());
        Self { http }
    }

    pub async fn fetch_lyrics(&self, track: &Track) -> LyricsResult {
        let title = clean_for_lyrics_search(&clean_track_title(&track.title));
        let artist = clean_artist(&track.artist);
        let dur_sec = track.duration_ms.map(|ms| ms / 1000).filter(|&d| d > 0);

        // 1. Parallel race of 4 syllable/word-synced providers (1:1 with Android BlexsyApiClient)
        let (bini_res, lrcred_res, better_res, lplus_res) = tokio::join!(
            self.fetch_bini_lyrics(&title, &artist, dur_sec),
            self.fetch_lrc_red(&title, &artist, dur_sec),
            self.fetch_better_lyrics(&title, &artist, dur_sec),
            self.fetch_lyrics_plus(&title, &artist)
        );

        let mut fallback_line_synced: Option<LyricsResult> = None;
        for candidate in [bini_res, lrcred_res, better_res, lplus_res]
            .into_iter()
            .flatten()
        {
            if candidate.has_word_sync {
                return candidate;
            }
            if fallback_line_synced.is_none() && candidate.is_synced {
                fallback_line_synced = Some(candidate);
            }
        }

        if let Some(synced) = fallback_line_synced {
            return synced;
        }

        // 2. Fallback chain: LRCLIB -> Unison -> SimpMusic -> KuGou
        if let Some(res) = self.try_lrclib_get(&title, &artist, dur_sec).await {
            return res;
        }
        if let Some(res) = self.try_lrclib_search(&title, &artist).await {
            return res;
        }
        if let Some(res) = self.try_unison(&title, &artist, dur_sec).await {
            return res;
        }
        if let Some(ref ytid) = track.youtube_id {
            if let Some(res) = self.try_simpmusic(ytid, dur_sec).await {
                return res;
            }
        }
        if let Some(res) = self.try_kugou(&title, &artist, dur_sec).await {
            return res;
        }

        LyricsResult {
            lyrics: String::new(),
            source: "Blexsy".to_string(),
            is_synced: false,
            has_word_sync: false,
            lines: Vec::new(),
        }
    }

    async fn fetch_bini_lyrics(
        &self,
        title: &str,
        artist: &str,
        track_sec: Option<i64>,
    ) -> Option<LyricsResult> {
        let mut url = format!(
            "https://lyrics-api.binimum.org/?track={}",
            urlencoding::encode(title)
        );
        if !artist.is_empty() {
            url.push_str(&format!("&artist={}", urlencoding::encode(artist)));
        }
        if let Some(d) = track_sec {
            url.push_str(&format!("&duration={d}"));
        }

        let resp = self.http.get(&url).send().await.ok()?;
        if !resp.status().is_success() {
            return None;
        }
        let obj: Value = resp.json().await.ok()?;
        let results = obj.get("results")?.as_array()?;

        let mut valid_hits: Vec<&Value> = results
            .iter()
            .filter(|hit| {
                let hit_artist = hit
                    .get("artist_name")
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                is_artist_similar(artist, hit_artist)
            })
            .collect();

        valid_hits.sort_by(|a, b| {
            let a_word = a.get("timing_type").and_then(|v| v.as_str()) == Some("word");
            let b_word = b.get("timing_type").and_then(|v| v.as_str()) == Some("word");
            b_word.cmp(&a_word).then_with(|| {
                if let Some(ts) = track_sec {
                    let da = a
                        .get("duration")
                        .and_then(|v| {
                            v.as_f64()
                                .or_else(|| v.as_str().and_then(|s| s.parse().ok()))
                        })
                        .unwrap_or(0.0);
                    let db = b
                        .get("duration")
                        .and_then(|v| {
                            v.as_f64()
                                .or_else(|| v.as_str().and_then(|s| s.parse().ok()))
                        })
                        .unwrap_or(0.0);
                    let diff_a = (da - ts as f64).abs();
                    let diff_b = (db - ts as f64).abs();
                    diff_a
                        .partial_cmp(&diff_b)
                        .unwrap_or(std::cmp::Ordering::Equal)
                } else {
                    std::cmp::Ordering::Equal
                }
            })
        });

        for hit in valid_hits.into_iter().take(2) {
            if let Some(lyrics_url) = hit
                .get("lyricsUrl")
                .and_then(|v| v.as_str())
                .filter(|s| !s.is_empty())
            {
                if let Ok(doc_res) = self.http.get(lyrics_url).send().await {
                    if doc_res.status().is_success() {
                        if let Ok(text) = doc_res.text().await {
                            let trimmed = text.trim();
                            if !trimmed.is_empty() {
                                return Some(build_lyrics_result(trimmed, "BiniLyrics"));
                            }
                        }
                    }
                }
            }
            let isrc = hit
                .get("isrc")
                .and_then(|v| v.as_str())
                .or_else(|| hit.get("id").and_then(|v| v.as_str()))
                .filter(|s| !s.is_empty());
            if let Some(code) = isrc {
                for ext in ["ttml", "lrc"] {
                    let u = format!("https://lrc.red/s/{code}.{ext}");
                    if let Ok(doc_res) = self.http.get(&u).send().await {
                        if doc_res.status().is_success() {
                            if let Ok(text) = doc_res.text().await {
                                let trimmed = text.trim();
                                if !trimmed.is_empty() {
                                    return Some(build_lyrics_result(trimmed, "BiniLyrics"));
                                }
                            }
                        }
                    }
                }
            }
        }
        None
    }

    async fn fetch_lrc_red(
        &self,
        title: &str,
        artist: &str,
        track_sec: Option<i64>,
    ) -> Option<LyricsResult> {
        let query = if artist.is_empty() {
            title.to_string()
        } else {
            format!("{title} {artist}")
        };
        let url = format!(
            "https://lrc.red/search.json?q={}",
            urlencoding::encode(&query)
        );
        let resp = self.http.get(&url).send().await.ok()?;
        if !resp.status().is_success() {
            return None;
        }
        let payload: Value = resp.json().await.ok()?;
        let hits = payload.get("hits")?.as_array()?;

        for hit in hits.iter().take(5) {
            let hit_title = hit
                .get("title")
                .or_else(|| hit.get("name"))
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let hit_artist = hit.get("artist").and_then(|v| v.as_str()).unwrap_or("");
            let hit_dur = hit
                .get("duration")
                .and_then(|v| {
                    v.as_f64()
                        .or_else(|| v.as_str().and_then(|s| s.parse().ok()))
                })
                .unwrap_or(0.0);

            if let Some(ts) = track_sec {
                if hit_dur > 0.0 && (hit_dur - ts as f64).abs() > 8.0 {
                    continue;
                }
            }
            if !is_title_match(title, hit_title) || !is_artist_similar(artist, hit_artist) {
                continue;
            }
            if let Some(isrc) = hit
                .get("isrc")
                .and_then(|v| v.as_str())
                .filter(|s| !s.is_empty())
            {
                for ext in ["ttml", "lrc"] {
                    let u = format!("https://lrc.red/s/{isrc}.{ext}");
                    if let Ok(lrc_res) = self.http.get(&u).send().await {
                        if lrc_res.status().is_success() {
                            if let Ok(text) = lrc_res.text().await {
                                let trimmed = text.trim();
                                if !trimmed.is_empty() {
                                    return Some(build_lyrics_result(trimmed, "lrc.red"));
                                }
                            }
                        }
                    }
                }
            }
        }
        None
    }

    async fn fetch_better_lyrics(
        &self,
        title: &str,
        artist: &str,
        track_sec: Option<i64>,
    ) -> Option<LyricsResult> {
        let endpoints = [
            ("https://lyrics-api.boidu.dev/getLyrics", "BetterLyrics"),
            (
                "https://lyrics-api.boidu.dev/qq/getLyrics",
                "BetterLyrics Portato",
            ),
        ];

        for (endpoint, prov_name) in endpoints {
            let mut url = format!("{endpoint}?s={}", urlencoding::encode(title));
            if !artist.is_empty() {
                url.push_str(&format!("&a={}", urlencoding::encode(artist)));
            }
            if let Some(d) = track_sec {
                url.push_str(&format!("&d={d}"));
            }
            let Ok(res) = self.http.get(&url).send().await else {
                continue;
            };
            if !res.status().is_success() {
                continue;
            }
            let Ok(text) = res.text().await else {
                continue;
            };
            let trimmed = text.trim();
            if trimmed.is_empty()
                || trimmed.starts_with("<!DOCTYPE")
                || trimmed.to_lowercase().contains("\"error\"")
            {
                continue;
            }
            let parsed_text = if let Ok(json_val) = serde_json::from_str::<Value>(trimmed) {
                json_val
                    .get("lyrics")
                    .or_else(|| json_val.get("ttml"))
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string())
            } else {
                Some(trimmed.to_string())
            };

            if let Some(final_text) = parsed_text.filter(|s| !s.trim().is_empty()) {
                return Some(build_lyrics_result(&final_text, prov_name));
            }
        }
        None
    }

    async fn fetch_lyrics_plus(&self, title: &str, artist: &str) -> Option<LyricsResult> {
        let mirrors = [
            "https://lyricsplus.binimum.org",
            "https://lyricsplus.prjktla.my.id",
            "https://lyricsplus.atomix.one",
            "https://lyricsplus.prjktla.workers.dev",
            "https://lyricsplus-seven.vercel.app",
        ];

        for mirror in mirrors {
            let mut url = format!("{mirror}/v2/lyrics/get?title={}", urlencoding::encode(title));
            if !artist.is_empty() {
                url.push_str(&format!("&artist={}", urlencoding::encode(artist)));
            }
            let Ok(res) = self.http.get(&url).send().await else {
                continue;
            };
            if !res.status().is_success() {
                continue;
            }
            let Ok(obj) = res.json::<Value>().await else {
                continue;
            };
            let Some(lyrics_arr) = obj.get("lyrics").and_then(|v| v.as_array()) else {
                continue;
            };
            if lyrics_arr.is_empty() {
                continue;
            }

            let mut sb = String::new();
            for line in lyrics_arr {
                let time = line
                    .get("time")
                    .and_then(|v| {
                        v.as_i64()
                            .or_else(|| v.as_str().and_then(|s| s.parse().ok()))
                    })
                    .unwrap_or(0);
                let text_line = line.get("text").and_then(|v| v.as_str()).unwrap_or("");
                if let Some(syllabus) = line
                    .get("syllabus")
                    .and_then(|v| v.as_array())
                    .filter(|a| !a.is_empty())
                {
                    let m = (time / 60000) % 60;
                    let s = (time / 1000) % 60;
                    let ms = (time % 1000) / 10;
                    sb.push_str(&format!("[{m:02}:{s:02}.{ms:02}]"));
                    for sy in syllabus {
                        let st = sy
                            .get("time")
                            .and_then(|v| {
                                v.as_i64()
                                    .or_else(|| v.as_str().and_then(|s| s.parse().ok()))
                            })
                            .unwrap_or(time);
                        let stx = sy.get("text").and_then(|v| v.as_str()).unwrap_or("");
                        let sm = (st / 60000) % 60;
                        let ss = (st / 1000) % 60;
                        let sms = (st % 1000) / 10;
                        sb.push_str(&format!("<{sm:02}:{ss:02}.{sms:02}>{stx}"));
                    }
                    sb.push('\n');
                } else if !text_line.trim().is_empty() {
                    let m = (time / 60000) % 60;
                    let s = (time / 1000) % 60;
                    let ms = (time % 1000) / 10;
                    sb.push_str(&format!("[{m:02}:{s:02}.{ms:02}] {text_line}\n"));
                }
            }
            let converted = sb.trim();
            if !converted.is_empty() {
                return Some(build_lyrics_result(converted, "LyricsPlus"));
            }
        }
        None
    }

    async fn try_lrclib_get(
        &self,
        title: &str,
        artist: &str,
        dur_sec: Option<i64>,
    ) -> Option<LyricsResult> {
        let mut url = format!(
            "https://lrclib.net/api/get?track_name={}&artist_name={}",
            urlencoding::encode(title),
            urlencoding::encode(artist)
        );
        if let Some(d) = dur_sec.filter(|&d| d > 0) {
            url.push_str(&format!("&duration={d}"));
        }
        let resp = self.http.get(&url).send().await.ok()?;
        if !resp.status().is_success() {
            return None;
        }
        let obj: Value = resp.json().await.ok()?;
        let raw = obj
            .get("syncedLyrics")
            .and_then(|s| s.as_str())
            .filter(|s| !s.trim().is_empty())
            .or_else(|| {
                obj.get("plainLyrics")
                    .and_then(|s| s.as_str())
                    .filter(|s| !s.trim().is_empty())
            })?;
        Some(build_lyrics_result(raw, "LRCLIB"))
    }

    async fn try_lrclib_search(&self, title: &str, artist: &str) -> Option<LyricsResult> {
        let url = format!(
            "https://lrclib.net/api/search?track_name={}&artist_name={}",
            urlencoding::encode(title),
            urlencoding::encode(artist)
        );
        let resp = self.http.get(&url).send().await.ok()?;
        if !resp.status().is_success() {
            return None;
        }
        let arr: Vec<Value> = resp.json().await.ok()?;
        for item in &arr {
            if let Some(synced) = item
                .get("syncedLyrics")
                .and_then(|s| s.as_str())
                .filter(|s| !s.trim().is_empty())
            {
                return Some(build_lyrics_result(synced, "LRCLIB"));
            }
        }
        for item in &arr {
            if let Some(plain) = item
                .get("plainLyrics")
                .and_then(|s| s.as_str())
                .filter(|s| !s.trim().is_empty())
            {
                return Some(build_lyrics_result(plain, "LRCLIB"));
            }
        }
        None
    }

    async fn try_simpmusic(&self, ytid: &str, track_sec: Option<i64>) -> Option<LyricsResult> {
        if ytid.trim().is_empty() {
            return None;
        }
        let url = format!("https://api-lyrics.simpmusic.org/v1/{ytid}");
        let resp = self.http.get(&url).send().await.ok()?;
        if !resp.status().is_success() {
            return None;
        }
        let obj: Value = resp.json().await.ok()?;
        let arr = obj.get("data")?.as_array()?;
        let best_item = arr.iter().min_by_key(|item| {
            let d = item
                .get("duration")
                .and_then(|v| {
                    v.as_i64()
                        .or_else(|| v.as_str().and_then(|s| s.parse().ok()))
                })
                .unwrap_or(0);
            (d - track_sec.unwrap_or(0)).abs()
        })?;
        let raw = best_item
            .get("richSyncLyrics")
            .and_then(|s| s.as_str())
            .filter(|s| !s.trim().is_empty())
            .or_else(|| {
                best_item
                    .get("syncedLyrics")
                    .and_then(|s| s.as_str())
                    .filter(|s| !s.trim().is_empty())
            })
            .or_else(|| {
                best_item
                    .get("plainLyrics")
                    .and_then(|s| s.as_str())
                    .filter(|s| !s.trim().is_empty())
            })?;
        Some(build_lyrics_result(raw, "SimpMusic"))
    }

    async fn try_unison(
        &self,
        title: &str,
        artist: &str,
        dur_sec: Option<i64>,
    ) -> Option<LyricsResult> {
        let mut url = format!(
            "https://unison.boidu.dev/lyrics?song={}&artist={}",
            urlencoding::encode(title),
            urlencoding::encode(artist)
        );
        if let Some(d) = dur_sec.filter(|&d| d > 0) {
            url.push_str(&format!("&duration={d}"));
        }
        let resp = self.http.get(&url).send().await.ok()?;
        if !resp.status().is_success() {
            return None;
        }
        let obj: Value = resp.json().await.ok()?;
        let raw = obj
            .pointer("/data/lyrics")
            .and_then(|s| s.as_str())
            .filter(|s| !s.trim().is_empty())?;
        Some(build_lyrics_result(raw, "Unison"))
    }

    async fn try_kugou(
        &self,
        title: &str,
        artist: &str,
        track_sec: Option<i64>,
    ) -> Option<LyricsResult> {
        let kw = if artist.is_empty() {
            title.to_string()
        } else {
            format!("{title} - {artist}")
        };
        let search_url = format!(
            "https://mobileservice.kugou.com/api/v3/search/song?version=9108&plat=0&pagesize=5&showtype=0&keyword={}",
            urlencoding::encode(&kw)
        );
        let s_resp = self.http.get(&search_url).send().await.ok()?;
        let s_obj: Value = s_resp.json().await.ok()?;
        let info_arr = s_obj.pointer("/data/info")?.as_array()?;

        let mut candidates: Vec<&Value> = info_arr
            .iter()
            .filter(|item| {
                if let Some(ts) = track_sec {
                    let d = item
                        .get("duration")
                        .and_then(|v| {
                            v.as_i64()
                                .or_else(|| v.as_str().and_then(|s| s.parse().ok()))
                        })
                        .unwrap_or(0);
                    (d - ts).abs() <= 8
                } else {
                    true
                }
            })
            .collect();

        candidates.sort_by_key(|item| {
            let d = item
                .get("duration")
                .and_then(|v| {
                    v.as_i64()
                        .or_else(|| v.as_str().and_then(|s| s.parse().ok()))
                })
                .unwrap_or(0);
            if let Some(ts) = track_sec {
                (d - ts).abs()
            } else {
                0
            }
        });

        for item in candidates.into_iter().take(2) {
            let Some(hash) = item.get("hash").and_then(|h| h.as_str()) else {
                continue;
            };
            let lrc_search_url = format!(
                "https://lyrics.kugou.com/search?ver=1&man=yes&client=pc&hash={hash}"
            );
            let Ok(ls_resp) = self.http.get(&lrc_search_url).send().await else {
                continue;
            };
            let Ok(ls_obj) = ls_resp.json::<Value>().await else {
                continue;
            };
            let Some(cand) = ls_obj.pointer("/candidates/0") else {
                continue;
            };
            let Some(cid) = cand.get("id").and_then(|v| v.as_str()) else {
                continue;
            };
            let Some(accesskey) = cand.get("accesskey").and_then(|v| v.as_str()) else {
                continue;
            };

            let dl_url = format!(
                "https://lyrics.kugou.com/download?fmt=lrc&charset=utf8&client=pc&ver=1&id={cid}&accesskey={accesskey}"
            );
            let Ok(dl_resp) = self.http.get(&dl_url).send().await else {
                continue;
            };
            let Ok(dl_obj) = dl_resp.json::<Value>().await else {
                continue;
            };
            let Some(b64) = dl_obj.get("content").and_then(|v| v.as_str()) else {
                continue;
            };
            let Ok(bytes) = BASE64.decode(b64.trim()) else {
                continue;
            };
            let Ok(decoded) = String::from_utf8(bytes) else {
                continue;
            };
            if !decoded.trim().is_empty() && !decoded.contains("纯音乐") {
                return Some(build_lyrics_result(&decoded, "KuGou"));
            }
        }
        None
    }

    pub async fn translate_lines(&self, lines: Vec<String>) -> Vec<String> {
        if lines.is_empty() {
            return Vec::new();
        }
        let indexed: Vec<(usize, String)> = lines
            .iter()
            .enumerate()
            .filter_map(|(idx, line)| {
                let clean = normalize_translation_line(line);
                if clean.is_empty() {
                    None
                } else {
                    Some((idx, clean))
                }
            })
            .collect();
        if indexed.is_empty() {
            return vec![String::new(); lines.len()];
        }

        let mut out = vec![String::new(); lines.len()];
        let chunks = build_translation_chunks(&indexed, 20, 900);

        for chunk in &chunks {
            let texts: Vec<&str> = chunk.iter().map(|(_, t)| t.as_str()).collect();
            let mut chunk_out: Vec<Option<String>> = vec![None; texts.len()];
            let mut pending: Vec<(usize, usize)> = vec![(0, texts.len())];

            while let Some((start, end)) = pending.pop() {
                if start >= end {
                    continue;
                }
                let slice = &texts[start..end];
                let Some(batch) = self.fetch_google_translate_batch(slice).await else {
                    continue;
                };
                if batch.already_target {
                    chunk_out.fill(None);
                    break;
                }
                if slice.len() == 1 {
                    let single = batch.full_text.replace(['\r', '\n'], " ").trim().to_string();
                    if !single.is_empty() {
                        chunk_out[start] = Some(single);
                    }
                    continue;
                }

                let aligned = align_google_segments(slice, &batch.segments);
                let mut resolved_any = false;
                for (offset, item) in aligned.into_iter().enumerate() {
                    if let Some(text) = item {
                        if chunk_out[start + offset].is_none() {
                            chunk_out[start + offset] = Some(text);
                            resolved_any = true;
                        }
                    }
                }

                let missing_runs = collect_missing_runs(&chunk_out[start..end], start);
                if missing_runs.is_empty() {
                    continue;
                }
                if !resolved_any && missing_runs.len() == 1 && missing_runs[0] == (start, end) {
                    let mid = start + (end - start) / 2;
                    pending.push((mid, end));
                    pending.push((start, mid));
                } else {
                    for (run_start, run_end) in missing_runs.into_iter().rev() {
                        if run_start == start && run_end == end {
                            let mid = start + (end - start) / 2;
                            pending.push((mid, end));
                            pending.push((start, mid));
                        } else {
                            pending.push((run_start, run_end));
                        }
                    }
                }
            }

            let mut compared = 0usize;
            let mut identical = 0usize;
            for (i, (_, orig)) in chunk.iter().enumerate() {
                if let Some(ref tr) = chunk_out[i] {
                    compared += 1;
                    if tr.eq_ignore_ascii_case(orig) {
                        identical += 1;
                    }
                }
            }
            if compared >= 3 && (identical as f32 / compared as f32) >= 0.75 {
                continue;
            }

            for (i, (orig_idx, _)) in chunk.iter().enumerate() {
                if let Some(tr) = chunk_out[i].take() {
                    out[*orig_idx] = tr;
                }
            }
        }

        out
    }

    async fn fetch_google_translate_batch(&self, lines: &[&str]) -> Option<GoogleTranslateBatch> {
        let joined = lines.join("\n");
        let encoded = urlencoding::encode(&joined);
        let ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

        for client in ["at", "gtx"] {
            let url = format!(
                "https://translate.googleapis.com/translate_a/single?client={client}&sl=auto&tl=id&dt=t&q={encoded}"
            );
            if let Ok(resp) = self.http.get(&url).header("User-Agent", ua).send().await {
                if resp.status().is_success() {
                    if let Ok(root) = resp.json::<Value>().await {
                        let batch = parse_google_translate_batch(&root);
                        if batch.already_target || !batch.full_text.trim().is_empty() {
                            return Some(batch);
                        }
                    }
                }
            }
        }

        // Fallback endpoint when translate.googleapis.com throttles requests
        let fallback_url = format!(
            "https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=auto&tl=id&q={encoded}"
        );
        if let Ok(resp) = self.http.get(&fallback_url).header("User-Agent", ua).send().await {
            if resp.status().is_success() {
                if let Ok(root) = resp.json::<Value>().await {
                    if let Some(batch) = parse_dict_chrome_ex_batch(lines, &root) {
                        if batch.already_target || !batch.full_text.trim().is_empty() {
                            return Some(batch);
                        }
                    }
                }
            }
        }

        None
    }
}

fn parse_dict_chrome_ex_batch(lines: &[&str], root: &Value) -> Option<GoogleTranslateBatch> {
    let first = root.as_array()?.first()?;
    let (translated, detected) = if let Some(pair) = first.as_array() {
        (
            pair.first()?.as_str()?.to_string(),
            pair.get(1)
                .and_then(|v| v.as_str())
                .map(|s| s.to_ascii_lowercase()),
        )
    } else if let Some(text) = first.as_str() {
        (text.to_string(), None)
    } else {
        return None;
    };

    let already_target = matches!(detected.as_deref(), Some("id" | "in"));
    let tr_lines: Vec<&str> = translated.split('\n').collect();
    let mut segments = Vec::new();
    if tr_lines.len() == lines.len() {
        for (i, (tr, orig)) in tr_lines.iter().zip(lines.iter()).enumerate() {
            let suffix = if i + 1 < lines.len() { "\n" } else { "" };
            segments.push((format!("{tr}{suffix}"), format!("{orig}{suffix}")));
        }
    }

    Some(GoogleTranslateBatch {
        already_target,
        full_text: translated,
        segments,
    })
}

struct GoogleTranslateBatch {
    already_target: bool,
    full_text: String,
    segments: Vec<(String, String)>,
}

fn normalize_translation_line(raw: &str) -> String {
    raw.split(['\r', '\n'])
        .map(str::trim)
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
}

fn build_translation_chunks(
    indexed: &[(usize, String)],
    max_lines: usize,
    max_chars: usize,
) -> Vec<Vec<(usize, String)>> {
    let mut chunks = Vec::new();
    let mut current: Vec<(usize, String)> = Vec::new();
    let mut current_chars = 0usize;

    for item in indexed {
        let len = item.1.len() + 1;
        if !current.is_empty() && (current.len() >= max_lines || current_chars + len > max_chars) {
            chunks.push(current);
            current = Vec::new();
            current_chars = 0;
        }
        current_chars += len;
        current.push(item.clone());
    }
    if !current.is_empty() {
        chunks.push(current);
    }
    chunks
}

fn parse_google_translate_batch(root: &Value) -> GoogleTranslateBatch {
    let detected = root
        .get(2)
        .and_then(|v| v.as_str())
        .map(|s| s.to_ascii_lowercase());
    let already_target = matches!(detected.as_deref(), Some("id" | "in"));

    let mut full_text = String::new();
    let mut segments = Vec::new();
    if let Some(sentences) = root.get(0).and_then(|a| a.as_array()) {
        for s in sentences {
            let trans = s.get(0).and_then(|c| c.as_str()).unwrap_or("");
            let orig = s.get(1).and_then(|c| c.as_str()).unwrap_or("");
            full_text.push_str(trans);
            if !trans.is_empty() || !orig.is_empty() {
                segments.push((trans.to_string(), orig.to_string()));
            }
        }
    }

    GoogleTranslateBatch {
        already_target,
        full_text,
        segments,
    }
}

fn align_google_segments(expected: &[&str], segments: &[(String, String)]) -> Vec<Option<String>> {
    let mut out = vec![None; expected.len()];
    if expected.is_empty() || segments.is_empty() {
        return out;
    }

    let mut cursor = 0usize;
    let mut orig_buf = String::new();
    let mut trans_buf = String::new();

    for (idx, (trans, orig)) in segments.iter().enumerate() {
        orig_buf.push_str(&orig.replace("\r\n", "\n"));
        trans_buf.push_str(&trans.replace("\r\n", "\n"));

        let is_last = idx + 1 == segments.len();
        if !orig_buf.ends_with('\n') && !is_last {
            continue;
        }

        let orig_trimmed = orig_buf.strip_suffix('\n').unwrap_or(&orig_buf);
        let trans_trimmed = trans_buf.strip_suffix('\n').unwrap_or(&trans_buf);
        let orig_lines: Vec<&str> = orig_trimmed.split('\n').collect();

        if orig_lines.len() == 1 {
            if cursor < expected.len() {
                let candidate = trans_trimmed
                    .split('\n')
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .collect::<Vec<_>>()
                    .join(" ");
                if !candidate.is_empty() {
                    out[cursor] = Some(candidate);
                }
            }
            cursor += 1;
        } else {
            let trans_lines: Vec<&str> = trans_trimmed.split('\n').collect();
            if trans_lines.len() == orig_lines.len() {
                for (i, line) in trans_lines.into_iter().enumerate() {
                    if cursor + i < expected.len() {
                        let cleaned = line.trim().to_string();
                        if !cleaned.is_empty() {
                            out[cursor + i] = Some(cleaned);
                        }
                    }
                }
            }
            cursor += orig_lines.len();
        }

        orig_buf.clear();
        trans_buf.clear();
    }

    if cursor != expected.len() {
        return vec![None; expected.len()];
    }
    out
}

fn collect_missing_runs(slots: &[Option<String>], base: usize) -> Vec<(usize, usize)> {
    let mut runs = Vec::new();
    let mut start: Option<usize> = None;
    for (i, slot) in slots.iter().enumerate() {
        match (slot.is_none(), start) {
            (true, None) => start = Some(base + i),
            (false, Some(s)) => {
                runs.push((s, base + i));
                start = None;
            }
            _ => {}
        }
    }
    if let Some(s) = start {
        runs.push((s, base + slots.len()));
    }
    runs
}

fn clean_for_lyrics_search(raw: &str) -> String {
    let re = Regex::new(
        r"(?i)\s*[\(\[]\s*(?:feat\.?|ft\.?|with|prod\.?|remastered|bonus[^)\]]*|deluxe[^)\]]*|explicit|clean)\b[^)\]]*[\)\]]",
    )
    .unwrap();
    let s = re.replace_all(raw, "").to_string();
    s.split(" - ").next().unwrap_or(&s).trim().to_string()
}

fn normalize_match_token(s: &str) -> String {
    s.to_lowercase()
        .chars()
        .filter(|c| c.is_alphanumeric() || c.is_whitespace())
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn is_title_match(expected: &str, candidate: &str) -> bool {
    let a = normalize_match_token(&clean_for_lyrics_search(expected));
    let b = normalize_match_token(&clean_for_lyrics_search(candidate));
    if a.is_empty() || b.is_empty() {
        return false;
    }
    a == b || a.contains(&b) || b.contains(&a)
}

fn is_artist_similar(expected: &str, candidate: &str) -> bool {
    if expected.trim().is_empty() || candidate.trim().is_empty() {
        return true;
    }
    let a = normalize_match_token(expected);
    let b = normalize_match_token(candidate);
    if a == b || a.contains(&b) || b.contains(&a) {
        return true;
    }
    let primary_a = expected
        .split([',', '&', '/'])
        .next()
        .map(normalize_match_token)
        .unwrap_or_default();
    !primary_a.is_empty() && (b.contains(&primary_a) || primary_a.contains(&b))
}

pub fn build_lyrics_result(raw: &str, source: &str) -> LyricsResult {
    let clean_raw = raw.replace('\u{feff}', "");

    // 1. Check if TTML XML (<tt ...> or http://www.w3.org/ns/ttml)
    let lower = clean_raw.to_lowercase();
    if lower.contains("<tt ") || lower.contains("<tt>") || lower.contains("http://www.w3.org/ns/ttml") {
        let ttml_lines = parse_ttml(&clean_raw);
        if !ttml_lines.is_empty() {
            let has_word_sync = ttml_lines.iter().any(|l| !l.words.is_empty());
            return LyricsResult {
                lyrics: clean_raw,
                source: source.to_string(),
                is_synced: true,
                has_word_sync,
                lines: ttml_lines,
            };
        }
    }

    // 2. Parse Rich LRC (<mm:ss.xx>word) or Standard LRC ([mm:ss.xx] line)
    let parsed_lrc = parse_lrc(&clean_raw);
    if !parsed_lrc.is_empty() {
        let has_word_sync = parsed_lrc.iter().any(|l| !l.words.is_empty());
        return LyricsResult {
            lyrics: clean_raw,
            source: source.to_string(),
            is_synced: true,
            has_word_sync,
            lines: parsed_lrc,
        };
    }

    // 3. Plain unsynced lyrics fallback
    let plain_lines: Vec<LyricLine> = clean_raw
        .lines()
        .map(|l| l.trim())
        .filter(|l| !l.is_empty() && !l.starts_with('['))
        .enumerate()
        .map(|(idx, l)| LyricLine {
            time_ms: (idx as i64) * 3000,
            text: l.to_string(),
            words: Vec::new(),
            sung_until_ms: None,
            background_text: None,
            background_words: Vec::new(),
            alignment: "START".to_string(),
            is_gap: false,
            translated_text: None,
        })
        .collect();

    LyricsResult {
        lyrics: clean_raw,
        source: source.to_string(),
        is_synced: false,
        has_word_sync: false,
        lines: plain_lines,
    }
}

fn parse_ttml_time(raw: &str) -> Option<i64> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Some(ms_str) = trimmed.strip_suffix("ms") {
        return ms_str.trim().parse::<f64>().ok().map(|v| v as i64);
    }
    let stripped = trimmed.strip_suffix('s').unwrap_or(trimmed);
    let parts: Vec<&str> = stripped.split(':').collect();
    let seconds = match parts.len() {
        1 => parts[0].parse::<f64>().ok()?,
        2 => {
            let m = parts[0].parse::<f64>().ok()?;
            let s = parts[1].parse::<f64>().ok()?;
            m * 60.0 + s
        }
        3 => {
            let h = parts[0].parse::<f64>().ok()?;
            let m = parts[1].parse::<f64>().ok()?;
            let s = parts[2].parse::<f64>().ok()?;
            h * 3600.0 + m * 60.0 + s
        }
        _ => return None,
    };
    Some((seconds * 1000.0) as i64)
}

fn extract_xml_attr(tag_attrs: &str, attr_name: &str) -> Option<String> {
    let pattern = format!(r#"(?i)(?:^|\s|:){}\s*=\s*["']([^"']*)["']"#, regex::escape(attr_name));
    let re = Regex::new(&pattern).ok()?;
    re.captures(tag_attrs)
        .and_then(|c| c.get(1))
        .map(|m| html_unescape(m.as_str()))
}

fn html_unescape(s: &str) -> String {
    s.replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&apos;", "'")
}

fn strip_xml_tags(s: &str) -> String {
    let re = Regex::new(r"<[^>]+>").unwrap();
    html_unescape(&re.replace_all(s, ""))
}

fn ttml_span_text(capture: &regex::Captures<'_>, source: &str) -> String {
    let mut text = strip_xml_tags(capture.get(2).map(|m| m.as_str()).unwrap_or(""));
    // Spaces may live inside a span or between spans; adjacent syllables have none.
    if let Some(span) = capture.get(0) {
        text.push_str(&html_unescape(source[span.end()..].split('<').next().unwrap_or("")));
    }
    text
}

pub fn parse_ttml(ttml: &str) -> Vec<LyricLine> {
    let p_re = Regex::new(r"(?is)<p\b([^>]*)>(.*?)</p>").unwrap();
    let span_re = Regex::new(r"(?is)<span\b([^>]*)>(.*?)</span>").unwrap();

    let mut sung: Vec<(LyricLine, Option<String>)> = Vec::new();

    for p_cap in p_re.captures_iter(ttml) {
        let p_attrs = p_cap.get(1).map(|m| m.as_str()).unwrap_or("");
        let p_inner = p_cap.get(2).map(|m| m.as_str()).unwrap_or("");

        let p_begin = extract_xml_attr(p_attrs, "begin").and_then(|v| parse_ttml_time(&v));
        let p_end = extract_xml_attr(p_attrs, "end").and_then(|v| parse_ttml_time(&v));
        let agent = extract_xml_attr(p_attrs, "agent").filter(|s| !s.is_empty());

        let mut words: Vec<LyricWord> = Vec::new();
        let mut bg_words: Vec<LyricWord> = Vec::new();
        let mut bg_text_parts: Vec<String> = Vec::new();

        for s_cap in span_re.captures_iter(p_inner) {
            let s_attrs = s_cap.get(1).map(|m| m.as_str()).unwrap_or("");
            let s_inner = s_cap.get(2).map(|m| m.as_str()).unwrap_or("");
            let role = extract_xml_attr(s_attrs, "role").unwrap_or_default();

            if role == "x-translation" || role == "x-roman" {
                continue;
            }

            if role == "x-bg" {
                // Backing vocal container or timed span
                let mut found_inner = false;
                for bg_cap in span_re.captures_iter(s_inner) {
                    let bg_attrs = bg_cap.get(1).map(|m| m.as_str()).unwrap_or("");
                    let bg_role = extract_xml_attr(bg_attrs, "role").unwrap_or_default();
                    if bg_role == "x-translation" || bg_role == "x-roman" {
                        continue;
                    }
                    let b = extract_xml_attr(bg_attrs, "begin").and_then(|v| parse_ttml_time(&v));
                    let e = extract_xml_attr(bg_attrs, "end").and_then(|v| parse_ttml_time(&v));
                    let txt = ttml_span_text(&bg_cap, s_inner);
                    if let Some(start_ms) = b {
                        if !txt.trim().is_empty() {
                            found_inner = true;
                            bg_text_parts.push(txt.clone());
                            bg_words.push(LyricWord {
                                time_ms: start_ms,
                                text: txt,
                                end_ms: e,
                            });
                        }
                    }
                }
                if !found_inner {
                    let txt = strip_xml_tags(s_inner).trim().to_string();
                    if !txt.is_empty() {
                        bg_text_parts.push(txt.clone());
                        if let Some(start_ms) =
                            extract_xml_attr(s_attrs, "begin").and_then(|v| parse_ttml_time(&v))
                        {
                            let end_ms =
                                extract_xml_attr(s_attrs, "end").and_then(|v| parse_ttml_time(&v));
                            bg_words.push(LyricWord {
                                time_ms: start_ms,
                                text: txt,
                                end_ms,
                            });
                        }
                    }
                }
                continue;
            }

            let s_begin = extract_xml_attr(s_attrs, "begin").and_then(|v| parse_ttml_time(&v));
            let s_end = extract_xml_attr(s_attrs, "end").and_then(|v| parse_ttml_time(&v));
            if let Some(start_ms) = s_begin {
                // Skip if this span has nested timed spans
                if s_inner.contains("<span") {
                    continue;
                }
                let raw_word = ttml_span_text(&s_cap, p_inner);
                if !raw_word.is_empty() {
                    words.push(LyricWord {
                        time_ms: start_ms,
                        text: raw_word,
                        end_ms: s_end,
                    });
                }
            } else if s_inner.chars().all(char::is_whitespace) {
                if let Some(last) = words.last_mut() {
                    last.text.push_str(&ttml_span_text(&s_cap, p_inner));
                }
            }
        }

        if let Some(last) = words.last_mut() {
            last.text = last.text.trim_end().to_string();
        }
        if let Some(last_bg) = bg_words.last_mut() {
            last_bg.text = last_bg.text.trim_end().to_string();
        }

        let background_text = if !bg_text_parts.is_empty() {
            Some(bg_text_parts.concat().trim().to_string())
        } else {
            None
        };

        if words.is_empty() {
            let Some(begin_ms) = p_begin else {
                continue;
            };
            // Remove x-bg, x-translation, x-roman spans before extracting lead text
            let cleaned_inner = span_re
                .replace_all(p_inner, |caps: &regex::Captures| {
                    let attrs = caps.get(1).map(|m| m.as_str()).unwrap_or("");
                    let role = extract_xml_attr(attrs, "role").unwrap_or_default();
                    if role == "x-bg" || role == "x-translation" || role == "x-roman" {
                        String::new()
                    } else {
                        caps.get(2).map(|m| m.as_str()).unwrap_or("").to_string()
                    }
                })
                .to_string();
            let text = strip_xml_tags(&cleaned_inner).trim().to_string();
            if text.is_empty() {
                continue;
            }
            sung.push((
                LyricLine {
                    time_ms: begin_ms,
                    text,
                    words: Vec::new(),
                    sung_until_ms: p_end.filter(|&e| e > begin_ms),
                    background_text,
                    background_words: bg_words,
                    alignment: "START".to_string(),
                    is_gap: false,
                    translated_text: None,
                },
                agent,
            ));
        } else {
            let first_word_ms = words.first().map(|w| w.time_ms).unwrap_or(0);
            let time_ms = p_begin.map(|b| b.min(first_word_ms)).unwrap_or(first_word_ms);
            let text = words
                .iter()
                .map(|w| w.text.as_str())
                .collect::<String>()
                .trim_end()
                .to_string();
            sung.push((
                LyricLine {
                    time_ms,
                    text,
                    words,
                    sung_until_ms: p_end,
                    background_text,
                    background_words: bg_words,
                    alignment: "START".to_string(),
                    is_gap: false,
                    translated_text: None,
                },
                agent,
            ));
        }
    }

    sung.sort_by_key(|(line, _)| line.time_ms);

    // Assign duet START / END alignments when ttm:agent changes
    let mut left = true;
    let mut last_voice: Option<String> = None;
    let mut lines: Vec<LyricLine> = sung
        .into_iter()
        .map(|(mut line, singer)| {
            if let Some(s) = singer.filter(|s| !s.is_empty()) {
                match &last_voice {
                    None => last_voice = Some(s),
                    Some(prev) if prev != &s => {
                        left = !left;
                        last_voice = Some(s);
                    }
                    _ => {}
                }
                line.alignment = if left {
                    "START".to_string()
                } else {
                    "END".to_string()
                };
            }
            line
        })
        .collect();

    lines = with_background_vocals(lines);
    with_instrumental_gaps(lines)
}

#[cfg(test)]
mod tests {
    use serde_json::json;
    use super::{align_google_segments, parse_dict_chrome_ex_batch, parse_google_translate_batch, parse_lrc, parse_ttml};

    #[test]
    fn google_translate_parsers_extract_and_align_lines() {
        let single_payload = json!([
            [
                ["Tidak akan pernah menyerah padamu\n", "Never gonna give you up\n"],
                ["Tidak akan pernah mengecewakanmu", "Never gonna let you down"]
            ],
            null,
            "en"
        ]);
        let batch = parse_google_translate_batch(&single_payload);
        assert!(!batch.already_target);
        let expected = ["Never gonna give you up", "Never gonna let you down"];
        let aligned = align_google_segments(&expected, &batch.segments);
        assert_eq!(
            aligned,
            vec![
                Some("Tidak akan pernah menyerah padamu".to_string()),
                Some("Tidak akan pernah mengecewakanmu".to_string()),
            ]
        );

        let fallback_payload = json!([["Tidak akan pernah menyerah padamu\nTidak akan pernah mengecewakanmu", "en"]]);
        let fb = parse_dict_chrome_ex_batch(&expected, &fallback_payload).expect("fallback batch");
        assert!(!fb.already_target);
        assert_eq!(align_google_segments(&expected, &fb.segments), aligned);

        let id_payload = json!([["Halo dunia", "id"]]);
        assert!(parse_dict_chrome_ex_batch(&["Halo dunia"], &id_payload).unwrap().already_target);
    }

    #[test]
    fn lrc_preserves_unstamped_syllables_and_word_spaces() {
        for (payload, expected) in [
            ("ber<00:01.00>sa<00:02.00>ma", "bersama"),
            ("hello <00:01.00>world", "hello world"),
        ] {
            let lines = parse_lrc(&format!("[00:00.00]{payload}"));
            assert_eq!(lines[0].text, expected);
            assert_eq!(lines[0].words.iter().map(|w| w.text.as_str()).collect::<String>(), expected);
        }
    }

    #[test]
    fn ttml_preserves_syllable_spacing_and_timing() {
        for separator in [" ", "<span> </span>", "<span begin=\"2.5s\" end=\"3s\"> </span>"] {
            let raw = format!(
                r#"<tt><body><p begin="0s" end="5s"><span begin="0s" end="1s">ber</span><span begin="1s" end="2s">sa</span><span begin="2s" end="2.5s">ma</span>{separator}<span begin="3s" end="4s">kamu</span></p></body></tt>"#
            );
            let lines = parse_ttml(&raw);
            let line = &lines[0];
            assert_eq!(line.text, "bersama kamu");
            assert_eq!(line.words.iter().map(|w| w.text.as_str()).collect::<String>(), line.text);
            assert_eq!(line.words[0].text, "ber");
            assert_eq!(line.words[0].time_ms, 0);
            assert_eq!(line.words[0].end_ms, Some(1000));
            assert_eq!(line.words.last().unwrap().time_ms, 3000);
        }
    }

    #[test]
    fn ttml_keeps_spaces_inside_spans_and_unspaced_scripts() {
        for (first, second, expected) in [
            ("hello ", "world", "hello world"),
            ("hello", " world", "hello world"),
            ("你", "好", "你好"),
        ] {
            let raw = format!(
                r#"<tt><body><p begin="0s" end="2s"><span begin="0s" end="1s">{first}</span><span begin="1s" end="2s">{second}</span></p></body></tt>"#
            );
            assert_eq!(parse_ttml(&raw)[0].text, expected);
        }
    }
}

fn parse_lrc_timestamp(h: Option<&str>, m: Option<&str>, s: Option<&str>, frac: Option<&str>) -> i64 {
    let hours: i64 = h.and_then(|v| v.parse().ok()).unwrap_or(0);
    let minutes: i64 = m.and_then(|v| v.parse().ok()).unwrap_or(0);
    let seconds: i64 = s.and_then(|v| v.parse().ok()).unwrap_or(0);
    let millis: i64 = match frac.map(|f| (f, f.len())) {
        Some((f, 1)) => f.parse::<i64>().unwrap_or(0) * 100,
        Some((f, 2)) => f.parse::<i64>().unwrap_or(0) * 10,
        Some((f, 3)) => f.parse::<i64>().unwrap_or(0),
        _ => 0,
    };
    hours * 3_600_000 + minutes * 60_000 + seconds * 1_000 + millis
}

pub fn parse_lrc(clean_raw: &str) -> Vec<LyricLine> {
    let lrc_ts_re =
        Regex::new(r"\[\s*(?:(\d{1,2}):)?(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\s*\]").unwrap();
    let inline_time_re = Regex::new(r"<[^>]*>|\([0-9:.]+\)|\[[0-9:.]+\]").unwrap();
    let word_tag_re = Regex::new(
        r"[<(]\s*(?:(\d{1,2}):)?(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\s*[>)]([^<(]*)",
    )
    .unwrap();
    let meta_header_re = Regex::new(r"(?i)\[[a-zA-Z]+:[^\]]*\]").unwrap();

    let mut lines: Vec<LyricLine> = Vec::new();

    for raw_line in clean_raw.lines() {
        let trimmed = raw_line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let ts_caps: Vec<regex::Captures> = lrc_ts_re.captures_iter(trimmed).collect();
        if ts_caps.is_empty() {
            continue;
        }

        let line_payload = lrc_ts_re.replace_all(trimmed, "").trim().to_string();
        let is_rtl = line_payload.starts_with("<R>");
        let clean_payload = if is_rtl {
            line_payload.trim_start_matches("<R>").trim()
        } else {
            line_payload.as_str()
        };
        let no_meta = meta_header_re.replace_all(clean_payload, "");
        let clean_text = inline_time_re.replace_all(&no_meta, "").trim().to_string();
        if clean_text.is_empty() {
            continue;
        }

        let word_matches: Vec<regex::Captures> = word_tag_re.captures_iter(clean_payload).collect();

        for cap in ts_caps {
            let total_ms = parse_lrc_timestamp(
                cap.get(1).map(|m| m.as_str()),
                cap.get(2).map(|m| m.as_str()),
                cap.get(3).map(|m| m.as_str()),
                cap.get(4).map(|m| m.as_str()),
            );

            let mut words: Vec<LyricWord> = Vec::new();
            if !word_matches.is_empty() {
                if let Some(first_m) = word_matches[0].get(0) {
                    if first_m.start() > 0 {
                        let leading = &clean_payload[..first_m.start()];
                        if !leading.is_empty() {
                            let first_word_time = parse_lrc_timestamp(
                                word_matches[0].get(1).map(|m| m.as_str()),
                                word_matches[0].get(2).map(|m| m.as_str()),
                                word_matches[0].get(3).map(|m| m.as_str()),
                                word_matches[0].get(4).map(|m| m.as_str()),
                            );
                            words.push(LyricWord {
                                time_ms: total_ms,
                                text: leading.to_string(),
                                end_ms: Some(first_word_time),
                            });
                        }
                    }
                }
            }

            for i in 0..word_matches.len() {
                let wm = &word_matches[i];
                let w_time = parse_lrc_timestamp(
                    wm.get(1).map(|m| m.as_str()),
                    wm.get(2).map(|m| m.as_str()),
                    wm.get(3).map(|m| m.as_str()),
                    wm.get(4).map(|m| m.as_str()),
                );
                let w_text = wm.get(5).map(|m| m.as_str()).unwrap_or("");
                let next_w_time = if i + 1 < word_matches.len() {
                    parse_lrc_timestamp(
                        word_matches[i + 1].get(1).map(|m| m.as_str()),
                        word_matches[i + 1].get(2).map(|m| m.as_str()),
                        word_matches[i + 1].get(3).map(|m| m.as_str()),
                        word_matches[i + 1].get(4).map(|m| m.as_str()),
                    )
                } else {
                    w_time + 800
                };
                if !w_text.is_empty() {
                    words.push(LyricWord {
                        time_ms: w_time,
                        text: w_text.to_string(),
                        end_ms: Some(next_w_time),
                    });
                }
            }

            lines.push(LyricLine {
                time_ms: total_ms,
                text: clean_text.clone(),
                words,
                sung_until_ms: None,
                background_text: None,
                background_words: Vec::new(),
                alignment: if is_rtl {
                    "END".to_string()
                } else {
                    "START".to_string()
                },
                is_gap: false,
                translated_text: None,
            });
        }
    }

    lines.sort_by_key(|l| l.time_ms);
    let lines = with_background_vocals(lines);
    with_instrumental_gaps(lines)
}

fn bracket_start(text: &str) -> Option<usize> {
    if !text.ends_with(')') {
        return None;
    }
    let mut depth = 0i32;
    for (idx, ch) in text.char_indices().rev() {
        match ch {
            ')' => depth += 1,
            '(' => {
                depth -= 1;
                if depth == 0 {
                    return if idx > 0 { Some(idx) } else { None };
                }
            }
            _ => {}
        }
    }
    None
}

fn with_background_vocals(lines: Vec<LyricLine>) -> Vec<LyricLine> {
    lines
        .into_iter()
        .map(|mut line| {
            if line.background_text.is_some() || line.is_gap {
                return line;
            }
            let Some(open) = bracket_start(&line.text) else {
                return line;
            };
            let lead = line.text[..open].trim_end().to_string();
            let backing = line.text[open..].trim().to_string();
            if lead.is_empty() || !backing.chars().any(|c| c.is_alphanumeric()) {
                return line;
            }
            line.text = lead;
            line.background_text = Some(backing);
            line
        })
        .collect()
}

fn line_end_ms(line: &LyricLine) -> Option<i64> {
    if !line.words.is_empty() {
        let last = line.words.last()?;
        Some(last.end_ms.unwrap_or(last.time_ms))
    } else {
        line.sung_until_ms
    }
}

fn with_instrumental_gaps(lines: Vec<LyricLine>) -> Vec<LyricLine> {
    if lines.is_empty() {
        return lines;
    }
    let mut out: Vec<LyricLine> = Vec::with_capacity(lines.len() + 4);
    if !lines[0].is_gap && lines[0].time_ms >= MIN_GAP_MS {
        out.push(LyricLine {
            time_ms: 0,
            text: String::new(),
            words: Vec::new(),
            sung_until_ms: Some(lines[0].time_ms),
            background_text: None,
            background_words: Vec::new(),
            alignment: "START".to_string(),
            is_gap: true,
            translated_text: None,
        });
    }
    for i in 0..lines.len() {
        let cur = lines[i].clone();
        let next_time = lines.get(i + 1).map(|n| n.time_ms);
        let cur_end = line_end_ms(&cur);
        let cur_align = cur.alignment.clone();
        let cur_start = cur.time_ms;
        out.push(cur);

        if let (Some(end), Some(nt)) = (cur_end, next_time) {
            if nt - end >= MIN_GAP_MS && end > cur_start {
                out.push(LyricLine {
                    time_ms: end,
                    text: String::new(),
                    words: Vec::new(),
                    sung_until_ms: Some(nt),
                    background_text: None,
                    background_words: Vec::new(),
                    alignment: cur_align,
                    is_gap: true,
                    translated_text: None,
                });
            }
        }
    }
    out
}

#[cfg(test)]
mod translation_alignment_tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn aligns_split_sentences_and_detects_merged_lines() {
        let expected = ["I love you. Really.", "Stay with me", "Never let go"];
        let segments = vec![
            ("Aku mencintaimu. ".into(), "I love you. ".into()),
            ("Sungguh.\n".into(), "Really.\n".into()),
            ("Tetap bersamaku dan jangan lepas".into(), "Stay with me\nNever let go".into()),
        ];
        let aligned = align_google_segments(&expected, &segments);
        assert_eq!(aligned[0].as_deref(), Some("Aku mencintaimu. Sungguh."));
        // Merged lines must remain None so the caller re-translates only those lines cleanly.
        assert_eq!(aligned[1], None);
        assert_eq!(aligned[2], None);
        assert_eq!(collect_missing_runs(&aligned, 0), vec![(1, 3)]);
    }

    #[test]
    fn normalizes_embedded_newlines_and_detects_indonesian() {
        assert_eq!(normalize_translation_line("  hello\r\nworld  "), "hello world");
        assert_eq!(normalize_translation_line("   \n "), "");
        let root = json!([[["Halo\n", "Halo\n"]], null, "id"]);
        let batch = parse_google_translate_batch(&root);
        assert!(batch.already_target);
    }
}
