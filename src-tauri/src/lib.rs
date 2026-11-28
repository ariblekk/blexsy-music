pub mod innertube;
pub mod lyrics;
pub mod models;
pub mod spotify;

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

pub struct AppState {
    pub innertube: InnerTubeClient,
    pub spotify: SpotifyClient,
    pub lyrics: LyricsClient,
    pub data_dir: PathBuf,
    pub settings: Mutex<DesktopSettings>,
    pub discord_client: Arc<Mutex<Option<(String, DiscordIpcClient)>>>,
    pub is_exiting: AtomicBool,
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
    Ok(state.lyrics.fetch_lyrics(&track).await)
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

#[tauri::command]
fn confirm_app_exit(app: AppHandle) {
    finish_app_exit(&app);
}

pub fn run() {
    let data_dir = resolve_data_dir();
    let settings_path = data_dir.join("desktop_settings.json");
    let initial_settings: DesktopSettings = read_json_file(&settings_path);

    let innertube = InnerTubeClient::new();
    let innertube_for_setup = innertube.clone();

    let app_state = AppState {
        innertube,
        spotify: SpotifyClient::new(),
        lyrics: LyricsClient::new(),
        data_dir,
        settings: Mutex::new(initial_settings),
        discord_client: Arc::new(Mutex::new(None)),
        is_exiting: AtomicBool::new(false),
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
            // Start local Rust audio streaming proxy
            tauri::async_runtime::spawn(async move {
                innertube_for_setup.start_audio_proxy().await;
            });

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

            let mut tray_builder = TrayIconBuilder::new()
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

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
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
            clear_app_cache,
            update_discord_rpc,
            confirm_app_exit,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Blexsy Tauri application");
}

#[cfg(test)]
mod download_helper_tests {
    use super::{
        append_range_param, clamp_discord_text, compute_discord_timestamps,
        sanitize_download_filename, strip_windows_verbatim_prefix, valid_discord_image_url,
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
}
