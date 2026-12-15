export type NavTab = "home" | "search" | "library" | "downloads" | "profile";

export type ScreenRoute =
  | { kind: "tab" }
  | { kind: "artist"; id: string }
  | { kind: "album"; id: string }
  | { kind: "playlist"; playlist: Playlist; isLocal: boolean }
  | { kind: "genre"; id: string; title: string };

export interface TrackContextMenu {
  x: number;
  y: number;
  track: Track;
  queueContext: Track[];
  playAsRadio?: boolean;
}

export interface Track {
  id: string;
  title: string;
  artist: string;
  album: string;
  durationMs?: number | null;
  image?: string | null;
  rank?: number | null;
  rankStatus?: string | null;
  albumId?: string | null;
  artistIds?: string[];
  youtubeId?: string | null;
  isPlayable?: boolean;
  queueEntryId?: string | null;
  queueTier?: "USER_QUEUE" | "CONTEXT" | "AUTOPLAY" | string | null;
}

export interface ArtistSummary {
  id: string;
  name: string;
  image?: string | null;
  subscribers?: string | null;
  channelId?: string | null;
}

export interface AlbumSummary {
  id: string;
  title: string;
  artist: string;
  year?: string | null;
  image?: string | null;
  type: string;
}

export interface Playlist {
  id: string;
  name: string;
  tracks: Track[];
  coverImage?: string | null;
  description?: string | null;
  author?: string | null;
}

export interface ChartFeed {
  title: string;
  subtitle?: string | null;
  tracks: Track[];
  trending: Track[];
  popularArtists: ArtistSummary[];
  popularAlbums: AlbumSummary[];
}

export interface HomeSection {
  title: string;
  tracks: Track[];
}

export interface HomeFeedData {
  chartFeed: ChartFeed;
  dynamicSections: HomeSection[];
}

export interface SearchResultData {
  tracks: Track[];
  artists: ArtistSummary[];
  albums: AlbumSummary[];
  playlists: Playlist[];
}

export interface TopCity {
  city: string;
  country: string;
  region?: string | null;
  numberOfListeners: number;
}

export interface ExternalLink {
  name: string;
  url: string;
}

export interface PinnedPick {
  title: string;
  subtitle?: string | null;
  comment?: string | null;
  type?: string | null;
  id?: string | null;
  image?: string | null;
  backgroundImage?: string | null;
}

export interface ArtistDetail {
  id: string;
  name: string;
  image?: string | null;
  banner?: string | null;
  gallery: string[];
  verified: boolean;
  monthlyListeners?: number | null;
  followers?: number | null;
  worldRank?: number | null;
  biography?: string | null;
  topTracks: Track[];
  albums: AlbumSummary[];
  singlesAndEps: AlbumSummary[];
  similarArtists: ArtistSummary[];
  topCities: TopCity[];
  externalLinks: ExternalLink[];
  pinnedPick?: PinnedPick | null;
}

export interface AlbumDetail {
  id: string;
  title: string;
  artist: string;
  artistId?: string | null;
  year?: string | null;
  label?: string | null;
  image?: string | null;
  tracks: Track[];
}

export interface PlaylistDetail {
  id: string;
  name: string;
  description?: string | null;
  owner?: string | null;
  image?: string | null;
  followers?: number | null;
  tracks: Track[];
}

export interface CreditPerson {
  name: string;
}

export interface CreditRole {
  title: string;
  people: CreditPerson[];
}

export interface TrackCredits {
  trackId: string;
  title: string;
  roles: CreditRole[];
  sources: string[];
}

export interface BrowseCategory {
  id: string;
  title: string;
  color?: string | null;
  imageUrl?: string | null;
}

export interface GenrePlaylistItem {
  id: string;
  title: string;
  description?: string | null;
  imageUrl?: string | null;
}

export interface GenreSection {
  title: string;
  items: GenrePlaylistItem[];
}

export interface GenrePage {
  id: string;
  title: string;
  subtitle?: string | null;
  sections: GenreSection[];
}

export interface LyricWord {
  timeMs: number;
  text: string;
  endMs?: number | null;
}

export interface LyricLine {
  timeMs: number;
  text: string;
  words?: LyricWord[];
  sungUntilMs?: number | null;
  backgroundText?: string | null;
  backgroundWords?: LyricWord[];
  alignment?: "START" | "END" | string;
  isGap?: boolean;
  translatedText?: string | null;
}

export interface LyricsResult {
  lyrics: string;
  source: string;
  isSynced: boolean;
  hasWordSync?: boolean;
  lines: LyricLine[];
}

export interface RadioBatchResult {
  tracks: Track[];
  continuation?: string | null;
}

export interface LibrarySnapshot {
  favorites: Track[];
  playlists: Playlist[];
  recent: Track[];
  counts: Record<string, number>;
  followed_artists: ArtistSummary[];
  saved_albums: AlbumSummary[];
}

export interface DesktopSettings {
  closeToTray: boolean;
  minimizeToTray: boolean;
  discordRpcEnabled: boolean;
  discordClientId: string;
  playerVolume: number;
  audioNormalization: boolean;
  eqEnabled?: boolean;
  eqPreset?: string;
  eqBands?: number[];
  autoplayEnabled: boolean;
  windowWidthDp: number;
  windowHeightDp: number;
  windowX?: number | null;
  windowY?: number | null;
  windowMaximized: boolean;
}

export interface DownloadedTrack {
  track: Track;
  filePath: string;
  fileName: string;
  sizeBytes: number;
  downloadedAt: number;
}

export interface DownloadJob {
  track: Track;
  downloadedBytes: number;
  totalBytes: number | null;
  percent: number;
  status: "resolving" | "downloading" | "saving" | "done" | "error";
  error?: string | null;
}

export interface DownloadProgressPayload {
  trackId: string;
  downloadedBytes: number;
  totalBytes: number | null;
  percent: number;
  status: "resolving" | "downloading" | "saving" | "done" | "error";
  error?: string | null;
}

export interface PlaybackSnapshot {
  lastTrack?: Track | null;
  lastQueue: Track[];
  lastPositionMs: number;
  lastQueueSource: "CONTEXT" | "RADIO";
  lastContextTitle?: string | null;
  lastRadioSeed?: Track | null;
}

export interface AccountSessionView {
  userId: string;
  username: string;
  name: string;
  avatarUrl?: string | null;
  avatarSeed?: string | null;
  createdAt: number;
  deviceId: string;
  deviceName: string;
  expiresAt: number;
}

export interface AccountTopTrack {
  track: Track;
  playCount: number;
  lastPlayed: number;
}

export interface AccountTopArtist {
  name: string;
  playCount: number;
}

export interface AccountStats {
  totalPlays: number;
  topTracks: AccountTopTrack[];
  topArtists: AccountTopArtist[];
}

export interface AccountSyncPayload {
  playlists: Playlist[];
  history: Track[];
  favorites?: Track[] | null;
  savedAlbums?: AlbumSummary[] | null;
  followedArtists?: ArtistSummary[] | null;
  stats?: AccountStats | null;
}

export interface AccountDevice {
  id: string;
  name: string;
  lastSeen: number;
  online: boolean;
}

export interface AccountPlayerState {
  selection?: boolean;
  transport?: boolean;
  remote_queue?: boolean;
  remote_radio?: boolean;
  radio_enabled?: boolean;
  radio_seed?: Track | null;
  track: Track;
  youtubeId: string;
  positionMs: number;
  playing: boolean;
  queue: Track[];
  volume?: number;
  shuffle?: boolean;
  repeat?: "off" | "track" | "context" | string;
}

export interface AccountPlayerSnapshot {
  deviceId?: string | null;
  revision: number;
  state?: AccountPlayerState | null;
  updatedAt: number;
  serverTime: number;
  conflict: boolean;
}

export interface AccountSseEvent {
  event: string;
  player?: AccountPlayerSnapshot | null;
}

export interface AppUpdateInfo {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  releaseName: string;
  releaseUrl: string;
  downloadUrl: string;
  notes: string;
  publishedAt: string;
}
