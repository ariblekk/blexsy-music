import type {
  AccountPlayerSnapshot,
  AccountSessionView,
  AccountSyncPayload,
  AlbumSummary,
  ArtistSummary,
  LibrarySnapshot,
  Playlist,
  Track,
} from "@/types";

const SPOTIFY_ID_RE = /^[A-Za-z0-9]{22}$/;
const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;

export function isCloudPlaylistId(id: string): boolean {
  return Boolean(id) && !id.startsWith("pl-") && !id.startsWith("sp-") && id !== "favorites";
}

export function isSpotifyCatalogId(id: string): boolean {
  return SPOTIFY_ID_RE.test(id);
}

export function isSyncableTrackId(id: string): boolean {
  return SPOTIFY_ID_RE.test(id) || YOUTUBE_ID_RE.test(id);
}

export function resolveAccountAvatarUrl(
  session: AccountSessionView | null | undefined,
  fallbackName: string
): string {
  const custom = session?.avatarUrl?.trim();
  if (custom && custom.startsWith("https://")) return custom;
  const seed = session?.avatarSeed?.trim() || session?.name?.trim() || fallbackName.trim() || "Blexsy Listener";
  return `https://api.dicebear.com/9.x/notionists/svg?seed=${encodeURIComponent(seed)}&backgroundColor=b6e3f4,c0aede,d1d4f9,c5e1a5,ffd5dc`;
}

export function mergeAccountLibrary(
  local: LibrarySnapshot,
  cloud: AccountSyncPayload
): LibrarySnapshot {
  const cloudIds = new Set(cloud.playlists.map((p) => p.id));
  const localOnly: Playlist[] = local.playlists.filter(
    (p) => !isCloudPlaylistId(p.id) && !cloudIds.has(p.id)
  );
  const playlists = [...cloud.playlists, ...localOnly];

  const seenRecent = new Set<string>();
  const recent: Track[] = [];
  for (const track of [...cloud.history, ...local.recent]) {
    if (!track.id || seenRecent.has(track.id)) continue;
    seenRecent.add(track.id);
    recent.push(track);
    if (recent.length >= 40) break;
  }

  const favorites: Track[] =
    cloud.favorites != null
      ? (() => {
          const seenFavs = new Set<string>();
          const out: Track[] = [];
          const localOnlyFavs = local.favorites.filter((t) => !isSyncableTrackId(t.id));
          for (const track of [...cloud.favorites, ...localOnlyFavs]) {
            if (!track.id || seenFavs.has(track.id)) continue;
            seenFavs.add(track.id);
            out.push(track);
          }
          return out;
        })()
      : local.favorites;

  const saved_albums: AlbumSummary[] =
    cloud.savedAlbums != null
      ? (() => {
          const seenAlbums = new Set<string>();
          const out: AlbumSummary[] = [];
          const localOnlyAlbums = local.saved_albums.filter((a) => !isSpotifyCatalogId(a.id));
          for (const alb of [...cloud.savedAlbums, ...localOnlyAlbums]) {
            if (!alb.id || seenAlbums.has(alb.id)) continue;
            seenAlbums.add(alb.id);
            out.push(alb);
          }
          return out;
        })()
      : local.saved_albums;

  const followed_artists: ArtistSummary[] =
    cloud.followedArtists != null
      ? (() => {
          const seenArtists = new Set<string>();
          const out: ArtistSummary[] = [];
          const localOnlyArtists = (local.followed_artists || []).filter(
            (a) => !isSpotifyCatalogId(a.id)
          );
          for (const art of [...cloud.followedArtists, ...localOnlyArtists]) {
            if (!art.id || seenArtists.has(art.id)) continue;
            seenArtists.add(art.id);
            out.push(art);
          }
          return out;
        })()
      : local.followed_artists || [];

  const counts = { ...local.counts };
  for (const top of cloud.stats?.topTracks || []) {
    if (top.track?.id && top.playCount > (counts[top.track.id] || 0)) {
      counts[top.track.id] = top.playCount;
    }
  }

  return {
    ...local,
    playlists,
    recent,
    favorites,
    saved_albums,
    followed_artists,
    counts,
  };
}

export function computeSyncedPositionMs(
  snapshot: AccountPlayerSnapshot | null,
  nowUnixSecs = Math.floor(Date.now() / 1000)
): number {
  const state = snapshot?.state;
  if (!state) return 0;
  let pos = Math.max(0, state.positionMs || 0);
  if (state.playing && snapshot.updatedAt > 0) {
    const refTime = snapshot.serverTime > 0 ? snapshot.serverTime : nowUnixSecs;
    const elapsedMs = Math.max(0, refTime - snapshot.updatedAt) * 1000;
    pos += elapsedMs;
  }
  const dur = state.track.durationMs;
  if (dur && dur > 0) {
    return Math.min(pos, dur);
  }
  return pos;
}

export function pausedAccountPlayback(snap: AccountPlayerSnapshot, recent?: Track | null) {
  const state = snap.state;
  if (!state?.track) return recent ? { queue: [recent], positionMs: 0 } : null;
  const track = { ...state.track, youtubeId: state.youtubeId || state.track.youtubeId };
  return { queue: [track, ...state.queue.filter(t => t.id !== track.id)], positionMs: computeSyncedPositionMs(snap) };
}

export function formatRelativeUnixTime(unixSecs: number, nowUnixSecs = Math.floor(Date.now() / 1000)): string {
  if (!unixSecs || unixSecs <= 0) return "Tidak diketahui";
  const diff = Math.max(0, nowUnixSecs - unixSecs);
  if (diff < 60) return "Baru saja";
  if (diff < 3600) return `${Math.floor(diff / 60)} menit lalu`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} jam lalu`;
  return `${Math.floor(diff / 86400)} hari lalu`;
}

export type RemotePlaybackAction = "pause_yield" | "takeover_play" | "none";

export function decideRemotePlaybackAction(params: {
  myDeviceId: string;
  isLocallyPlaying: boolean;
  prevSnapshot: AccountPlayerSnapshot | null;
  nextSnapshot: AccountPlayerSnapshot | null;
  lastPushedRevision: number;
}): RemotePlaybackAction {
  const { myDeviceId, isLocallyPlaying, prevSnapshot, nextSnapshot, lastPushedRevision } = params;
  if (!myDeviceId || !nextSnapshot) return "none";
  if (prevSnapshot && nextSnapshot.revision < prevSnapshot.revision) return "none";

  // Ownership, not the remote playing flag, decides which device is authoritative. But a
  // device that only holds a paused/dead ownership must not stop audio that is playing here —
  // that is what made a phone/desktop pause on its own after a stale or paused owner.
  if (
    isLocallyPlaying &&
    nextSnapshot.deviceId &&
    nextSnapshot.deviceId !== myDeviceId &&
    nextSnapshot.state?.playing === true
  ) {
    return "pause_yield";
  }

  if (!nextSnapshot.state || nextSnapshot.revision <= lastPushedRevision) return "none";

  // Another device explicitly transferred active playback to this device -> start playing here
  if (
    !isLocallyPlaying &&
    prevSnapshot !== null &&
    nextSnapshot.revision > prevSnapshot.revision &&
    nextSnapshot.deviceId === myDeviceId &&
    prevSnapshot.deviceId !== myDeviceId &&
    nextSnapshot.state.playing
  ) {
    return "takeover_play";
  }

  return "none";
}
