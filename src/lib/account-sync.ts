import type {
  AccountPlayerSnapshot,
  AccountSessionView,
  AccountSyncPayload,
  AlbumSummary,
  LibrarySnapshot,
  Playlist,
  Track,
} from "@/types";

export function isCloudPlaylistId(id: string): boolean {
  return Boolean(id) && !id.startsWith("pl-") && !id.startsWith("sp-") && id !== "favorites";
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

  const seenFavs = new Set<string>();
  const favorites: Track[] = [];
  for (const track of [...(cloud.favorites || []), ...local.favorites]) {
    if (!track.id || seenFavs.has(track.id)) continue;
    seenFavs.add(track.id);
    favorites.push(track);
  }

  const seenAlbums = new Set<string>();
  const saved_albums: AlbumSummary[] = [];
  for (const alb of [...(cloud.savedAlbums || []), ...local.saved_albums]) {
    if (!alb.id || seenAlbums.has(alb.id)) continue;
    seenAlbums.add(alb.id);
    saved_albums.push(alb);
  }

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
  if (!myDeviceId || !nextSnapshot || !nextSnapshot.state) return "none";
  if (nextSnapshot.revision <= lastPushedRevision) return "none";

  // Another device is actively playing -> pause this device so only one device plays at a time
  if (
    isLocallyPlaying &&
    nextSnapshot.deviceId &&
    nextSnapshot.deviceId !== myDeviceId &&
    nextSnapshot.state.playing
  ) {
    return "pause_yield";
  }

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
