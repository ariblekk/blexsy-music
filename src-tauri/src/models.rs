use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Track {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub artist: String,
    #[serde(default)]
    pub album: String,
    #[serde(default)]
    pub duration_ms: Option<i64>,
    #[serde(default)]
    pub image: Option<String>,
    #[serde(default)]
    pub rank: Option<i32>,
    #[serde(default)]
    pub rank_status: Option<String>,
    #[serde(default)]
    pub album_id: Option<String>,
    #[serde(default)]
    pub artist_ids: Vec<String>,
    #[serde(default)]
    pub youtube_id: Option<String>,
    #[serde(default = "default_true")]
    pub is_playable: bool,
    #[serde(default)]
    pub queue_entry_id: Option<String>,
    #[serde(default)]
    pub queue_tier: Option<String>,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ArtistSummary {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub image: Option<String>,
    #[serde(default)]
    pub subscribers: Option<String>,
    #[serde(default)]
    pub channel_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AlbumSummary {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub artist: String,
    #[serde(default)]
    pub year: Option<String>,
    #[serde(default)]
    pub image: Option<String>,
    #[serde(default)]
    pub r#type: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Playlist {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub tracks: Vec<Track>,
    #[serde(default)]
    pub cover_image: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub author: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ChartFeed {
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub subtitle: Option<String>,
    #[serde(default)]
    pub tracks: Vec<Track>,
    #[serde(default)]
    pub trending: Vec<Track>,
    #[serde(default)]
    pub popular_artists: Vec<ArtistSummary>,
    #[serde(default)]
    pub popular_albums: Vec<AlbumSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct HomeSection {
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub tracks: Vec<Track>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct HomeFeedData {
    pub chart_feed: ChartFeed,
    pub dynamic_sections: Vec<HomeSection>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SearchResultData {
    pub tracks: Vec<Track>,
    pub artists: Vec<ArtistSummary>,
    pub albums: Vec<AlbumSummary>,
    pub playlists: Vec<Playlist>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct TopCity {
    pub city: String,
    pub country: String,
    pub region: Option<String>,
    pub number_of_listeners: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ExternalLink {
    pub name: String,
    pub url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct PinnedPick {
    pub title: String,
    pub subtitle: Option<String>,
    pub comment: Option<String>,
    pub r#type: Option<String>,
    pub id: Option<String>,
    pub image: Option<String>,
    pub background_image: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ArtistDetail {
    pub id: String,
    pub name: String,
    pub image: Option<String>,
    pub banner: Option<String>,
    pub gallery: Vec<String>,
    pub verified: bool,
    pub monthly_listeners: Option<i64>,
    pub followers: Option<i64>,
    pub world_rank: Option<i32>,
    pub biography: Option<String>,
    pub top_tracks: Vec<Track>,
    pub albums: Vec<AlbumSummary>,
    pub singles_and_eps: Vec<AlbumSummary>,
    pub similar_artists: Vec<ArtistSummary>,
    pub top_cities: Vec<TopCity>,
    pub external_links: Vec<ExternalLink>,
    pub pinned_pick: Option<PinnedPick>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AlbumDetail {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub artist_id: Option<String>,
    pub year: Option<String>,
    pub label: Option<String>,
    pub image: Option<String>,
    pub tracks: Vec<Track>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct PlaylistDetail {
    pub id: String,
    pub name: String,
    pub description: Option<String>,
    pub owner: Option<String>,
    pub image: Option<String>,
    pub followers: Option<i64>,
    pub tracks: Vec<Track>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct CreditPerson {
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct CreditRole {
    pub title: String,
    pub people: Vec<CreditPerson>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct TrackCredits {
    pub track_id: String,
    pub title: String,
    pub roles: Vec<CreditRole>,
    pub sources: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct BrowseCategory {
    pub id: String,
    pub title: String,
    pub color: Option<String>,
    pub image_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct GenrePlaylistItem {
    pub id: String,
    pub title: String,
    pub description: Option<String>,
    pub image_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct GenreSection {
    pub title: String,
    pub items: Vec<GenrePlaylistItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct GenrePage {
    pub id: String,
    pub title: String,
    pub subtitle: Option<String>,
    pub sections: Vec<GenreSection>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct LyricWord {
    pub time_ms: i64,
    pub text: String,
    pub end_ms: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct LyricLine {
    pub time_ms: i64,
    pub text: String,
    #[serde(default)]
    pub words: Vec<LyricWord>,
    pub sung_until_ms: Option<i64>,
    pub background_text: Option<String>,
    #[serde(default)]
    pub background_words: Vec<LyricWord>,
    #[serde(default = "default_alignment")]
    pub alignment: String,
    #[serde(default)]
    pub is_gap: bool,
    pub translated_text: Option<String>,
}

fn default_alignment() -> String {
    "START".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct LyricsResult {
    pub lyrics: String,
    pub source: String,
    pub is_synced: bool,
    #[serde(default)]
    pub has_word_sync: bool,
    pub lines: Vec<LyricLine>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct RadioBatchResult {
    pub tracks: Vec<Track>,
    pub continuation: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct LibrarySnapshot {
    #[serde(default)]
    pub favorites: Vec<Track>,
    #[serde(default)]
    pub playlists: Vec<Playlist>,
    #[serde(default)]
    pub recent: Vec<Track>,
    #[serde(default)]
    pub counts: HashMap<String, i32>,
    #[serde(default)]
    pub followed_artists: Vec<ArtistSummary>,
    #[serde(default)]
    pub saved_albums: Vec<AlbumSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopSettings {
    #[serde(default = "default_true")]
    pub close_to_tray: bool,
    #[serde(default)]
    pub minimize_to_tray: bool,
    #[serde(default = "default_true")]
    pub discord_rpc_enabled: bool,
    #[serde(default)]
    pub discord_client_id: String,
    #[serde(default = "default_volume")]
    pub player_volume: f32,
    #[serde(default = "default_true")]
    pub audio_normalization: bool,
    #[serde(default)]
    pub eq_enabled: bool,
    #[serde(default = "default_eq_preset")]
    pub eq_preset: String,
    #[serde(default = "default_eq_bands")]
    pub eq_bands: Vec<f32>,
    #[serde(default = "default_true")]
    pub autoplay_enabled: bool,
    #[serde(default = "default_win_w")]
    pub window_width_dp: i32,
    #[serde(default = "default_win_h")]
    pub window_height_dp: i32,
    #[serde(default)]
    pub window_x: Option<i32>,
    #[serde(default)]
    pub window_y: Option<i32>,
    #[serde(default)]
    pub window_maximized: bool,
}

fn default_volume() -> f32 {
    0.8
}
fn default_eq_preset() -> String {
    "Flat".to_string()
}
fn default_eq_bands() -> Vec<f32> {
    vec![0.0; 10]
}
fn default_win_w() -> i32 {
    1240
}
fn default_win_h() -> i32 {
    800
}

impl Default for DesktopSettings {
    fn default() -> Self {
        Self {
            close_to_tray: true,
            minimize_to_tray: false,
            discord_rpc_enabled: true,
            discord_client_id: String::new(),
            player_volume: 0.8,
            audio_normalization: true,
            eq_enabled: false,
            eq_preset: default_eq_preset(),
            eq_bands: default_eq_bands(),
            autoplay_enabled: true,
            window_width_dp: 1240,
            window_height_dp: 800,
            window_x: None,
            window_y: None,
            window_maximized: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct DownloadedTrack {
    pub track: Track,
    pub file_path: String,
    pub file_name: String,
    pub size_bytes: u64,
    pub downloaded_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct PlaybackSnapshot {
    pub last_track: Option<Track>,
    #[serde(default)]
    pub last_queue: Vec<Track>,
    #[serde(default)]
    pub last_position_ms: i64,
    #[serde(default = "default_context_source")]
    pub last_queue_source: String,
    pub last_context_title: Option<String>,
    #[serde(default)]
    pub last_radio_seed: Option<Track>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AccountSessionView {
    pub user_id: String,
    pub username: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub avatar_url: Option<String>,
    #[serde(default)]
    pub avatar_seed: Option<String>,
    pub created_at: i64,
    pub device_id: String,
    pub device_name: String,
    pub expires_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AccountTopTrack {
    pub track: Track,
    pub play_count: i64,
    pub last_played: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AccountTopArtist {
    pub name: String,
    pub play_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AccountStats {
    pub total_plays: i64,
    #[serde(default)]
    pub top_tracks: Vec<AccountTopTrack>,
    #[serde(default)]
    pub top_artists: Vec<AccountTopArtist>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AccountSyncPayload {
    pub playlists: Vec<Playlist>,
    pub history: Vec<Track>,
    #[serde(default)]
    pub favorites: Option<Vec<Track>>,
    #[serde(default)]
    pub saved_albums: Option<Vec<AlbumSummary>>,
    #[serde(default)]
    pub followed_artists: Option<Vec<ArtistSummary>>,
    #[serde(default)]
    pub stats: Option<AccountStats>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AccountDevice {
    pub id: String,
    pub name: String,
    pub last_seen: i64,
    pub online: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AccountPlayerState {
    #[serde(default)]
    pub selection: bool,
    #[serde(default)]
    pub transport: bool,
    #[serde(default)]
    pub remote_queue: bool,
    #[serde(default)]
    pub remote_radio: bool,
    #[serde(default)]
    pub radio_enabled: bool,
    #[serde(default)]
    pub radio_seed: Option<Track>,
    pub track: Track,
    pub youtube_id: String,
    pub position_ms: i64,
    pub playing: bool,
    pub queue: Vec<Track>,
    #[serde(default = "default_player_volume")]
    pub volume: f64,
    #[serde(default)]
    pub shuffle: bool,
    #[serde(default = "default_repeat_off")]
    pub repeat: String,
}

fn default_player_volume() -> f64 {
    1.0
}

fn default_repeat_off() -> String {
    "off".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AccountPlayerSnapshot {
    pub device_id: Option<String>,
    pub revision: i64,
    pub state: Option<AccountPlayerState>,
    pub updated_at: i64,
    pub server_time: i64,
    #[serde(default)]
    pub conflict: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AccountSseEvent {
    pub event: String,
    pub player: Option<AccountPlayerSnapshot>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppUpdateInfo {
    pub current_version: String,
    pub latest_version: String,
    pub has_update: bool,
    pub release_name: String,
    pub release_url: String,
    pub download_url: String,
    pub notes: String,
    pub published_at: String,
}

fn default_context_source() -> String {
    "CONTEXT".to_string()
}

#[cfg(test)]
mod radio_settings_tests {
    use super::*;

    #[test]
    fn legacy_settings_and_snapshot_remain_readable() {
        let settings: DesktopSettings = serde_json::from_str("{}").unwrap();
        assert!(settings.autoplay_enabled);
        assert!(!settings.eq_enabled);
        assert_eq!(settings.eq_preset, "Flat");
        assert_eq!(settings.eq_bands.len(), 10);
        let disabled: DesktopSettings = serde_json::from_str(r#"{"autoplayEnabled":false}"#).unwrap();
        assert!(!disabled.autoplay_enabled);
        let snapshot: PlaybackSnapshot = serde_json::from_str("{}").unwrap();
        assert!(snapshot.last_radio_seed.is_none());
    }
}
