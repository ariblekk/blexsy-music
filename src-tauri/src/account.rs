use crate::models::{
    AccountDevice, AccountPlayerSnapshot, AccountPlayerState, AccountSessionView, AccountSseEvent,
    AccountStats, AccountSyncPayload, AccountTopArtist, AccountTopTrack, AlbumSummary,
    ArtistSummary, Playlist, Track,
};
use futures_util::StreamExt;
use reqwest::{Client, Method, StatusCode};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

const BASE_URL: &str = "https://blexsy.blek.my.id";
const MAX_AVATAR_BYTES: usize = 2 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StoredAccountSession {
    pub token: String,
    pub device_id: String,
    pub device_name: String,
    pub expires_at: i64,
    pub user_id: String,
    pub username: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub avatar_url: Option<String>,
    #[serde(default)]
    pub avatar_seed: Option<String>,
    pub created_at: i64,
}

#[derive(Debug, Clone)]
pub struct AccountProfileData {
    pub id: String,
    pub username: String,
    pub name: String,
    pub avatar_url: Option<String>,
    pub avatar_seed: Option<String>,
    pub created_at: i64,
}

impl StoredAccountSession {
    pub fn to_view(&self) -> AccountSessionView {
        let display_name = if self.name.trim().is_empty() {
            self.username.clone()
        } else {
            self.name.clone()
        };
        AccountSessionView {
            user_id: self.user_id.clone(),
            username: self.username.clone(),
            name: display_name,
            avatar_url: self.avatar_url.clone(),
            avatar_seed: self.avatar_seed.clone(),
            created_at: self.created_at,
            device_id: self.device_id.clone(),
            device_name: self.device_name.clone(),
            expires_at: self.expires_at,
        }
    }

    pub fn apply_profile(&mut self, p: &AccountProfileData) -> bool {
        let mut changed = false;
        if !p.id.is_empty() && p.id != self.user_id {
            self.user_id = p.id.clone();
            changed = true;
        }
        if !p.username.is_empty() && p.username != self.username {
            self.username = p.username.clone();
            changed = true;
        }
        if !p.name.is_empty() && p.name != self.name {
            self.name = p.name.clone();
            changed = true;
        }
        if p.avatar_url != self.avatar_url {
            self.avatar_url = p.avatar_url.clone();
            changed = true;
        }
        if p.avatar_seed != self.avatar_seed {
            self.avatar_seed = p.avatar_seed.clone();
            changed = true;
        }
        if p.created_at > 0 && p.created_at != self.created_at {
            self.created_at = p.created_at;
            changed = true;
        }
        changed
    }
}

pub fn default_device_name() -> String {
    let host = std::env::var("COMPUTERNAME")
        .or_else(|_| std::env::var("HOSTNAME"))
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let name = match host {
        Some(h) => format!("Blexsy Desktop ({h})"),
        None => "Blexsy Desktop".to_string(),
    };
    truncate_utf8_bytes(&name, 80)
}

fn truncate_utf8_bytes(s: &str, max_bytes: usize) -> String {
    if s.len() <= max_bytes {
        return s.to_string();
    }
    let mut end = max_bytes;
    while end > 0 && !s.is_char_boundary(end) {
        end -= 1;
    }
    s[..end].to_string()
}

pub fn validate_auth_input(
    username: &str,
    password: &str,
    device_name: &str,
) -> Result<(String, String, String), String> {
    let u = username.trim();
    if u.len() < 3 || u.len() > 32 || !u.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_') {
        return Err("Username harus 3–32 karakter (huruf ASCII, angka, atau underscore _).".into());
    }
    if password.len() < 12 || password.len() > 128 {
        return Err("Password harus 12–128 karakter.".into());
    }
    let dev = device_name.trim();
    let dev = if dev.is_empty() {
        default_device_name()
    } else {
        truncate_utf8_bytes(dev, 80)
    };
    if dev.is_empty() {
        return Err("Nama perangkat tidak boleh kosong.".into());
    }
    Ok((u.to_string(), password.to_string(), dev))
}

pub fn validate_display_name(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Nama tampilan tidak boleh kosong.".into());
    }
    if trimmed.chars().any(|c| c.is_control()) {
        return Err("Nama tampilan tidak boleh mengandung karakter kontrol.".into());
    }
    if trimmed.len() > 100 {
        return Err("Nama tampilan maksimal 100 byte UTF-8.".into());
    }
    Ok(trimmed.to_string())
}

pub fn validate_avatar_seed(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Avatar seed tidak boleh kosong.".into());
    }
    if trimmed.chars().any(|c| c.is_control()) || trimmed.len() > 100 {
        return Err("Avatar seed harus 1–100 byte tanpa karakter kontrol.".into());
    }
    Ok(trimmed.to_string())
}

pub fn validate_https_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.len() > 2048 || trimmed.chars().any(|c| c.is_control()) || !trimmed.starts_with("https://") {
        return Err("URL gambar harus menggunakan HTTPS (maksimal 2048 byte).".into());
    }
    Ok(trimmed.to_string())
}

pub fn detect_avatar_mime(bytes: &[u8]) -> Option<&'static str> {
    if bytes.len() < 12 || bytes.len() > MAX_AVATAR_BYTES {
        return None;
    }
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some("image/png")
    } else if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        Some("image/jpeg")
    } else if &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        Some("image/webp")
    } else {
        None
    }
}

pub fn is_spotify_track_id(id: &str) -> bool {
    id.len() == 22 && id.bytes().all(|b| b.is_ascii_alphanumeric())
}

pub fn is_youtube_video_id(id: &str) -> bool {
    id.len() == 11
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

pub fn is_supported_track_id(id: &str) -> bool {
    is_spotify_track_id(id) || is_youtube_video_id(id)
}

pub fn sanitize_event_id(raw: &str) -> String {
    let cleaned: String = raw
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .take(64)
        .collect();
    if cleaned.is_empty() {
        let now_ms = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0);
        format!("play-{now_ms}")
    } else {
        cleaned
    }
}

pub fn track_to_snapshot(track: &Track) -> Option<Value> {
    let (id, source) = if is_spotify_track_id(&track.id) {
        (track.id.as_str(), "spotify")
    } else if is_youtube_video_id(&track.id) {
        (track.id.as_str(), "youtube")
    } else if let Some(yt) = track.youtube_id.as_deref().filter(|s| is_youtube_video_id(s)) {
        (yt, "youtube")
    } else {
        return None;
    };
    let name = track.title.trim();
    if name.is_empty() {
        return None;
    }
    let artists: Vec<String> = track
        .artist
        .split(',')
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .collect();
    let artists = if artists.is_empty() {
        vec!["Unknown Artist".to_string()]
    } else {
        artists
    };

    let mut obj = serde_json::Map::new();
    obj.insert("id".into(), json!(id));
    obj.insert("source".into(), json!(source));
    obj.insert("name".into(), json!(name));
    obj.insert("artists".into(), json!(artists));

    let album = track.album.trim();
    if !album.is_empty() {
        obj.insert("album".into(), json!(album));
    }
    if let Some(img) = track.image.as_deref().map(str::trim) {
        if img.starts_with("https://") && img.len() <= 2048 {
            obj.insert("image".into(), json!(img));
        }
    }
    if let Some(dur) = track.duration_ms {
        if dur > 0 {
            obj.insert("duration_ms".into(), json!(dur));
        }
    }
    Some(Value::Object(obj))
}

pub fn snapshot_to_track(v: &Value) -> Option<Track> {
    let id = v.get("id").and_then(value_to_string)?;
    let title = v
        .get("name")
        .or_else(|| v.get("title"))
        .and_then(|s| s.as_str())?
        .trim()
        .to_string();
    if id.is_empty() || title.is_empty() {
        return None;
    }
    let source = v.get("source").and_then(|s| s.as_str()).unwrap_or("spotify");
    let youtube_id = if source == "youtube" && is_youtube_video_id(&id) {
        Some(id.clone())
    } else {
        None
    };
    let artist = if let Some(arr) = v.get("artists").and_then(|a| a.as_array()) {
        let joined = arr
            .iter()
            .filter_map(|item| {
                item.as_str()
                    .or_else(|| item.get("name").and_then(|n| n.as_str()))
            })
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>()
            .join(", ");
        if joined.is_empty() {
            "Unknown Artist".to_string()
        } else {
            joined
        }
    } else {
        v.get("artist")
            .and_then(|s| s.as_str())
            .unwrap_or("Unknown Artist")
            .to_string()
    };

    Some(Track {
        id,
        title,
        artist,
        album: v
            .get("album")
            .and_then(|s| s.as_str())
            .unwrap_or("")
            .to_string(),
        duration_ms: v.get("duration_ms").and_then(|d| d.as_i64()),
        image: v
            .get("image")
            .and_then(|s| s.as_str())
            .filter(|s| !s.is_empty())
            .map(|s| s.to_string()),
        youtube_id,
        is_playable: true,
        ..Default::default()
    })
}

pub fn album_to_snapshot(album: &AlbumSummary) -> Option<Value> {
    if !is_spotify_track_id(&album.id) {
        return None;
    }
    let name = album.title.trim();
    if name.is_empty() {
        return None;
    }
    let artists: Vec<String> = album
        .artist
        .split(',')
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .collect();
    let artists = if artists.is_empty() {
        vec!["Unknown Artist".to_string()]
    } else {
        artists
    };
    let img = album
        .image
        .as_deref()
        .map(str::trim)
        .filter(|s| s.starts_with("https://") && s.len() <= 2048);
    Some(json!({
        "id": album.id,
        "name": name,
        "artists": artists,
        "image": img,
    }))
}

pub fn snapshot_to_album(v: &Value) -> Option<AlbumSummary> {
    let id = v.get("id").and_then(value_to_string)?;
    let title = v
        .get("name")
        .or_else(|| v.get("title"))
        .and_then(|s| s.as_str())?
        .trim()
        .to_string();
    if id.is_empty() || title.is_empty() {
        return None;
    }
    let artist = v
        .get("artists")
        .and_then(|a| a.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|x| x.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .collect::<Vec<_>>()
                .join(", ")
        })
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Unknown Artist".to_string());
    let image = v
        .get("image")
        .and_then(|s| s.as_str())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string());
    Some(AlbumSummary {
        id,
        title,
        artist,
        year: None,
        image,
        r#type: "Album".to_string(),
    })
}

pub fn artist_to_snapshot(artist: &ArtistSummary) -> Option<Value> {
    if !is_spotify_track_id(&artist.id) {
        return None;
    }
    let clean_name: String = artist
        .name
        .trim()
        .chars()
        .filter(|c| !c.is_control())
        .collect();
    if clean_name.is_empty() {
        return None;
    }
    let mut name = String::new();
    for ch in clean_name.chars() {
        if name.len() + ch.len_utf8() > 300 {
            break;
        }
        name.push(ch);
    }
    let img = artist
        .image
        .as_deref()
        .map(str::trim)
        .filter(|s| s.starts_with("https://") && s.len() <= 2048);
    Some(json!({
        "id": artist.id,
        "name": name,
        "image": img,
    }))
}

pub fn snapshot_to_artist(v: &Value) -> Option<ArtistSummary> {
    let id = v.get("id").and_then(value_to_string)?;
    let name = v
        .get("name")
        .and_then(|s| s.as_str())?
        .trim()
        .to_string();
    if id.is_empty() || name.is_empty() {
        return None;
    }
    let image = v
        .get("image")
        .and_then(|s| s.as_str())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string());
    Some(ArtistSummary {
        id,
        name,
        image,
        subscribers: None,
        channel_id: None,
    })
}

fn value_to_string(v: &Value) -> Option<String> {
    if let Some(s) = v.as_str() {
        Some(s.to_string())
    } else if let Some(n) = v.as_i64() {
        Some(n.to_string())
    } else {
        v.as_u64().map(|n| n.to_string())
    }
}

fn parse_profile_value(val: &Value, fallback_username: &str) -> AccountProfileData {
    let id = val.get("id").and_then(value_to_string).unwrap_or_default();
    let username = val
        .get("username")
        .and_then(|s| s.as_str())
        .filter(|s| !s.is_empty())
        .unwrap_or(fallback_username)
        .to_string();
    let name = val
        .get("name")
        .and_then(|s| s.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&username)
        .to_string();
    let avatar_url = val
        .get("avatar_url")
        .and_then(|s| s.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string());
    let avatar_seed = val
        .get("avatar_seed")
        .and_then(|s| s.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string());
    let created_at = val.get("created_at").and_then(|c| c.as_i64()).unwrap_or(0);
    AccountProfileData {
        id,
        username,
        name,
        avatar_url,
        avatar_seed,
        created_at,
    }
}

pub fn parse_player_snapshot(v: &Value) -> AccountPlayerSnapshot {
    let device_id = v
        .get("device_id")
        .and_then(value_to_string)
        .filter(|s| !s.is_empty());
    let revision = v.get("revision").and_then(|r| r.as_i64()).unwrap_or(0);
    let updated_at = v.get("updated_at").and_then(|u| u.as_i64()).unwrap_or(0);
    let server_time = v.get("server_time").and_then(|s| s.as_i64()).unwrap_or(0);

    let state = v.get("state").and_then(|st| {
        let track = st.get("track").and_then(snapshot_to_track)?;
        let youtube_id = st
            .get("youtube_id")
            .and_then(|y| y.as_str())
            .unwrap_or("")
            .to_string();
        let position_ms = st.get("position_ms").and_then(|p| p.as_i64()).unwrap_or(0);
        let playing = st.get("playing").and_then(|p| p.as_bool()).unwrap_or(false);
        let queue = st
            .get("queue")
            .and_then(|q| q.as_array())
            .map(|arr| arr.iter().filter_map(snapshot_to_track).collect())
            .unwrap_or_default();
        let volume = st
            .get("volume")
            .and_then(|x| x.as_f64())
            .map(|x| x.clamp(0.0, 1.0))
            .unwrap_or(1.0);
        let shuffle = st.get("shuffle").and_then(|x| x.as_bool()).unwrap_or(false);
        let repeat = match st.get("repeat").and_then(|x| x.as_str()) {
            Some("track") => "track".to_string(),
            Some("context") => "context".to_string(),
            _ => "off".to_string(),
        };
        Some(AccountPlayerState {
            selection: st["selection"].as_bool().unwrap_or(false),
            transport: st["transport"].as_bool().unwrap_or(false),
            remote_queue: st["remote_queue"].as_bool().unwrap_or(false),
            remote_radio: st["remote_radio"].as_bool().unwrap_or(false),
            radio_enabled: st["radio_enabled"].as_bool().unwrap_or(false),
            radio_seed: st.get("radio_seed").and_then(snapshot_to_track),
            track,
            youtube_id,
            position_ms,
            playing,
            queue,
            volume,
            shuffle,
            repeat,
        })
    });

    AccountPlayerSnapshot {
        device_id,
        revision,
        state,
        updated_at,
        server_time,
        conflict: false,
    }
}

pub fn parse_sse_frame(event_name: &str, data_str: &str) -> AccountSseEvent {
    let val = serde_json::from_str::<Value>(data_str).unwrap_or_else(|_| json!({}));
    let player = val
        .get("player")
        .filter(|p| p.is_object())
        .map(parse_player_snapshot);
    AccountSseEvent {
        event: event_name.to_string(),
        player,
    }
}

pub fn parse_stats(val: &Value) -> AccountStats {
    let total_plays = val.get("total_plays").and_then(|v| v.as_i64()).unwrap_or(0);
    let top_tracks = val
        .get("top_tracks")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|item| {
                    let track = item.get("track").and_then(snapshot_to_track)?;
                    let play_count = item.get("play_count").and_then(|c| c.as_i64()).unwrap_or(0);
                    let last_played = item.get("last_played").and_then(|c| c.as_i64()).unwrap_or(0);
                    Some(AccountTopTrack {
                        track,
                        play_count,
                        last_played,
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    let top_artists = val
        .get("top_artists")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|item| {
                    let name = item.get("name").and_then(|n| n.as_str())?.trim().to_string();
                    if name.is_empty() {
                        return None;
                    }
                    let play_count = item.get("play_count").and_then(|c| c.as_i64()).unwrap_or(0);
                    Some(AccountTopArtist { name, play_count })
                })
                .collect()
        })
        .unwrap_or_default();
    AccountStats {
        total_plays,
        top_tracks,
        top_artists,
    }
}

fn session_file_path(data_dir: &Path) -> PathBuf {
    data_dir.join("account_session.json")
}

pub fn load_stored_session(data_dir: &Path) -> Option<StoredAccountSession> {
    let path = session_file_path(data_dir);
    let text = fs::read_to_string(path).ok()?;
    let sess: StoredAccountSession = serde_json::from_str(&text).ok()?;
    if sess.token.trim().is_empty() {
        return None;
    }
    Some(sess)
}

pub fn save_stored_session(data_dir: &Path, sess: &StoredAccountSession) -> Result<(), String> {
    let path = session_file_path(data_dir);
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let json_str = serde_json::to_string_pretty(sess).map_err(|e| e.to_string())?;
    let tmp = path.with_extension("tmp");
    fs::write(&tmp, json_str).map_err(|e| e.to_string())?;
    fs::rename(&tmp, &path).map_err(|e| e.to_string())?;
    Ok(())
}

pub fn clear_stored_session(data_dir: &Path) {
    let _ = fs::remove_file(session_file_path(data_dir));
}

#[derive(Clone)]
pub struct AccountClient {
    http: Client,
    sse_http: Client,
}

impl AccountClient {
    pub fn new() -> Self {
        let http = Client::builder()
            .user_agent("Blexsy/1.0 (Desktop; Rust)")
            .timeout(std::time::Duration::from_secs(20))
            .build()
            .unwrap_or_else(|_| Client::new());
        let sse_http = Client::builder()
            .user_agent("Blexsy/1.0 (Desktop; Rust)")
            .connect_timeout(std::time::Duration::from_secs(15))
            .build()
            .unwrap_or_else(|_| Client::new());
        Self { http, sse_http }
    }

    async fn request_json(
        &self,
        method: Method,
        path: &str,
        token: Option<&str>,
        body: Option<Value>,
    ) -> Result<(StatusCode, Value), String> {
        let url = format!("{BASE_URL}{path}");
        let mut req = self.http.request(method, &url);
        if let Some(tok) = token {
            req = req.bearer_auth(tok);
        }
        if let Some(b) = body {
            req = req.json(&b);
        }
        let resp = req
            .send()
            .await
            .map_err(|e| format!("Gagal terhubung ke server akun: {e}"))?;
        let status = resp.status();
        let text = resp.text().await.unwrap_or_default();
        let val = serde_json::from_str::<Value>(&text).unwrap_or_else(|_| json!({}));
        Ok((status, val))
    }

    fn err_message(status: StatusCode, val: &Value) -> String {
        if let Some(msg) = val.get("error").and_then(|e| e.as_str()) {
            return format!("{msg} (HTTP {})", status.as_u16());
        }
        format!("Permintaan gagal (HTTP {})", status.as_u16())
    }

    pub async fn register(
        &self,
        username: &str,
        password: &str,
        device_name: &str,
        display_name: Option<&str>,
    ) -> Result<(), String> {
        let (u, p, d) = validate_auth_input(username, password, device_name)?;
        let mut body = serde_json::Map::new();
        body.insert("username".into(), json!(u));
        body.insert("password".into(), json!(p));
        body.insert("device_name".into(), json!(d));
        if let Some(raw_name) = display_name {
            if !raw_name.trim().is_empty() {
                let valid_name = validate_display_name(raw_name)?;
                body.insert("name".into(), json!(valid_name));
            }
        }
        let (status, val) = self
            .request_json(
                Method::POST,
                "/v1/auth/register",
                None,
                Some(Value::Object(body)),
            )
            .await?;
        if !status.is_success() {
            return Err(Self::err_message(status, &val));
        }
        Ok(())
    }

    pub async fn login(
        &self,
        username: &str,
        password: &str,
        device_name: &str,
    ) -> Result<StoredAccountSession, String> {
        let (u, p, d) = validate_auth_input(username, password, device_name)?;
        let (status, val) = self
            .request_json(
                Method::POST,
                "/v1/auth/login",
                None,
                Some(json!({ "username": u, "password": p, "device_name": d })),
            )
            .await?;
        if !status.is_success() {
            return Err(Self::err_message(status, &val));
        }

        let token = val
            .get("token")
            .and_then(|t| t.as_str())
            .filter(|t| !t.is_empty())
            .ok_or_else(|| "Server tidak mengembalikan token sesi.".to_string())?
            .to_string();
        let device_id = val
            .get("device_id")
            .and_then(value_to_string)
            .unwrap_or_default();
        let expires_at = val.get("expires_at").and_then(|e| e.as_i64()).unwrap_or(0);

        let (me_status, me_val) = self
            .request_json(Method::GET, "/v1/me", Some(&token), None)
            .await?;
        let profile = if me_status.is_success() {
            parse_profile_value(&me_val, &u)
        } else {
            AccountProfileData {
                id: String::new(),
                username: u.clone(),
                name: u,
                avatar_url: None,
                avatar_seed: None,
                created_at: 0,
            }
        };

        Ok(StoredAccountSession {
            token,
            device_id,
            device_name: d,
            expires_at,
            user_id: profile.id,
            username: profile.username,
            name: profile.name,
            avatar_url: profile.avatar_url,
            avatar_seed: profile.avatar_seed,
            created_at: profile.created_at,
        })
    }

    pub async fn fetch_me(
        &self,
        token: &str,
    ) -> Result<(StatusCode, Option<AccountProfileData>), String> {
        let (status, val) = self
            .request_json(Method::GET, "/v1/me", Some(token), None)
            .await?;
        if status.is_success() {
            Ok((status, Some(parse_profile_value(&val, ""))))
        } else {
            Ok((status, None))
        }
    }

    pub async fn update_profile(
        &self,
        token: &str,
        name: Option<&str>,
        avatar_url: Option<Option<&str>>,
        avatar_seed: Option<Option<&str>>,
    ) -> Result<AccountProfileData, String> {
        let mut body = serde_json::Map::new();
        if let Some(raw_name) = name {
            body.insert("name".into(), json!(validate_display_name(raw_name)?));
        }
        if let Some(url_opt) = avatar_url {
            match url_opt {
                Some(raw_url) => {
                    body.insert("avatar_url".into(), json!(validate_https_url(raw_url)?));
                }
                None => {
                    body.insert("avatar_url".into(), Value::Null);
                }
            }
        }
        if let Some(seed_opt) = avatar_seed {
            match seed_opt {
                Some(raw_seed) => {
                    body.insert("avatar_seed".into(), json!(validate_avatar_seed(raw_seed)?));
                }
                None => {
                    body.insert("avatar_seed".into(), Value::Null);
                }
            }
        }
        if body.is_empty() {
            return Err("Minimal satu field profil harus diisi.".into());
        }
        let (status, val) = self
            .request_json(Method::PATCH, "/v1/me", Some(token), Some(Value::Object(body)))
            .await?;
        if status == StatusCode::UNAUTHORIZED {
            return Err("UNAUTHORIZED".into());
        }
        if !status.is_success() {
            return Err(Self::err_message(status, &val));
        }
        Ok(parse_profile_value(&val, ""))
    }

    pub async fn upload_avatar(
        &self,
        token: &str,
        bytes: Vec<u8>,
    ) -> Result<AccountProfileData, String> {
        let mime = detect_avatar_mime(&bytes)
            .ok_or_else(|| "Format avatar harus PNG, JPEG, atau WebP (maksimal 2 MiB).".to_string())?;
        let url = format!("{BASE_URL}/v1/me/avatar");
        let resp = self
            .http
            .put(&url)
            .bearer_auth(token)
            .header(reqwest::header::CONTENT_TYPE, mime)
            .body(bytes)
            .send()
            .await
            .map_err(|e| format!("Gagal mengunggah avatar: {e}"))?;
        let status = resp.status();
        let text = resp.text().await.unwrap_or_default();
        let val = serde_json::from_str::<Value>(&text).unwrap_or_else(|_| json!({}));
        if status == StatusCode::UNAUTHORIZED {
            return Err("UNAUTHORIZED".into());
        }
        if !status.is_success() {
            return Err(Self::err_message(status, &val));
        }
        Ok(parse_profile_value(&val, ""))
    }

    pub async fn delete_avatar(&self, token: &str) -> Result<AccountProfileData, String> {
        let (status, val) = self
            .request_json(Method::DELETE, "/v1/me/avatar", Some(token), None)
            .await?;
        if status == StatusCode::UNAUTHORIZED {
            return Err("UNAUTHORIZED".into());
        }
        if !status.is_success() {
            return Err(Self::err_message(status, &val));
        }
        Ok(parse_profile_value(&val, ""))
    }

    pub async fn change_password(
        &self,
        token: &str,
        current_password: &str,
        new_password: &str,
        revoke_other_sessions: bool,
    ) -> Result<(), String> {
        if current_password.is_empty() {
            return Err("Password saat ini wajib diisi.".into());
        }
        if new_password.len() < 12 || new_password.len() > 128 {
            return Err("Password baru harus 12–128 karakter.".into());
        }
        let (status, val) = self
            .request_json(
                Method::PATCH,
                "/v1/me/password",
                Some(token),
                Some(json!({
                    "current_password": current_password,
                    "new_password": new_password,
                    "revoke_other_sessions": revoke_other_sessions,
                })),
            )
            .await?;
        if status == StatusCode::UNAUTHORIZED {
            return Err("UNAUTHORIZED".into());
        }
        if !status.is_success() {
            return Err(Self::err_message(status, &val));
        }
        Ok(())
    }

    pub async fn delete_account(&self, token: &str, password: &str) -> Result<(), String> {
        if password.is_empty() {
            return Err("Masukkan password saat ini untuk menghapus akun.".into());
        }
        let (status, val) = self
            .request_json(
                Method::DELETE,
                "/v1/me",
                Some(token),
                Some(json!({ "password": password })),
            )
            .await?;
        if status == StatusCode::UNAUTHORIZED {
            return Err("UNAUTHORIZED".into());
        }
        if !status.is_success() {
            return Err(Self::err_message(status, &val));
        }
        Ok(())
    }

    pub async fn logout(&self, token: &str) {
        let _ = self
            .request_json(Method::POST, "/v1/auth/logout", Some(token), None)
            .await;
    }

    pub async fn sync_library(&self, token: &str, username: &str) -> Result<AccountSyncPayload, String> {
        // 1. Fetch all owned playlist summaries (paginated up to 100 per page)
        let mut summaries: Vec<(String, String, Option<String>, Option<String>)> = Vec::new();
        let mut offset = 0usize;
        let limit = 100usize;
        loop {
            let path = format!("/v1/me/playlists?limit={limit}&offset={offset}");
            let (status, val) = self
                .request_json(Method::GET, &path, Some(token), None)
                .await?;
            if status == StatusCode::UNAUTHORIZED {
                return Err("UNAUTHORIZED".into());
            }
            if !status.is_success() {
                return Err(Self::err_message(status, &val));
            }
            let items = val
                .get("items")
                .and_then(|i| i.as_array())
                .cloned()
                .unwrap_or_default();
            let count = items.len();
            for item in items {
                if let (Some(id), Some(name)) = (
                    item.get("id").and_then(value_to_string),
                    item.get("name").and_then(|n| n.as_str()),
                ) {
                    let desc = item
                        .get("description")
                        .and_then(|d| d.as_str())
                        .filter(|s| !s.is_empty())
                        .map(|s| s.to_string());
                    let img = item
                        .get("image")
                        .and_then(|d| d.as_str())
                        .filter(|s| !s.is_empty())
                        .map(|s| s.to_string());
                    summaries.push((id, name.to_string(), desc, img));
                }
            }
            if count < limit || offset >= 1000 {
                break;
            }
            offset += count;
        }

        // 2. Fetch tracks for each playlist
        let mut playlists: Vec<Playlist> = Vec::with_capacity(summaries.len());
        for (pl_id, pl_name, pl_desc, pl_img) in summaries {
            let mut tracks: Vec<Track> = Vec::new();
            let mut pl_offset = 0usize;
            loop {
                let path = format!(
                    "/v1/me/playlists/{}?limit={limit}&offset={pl_offset}",
                    urlencoding::encode(&pl_id)
                );
                let (status, val) = self
                    .request_json(Method::GET, &path, Some(token), None)
                    .await?;
                if !status.is_success() {
                    break;
                }
                let items = val
                    .get("items")
                    .and_then(|i| i.as_array())
                    .cloned()
                    .unwrap_or_default();
                let count = items.len();
                for item in items {
                    if let Some(t) = item.get("track").and_then(snapshot_to_track) {
                        tracks.push(t);
                    }
                }
                if count < limit || pl_offset >= 1000 {
                    break;
                }
                pl_offset += count;
            }
            let cover_image = pl_img.or_else(|| tracks.first().and_then(|t| t.image.clone()));
            playlists.push(Playlist {
                id: pl_id,
                name: pl_name,
                tracks,
                cover_image,
                description: pl_desc,
                author: Some(username.to_string()),
            });
        }

        // 3. Fetch saved favorite tracks (/v1/me/tracks)
        let mut favorites: Vec<Track> = Vec::new();
        let mut favorites_ok = true;
        let mut fav_offset = 0usize;
        loop {
            let path = format!("/v1/me/tracks?limit={limit}&offset={fav_offset}");
            let (status, val) = self
                .request_json(Method::GET, &path, Some(token), None)
                .await?;
            if !status.is_success() {
                favorites_ok = false;
                break;
            }
            let items = val
                .get("items")
                .and_then(|i| i.as_array())
                .cloned()
                .unwrap_or_default();
            let count = items.len();
            for item in items {
                if let Some(t) = item.get("track").and_then(snapshot_to_track) {
                    favorites.push(t);
                }
            }
            if count < limit || fav_offset >= 1000 {
                break;
            }
            fav_offset += count;
        }

        // 4. Fetch saved albums (/v1/me/albums)
        let mut saved_albums: Vec<AlbumSummary> = Vec::new();
        let mut albums_ok = true;
        let mut alb_offset = 0usize;
        loop {
            let path = format!("/v1/me/albums?limit={limit}&offset={alb_offset}");
            let (status, val) = self
                .request_json(Method::GET, &path, Some(token), None)
                .await?;
            if !status.is_success() {
                albums_ok = false;
                break;
            }
            let items = val
                .get("items")
                .and_then(|i| i.as_array())
                .cloned()
                .unwrap_or_default();
            let count = items.len();
            for item in items {
                if let Some(a) = item.get("album").and_then(snapshot_to_album) {
                    saved_albums.push(a);
                }
            }
            if count < limit || alb_offset >= 1000 {
                break;
            }
            alb_offset += count;
        }

        // 5. Fetch followed/favorite artists (/v1/me/artists)
        let mut followed_artists: Vec<ArtistSummary> = Vec::new();
        let mut artists_ok = true;
        let mut art_offset = 0usize;
        loop {
            let path = format!("/v1/me/artists?limit={limit}&offset={art_offset}");
            let (status, val) = self
                .request_json(Method::GET, &path, Some(token), None)
                .await?;
            if !status.is_success() {
                artists_ok = false;
                break;
            }
            let items = val
                .get("items")
                .and_then(|i| i.as_array())
                .cloned()
                .unwrap_or_default();
            let count = items.len();
            for item in items {
                if let Some(a) = item.get("artist").and_then(snapshot_to_artist) {
                    followed_artists.push(a);
                }
            }
            if count < limit || art_offset >= 1000 {
                break;
            }
            art_offset += count;
        }

        // 6. Fetch recent listening history
        let (hist_status, hist_val) = self
            .request_json(Method::GET, "/v1/me/history?limit=40&offset=0", Some(token), None)
            .await?;
        let mut history: Vec<Track> = Vec::new();
        if hist_status.is_success() {
            if let Some(items) = hist_val.get("items").and_then(|i| i.as_array()) {
                for item in items {
                    if let Some(t) = item.get("track").and_then(snapshot_to_track) {
                        history.push(t);
                    }
                }
            }
        }

        // 7. Fetch global listening stats (/v1/me/stats)
        let stats = self.get_stats(token).await.ok();

        Ok(AccountSyncPayload {
            playlists,
            history,
            favorites: favorites_ok.then_some(favorites),
            saved_albums: albums_ok.then_some(saved_albums),
            followed_artists: artists_ok.then_some(followed_artists),
            stats,
        })
    }

    pub async fn get_stats(&self, token: &str) -> Result<AccountStats, String> {
        let (status, val) = self
            .request_json(Method::GET, "/v1/me/stats?limit=50&offset=0", Some(token), None)
            .await?;
        if status == StatusCode::UNAUTHORIZED {
            return Err("UNAUTHORIZED".into());
        }
        if !status.is_success() {
            return Err(Self::err_message(status, &val));
        }
        Ok(parse_stats(&val))
    }

    pub async fn save_favorite_track(&self, token: &str, track: &Track) -> Result<(), String> {
        let Some(snap) = track_to_snapshot(track) else {
            return Ok(());
        };
        let (status, val) = self
            .request_json(
                Method::PUT,
                "/v1/me/tracks",
                Some(token),
                Some(json!({ "track": snap })),
            )
            .await?;
        if status == StatusCode::UNAUTHORIZED {
            return Err("UNAUTHORIZED".into());
        }
        if !status.is_success() {
            return Err(Self::err_message(status, &val));
        }
        Ok(())
    }

    pub async fn remove_favorite_track(&self, token: &str, track_id: &str) -> Result<(), String> {
        if !is_supported_track_id(track_id) {
            return Ok(());
        }
        let (status, val) = self
            .request_json(
                Method::DELETE,
                "/v1/me/tracks",
                Some(token),
                Some(json!({ "id": track_id })),
            )
            .await?;
        if status == StatusCode::UNAUTHORIZED {
            return Err("UNAUTHORIZED".into());
        }
        if !status.is_success() && status != StatusCode::NOT_FOUND {
            return Err(Self::err_message(status, &val));
        }
        Ok(())
    }

    pub async fn save_album(&self, token: &str, album: &AlbumSummary) -> Result<(), String> {
        let Some(snap) = album_to_snapshot(album) else {
            return Ok(());
        };
        let (status, val) = self
            .request_json(
                Method::PUT,
                "/v1/me/albums",
                Some(token),
                Some(json!({ "album": snap })),
            )
            .await?;
        if status == StatusCode::UNAUTHORIZED {
            return Err("UNAUTHORIZED".into());
        }
        if !status.is_success() {
            return Err(Self::err_message(status, &val));
        }
        Ok(())
    }

    pub async fn remove_album(&self, token: &str, album_id: &str) -> Result<(), String> {
        if !is_spotify_track_id(album_id) {
            return Ok(());
        }
        let (status, val) = self
            .request_json(
                Method::DELETE,
                "/v1/me/albums",
                Some(token),
                Some(json!({ "id": album_id })),
            )
            .await?;
        if status == StatusCode::UNAUTHORIZED {
            return Err("UNAUTHORIZED".into());
        }
        if !status.is_success() && status != StatusCode::NOT_FOUND {
            return Err(Self::err_message(status, &val));
        }
        Ok(())
    }

    pub async fn save_artist(&self, token: &str, artist: &ArtistSummary) -> Result<(), String> {
        let Some(snap) = artist_to_snapshot(artist) else {
            return Ok(());
        };
        let (status, val) = self
            .request_json(
                Method::PUT,
                "/v1/me/artists",
                Some(token),
                Some(json!({ "artist": snap })),
            )
            .await?;
        if status == StatusCode::UNAUTHORIZED {
            return Err("UNAUTHORIZED".into());
        }
        if !status.is_success() {
            return Err(Self::err_message(status, &val));
        }
        Ok(())
    }

    pub async fn remove_artist(&self, token: &str, artist_id: &str) -> Result<(), String> {
        if !is_spotify_track_id(artist_id) {
            return Ok(());
        }
        let (status, val) = self
            .request_json(
                Method::DELETE,
                "/v1/me/artists",
                Some(token),
                Some(json!({ "id": artist_id })),
            )
            .await?;
        if status == StatusCode::UNAUTHORIZED {
            return Err("UNAUTHORIZED".into());
        }
        if !status.is_success() && status != StatusCode::NOT_FOUND {
            return Err(Self::err_message(status, &val));
        }
        Ok(())
    }

    pub async fn create_playlist(
        &self,
        token: &str,
        name: &str,
        description: Option<&str>,
        image: Option<&str>,
        username: &str,
    ) -> Result<Playlist, String> {
        let trimmed = truncate_utf8_bytes(name.trim(), 200);
        if trimmed.is_empty() {
            return Err("Nama playlist tidak boleh kosong.".into());
        }
        let mut body = serde_json::Map::new();
        body.insert("name".into(), json!(trimmed));
        if let Some(d) = description.map(str::trim).filter(|s| !s.is_empty()) {
            body.insert("description".into(), json!(truncate_utf8_bytes(d, 2000)));
        }
        if let Some(img) = image.map(str::trim).filter(|s| !s.is_empty()) {
            body.insert("image".into(), json!(validate_https_url(img)?));
        }
        let (status, val) = self
            .request_json(
                Method::POST,
                "/v1/me/playlists",
                Some(token),
                Some(Value::Object(body)),
            )
            .await?;
        if status == StatusCode::UNAUTHORIZED {
            return Err("UNAUTHORIZED".into());
        }
        if !status.is_success() {
            return Err(Self::err_message(status, &val));
        }
        let id = val
            .get("id")
            .and_then(value_to_string)
            .ok_or_else(|| "Server tidak mengembalikan ID playlist.".to_string())?;
        let resolved_name = val
            .get("name")
            .and_then(|n| n.as_str())
            .unwrap_or(&trimmed)
            .to_string();
        let resolved_desc = val
            .get("description")
            .and_then(|d| d.as_str())
            .filter(|s| !s.is_empty())
            .map(|s| s.to_string());
        let resolved_img = val
            .get("image")
            .and_then(|d| d.as_str())
            .filter(|s| !s.is_empty())
            .map(|s| s.to_string());
        Ok(Playlist {
            id,
            name: resolved_name,
            tracks: Vec::new(),
            cover_image: resolved_img,
            description: resolved_desc,
            author: Some(username.to_string()),
        })
    }

    pub async fn update_playlist(
        &self,
        token: &str,
        playlist_id: &str,
        name: Option<&str>,
        description: Option<&str>,
        image: Option<Option<&str>>,
    ) -> Result<(), String> {
        let mut body = serde_json::Map::new();
        if let Some(raw_name) = name {
            let trimmed = truncate_utf8_bytes(raw_name.trim(), 200);
            if trimmed.is_empty() {
                return Err("Nama playlist tidak boleh kosong.".into());
            }
            body.insert("name".into(), json!(trimmed));
        }
        if let Some(raw_desc) = description {
            let clean = raw_desc.chars().filter(|c| !c.is_control()).collect::<String>();
            body.insert("description".into(), json!(truncate_utf8_bytes(&clean, 2000)));
        }
        if let Some(img_opt) = image {
            match img_opt {
                Some(url) if !url.trim().is_empty() => {
                    body.insert("image".into(), json!(validate_https_url(url)?));
                }
                _ => {
                    body.insert("image".into(), Value::Null);
                }
            }
        }
        if body.is_empty() {
            return Err("Minimal satu metadata playlist harus diubah.".into());
        }
        let path = format!("/v1/me/playlists/{}", urlencoding::encode(playlist_id));
        let (status, val) = self
            .request_json(Method::PATCH, &path, Some(token), Some(Value::Object(body)))
            .await?;
        if status == StatusCode::UNAUTHORIZED {
            return Err("UNAUTHORIZED".into());
        }
        if !status.is_success() {
            return Err(Self::err_message(status, &val));
        }
        Ok(())
    }

    pub async fn reorder_playlist_tracks(
        &self,
        token: &str,
        playlist_id: &str,
        range_start: usize,
        range_length: usize,
        insert_before: usize,
    ) -> Result<(), String> {
        let path = format!(
            "/v1/me/playlists/{}/tracks/reorder",
            urlencoding::encode(playlist_id)
        );
        let (status, val) = self
            .request_json(
                Method::PUT,
                &path,
                Some(token),
                Some(json!({
                    "range_start": range_start,
                    "range_length": range_length.max(1),
                    "insert_before": insert_before,
                })),
            )
            .await?;
        if status == StatusCode::UNAUTHORIZED {
            return Err("UNAUTHORIZED".into());
        }
        if !status.is_success() {
            return Err(Self::err_message(status, &val));
        }
        Ok(())
    }

    pub async fn delete_playlist(&self, token: &str, playlist_id: &str) -> Result<(), String> {
        let path = format!("/v1/me/playlists/{}", urlencoding::encode(playlist_id));
        let (status, val) = self
            .request_json(Method::DELETE, &path, Some(token), None)
            .await?;
        if status == StatusCode::UNAUTHORIZED {
            return Err("UNAUTHORIZED".into());
        }
        if !status.is_success() && status != StatusCode::NOT_FOUND {
            return Err(Self::err_message(status, &val));
        }
        Ok(())
    }

    pub async fn add_track_to_playlist(
        &self,
        token: &str,
        playlist_id: &str,
        track: &Track,
    ) -> Result<(), String> {
        let Some(snap) = track_to_snapshot(track) else {
            return Ok(());
        };
        let path = format!("/v1/me/playlists/{}/tracks", urlencoding::encode(playlist_id));
        let (status, val) = self
            .request_json(Method::POST, &path, Some(token), Some(json!({ "track": snap })))
            .await?;
        if status == StatusCode::UNAUTHORIZED {
            return Err("UNAUTHORIZED".into());
        }
        if !status.is_success() {
            return Err(Self::err_message(status, &val));
        }
        Ok(())
    }

    pub async fn remove_track_from_playlist(
        &self,
        token: &str,
        playlist_id: &str,
        track_id: &str,
    ) -> Result<(), String> {
        if !is_supported_track_id(track_id) {
            return Ok(());
        }
        let path = format!(
            "/v1/me/playlists/{}/tracks/{}",
            urlencoding::encode(playlist_id),
            urlencoding::encode(track_id)
        );
        let (status, val) = self
            .request_json(Method::DELETE, &path, Some(token), None)
            .await?;
        if status == StatusCode::UNAUTHORIZED {
            return Err("UNAUTHORIZED".into());
        }
        if !status.is_success() && status != StatusCode::NOT_FOUND {
            return Err(Self::err_message(status, &val));
        }
        Ok(())
    }

    pub async fn record_history(
        &self,
        token: &str,
        event_id: &str,
        track: &Track,
        played_at_secs: i64,
    ) -> Result<(), String> {
        let Some(snap) = track_to_snapshot(track) else {
            return Ok(());
        };
        let safe_event_id = sanitize_event_id(event_id);
        let (status, val) = self
            .request_json(
                Method::POST,
                "/v1/me/history",
                Some(token),
                Some(json!({
                    "event_id": safe_event_id,
                    "track": snap,
                    "played_at": played_at_secs,
                })),
            )
            .await?;
        if status == StatusCode::UNAUTHORIZED {
            return Err("UNAUTHORIZED".into());
        }
        if !status.is_success() {
            return Err(Self::err_message(status, &val));
        }
        Ok(())
    }

    pub async fn clear_history(&self, token: &str) -> Result<(), String> {
        let (status, val) = self
            .request_json(Method::DELETE, "/v1/me/history", Some(token), None)
            .await?;
        if status == StatusCode::UNAUTHORIZED {
            return Err("UNAUTHORIZED".into());
        }
        if !status.is_success() {
            return Err(Self::err_message(status, &val));
        }
        Ok(())
    }

    pub async fn get_devices(&self, token: &str) -> Result<Vec<AccountDevice>, String> {
        let (status, val) = self
            .request_json(Method::GET, "/v1/me/devices?limit=50&offset=0", Some(token), None)
            .await?;
        if status == StatusCode::UNAUTHORIZED {
            return Err("UNAUTHORIZED".into());
        }
        if !status.is_success() {
            return Err(Self::err_message(status, &val));
        }
        let items = val
            .get("items")
            .and_then(|i| i.as_array())
            .cloned()
            .unwrap_or_default();
        let mut devices = Vec::with_capacity(items.len());
        for item in items {
            if let Some(id) = item.get("id").and_then(value_to_string) {
                devices.push(AccountDevice {
                    id,
                    name: item
                        .get("name")
                        .and_then(|n| n.as_str())
                        .unwrap_or("Perangkat")
                        .to_string(),
                    last_seen: item.get("last_seen").and_then(|l| l.as_i64()).unwrap_or(0),
                    online: item.get("online").and_then(|o| o.as_bool()).unwrap_or(false),
                });
            }
        }
        Ok(devices)
    }

    pub async fn rename_device(
        &self,
        token: &str,
        device_id: &str,
        name: &str,
    ) -> Result<String, String> {
        let clean = truncate_utf8_bytes(name.trim(), 80);
        if clean.is_empty() {
            return Err("Nama perangkat tidak boleh kosong.".into());
        }
        let path = format!("/v1/me/devices/{}", urlencoding::encode(device_id));
        let (status, val) = self
            .request_json(Method::PATCH, &path, Some(token), Some(json!({ "name": clean })))
            .await?;
        if status == StatusCode::UNAUTHORIZED {
            return Err("UNAUTHORIZED".into());
        }
        if !status.is_success() {
            return Err(Self::err_message(status, &val));
        }
        Ok(clean)
    }

    pub async fn revoke_device(&self, token: &str, device_id: &str) -> Result<(), String> {
        let path = format!("/v1/me/devices/{}", urlencoding::encode(device_id));
        let (status, val) = self
            .request_json(Method::DELETE, &path, Some(token), None)
            .await?;
        if status == StatusCode::UNAUTHORIZED {
            return Err("UNAUTHORIZED".into());
        }
        if !status.is_success() && status != StatusCode::NOT_FOUND {
            return Err(Self::err_message(status, &val));
        }
        Ok(())
    }

    pub async fn get_player(&self, token: &str) -> Result<AccountPlayerSnapshot, String> {
        let (status, val) = self
            .request_json(Method::GET, "/v1/me/player", Some(token), None)
            .await?;
        if status == StatusCode::UNAUTHORIZED {
            return Err("UNAUTHORIZED".into());
        }
        if !status.is_success() {
            return Err(Self::err_message(status, &val));
        }
        Ok(parse_player_snapshot(&val))
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn push_player(
        &self,
        token: &str,
        revision: i64,
        track: &Track,
        youtube_id: &str,
        position_ms: i64,
        playing: bool,
        queue: &[Track],
        volume: f64,
        shuffle: bool,
        repeat: &str,
        radio_seed: Option<&Track>,
    ) -> Result<AccountPlayerSnapshot, String> {
        let Some(track_snap) = track_to_snapshot(track) else {
            return Err("Lagu tidak memiliki ID Spotify atau YouTube yang valid.".into());
        };
        if !is_youtube_video_id(youtube_id) {
            return Err("ID YouTube tidak valid untuk sinkronisasi pemutar.".into());
        }
        let queue_snaps: Vec<Value> = queue
            .iter()
            .filter_map(track_to_snapshot)
            .take(100)
            .collect();
        let clamped_pos = position_ms.clamp(0, 86_400_000);
        let clamped_vol = volume.clamp(0.0, 1.0);
        let clean_repeat = match repeat {
            "track" => "track",
            "context" => "context",
            _ => "off",
        };
        let (status, val) = self
            .request_json(
                Method::PUT,
                "/v1/me/player",
                Some(token),
                Some(json!({
                    "revision": revision,
                    "state": {
                        "track": track_snap,
                        "youtube_id": youtube_id,
                        "position_ms": clamped_pos,
                        "playing": playing,
                        "queue": queue_snaps,
                        "volume": clamped_vol,
                        "shuffle": shuffle,
                        "repeat": clean_repeat,
                        "radio_enabled": radio_seed.is_some(),
                        "radio_seed": radio_seed.and_then(track_to_snapshot),
                    }
                })),
            )
            .await?;
        if status == StatusCode::UNAUTHORIZED {
            return Err("UNAUTHORIZED".into());
        }
        if status == StatusCode::CONFLICT {
            let mut snap = self.get_player(token).await?;
            snap.conflict = true;
            return Ok(snap);
        }
        if !status.is_success() {
            return Err(Self::err_message(status, &val));
        }
        Ok(parse_player_snapshot(&val))
    }

    pub async fn remote_edit(
        &self,
        token: &str,
        revision: i64,
        device: &str,
        queue: Option<&[Track]>,
        radio_seed: Option<&Track>,
    ) -> Result<AccountPlayerSnapshot, String> {
        let mut body = json!({ "revision": revision, "device_id": device });
        if let Some(queue) = queue { body["queue"] = json!(queue.iter().filter_map(track_to_snapshot).collect::<Vec<_>>()); }
        if let Some(seed) = radio_seed { body["radio_seed"] = track_to_snapshot(seed).ok_or("Lagu radio tidak valid")?; }
        let (status, val) = self.request_json(Method::PUT, "/v1/me/player/remote", Some(token), Some(body)).await?;
        if !status.is_success() { return Err(Self::err_message(status, &val)); }
        Ok(parse_player_snapshot(&val))
    }

    pub async fn set_playing(&self, token: &str, revision: i64, device: &str, playing: bool) -> Result<AccountPlayerSnapshot, String> {
        let (status, val) = self.request_json(Method::PUT, "/v1/me/player/playing", Some(token), Some(json!({"revision":revision,"device_id":device,"playing":playing}))).await?;
        if !status.is_success() { return Err(Self::err_message(status, &val)); }
        Ok(parse_player_snapshot(&val))
    }

    pub async fn select_track(&self, token: &str, revision: i64, device: &str, track: &Track, queue: &[Track]) -> Result<AccountPlayerSnapshot, String> {
        let song = track_to_snapshot(track).ok_or("Lagu tidak valid")?;
        let queue: Vec<_> = queue.iter().filter_map(track_to_snapshot).take(100).collect();
        let (status, val) = self.request_json(Method::PUT, "/v1/me/player/selection", Some(token), Some(json!({"revision":revision,"device_id":device,"track":song,"queue":queue}))).await?;
        if !status.is_success() { return Err(Self::err_message(status, &val)); }
        Ok(parse_player_snapshot(&val))
    }

    pub async fn transfer_device(
        &self,
        token: &str,
        revision: i64,
        device_id: &str,
    ) -> Result<AccountPlayerSnapshot, String> {
        let (status, val) = self
            .request_json(
                Method::PUT,
                "/v1/me/player/device",
                Some(token),
                Some(json!({
                    "revision": revision,
                    "device_id": device_id,
                })),
            )
            .await?;
        if status == StatusCode::UNAUTHORIZED {
            return Err("UNAUTHORIZED".into());
        }
        if status == StatusCode::CONFLICT {
            let mut snap = self.get_player(token).await?;
            snap.conflict = true;
            return Ok(snap);
        }
        if !status.is_success() {
            return Err(Self::err_message(status, &val));
        }
        Ok(parse_player_snapshot(&val))
    }

    /// Streams `GET /v1/me/events` SSE frames until disconnect or revocation.
    /// Returns `Ok(true)` if the session was revoked (`401` or `revoked` event), `Ok(false)` on transient close.
    pub async fn stream_events_once<F>(&self, token: &str, mut on_event: F) -> Result<bool, String>
    where
        F: FnMut(AccountSseEvent),
    {
        let url = format!("{BASE_URL}/v1/me/events");
        let resp = self
            .sse_http
            .get(&url)
            .bearer_auth(token)
            .header(reqwest::header::ACCEPT, "text/event-stream")
            .send()
            .await
            .map_err(|e| e.to_string())?;
        if resp.status() == StatusCode::UNAUTHORIZED {
            on_event(AccountSseEvent {
                event: "revoked".into(),
                player: None,
            });
            return Ok(true);
        }
        if !resp.status().is_success() {
            return Err(format!("SSE HTTP {}", resp.status().as_u16()));
        }

        let mut stream = resp.bytes_stream();
        let mut buf = String::new();
        let mut cur_event = String::new();
        let mut cur_data = String::new();

        while let Some(chunk_res) = stream.next().await {
            let chunk = chunk_res.map_err(|e| e.to_string())?;
            buf.push_str(&String::from_utf8_lossy(&chunk));
            while let Some(nl) = buf.find('\n') {
                let line = buf[..nl].trim_end_matches('\r').to_string();
                buf.drain(..=nl);
                if line.is_empty() {
                    if !cur_event.is_empty() || !cur_data.is_empty() {
                        let ev_name = if cur_event.is_empty() {
                            "message"
                        } else {
                            cur_event.as_str()
                        };
                        let parsed = parse_sse_frame(ev_name, cur_data.trim());
                        let is_revoked = parsed.event == "revoked";
                        let is_retry = parsed.event == "retry";
                        on_event(parsed);
                        cur_event.clear();
                        cur_data.clear();
                        if is_revoked {
                            return Ok(true);
                        }
                        if is_retry {
                            return Ok(false);
                        }
                    }
                } else if line.starts_with(':') {
                    // SSE keepalive comment
                } else if let Some(ev) = line.strip_prefix("event:") {
                    cur_event = ev.trim().to_string();
                } else if let Some(d) = line.strip_prefix("data:") {
                    if !cur_data.is_empty() {
                        cur_data.push('\n');
                    }
                    cur_data.push_str(d.trim_start());
                }
            }
        }
        Ok(false)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_credentials_and_track_snapshots() {
        assert!(validate_auth_input("ab", "123456789012", "PC").is_err());
        assert!(validate_auth_input("alice_01", "short", "PC").is_err());
        assert!(validate_auth_input("alice-bad", "123456789012", "PC").is_err());
        let (u, _, d) = validate_auth_input(" alice_01 ", "123456789012", "My PC").unwrap();
        assert_eq!(u, "alice_01");
        assert_eq!(d, "My PC");

        assert_eq!(validate_display_name("  Ari Haryanto ✨ ").unwrap(), "Ari Haryanto ✨");
        assert!(validate_display_name("   ").is_err());
        assert!(validate_display_name("Ari\nInject").is_err());
        assert!(validate_display_name(&"a".repeat(101)).is_err());
        assert_eq!(validate_avatar_seed("  seed-42 ").unwrap(), "seed-42");
        assert!(validate_https_url("https://cdn.example/a.png").is_ok());
        assert!(validate_https_url("http://cdn.example/a.png").is_err());
        assert_eq!(detect_avatar_mime(b"\x89PNG\r\n\x1a\n1234"), Some("image/png"));
        assert_eq!(detect_avatar_mime(b"not-an-image-bytes"), None);

        let valid = Track {
            id: "23NgAzXBCwZdtwBn5hQzD5".into(),
            title: "Mood - Lofi".into(),
            artist: "Yagih Mael, Guest".into(),
            album: "Night".into(),
            duration_ms: Some(123_000),
            image: Some("https://i.scdn.co/image/abc".into()),
            ..Default::default()
        };
        let snap = track_to_snapshot(&valid).expect("valid spotify track snapshot");
        assert_eq!(snap["source"], json!("spotify"));
        assert_eq!(snap["artists"], json!(["Yagih Mael", "Guest"]));
        assert_eq!(snap["image"], json!("https://i.scdn.co/image/abc"));

        let roundtrip = snapshot_to_track(&snap).expect("roundtrip track");
        assert_eq!(roundtrip.id, valid.id);
        assert_eq!(roundtrip.title, valid.title);
        assert_eq!(roundtrip.artist, "Yagih Mael, Guest");

        let yt_track = Track {
            id: "dQw4w9WgXcQ".into(),
            title: "Never Gonna Give You Up".into(),
            artist: "Rick Astley".into(),
            ..Default::default()
        };
        let yt_snap = track_to_snapshot(&yt_track).expect("valid youtube track snapshot");
        assert_eq!(yt_snap["source"], json!("youtube"));
        let yt_rt = snapshot_to_track(&yt_snap).expect("yt roundtrip");
        assert_eq!(yt_rt.youtube_id.as_deref(), Some("dQw4w9WgXcQ"));

        let invalid_http = Track {
            id: "23NgAzXBCwZdtwBn5hQzD5".into(),
            title: "Mood".into(),
            artist: "Artist".into(),
            image: Some("http://insecure.example/a.jpg".into()),
            ..Default::default()
        };
        let snap_http = track_to_snapshot(&invalid_http).unwrap();
        assert!(snap_http.get("image").is_none());

        let non_valid = Track {
            id: "yt_bad".into(),
            title: "Local".into(),
            ..Default::default()
        };
        assert!(track_to_snapshot(&non_valid).is_none());
    }

    #[test]
    fn parses_player_snapshot_sse_and_albums() {
        let active = json!({
            "device_id": "dev-1",
            "revision": 4,
            "state": {
                "track": {
                    "id": "23NgAzXBCwZdtwBn5hQzD5",
                    "name": "Song",
                    "artists": ["Artist"],
                    "album": "Album",
                    "image": "https://i.scdn.co/image/x",
                    "duration_ms": 200000
                },
                "youtube_id": "dQw4w9WgXcQ",
                "position_ms": 12000,
                "playing": true,
                "queue": [],
                "volume": 0.65,
                "shuffle": true,
                "repeat": "track"
            },
            "updated_at": 1795900010,
            "server_time": 1795900012
        });
        let parsed = parse_player_snapshot(&active);
        assert_eq!(parsed.device_id.as_deref(), Some("dev-1"));
        assert_eq!(parsed.revision, 4);
        let st = parsed.state.expect("player state");
        assert_eq!(st.volume, 0.65);
        assert!(st.shuffle);
        assert_eq!(st.repeat, "track");

        let sse = parse_sse_frame(
            "change",
            &json!({
                "user_id": "u1",
                "player": active,
            })
            .to_string(),
        );
        assert_eq!(sse.event, "change");
        assert_eq!(sse.player.as_ref().map(|p| p.revision), Some(4));

        let alb = AlbumSummary {
            id: "23NgAzXBCwZdtwBn5hQzD5".into(),
            title: "Album X".into(),
            artist: "Artist A, Artist B".into(),
            year: Some("2025".into()),
            image: Some("https://i.scdn.co/image/alb".into()),
            r#type: "Album".into(),
        };
        let alb_snap = album_to_snapshot(&alb).expect("album snapshot");
        let alb_rt = snapshot_to_album(&alb_snap).expect("album roundtrip");
        assert_eq!(alb_rt.id, alb.id);
        assert_eq!(alb_rt.artist, "Artist A, Artist B");

        let art = ArtistSummary {
            id: "06HL4z0CvFAxyc27GXpf02".into(),
            name: "Taylor Swift".into(),
            image: Some("https://i.scdn.co/image/ts".into()),
            subscribers: None,
            channel_id: None,
        };
        let art_snap = artist_to_snapshot(&art).expect("artist snapshot");
        let art_rt = snapshot_to_artist(&art_snap).expect("artist roundtrip");
        assert_eq!(art_rt.id, art.id);
        assert_eq!(art_rt.name, "Taylor Swift");
        assert_eq!(art_rt.image.as_deref(), Some("https://i.scdn.co/image/ts"));
        let bad_art = ArtistSummary {
            id: "not-a-spotify-id".into(),
            name: "Bad".into(),
            image: None,
            subscribers: None,
            channel_id: None,
        };
        assert!(artist_to_snapshot(&bad_art).is_none());
    }
}
