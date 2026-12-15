pub mod account;
pub mod innertube;
pub mod lyrics;
pub mod models;
pub mod spotify;

use account::{
    clear_stored_session, default_device_name, load_stored_session, save_stored_session,
    AccountClient, StoredAccountSession,
};
use base64::Engine as _;
use discord_rich_presence::{activity, DiscordIpc, DiscordIpcClient};
use futures_util::StreamExt;
use innertube::InnerTubeClient;
use lyrics::LyricsClient;
use models::*;
use spotify::SpotifyClient;
use std::fs;
use std::path::PathBuf;
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tokio::io::AsyncWriteExt;
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, WindowEvent,
};

const DEFAULT_DISCORD_APP_ID: &str = "1576252210634039306";
const GITHUB_RELEASES_API_URL: &str =
    "https://api.github.com/repos/ariblekk/blexsy-music/releases/latest";
const GITHUB_RELEASES_PAGE_URL: &str = "https://github.com/ariblekk/blexsy-music/releases";
const GITHUB_REPO_URL_PREFIX: &str = "https://github.com/ariblekk/blexsy-music/";

fn parse_semver_tag(raw: &str) -> Option<(Vec<u64>, String)> {
    let trimmed = raw.trim().trim_start_matches(['v', 'V']);
    if trimmed.is_empty() {
        return None;
    }
    let without_build = trimmed.split('+').next().unwrap_or("");
    let (core, pre) = match without_build.split_once('-') {
        Some((c, p)) => (c, p.trim().to_ascii_lowercase()),
        None => (without_build, String::new()),
    };
    let parts: Result<Vec<u64>, _> = core.split('.').map(|s| s.parse::<u64>()).collect();
    let nums = parts.ok()?;
    if nums.is_empty() {
        return None;
    }
    Some((nums, pre))
}

fn is_newer_version(current: &str, latest: &str) -> bool {
    let (Some((cur_nums, cur_pre)), Some((lat_nums, lat_pre))) =
        (parse_semver_tag(current), parse_semver_tag(latest))
    else {
        return false;
    };
    let len = cur_nums.len().max(lat_nums.len());
    for i in 0..len {
        let c = *cur_nums.get(i).unwrap_or(&0);
        let l = *lat_nums.get(i).unwrap_or(&0);
        if l != c {
            return l > c;
        }
    }
    match (cur_pre.is_empty(), lat_pre.is_empty()) {
        (false, true) => true,
        (true, false) => false,
        (true, true) => false,
        (false, false) => lat_pre > cur_pre,
    }
}

fn validate_github_release_url(raw: &str) -> Option<String> {
    let clean = raw.trim();
    if !(clean == GITHUB_RELEASES_PAGE_URL || clean.starts_with(GITHUB_REPO_URL_PREFIX)) {
        return None;
    }
    if clean
        .chars()
        .any(|c| c.is_whitespace() || c.is_control() || matches!(c, '"' | '\'' | '<' | '>' | '|' | '&' | ';'))
    {
        return None;
    }
    Some(clean.to_string())
}

fn parse_github_release_json(
    current_version: &str,
    payload: &serde_json::Value,
) -> Result<AppUpdateInfo, String> {
    let raw_tag = payload
        .get("tag_name")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Tag rilis GitHub tidak ditemukan.".to_string())?;
    let latest_version = raw_tag.trim_start_matches(['v', 'V']).to_string();
    let release_name = payload
        .get("name")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(raw_tag)
        .to_string();
    let release_url = payload
        .get("html_url")
        .and_then(|v| v.as_str())
        .and_then(validate_github_release_url)
        .unwrap_or_else(|| GITHUB_RELEASES_PAGE_URL.to_string());

    let preferred_exts: &[&str] = if cfg!(target_os = "windows") {
        &[".exe", ".msi"]
    } else if cfg!(target_os = "macos") {
        &[".dmg", ".app.tar.gz"]
    } else {
        &[".appimage", ".deb"]
    };
    let download_url = payload
        .get("assets")
        .and_then(|v| v.as_array())
        .and_then(|assets| {
            assets.iter().find_map(|asset| {
                let name = asset.get("name")?.as_str()?.to_ascii_lowercase();
                if preferred_exts.iter().any(|ext| name.ends_with(ext)) {
                    asset
                        .get("browser_download_url")
                        .and_then(|u| u.as_str())
                        .and_then(validate_github_release_url)
                } else {
                    None
                }
            })
        })
        .unwrap_or_else(|| release_url.clone());

    let raw_notes = payload
        .get("body")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim();
    let notes: String = raw_notes.chars().take(1500).collect();
    let published_at = payload
        .get("published_at")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    Ok(AppUpdateInfo {
        current_version: current_version.to_string(),
        latest_version: latest_version.clone(),
        has_update: is_newer_version(current_version, &latest_version),
        release_name,
        release_url,
        download_url,
        notes,
        published_at,
    })
}

pub struct AppState {
    pub account: AccountClient,
    pub account_session: Mutex<Option<StoredAccountSession>>,
    pub account_sse_task: Mutex<Option<tauri::async_runtime::JoinHandle<()>>>,
    pub innertube: InnerTubeClient,
    pub spotify: SpotifyClient,
    pub lyrics: LyricsClient,
    pub data_dir: PathBuf,
    pub settings: Mutex<DesktopSettings>,
    pub discord_client: Arc<Mutex<Option<(String, DiscordIpcClient)>>>,
    pub is_exiting: AtomicBool,
    pub pre_mini_bounds: Mutex<Option<(u32, u32)>>,
}

fn resolve_data_dir() -> PathBuf {
    if let Some(roaming) = dirs::data_dir() {
        let dir = roaming.join("Blexsy");
        let _ = fs::create_dir_all(&dir);
        return dir;
    }
    let fallback = PathBuf::from(".blexsy-data");
    let _ = fs::create_dir_all(&fallback);
    fallback
}

fn read_json_file<T: serde::de::DeserializeOwned + Default>(path: &PathBuf) -> T {
    if let Ok(content) = fs::read_to_string(path) {
        if let Ok(parsed) = serde_json::from_str::<T>(&content) {
            return parsed;
        }
    }
    T::default()
}

fn write_json_file<T: serde::Serialize>(path: &PathBuf, data: &T) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let json_str = serde_json::to_string_pretty(data).map_err(|e| e.to_string())?;
    let tmp_path = path.with_extension("tmp");
    fs::write(&tmp_path, json_str).map_err(|e| e.to_string())?;
    fs::rename(&tmp_path, path).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn get_home_feed(state: tauri::State<'_, AppState>) -> Result<HomeFeedData, String> {
    let sp = state.spotify.clone();
    let yt = state.innertube.clone();

    let (chart_res, sections) = tokio::join!(sp.get_charts("id"), yt.get_home_sections());
    let chart_feed = chart_res.unwrap_or_default();

    Ok(HomeFeedData {
        chart_feed,
        dynamic_sections: sections,
    })
}

#[tauri::command]
async fn search_catalog(
    state: tauri::State<'_, AppState>,
    query: String,
    limit: Option<i32>,
    offset: Option<i32>,
) -> Result<SearchResultData, String> {
    state
        .spotify
        .search(&query, limit.unwrap_or(25), offset.unwrap_or(0))
        .await
}

#[tauri::command]
async fn search_suggest(
    state: tauri::State<'_, AppState>,
    query: String,
) -> Result<Vec<String>, String> {
    Ok(state.spotify.search_suggest(&query).await)
}

#[tauri::command]
async fn get_browse_categories(
    state: tauri::State<'_, AppState>,
) -> Result<Vec<BrowseCategory>, String> {
    Ok(state.spotify.get_browse().await)
}

#[tauri::command]
async fn get_genre_page(
    state: tauri::State<'_, AppState>,
    genre_id: String,
) -> Result<GenrePage, String> {
    state.spotify.get_genre(&genre_id).await
}

#[tauri::command]
async fn get_artist_detail(
    state: tauri::State<'_, AppState>,
    artist_id: String,
) -> Result<ArtistDetail, String> {
    state.spotify.get_artist(&artist_id).await
}

#[tauri::command]
async fn get_album_detail(
    state: tauri::State<'_, AppState>,
    album_id: String,
) -> Result<AlbumDetail, String> {
    state.spotify.get_album(&album_id).await
}

#[tauri::command]
async fn get_playlist_detail(
    state: tauri::State<'_, AppState>,
    playlist_id: String,
) -> Result<PlaylistDetail, String> {
    state.spotify.get_playlist(&playlist_id).await
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamResolution {
    pub stream_url: String,
    pub youtube_id: String,
}

#[tauri::command]
async fn resolve_track_stream(
    state: tauri::State<'_, AppState>,
    track: Track,
) -> Result<StreamResolution, String> {
    let (stream_url, youtube_id) = state
        .innertube
        .resolve_track_stream(&track)
        .await
        .ok_or_else(|| "Stream tidak tersedia untuk lagu ini.".to_string())?;
    Ok(StreamResolution {
        stream_url,
        youtube_id,
    })
}

#[tauri::command]
async fn get_radio_tracks(
    state: tauri::State<'_, AppState>,
    seed: Track,
    continuation: Option<String>,
) -> Result<RadioBatchResult, String> {
    Ok(state.innertube.get_radio_tracks(&seed, continuation).await)
}

#[tauri::command]
async fn get_lyrics(
    state: tauri::State<'_, AppState>,
    track: Track,
) -> Result<LyricsResult, String> {
    state.lyrics.fetch_lyrics(&track).await
}

#[tauri::command]
async fn translate_lyrics(
    state: tauri::State<'_, AppState>,
    lines: Vec<String>,
) -> Result<Vec<String>, String> {
    Ok(state.lyrics.translate_lines(lines).await)
}

#[tauri::command]
async fn get_track_credits(
    state: tauri::State<'_, AppState>,
    track: Track,
) -> Result<TrackCredits, String> {
    Ok(state.spotify.get_credits(&track).await)
}

#[tauri::command]
fn load_library(state: tauri::State<'_, AppState>) -> Result<LibrarySnapshot, String> {
    let path = state.data_dir.join("library.json");
    Ok(read_json_file(&path))
}

#[tauri::command]
fn save_library(
    state: tauri::State<'_, AppState>,
    snapshot: LibrarySnapshot,
) -> Result<(), String> {
    let path = state.data_dir.join("library.json");
    write_json_file(&path, &snapshot)
}

#[tauri::command]
fn load_settings(state: tauri::State<'_, AppState>) -> Result<DesktopSettings, String> {
    let s = state.settings.lock().map_err(|e| e.to_string())?.clone();
    Ok(s)
}

#[tauri::command]
fn save_settings(
    state: tauri::State<'_, AppState>,
    settings: DesktopSettings,
) -> Result<(), String> {
    let path = state.data_dir.join("desktop_settings.json");
    write_json_file(&path, &settings)?;
    if let Ok(mut guard) = state.settings.lock() {
        *guard = settings;
    }
    Ok(())
}

#[tauri::command]
fn load_playback_snapshot(state: tauri::State<'_, AppState>) -> Result<PlaybackSnapshot, String> {
    let path = state.data_dir.join("player_state.json");
    Ok(read_json_file(&path))
}

#[tauri::command]
fn save_playback_snapshot(
    state: tauri::State<'_, AppState>,
    snapshot: PlaybackSnapshot,
) -> Result<(), String> {
    let path = state.data_dir.join("player_state.json");
    write_json_file(&path, &snapshot)
}

fn resolve_downloads_dir(data_dir: &PathBuf) -> PathBuf {
    let dir = dirs::audio_dir()
        .or_else(dirs::download_dir)
        .map(|base| base.join("Blexsy"))
        .unwrap_or_else(|| data_dir.join("downloads"));
    let _ = fs::create_dir_all(&dir);
    dir
}

fn sanitize_download_filename(artist: &str, title: &str, ext: &str) -> String {
    let raw = if artist.trim().is_empty() {
        title.trim().to_string()
    } else {
        format!("{} - {}", artist.trim(), title.trim())
    };
    let mut cleaned: String = raw
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '_',
            c if c.is_control() => ' ',
            other => other,
        })
        .collect();
    cleaned = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    cleaned = cleaned.trim_matches(['.', ' ']).to_string();
    if cleaned.len() > 140 {
        cleaned = cleaned.chars().take(140).collect::<String>().trim_end_matches(['.', ' ']).to_string();
    }
    if cleaned.is_empty() {
        cleaned = "Blexsy Track".to_string();
    }
    let upper = cleaned.to_ascii_uppercase();
    if matches!(
        upper.as_str(),
        "CON" | "PRN" | "AUX" | "NUL"
            | "COM1" | "COM2" | "COM3" | "COM4" | "COM5" | "COM6" | "COM7" | "COM8" | "COM9"
            | "LPT1" | "LPT2" | "LPT3" | "LPT4" | "LPT5" | "LPT6" | "LPT7" | "LPT8" | "LPT9"
    ) {
        cleaned.push('_');
    }
    let safe_ext = match ext {
        "webm" => "webm",
        "opus" => "opus",
        _ => "m4a",
    };
    format!("{cleaned}.{safe_ext}")
}

#[tauri::command]
fn load_downloads(state: tauri::State<'_, AppState>) -> Result<Vec<DownloadedTrack>, String> {
    let index_path = state.data_dir.join("downloads.json");
    let items: Vec<DownloadedTrack> = read_json_file(&index_path);
    let existing: Vec<DownloadedTrack> = items
        .into_iter()
        .filter(|item| PathBuf::from(&item.file_path).is_file())
        .collect();
    Ok(existing)
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct DownloadProgressEvent {
    track_id: String,
    downloaded_bytes: u64,
    total_bytes: Option<u64>,
    percent: u8,
    status: String,
    error: Option<String>,
}

fn emit_download_progress(
    app: &AppHandle,
    track_id: &str,
    downloaded_bytes: u64,
    total_bytes: Option<u64>,
    status: &str,
    error: Option<String>,
) {
    let percent = match total_bytes {
        Some(total) if total > 0 => {
            let pct = ((downloaded_bytes.saturating_mul(100)) / total).min(100) as u8;
            if status == "downloading" {
                pct.min(99)
            } else {
                pct
            }
        }
        _ => if status == "done" { 100 } else { 0 },
    };
    let _ = app.emit(
        "download-progress",
        DownloadProgressEvent {
            track_id: track_id.to_string(),
            downloaded_bytes,
            total_bytes,
            percent,
            status: status.to_string(),
            error,
        },
    );
}

fn append_range_param(url: &str, start: u64, end: u64) -> String {
    let sep = if url.contains('?') { '&' } else { '?' };
    format!("{url}{sep}range={start}-{end}")
}

#[tauri::command]
async fn download_track(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    track: Track,
) -> Result<DownloadedTrack, String> {
    emit_download_progress(&app, &track.id, 0, None, "resolving", None);

    let Some((direct_url, video_id, ext, mut total_bytes)) =
        state.innertube.resolve_download_stream(&track).await
    else {
        let msg = "Stream audio tidak tersedia untuk diunduh.".to_string();
        emit_download_progress(&app, &track.id, 0, None, "error", Some(msg.clone()));
        return Err(msg);
    };

    let downloads_dir = resolve_downloads_dir(&state.data_dir);
    let file_name = sanitize_download_filename(&track.artist, &track.title, &ext);
    let final_path = downloads_dir.join(&file_name);
    let part_path = downloads_dir.join(format!("{file_name}.part"));

    let client = match reqwest::Client::builder()
        .connect_timeout(std::time::Duration::from_secs(15))
        .timeout(std::time::Duration::from_secs(45))
        .build()
    {
        Ok(c) => c,
        Err(e) => {
            let msg = format!("Gagal menyiapkan HTTP client: {e}");
            emit_download_progress(&app, &track.id, 0, total_bytes, "error", Some(msg.clone()));
            return Err(msg);
        }
    };

    if total_bytes.is_none() {
        if let Ok(head) = client
            .head(&direct_url)
            .header("User-Agent", innertube::USER_AGENT_VISIONOS)
            .send()
            .await
        {
            total_bytes = head
                .headers()
                .get(reqwest::header::CONTENT_LENGTH)
                .and_then(|v| v.to_str().ok())
                .and_then(|s| s.parse::<u64>().ok())
                .filter(|&len| len > 0);
        }
    }

    let mut file = match tokio::fs::File::create(&part_path).await {
        Ok(f) => f,
        Err(e) => {
            let msg = format!("Gagal membuat file unduhan: {e}");
            emit_download_progress(&app, &track.id, 0, total_bytes, "error", Some(msg.clone()));
            return Err(msg);
        }
    };

    let mut size_bytes = 0u64;
    emit_download_progress(&app, &track.id, 0, total_bytes, "downloading", None);

    if let Some(total) = total_bytes.filter(|&t| t > 0) {
        // Chunked &range=start-end avoids YouTube's severe throttling on plain GET requests
        const CHUNK_SIZE: u64 = 512 * 1024;
        let mut offset = 0u64;
        while offset < total {
            let end = (offset + CHUNK_SIZE - 1).min(total - 1);
            let chunk_url = append_range_param(&direct_url, offset, end);
            let mut last_err = String::new();
            let mut chunk_bytes = None;

            for _attempt in 0..3 {
                match client
                    .get(&chunk_url)
                    .header("User-Agent", innertube::USER_AGENT_VISIONOS)
                    .send()
                    .await
                {
                    Ok(resp) if resp.status().is_success() => match resp.bytes().await {
                        Ok(b) if !b.is_empty() => {
                            chunk_bytes = Some(b);
                            break;
                        }
                        Ok(_) => last_err = "Potongan audio kosong.".to_string(),
                        Err(e) => last_err = format!("Koneksi unduhan terputus: {e}"),
                    },
                    Ok(resp) => {
                        last_err = format!("Server audio menolak unduhan ({}).", resp.status());
                    }
                    Err(e) => {
                        last_err = format!("Gagal mengunduh potongan audio: {e}");
                    }
                }
            }

            let Some(bytes) = chunk_bytes else {
                drop(file);
                let _ = tokio::fs::remove_file(&part_path).await;
                emit_download_progress(&app, &track.id, size_bytes, Some(total), "error", Some(last_err.clone()));
                return Err(last_err);
            };

            if let Err(e) = file.write_all(&bytes).await {
                drop(file);
                let _ = tokio::fs::remove_file(&part_path).await;
                let msg = format!("Gagal menulis file unduhan: {e}");
                emit_download_progress(&app, &track.id, size_bytes, Some(total), "error", Some(msg.clone()));
                return Err(msg);
            }

            size_bytes += bytes.len() as u64;
            offset += bytes.len() as u64;
            emit_download_progress(&app, &track.id, size_bytes, Some(total), "downloading", None);
        }
    } else {
        let resp = match client
            .get(&direct_url)
            .header("User-Agent", innertube::USER_AGENT_VISIONOS)
            .header("Range", "bytes=0-")
            .send()
            .await
        {
            Ok(r) if r.status().is_success() => r,
            Ok(r) => {
                drop(file);
                let _ = tokio::fs::remove_file(&part_path).await;
                let msg = format!("Server audio menolak unduhan ({}).", r.status());
                emit_download_progress(&app, &track.id, 0, None, "error", Some(msg.clone()));
                return Err(msg);
            }
            Err(e) => {
                drop(file);
                let _ = tokio::fs::remove_file(&part_path).await;
                let msg = format!("Gagal mengunduh audio: {e}");
                emit_download_progress(&app, &track.id, 0, None, "error", Some(msg.clone()));
                return Err(msg);
            }
        };

        let mut last_emitted = 0u64;
        let mut stream = resp.bytes_stream();
        while let Some(chunk_res) = stream.next().await {
            match chunk_res {
                Ok(bytes) => {
                    if let Err(e) = file.write_all(&bytes).await {
                        drop(file);
                        let _ = tokio::fs::remove_file(&part_path).await;
                        let msg = format!("Gagal menulis file unduhan: {e}");
                        emit_download_progress(&app, &track.id, size_bytes, None, "error", Some(msg.clone()));
                        return Err(msg);
                    }
                    size_bytes += bytes.len() as u64;
                    if size_bytes.saturating_sub(last_emitted) >= 131_072 {
                        last_emitted = size_bytes;
                        emit_download_progress(&app, &track.id, size_bytes, None, "downloading", None);
                    }
                }
                Err(e) => {
                    drop(file);
                    let _ = tokio::fs::remove_file(&part_path).await;
                    let msg = format!("Koneksi unduhan terputus: {e}");
                    emit_download_progress(&app, &track.id, size_bytes, None, "error", Some(msg.clone()));
                    return Err(msg);
                }
            }
        }
    }

    emit_download_progress(&app, &track.id, size_bytes, total_bytes.or(Some(size_bytes)), "saving", None);

    if let Err(e) = file.flush().await {
        drop(file);
        let _ = tokio::fs::remove_file(&part_path).await;
        let msg = format!("Gagal menyelesaikan file unduhan: {e}");
        emit_download_progress(&app, &track.id, size_bytes, total_bytes, "error", Some(msg.clone()));
        return Err(msg);
    }
    drop(file);

    if size_bytes == 0 {
        let _ = tokio::fs::remove_file(&part_path).await;
        let msg = "File audio kosong.".to_string();
        emit_download_progress(&app, &track.id, 0, total_bytes, "error", Some(msg.clone()));
        return Err(msg);
    }

    let _ = fs::remove_file(&final_path);
    if let Err(e) = fs::rename(&part_path, &final_path) {
        let _ = fs::remove_file(&part_path);
        let msg = format!("Gagal menyimpan file unduhan: {e}");
        emit_download_progress(&app, &track.id, size_bytes, total_bytes, "error", Some(msg.clone()));
        return Err(msg);
    }

    let mut saved_track = track.clone();
    saved_track.youtube_id = Some(video_id);
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let entry = DownloadedTrack {
        track: saved_track,
        file_path: final_path.to_string_lossy().to_string(),
        file_name,
        size_bytes,
        downloaded_at: now,
    };

    let index_path = state.data_dir.join("downloads.json");
    let mut items: Vec<DownloadedTrack> = read_json_file(&index_path);
    items.retain(|item| item.track.id != entry.track.id && item.file_path != entry.file_path);
    items.insert(0, entry.clone());
    write_json_file(&index_path, &items)?;
    emit_download_progress(&app, &track.id, size_bytes, Some(size_bytes), "done", None);

    Ok(entry)
}

#[tauri::command]
fn delete_download(state: tauri::State<'_, AppState>, track_id: String) -> Result<(), String> {
    let index_path = state.data_dir.join("downloads.json");
    let downloads_dir = resolve_downloads_dir(&state.data_dir);
    let canon_dir = fs::canonicalize(&downloads_dir).unwrap_or(downloads_dir);
    let mut items: Vec<DownloadedTrack> = read_json_file(&index_path);
    for item in items.iter().filter(|item| item.track.id == track_id) {
        let candidate = PathBuf::from(&item.file_path);
        if let Ok(canon_file) = fs::canonicalize(&candidate) {
            if canon_file.starts_with(&canon_dir) {
                let _ = fs::remove_file(canon_file);
            }
        }
    }
    items.retain(|item| item.track.id != track_id);
    write_json_file(&index_path, &items)
}

fn strip_windows_verbatim_prefix(path: &std::path::Path) -> String {
    let s = path.to_string_lossy();
    if let Some(unc) = s.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{unc}")
    } else if let Some(rest) = s.strip_prefix(r"\\?\") {
        rest.to_string()
    } else {
        s.into_owned()
    }
}

#[tauri::command]
fn open_downloads_folder(
    state: tauri::State<'_, AppState>,
    file_path: Option<String>,
) -> Result<(), String> {
    let downloads_dir = resolve_downloads_dir(&state.data_dir);
    let canon_dir = fs::canonicalize(&downloads_dir).unwrap_or(downloads_dir.clone());

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        if let Some(raw) = file_path {
            if let Ok(canon_file) = fs::canonicalize(&raw) {
                if canon_file.starts_with(&canon_dir) && canon_file.is_file() {
                    let clean = strip_windows_verbatim_prefix(&canon_file);
                    Command::new("explorer")
                        .raw_arg(format!("/select,\"{clean}\""))
                        .spawn()
                        .map_err(|e| format!("Gagal membuka Explorer: {e}"))?;
                    return Ok(());
                }
            }
        }
        Command::new("explorer")
            .arg(&downloads_dir)
            .spawn()
            .map_err(|e| format!("Gagal membuka folder unduhan: {e}"))?;
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = (file_path, canon_dir);
    }

    Ok(())
}

#[tauri::command]
fn get_data_dir_path(state: tauri::State<'_, AppState>) -> String {
    state.data_dir.to_string_lossy().to_string()
}

// ponytail: checks GitHub Releases latest tag and opens installer/release URL in browser; swap to tauri-plugin-updater when signed auto-update manifests are published.
#[tauri::command]
async fn check_app_update() -> Result<AppUpdateInfo, String> {
    let current = env!("CARGO_PKG_VERSION");
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|e| format!("Gagal membuat HTTP client: {e}"))?;

    let resp = client
        .get(GITHUB_RELEASES_API_URL)
        .header(reqwest::header::ACCEPT, "application/vnd.github+json")
        .header(
            reqwest::header::USER_AGENT,
            format!("Blexsy-Desktop/{current}"),
        )
        .send()
        .await
        .map_err(|e| format!("Gagal menghubungi GitHub Releases: {e}"))?;

    if resp.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(AppUpdateInfo {
            current_version: current.to_string(),
            latest_version: current.to_string(),
            has_update: false,
            release_name: current.to_string(),
            release_url: GITHUB_RELEASES_PAGE_URL.to_string(),
            download_url: GITHUB_RELEASES_PAGE_URL.to_string(),
            notes: String::new(),
            published_at: String::new(),
        });
    }

    if !resp.status().is_success() {
        return Err(format!(
            "Gagal mengecek pembaruan (HTTP {}). Coba lagi nanti.",
            resp.status().as_u16()
        ));
    }

    let payload: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| format!("Respons GitHub Releases tidak valid: {e}"))?;
    parse_github_release_json(current, &payload)
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    let safe_url = validate_github_release_url(&url)
        .ok_or_else(|| "URL eksternal tidak diizinkan.".to_string())?;

    #[cfg(target_os = "windows")]
    {
        Command::new("explorer")
            .arg(&safe_url)
            .spawn()
            .map_err(|e| format!("Gagal membuka browser: {e}"))?;
    }

    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(&safe_url)
            .spawn()
            .map_err(|e| format!("Gagal membuka browser: {e}"))?;
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        Command::new("xdg-open")
            .arg(&safe_url)
            .spawn()
            .map_err(|e| format!("Gagal membuka browser: {e}"))?;
    }

    Ok(())
}

#[tauri::command]
async fn clear_app_cache(state: tauri::State<'_, AppState>) -> Result<(), String> {
    state.innertube.video_id_cache.write().await.clear();
    state.innertube.stream_url_map.write().await.clear();
    let cache_dir = state.data_dir.join("cache");
    if cache_dir.exists() {
        let _ = fs::remove_dir_all(&cache_dir);
    }
    Ok(())
}

fn clamp_discord_text(raw: &str, fallback: &str) -> String {
    let trimmed = raw.trim();
    let base = if trimmed.is_empty() { fallback } else { trimmed };
    if base.chars().count() < 2 {
        return format!("{base} ");
    }
    if base.len() <= 128 {
        return base.to_string();
    }
    // Truncate cleanly on UTF-8 char boundary leaving room for ellipsis (3 bytes)
    let mut end = 0;
    for (idx, ch) in base.char_indices() {
        let next = idx + ch.len_utf8();
        if next > 125 {
            break;
        }
        end = next;
    }
    format!("{}…", &base[..end].trim_end())
}

fn valid_discord_image_url(raw: Option<&str>) -> Option<&str> {
    let url = raw?.trim();
    if (url.starts_with("https://") || url.starts_with("http://")) && url.len() <= 256 {
        Some(url)
    } else {
        None
    }
}

fn compute_discord_timestamps(now_ms: i64, position_ms: i64, duration_ms: i64) -> (i64, Option<i64>) {
    let clamped_pos = position_ms.max(0);
    let start_ms = now_ms.saturating_sub(clamped_pos);
    let end_ms = if duration_ms > 0 {
        let remaining = duration_ms.saturating_sub(clamped_pos).max(1000);
        Some(now_ms.saturating_add(remaining))
    } else {
        None
    };
    (start_ms, end_ms)
}

fn clear_discord_client(client_slot: &Arc<Mutex<Option<(String, DiscordIpcClient)>>>) {
    if let Ok(mut guard) = client_slot.lock() {
        if let Some((_, mut c)) = guard.take() {
            let _ = c.clear_activity();
            let _ = c.close();
        }
    }
}

#[tauri::command]
async fn update_discord_rpc(
    state: tauri::State<'_, AppState>,
    track: Option<Track>,
    is_playing: bool,
    position_ms: i64,
    duration_ms: Option<i64>,
) -> Result<String, String> {
    let (enabled, custom_id) = {
        let s = state.settings.lock().map_err(|e| e.to_string())?;
        (s.discord_rpc_enabled, s.discord_client_id.clone())
    };

    let client_slot = Arc::clone(&state.discord_client);

    tokio::task::spawn_blocking(move || -> Result<String, String> {
        let mut client_guard = client_slot.lock().map_err(|e| e.to_string())?;

        if !enabled || track.is_none() {
            if let Some((_, mut c)) = client_guard.take() {
                let _ = c.clear_activity();
                let _ = c.close();
            }
            return Ok(if enabled { "Siap".to_string() } else { "Nonaktif".to_string() });
        }

        let app_id = if custom_id.trim().is_empty() {
            DEFAULT_DISCORD_APP_ID.to_string()
        } else {
            custom_id.trim().to_string()
        };

        // Reconnect if custom app ID changed
        if let Some((connected_id, _)) = client_guard.as_ref() {
            if connected_id != &app_id {
                if let Some((_, mut old)) = client_guard.take() {
                    let _ = old.clear_activity();
                    let _ = old.close();
                }
            }
        }

        if client_guard.is_none() {
            match DiscordIpcClient::new(&app_id) {
                Ok(mut new_client) => match new_client.connect() {
                    Ok(()) => {
                        *client_guard = Some((app_id.clone(), new_client));
                    }
                    Err(e) => {
                        let msg = e.to_string();
                        if msg.contains("4000") || msg.to_ascii_lowercase().contains("client_id") || msg.to_ascii_lowercase().contains("invalid") {
                            return Ok("Application ID Discord tidak valid".to_string());
                        }
                        return Ok(format!("Gagal terhubung ke Discord ({msg})"));
                    }
                },
                Err(e) => return Ok(format!("Gagal inisialisasi Discord IPC ({e})")),
            }
        }

        let Some((_, client)) = client_guard.as_mut() else {
            return Ok("Discord Desktop tidak terdeteksi".to_string());
        };

        let t = track.unwrap();
        let details_str = clamp_discord_text(&t.title, "Blexsy Music");
        let state_str = if is_playing {
            clamp_discord_text(&t.artist, "Unknown Artist")
        } else {
            clamp_discord_text(&format!("Dijeda • {}", t.artist), "Dijeda • Blexsy")
        };
        let large_text_str = clamp_discord_text(
            if t.album.trim().is_empty() { "Blexsy Music" } else { &t.album },
            "Blexsy Music",
        );
        let image_url = valid_discord_image_url(t.image.as_deref());

        let now_ms = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0);
        let effective_dur_ms = duration_ms
            .filter(|&d| d > 0)
            .or_else(|| t.duration_ms.filter(|&d| d > 0))
            .unwrap_or(0);
        let (start_ms, end_ms) = compute_discord_timestamps(now_ms, position_ms, effective_dur_ms);

        let build_activity = || {
            let mut act = activity::Activity::new()
                .activity_type(activity::ActivityType::Listening)
                .details(&details_str)
                .state(&state_str);

            if let Some(img) = image_url {
                act = act.assets(
                    activity::Assets::new()
                        .large_image(img)
                        .large_text(&large_text_str),
                );
            }

            if is_playing {
                let mut ts = activity::Timestamps::new().start(start_ms);
                if let Some(end) = end_ms {
                    ts = ts.end(end);
                }
                act = act.timestamps(ts);
            }
            act
        };

        if client.set_activity(build_activity()).is_err() {
            // Reconnect and immediately retry once if Discord restarted / pipe broke
            let _ = client.close();
            *client_guard = None;
            if let Ok(mut retry_client) = DiscordIpcClient::new(&app_id) {
                if retry_client.connect().is_ok() && retry_client.set_activity(build_activity()).is_ok() {
                    *client_guard = Some((app_id, retry_client));
                    return Ok(format!("Aktif • {}", t.title));
                }
                let _ = retry_client.close();
            }
            return Ok("Discord Desktop tidak terdeteksi".to_string());
        }

        Ok(format!("Aktif • {}", t.title))
    })
    .await
    .map_err(|e| e.to_string())?
}

fn finish_app_exit(app: &AppHandle) {
    if let Some(st) = app.try_state::<AppState>() {
        clear_discord_client(&st.discord_client);
    }
    app.exit(0);
}

fn request_graceful_exit(app: &AppHandle) {
    if let Some(st) = app.try_state::<AppState>() {
        if st.is_exiting.swap(true, Ordering::SeqCst) {
            return;
        }
    }
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.hide();
    }
    let _ = app.emit("tray-command", "quit");
    let app_fallback = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(450));
        finish_app_exit(&app_fallback);
    });
}

fn sanitize_tray_tooltip(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return "Blexsy Music".to_string();
    }
    let clean: String = trimmed
        .chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .take(120)
        .collect();
    if clean.trim().is_empty() {
        "Blexsy Music".to_string()
    } else {
        clean
    }
}

#[tauri::command]
fn set_tray_tooltip(app: AppHandle, tooltip: String) {
    if let Some(tray) = app.tray_by_id("main-tray") {
        let _ = tray.set_tooltip(Some(sanitize_tray_tooltip(&tooltip)));
    }
}

#[tauri::command]
fn set_mini_player_mode(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    enabled: bool,
) -> Result<bool, String> {
    let Some(win) = app.get_webview_window("main") else {
        return Err("Jendela utama tidak ditemukan".to_string());
    };
    if enabled {
        let _ = win.unmaximize();
        if let Ok(size) = win.inner_size() {
            if let Ok(mut guard) = state.pre_mini_bounds.lock() {
                if guard.is_none() {
                    *guard = Some((size.width, size.height));
                }
            }
        }
        let _ = win.set_min_size(Some(tauri::LogicalSize::new(360.0, 152.0)));
        let _ = win.set_size(tauri::LogicalSize::new(400.0, 176.0));
        let _ = win.set_always_on_top(true);
    } else {
        let _ = win.set_always_on_top(false);
        let _ = win.set_min_size(Some(tauri::LogicalSize::new(800.0, 600.0)));
        let prev = state
            .pre_mini_bounds
            .lock()
            .ok()
            .and_then(|mut g| g.take());
        if let Some((w, h)) = prev {
            let _ = win.set_size(tauri::PhysicalSize::new(w.max(800), h.max(600)));
        } else {
            let _ = win.set_size(tauri::LogicalSize::new(1180.0, 760.0));
        }
    }
    Ok(enabled)
}

#[tauri::command]
fn confirm_app_exit(app: AppHandle) {
    finish_app_exit(&app);
}

fn current_session_snapshot(state: &AppState) -> Option<StoredAccountSession> {
    state.account_session.lock().ok().and_then(|g| g.clone())
}

fn stop_account_sse(state: &AppState) {
    if let Ok(mut guard) = state.account_sse_task.lock() {
        if let Some(handle) = guard.take() {
            handle.abort();
        }
    }
}

fn start_account_sse(app: AppHandle) {
    let Some(state) = app.try_state::<AppState>() else {
        return;
    };
    let Some(sess) = current_session_snapshot(&state) else {
        stop_account_sse(&state);
        return;
    };
    stop_account_sse(&state);
    let token = sess.token.clone();
    let client = state.account.clone();
    let app_clone = app.clone();
    let handle = tauri::async_runtime::spawn(async move {
        let mut backoff_secs = 2u64;
        loop {
            let still_same = app_clone
                .try_state::<AppState>()
                .and_then(|st| current_session_snapshot(&st))
                .map(|s| s.token == token)
                .unwrap_or(false);
            if !still_same {
                break;
            }
            let app_emit = app_clone.clone();
            let res = client
                .stream_events_once(&token, move |ev| {
                    let _ = app_emit.emit("account-sse-event", &ev);
                })
                .await;
            match res {
                Ok(true) => {
                    if let Some(st) = app_clone.try_state::<AppState>() {
                        invalidate_session(&st);
                    }
                    let _ = app_clone.emit("account-session-revoked", ());
                    break;
                }
                Ok(false) => {
                    backoff_secs = 2;
                }
                Err(_) => {
                    backoff_secs = (backoff_secs * 2).min(15);
                }
            }
            tokio::time::sleep(Duration::from_secs(backoff_secs)).await;
        }
    });
    if let Ok(mut guard) = state.account_sse_task.lock() {
        *guard = Some(handle);
    };
}

fn invalidate_session(state: &AppState) {
    stop_account_sse(state);
    if let Ok(mut g) = state.account_session.lock() {
        *g = None;
    }
    clear_stored_session(&state.data_dir);
}

fn handle_account_result<T>(state: &AppState, res: Result<T, String>) -> Result<T, String> {
    if let Err(ref e) = res {
        if e == "UNAUTHORIZED" {
            invalidate_session(state);
            return Err("Sesi akun telah kedaluwarsa. Silakan masuk kembali.".into());
        }
    }
    res
}

#[tauri::command]
fn account_default_device_name() -> String {
    default_device_name()
}

#[tauri::command]
async fn account_get_session(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
) -> Result<Option<AccountSessionView>, String> {
    let Some(mut sess) = current_session_snapshot(&state) else {
        return Ok(None);
    };
    let account = state.account.clone();
    match account.fetch_me(&sess.token).await {
        Ok((status, Some(profile))) if status.is_success() => {
            if sess.apply_profile(&profile) {
                if let Ok(mut g) = state.account_session.lock() {
                    *g = Some(sess.clone());
                }
                let _ = save_stored_session(&state.data_dir, &sess);
            }
            let has_sse = state
                .account_sse_task
                .lock()
                .ok()
                .map(|g| g.is_some())
                .unwrap_or(false);
            if !has_sse {
                start_account_sse(app);
            }
            Ok(Some(sess.to_view()))
        }
        Ok((status, _)) if status == reqwest::StatusCode::UNAUTHORIZED => {
            invalidate_session(&state);
            Ok(None)
        }
        // Offline or transient 5xx: keep cached session view until next check
        _ => Ok(Some(sess.to_view())),
    }
}

#[tauri::command]
async fn account_update_profile_name(
    state: tauri::State<'_, AppState>,
    name: String,
) -> Result<AccountSessionView, String> {
    account_update_profile(state, Some(name), None, None, None, None).await
}

#[tauri::command]
async fn account_update_profile(
    state: tauri::State<'_, AppState>,
    name: Option<String>,
    avatar_url: Option<String>,
    clear_avatar_url: Option<bool>,
    avatar_seed: Option<String>,
    clear_avatar_seed: Option<bool>,
) -> Result<AccountSessionView, String> {
    let Some(mut sess) = current_session_snapshot(&state) else {
        return Err("Belum masuk ke akun.".into());
    };
    let url_patch: Option<Option<&str>> = if clear_avatar_url.unwrap_or(false) {
        Some(None)
    } else {
        avatar_url.as_deref().map(Some)
    };
    let seed_patch: Option<Option<&str>> = if clear_avatar_seed.unwrap_or(false) {
        Some(None)
    } else {
        avatar_seed.as_deref().map(Some)
    };
    let res = state
        .account
        .update_profile(&sess.token, name.as_deref(), url_patch, seed_patch)
        .await;
    let profile = handle_account_result(&state, res)?;
    sess.apply_profile(&profile);
    save_stored_session(&state.data_dir, &sess)?;
    let view = sess.to_view();
    if let Ok(mut g) = state.account_session.lock() {
        *g = Some(sess);
    }
    Ok(view)
}

#[tauri::command]
async fn account_upload_avatar(
    state: tauri::State<'_, AppState>,
    base64_data: String,
) -> Result<AccountSessionView, String> {
    let Some(mut sess) = current_session_snapshot(&state) else {
        return Err("Belum masuk ke akun.".into());
    };
    let trimmed = base64_data
        .split_once(',')
        .map(|(_, b)| b)
        .unwrap_or(&base64_data)
        .trim();
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(trimmed)
        .map_err(|_| "Data gambar avatar tidak valid.".to_string())?;
    let res = state.account.upload_avatar(&sess.token, bytes).await;
    let profile = handle_account_result(&state, res)?;
    sess.apply_profile(&profile);
    save_stored_session(&state.data_dir, &sess)?;
    let view = sess.to_view();
    if let Ok(mut g) = state.account_session.lock() {
        *g = Some(sess);
    }
    Ok(view)
}

#[tauri::command]
async fn account_delete_avatar(
    state: tauri::State<'_, AppState>,
) -> Result<AccountSessionView, String> {
    let Some(mut sess) = current_session_snapshot(&state) else {
        return Err("Belum masuk ke akun.".into());
    };
    let res = state.account.delete_avatar(&sess.token).await;
    let profile = handle_account_result(&state, res)?;
    sess.apply_profile(&profile);
    save_stored_session(&state.data_dir, &sess)?;
    let view = sess.to_view();
    if let Ok(mut g) = state.account_session.lock() {
        *g = Some(sess);
    }
    Ok(view)
}

#[tauri::command]
async fn account_change_password(
    state: tauri::State<'_, AppState>,
    current_password: String,
    new_password: String,
    revoke_other_sessions: bool,
) -> Result<(), String> {
    let Some(sess) = current_session_snapshot(&state) else {
        return Err("Belum masuk ke akun.".into());
    };
    let res = state
        .account
        .change_password(
            &sess.token,
            &current_password,
            &new_password,
            revoke_other_sessions,
        )
        .await;
    handle_account_result(&state, res)
}

#[tauri::command]
async fn account_delete_account(
    state: tauri::State<'_, AppState>,
    password: String,
) -> Result<(), String> {
    let Some(sess) = current_session_snapshot(&state) else {
        return Err("Belum masuk ke akun.".into());
    };
    let res = state.account.delete_account(&sess.token, &password).await;
    handle_account_result(&state, res)?;
    invalidate_session(&state);
    Ok(())
}

#[tauri::command]
async fn account_register(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    username: String,
    password: String,
    device_name: String,
    name: Option<String>,
) -> Result<AccountSessionView, String> {
    let account = state.account.clone();
    account
        .register(&username, &password, &device_name, name.as_deref())
        .await?;
    let sess = account.login(&username, &password, &device_name).await?;
    save_stored_session(&state.data_dir, &sess)?;
    let view = sess.to_view();
    if let Ok(mut g) = state.account_session.lock() {
        *g = Some(sess);
    }
    start_account_sse(app);
    Ok(view)
}

#[tauri::command]
async fn account_login(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    username: String,
    password: String,
    device_name: String,
) -> Result<AccountSessionView, String> {
    let account = state.account.clone();
    let sess = account.login(&username, &password, &device_name).await?;
    save_stored_session(&state.data_dir, &sess)?;
    let view = sess.to_view();
    if let Ok(mut g) = state.account_session.lock() {
        *g = Some(sess);
    }
    start_account_sse(app);
    Ok(view)
}

#[tauri::command]
async fn account_logout(state: tauri::State<'_, AppState>) -> Result<(), String> {
    let token = current_session_snapshot(&state).map(|s| s.token);
    invalidate_session(&state);
    if let Some(tok) = token {
        state.account.logout(&tok).await;
    }
    Ok(())
}

#[tauri::command]
async fn account_sync_library(
    state: tauri::State<'_, AppState>,
) -> Result<AccountSyncPayload, String> {
    let Some(sess) = current_session_snapshot(&state) else {
        return Err("Belum masuk ke akun.".into());
    };
    let res = state.account.sync_library(&sess.token, &sess.username).await;
    handle_account_result(&state, res)
}

#[tauri::command]
async fn account_get_stats(state: tauri::State<'_, AppState>) -> Result<AccountStats, String> {
    let Some(sess) = current_session_snapshot(&state) else {
        return Err("Belum masuk ke akun.".into());
    };
    let res = state.account.get_stats(&sess.token).await;
    handle_account_result(&state, res)
}

#[tauri::command]
async fn account_save_favorite(
    state: tauri::State<'_, AppState>,
    track: Track,
) -> Result<(), String> {
    let Some(sess) = current_session_snapshot(&state) else {
        return Ok(());
    };
    let res = state.account.save_favorite_track(&sess.token, &track).await;
    handle_account_result(&state, res)
}

#[tauri::command]
async fn account_remove_favorite(
    state: tauri::State<'_, AppState>,
    track_id: String,
) -> Result<(), String> {
    let Some(sess) = current_session_snapshot(&state) else {
        return Ok(());
    };
    let res = state.account.remove_favorite_track(&sess.token, &track_id).await;
    handle_account_result(&state, res)
}

#[tauri::command]
async fn account_save_album(
    state: tauri::State<'_, AppState>,
    album: AlbumSummary,
) -> Result<(), String> {
    let Some(sess) = current_session_snapshot(&state) else {
        return Ok(());
    };
    let res = state.account.save_album(&sess.token, &album).await;
    handle_account_result(&state, res)
}

#[tauri::command]
async fn account_remove_album(
    state: tauri::State<'_, AppState>,
    album_id: String,
) -> Result<(), String> {
    let Some(sess) = current_session_snapshot(&state) else {
        return Ok(());
    };
    let res = state.account.remove_album(&sess.token, &album_id).await;
    handle_account_result(&state, res)
}

#[tauri::command]
async fn account_save_artist(
    state: tauri::State<'_, AppState>,
    artist: ArtistSummary,
) -> Result<(), String> {
    let Some(sess) = current_session_snapshot(&state) else {
        return Ok(());
    };
    let res = state.account.save_artist(&sess.token, &artist).await;
    handle_account_result(&state, res)
}

#[tauri::command]
async fn account_remove_artist(
    state: tauri::State<'_, AppState>,
    artist_id: String,
) -> Result<(), String> {
    let Some(sess) = current_session_snapshot(&state) else {
        return Ok(());
    };
    let res = state.account.remove_artist(&sess.token, &artist_id).await;
    handle_account_result(&state, res)
}

#[tauri::command]
async fn account_create_playlist(
    state: tauri::State<'_, AppState>,
    name: String,
    description: Option<String>,
    image: Option<String>,
) -> Result<Playlist, String> {
    let Some(sess) = current_session_snapshot(&state) else {
        return Err("Belum masuk ke akun.".into());
    };
    let res = state
        .account
        .create_playlist(
            &sess.token,
            &name,
            description.as_deref(),
            image.as_deref(),
            &sess.username,
        )
        .await;
    handle_account_result(&state, res)
}

#[tauri::command]
async fn account_rename_playlist(
    state: tauri::State<'_, AppState>,
    playlist_id: String,
    name: String,
) -> Result<(), String> {
    account_update_playlist(state, playlist_id, Some(name), None, None, None).await
}

#[tauri::command]
async fn account_update_playlist(
    state: tauri::State<'_, AppState>,
    playlist_id: String,
    name: Option<String>,
    description: Option<String>,
    image: Option<String>,
    clear_image: Option<bool>,
) -> Result<(), String> {
    let Some(sess) = current_session_snapshot(&state) else {
        return Ok(());
    };
    let img_patch: Option<Option<&str>> = if clear_image.unwrap_or(false) {
        Some(None)
    } else {
        image.as_deref().map(Some)
    };
    let res = state
        .account
        .update_playlist(
            &sess.token,
            &playlist_id,
            name.as_deref(),
            description.as_deref(),
            img_patch,
        )
        .await;
    handle_account_result(&state, res)
}

#[tauri::command]
async fn account_reorder_playlist_tracks(
    state: tauri::State<'_, AppState>,
    playlist_id: String,
    range_start: usize,
    range_length: usize,
    insert_before: usize,
) -> Result<(), String> {
    let Some(sess) = current_session_snapshot(&state) else {
        return Ok(());
    };
    let res = state
        .account
        .reorder_playlist_tracks(
            &sess.token,
            &playlist_id,
            range_start,
            range_length,
            insert_before,
        )
        .await;
    handle_account_result(&state, res)
}

#[tauri::command]
async fn account_delete_playlist(
    state: tauri::State<'_, AppState>,
    playlist_id: String,
) -> Result<(), String> {
    let Some(sess) = current_session_snapshot(&state) else {
        return Ok(());
    };
    let res = state.account.delete_playlist(&sess.token, &playlist_id).await;
    handle_account_result(&state, res)
}

#[tauri::command]
async fn account_add_playlist_track(
    state: tauri::State<'_, AppState>,
    playlist_id: String,
    track: Track,
) -> Result<(), String> {
    let Some(sess) = current_session_snapshot(&state) else {
        return Ok(());
    };
    let res = state
        .account
        .add_track_to_playlist(&sess.token, &playlist_id, &track)
        .await;
    handle_account_result(&state, res)
}

#[tauri::command]
async fn account_remove_playlist_track(
    state: tauri::State<'_, AppState>,
    playlist_id: String,
    track_id: String,
) -> Result<(), String> {
    let Some(sess) = current_session_snapshot(&state) else {
        return Ok(());
    };
    let res = state
        .account
        .remove_track_from_playlist(&sess.token, &playlist_id, &track_id)
        .await;
    handle_account_result(&state, res)
}

#[tauri::command]
async fn account_record_history(
    state: tauri::State<'_, AppState>,
    event_id: String,
    track: Track,
    played_at: i64,
) -> Result<(), String> {
    let Some(sess) = current_session_snapshot(&state) else {
        return Ok(());
    };
    let res = state
        .account
        .record_history(&sess.token, &event_id, &track, played_at)
        .await;
    handle_account_result(&state, res)
}

#[tauri::command]
async fn account_clear_history(state: tauri::State<'_, AppState>) -> Result<(), String> {
    let Some(sess) = current_session_snapshot(&state) else {
        return Ok(());
    };
    let res = state.account.clear_history(&sess.token).await;
    handle_account_result(&state, res)
}

#[tauri::command]
async fn account_get_devices(
    state: tauri::State<'_, AppState>,
) -> Result<Vec<AccountDevice>, String> {
    let Some(sess) = current_session_snapshot(&state) else {
        return Ok(Vec::new());
    };
    let res = state.account.get_devices(&sess.token).await;
    handle_account_result(&state, res)
}

#[tauri::command]
async fn account_rename_device(
    state: tauri::State<'_, AppState>,
    device_id: String,
    name: String,
) -> Result<String, String> {
    let Some(mut sess) = current_session_snapshot(&state) else {
        return Err("Belum masuk ke akun.".into());
    };
    let res = state
        .account
        .rename_device(&sess.token, &device_id, &name)
        .await;
    let clean = handle_account_result(&state, res)?;
    if sess.device_id == device_id {
        sess.device_name = clean.clone();
        let _ = save_stored_session(&state.data_dir, &sess);
        if let Ok(mut g) = state.account_session.lock() {
            *g = Some(sess);
        }
    }
    Ok(clean)
}

#[tauri::command]
async fn account_revoke_device(
    state: tauri::State<'_, AppState>,
    device_id: String,
) -> Result<(), String> {
    let Some(sess) = current_session_snapshot(&state) else {
        return Err("Belum masuk ke akun.".into());
    };
    let is_self = sess.device_id == device_id;
    let res = state.account.revoke_device(&sess.token, &device_id).await;
    handle_account_result(&state, res)?;
    if is_self {
        invalidate_session(&state);
    }
    Ok(())
}

#[tauri::command]
async fn account_get_player(
    state: tauri::State<'_, AppState>,
) -> Result<AccountPlayerSnapshot, String> {
    let Some(sess) = current_session_snapshot(&state) else {
        return Err("Belum masuk ke akun.".into());
    };
    let res = state.account.get_player(&sess.token).await;
    handle_account_result(&state, res)
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn account_push_player(
    state: tauri::State<'_, AppState>,
    revision: i64,
    track: Track,
    youtube_id: String,
    position_ms: i64,
    playing: bool,
    queue: Vec<Track>,
    volume: Option<f64>,
    shuffle: Option<bool>,
    repeat: Option<String>,
    radio_seed: Option<Track>,
) -> Result<AccountPlayerSnapshot, String> {
    let Some(sess) = current_session_snapshot(&state) else {
        return Err("Belum masuk ke akun.".into());
    };
    let res = state
        .account
        .push_player(
            &sess.token,
            revision,
            &track,
            &youtube_id,
            position_ms,
            playing,
            &queue,
            volume.unwrap_or(1.0),
            shuffle.unwrap_or(false),
            repeat.as_deref().unwrap_or("off"),
            radio_seed.as_ref(),
        )
        .await;
    handle_account_result(&state, res)
}

#[tauri::command]
async fn account_remote_edit(
    state: tauri::State<'_, AppState>,
    revision: i64,
    device_id: String,
    queue: Option<Vec<Track>>,
    radio_seed: Option<Track>,
) -> Result<AccountPlayerSnapshot, String> {
    let sess = current_session_snapshot(&state).ok_or("Belum masuk ke akun.")?;
    state.account.remote_edit(&sess.token, revision, &device_id, queue.as_deref(), radio_seed.as_ref()).await
}

#[tauri::command]
async fn account_set_playing(state: tauri::State<'_, AppState>, revision: i64, device_id: String, playing: bool) -> Result<AccountPlayerSnapshot, String> {
    let sess = current_session_snapshot(&state).ok_or("Belum masuk ke akun.")?;
    state.account.set_playing(&sess.token, revision, &device_id, playing).await
}

#[tauri::command]
async fn account_select_track(state: tauri::State<'_, AppState>, revision: i64, device_id: String, track: Track, queue: Vec<Track>) -> Result<AccountPlayerSnapshot, String> {
    let sess = current_session_snapshot(&state).ok_or("Belum masuk ke akun.")?;
    state.account.select_track(&sess.token, revision, &device_id, &track, &queue).await
}

#[tauri::command]
async fn account_transfer_device(
    state: tauri::State<'_, AppState>,
    revision: i64,
    device_id: String,
) -> Result<AccountPlayerSnapshot, String> {
    let Some(sess) = current_session_snapshot(&state) else {
        return Err("Belum masuk ke akun.".into());
    };
    let res = state
        .account
        .transfer_device(&sess.token, revision, &device_id)
        .await;
    handle_account_result(&state, res)
}

pub fn run() {
    let data_dir = resolve_data_dir();
    let settings_path = data_dir.join("desktop_settings.json");
    let initial_settings: DesktopSettings = read_json_file(&settings_path);
    let initial_account_session = load_stored_session(&data_dir);

    let innertube = InnerTubeClient::new();
    let innertube_for_setup = innertube.clone();

    let app_state = AppState {
        account: AccountClient::new(),
        account_session: Mutex::new(initial_account_session),
        account_sse_task: Mutex::new(None),
        innertube,
        spotify: SpotifyClient::new(),
        lyrics: LyricsClient::new(),
        data_dir,
        settings: Mutex::new(initial_settings),
        discord_client: Arc::new(Mutex::new(None)),
        is_exiting: AtomicBool::new(false),
        pre_mini_bounds: Mutex::new(None),
    };

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.show();
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .manage(app_state)
        .setup(move |app| {
            let app_icon = tauri::image::Image::from_bytes(include_bytes!("../icons/128x128.png"))?;
            if let Some(window) = app.get_webview_window("main") {
                window.set_icon(app_icon.clone())?;
            }

            // Start local Rust audio streaming proxy
            tauri::async_runtime::spawn(async move {
                innertube_for_setup.start_audio_proxy().await;
            });
            start_account_sse(app.handle().clone());

            // Build native System Tray menu
            let open_item = MenuItem::with_id(app, "open", "Buka Blexsy", true, None::<&str>)?;
            let sep1 = PredefinedMenuItem::separator(app)?;
            let play_item = MenuItem::with_id(app, "play_pause", "Putar / Jeda", true, None::<&str>)?;
            let next_item = MenuItem::with_id(app, "next", "Lagu Berikutnya", true, None::<&str>)?;
            let prev_item = MenuItem::with_id(app, "prev", "Lagu Sebelumnya", true, None::<&str>)?;
            let sep2 = PredefinedMenuItem::separator(app)?;
            let quit_item = MenuItem::with_id(app, "quit", "Keluar dari Blexsy", true, None::<&str>)?;

            let tray_menu = Menu::with_items(
                app,
                &[
                    &open_item,
                    &sep1,
                    &play_item,
                    &next_item,
                    &prev_item,
                    &sep2,
                    &quit_item,
                ],
            )?;

            let tray_builder = TrayIconBuilder::with_id("main-tray")
                .icon(app_icon)
                .menu(&tray_menu)
                .tooltip("Blexsy Music")
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open" => {
                        if let Some(w) = app.get_webview_window("main") {
                            let _ = w.show();
                            let _ = w.unminimize();
                            let _ = w.set_focus();
                        }
                    }
                    "play_pause" => {
                        let _ = app.emit("tray-command", "play-pause");
                    }
                    "next" => {
                        let _ = app.emit("tray-command", "next");
                    }
                    "prev" => {
                        let _ = app.emit("tray-command", "prev");
                    }
                    "quit" => {
                        request_graceful_exit(app);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let app = tray.app_handle();
                        if let Some(w) = app.get_webview_window("main") {
                            let _ = w.show();
                            let _ = w.unminimize();
                            let _ = w.set_focus();
                        }
                    }
                });

            let _ = tray_builder.build(app);

            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() != "main" {
                return;
            }
            if let WindowEvent::CloseRequested { api, .. } = event {
                let app = window.app_handle();
                let close_to_tray = app
                    .try_state::<AppState>()
                    .and_then(|st| st.settings.lock().ok().map(|s| s.close_to_tray))
                    .unwrap_or(true);
                if close_to_tray {
                    api.prevent_close();
                    let _ = window.hide();
                } else {
                    api.prevent_close();
                    request_graceful_exit(app);
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_home_feed,
            search_catalog,
            search_suggest,
            get_browse_categories,
            get_genre_page,
            get_artist_detail,
            get_album_detail,
            get_playlist_detail,
            resolve_track_stream,
            get_radio_tracks,
            get_lyrics,
            translate_lyrics,
            get_track_credits,
            load_library,
            save_library,
            load_settings,
            save_settings,
            load_playback_snapshot,
            save_playback_snapshot,
            load_downloads,
            download_track,
            delete_download,
            open_downloads_folder,
            get_data_dir_path,
            check_app_update,
            open_external_url,
            clear_app_cache,
            update_discord_rpc,
            set_tray_tooltip,
            set_mini_player_mode,
            confirm_app_exit,
            account_default_device_name,
            account_get_session,
            account_update_profile_name,
            account_update_profile,
            account_upload_avatar,
            account_delete_avatar,
            account_change_password,
            account_delete_account,
            account_register,
            account_login,
            account_logout,
            account_sync_library,
            account_get_stats,
            account_save_favorite,
            account_remove_favorite,
            account_save_album,
            account_remove_album,
            account_save_artist,
            account_remove_artist,
            account_create_playlist,
            account_rename_playlist,
            account_update_playlist,
            account_reorder_playlist_tracks,
            account_delete_playlist,
            account_add_playlist_track,
            account_remove_playlist_track,
            account_record_history,
            account_clear_history,
            account_get_devices,
            account_rename_device,
            account_revoke_device,
            account_get_player,
            account_push_player,
            account_select_track,
            account_set_playing,
            account_remote_edit,
            account_transfer_device,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Blexsy Tauri application");
}

#[cfg(test)]
mod download_helper_tests {
    use super::{
        append_range_param, clamp_discord_text, compute_discord_timestamps, is_newer_version,
        parse_github_release_json, sanitize_download_filename, sanitize_tray_tooltip,
        strip_windows_verbatim_prefix, valid_discord_image_url, validate_github_release_url,
    };
    use std::path::Path;

    #[test]
    fn sanitizes_discord_rpc_fields_and_timestamps() {
        assert_eq!(clamp_discord_text("X", "Fallback"), "X ");
        assert_eq!(clamp_discord_text("   ", "Blexsy Music"), "Blexsy Music");
        let long = "a".repeat(200);
        let clamped = clamp_discord_text(&long, "Fallback");
        assert!(clamped.len() <= 128 && clamped.ends_with('…'));

        assert_eq!(valid_discord_image_url(Some("")), None);
        assert_eq!(valid_discord_image_url(Some("blexsy_logo")), None);
        assert_eq!(
            valid_discord_image_url(Some("https://i.scdn.co/image/abc")),
            Some("https://i.scdn.co/image/abc")
        );

        let (start, end) = compute_discord_timestamps(1_700_000_030_000, 30_000, 180_000);
        assert_eq!(start, 1_700_000_000_000);
        assert_eq!(end, Some(1_700_000_180_000));
    }

    #[test]
    fn sanitizes_windows_unsafe_and_reserved_filenames() {
        assert_eq!(
            sanitize_download_filename("AC/DC", "Back: In *Black*?", "m4a"),
            "AC_DC - Back_ In _Black__.m4a"
        );
        assert_eq!(sanitize_download_filename("", "CON", "webm"), "CON_.webm");
        assert_eq!(sanitize_download_filename("", "   ...  ", "mp3"), "Blexsy Track.m4a");
    }

    #[test]
    fn appends_range_param_with_proper_separator() {
        assert_eq!(
            append_range_param("https://example.com/videoplayback?itag=140", 0, 524287),
            "https://example.com/videoplayback?itag=140&range=0-524287"
        );
        assert_eq!(
            append_range_param("https://example.com/audio", 10, 20),
            "https://example.com/audio?range=10-20"
        );
    }

    #[test]
    fn strips_windows_verbatim_prefix_for_explorer() {
        assert_eq!(
            strip_windows_verbatim_prefix(Path::new(r"\\?\C:\Users\me\Music\Blexsy\A - B.m4a")),
            r"C:\Users\me\Music\Blexsy\A - B.m4a"
        );
        assert_eq!(
            strip_windows_verbatim_prefix(Path::new(r"\\?\UNC\server\share\song.m4a")),
            r"\\server\share\song.m4a"
        );
        assert_eq!(
            strip_windows_verbatim_prefix(Path::new(r"C:\Users\me\Music\song.m4a")),
            r"C:\Users\me\Music\song.m4a"
        );
    }

    #[test]
    fn compares_release_semver_tags_accurately() {
        assert!(is_newer_version("1.0.6", "1.0.7"));
        assert!(is_newer_version("1.0.6", "v1.0.10"));
        assert!(is_newer_version("1.0.6", "1.1.0"));
        assert!(is_newer_version("1.0.6-beta.1", "1.0.6"));
        assert!(!is_newer_version("1.0.6", "1.0.6"));
        assert!(!is_newer_version("1.0.6", "v1.0.5"));
        assert!(!is_newer_version("1.0.6", "1.0.6-rc.1"));
        assert!(!is_newer_version("1.0.6", "invalid-tag"));
    }

    #[test]
    fn parses_github_release_and_validates_urls() {
        let payload = serde_json::json!({
            "tag_name": "v1.0.7",
            "name": "Blexsy 1.0.7",
            "html_url": "https://github.com/ariblekk/blexsy-music/releases/tag/v1.0.7",
            "body": "Perbaikan update checker",
            "published_at": "2026-11-29T00:00:00Z",
            "assets": [
                {
                    "name": "Blexsy_1.0.7_x64-setup.exe",
                    "browser_download_url": "https://github.com/ariblekk/blexsy-music/releases/download/v1.0.7/Blexsy_1.0.7_x64-setup.exe"
                },
                {
                    "name": "blexsy-1.0.7.apk",
                    "browser_download_url": "https://github.com/ariblekk/blexsy-music/releases/download/v1.0.7/blexsy-1.0.7.apk"
                }
            ]
        });
        let info = parse_github_release_json("1.0.6", &payload).unwrap();
        assert!(info.has_update);
        assert_eq!(info.latest_version, "1.0.7");
        assert_eq!(
            info.release_url,
            "https://github.com/ariblekk/blexsy-music/releases/tag/v1.0.7"
        );
        if cfg!(target_os = "windows") {
            assert!(info.download_url.ends_with(".exe"));
        }
        assert!(validate_github_release_url("https://evil.example/a.exe").is_none());
        assert!(validate_github_release_url(
            "https://github.com/ariblekk/blexsy-music/releases/tag/1.0.7&calc"
        )
        .is_none());
    }

    #[test]
    fn sanitizes_tray_tooltip_text() {
        assert_eq!(sanitize_tray_tooltip("   "), "Blexsy Music");
        assert_eq!(
            sanitize_tray_tooltip("Blexsy — Song\nArtist"),
            "Blexsy — Song Artist"
        );
        assert_eq!(sanitize_tray_tooltip(&"a".repeat(200)).len(), 120);
    }
}
