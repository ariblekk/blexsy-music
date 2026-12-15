import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";

const require = createRequire(import.meta.url);
function load(path, name) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const context = {
    exports: {},
    require(module) {
      if (module === "react") return { useState: (initial) => [typeof initial === "function" ? initial() : initial, () => {}] };
      if (module === "react/jsx-runtime") return require(module);
      if (module.endsWith("format-time")) return { formatTime: String };
      if (module.endsWith("account-sync")) {
        const mod = readFileSync(new URL("../src/lib/account-sync.ts", import.meta.url), "utf8");
        const transpiled = ts.transpileModule(mod, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
        const c = { exports: {} };
        vm.runInNewContext(transpiled, c);
        return c.exports;
      }
      if (module.endsWith("audio-eq")) {
        const mod = readFileSync(new URL("../src/lib/audio-eq.ts", import.meta.url), "utf8");
        const transpiled = ts.transpileModule(mod, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
        const c = { exports: {} };
        vm.runInNewContext(transpiled, c);
        return c.exports;
      }
      if (module.endsWith("bio-html")) return { BioHtml: load("../src/lib/bio-html.tsx", "BioHtml") };
      return new Proxy({}, { get: (_, key) => String(key) });
    },
  };
  vm.runInNewContext(outputText, context);
  return context.exports[name];
}
function nodes(tree) {
  if (!tree || typeof tree !== "object") return [];
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  return [tree, ...nodes(tree.props?.children)];
}
function find(tree, predicate) {
  const node = nodes(tree).find(predicate);
  assert(node, "Expected page control missing");
  return node;
}
const track = { id: "song", title: "Song", artist: "Artist", album: "Album" };
const library = { favorites: [track], playlists: [], recent: [track], counts: { song: 3 }, followed_artists: [], saved_albums: [] };
let played;
let route;
let action;
let settingsChange;
const shared = {
  currentTrack: null,
  playTrack: (...args) => { played = args; },
  pushRoute: (value) => { route = value; },
  setContextMenu: (value) => { action = value; },
};
const HomePage = load("../src/pages/home-page.tsx", "HomePage");
const sampleFeed = { chartFeed: { title: "Top 50", tracks: [track], trending: [], popularArtists: [] }, dynamicSections: [] };
const home = HomePage({ ...shared, homeFeed: sampleFeed, library });
find(home, (node) => node.props?.actionLabel === "Putar Semua").props.onAction();
assert.equal(played[0], track);
assert.equal(played[1], library.recent);
assert(!nodes(home).some((node) => node.props?.children === "Segarkan"), "HomePage must not render Segarkan button");
const emptyHome = HomePage({ ...shared, homeFeed: sampleFeed, library: { recent: [], followed_artists: [] } });
assert(!nodes(emptyHome).some((node) => node.props?.children === "#1 TRENDING DI INDONESIA"), "HomePage must not render top hero banner");

const SearchPage = load("../src/pages/search-page.tsx", "SearchPage");
const search = SearchPage({ ...shared, searchQuery: "", searchSuggestions: ["Artist"], browseCategories: [], setSearchQuery: (query) => { action = query; } });
assert(!nodes(search).some((node) => node.type === "input"), "SearchPage must not render a duplicate search input");
find(search, (node) => node.props?.children === "Artist").props.onClick();
assert.equal(action, "Artist");
let radioSeed;
const results = SearchPage({
  ...shared,
  startSongRadio: (seed) => { radioSeed = seed; },
  searchQuery: "Song",
  searchSuggestions: [],
  browseCategories: [],
  searchResults: { artists: [], tracks: [track, { ...track, id: "other-song" }], albums: [] },
  isTrackLiked: () => false,
  onArtistClick: (t) => { action = `artist:${t.id}`; },
});
played = undefined;
const searchTile = find(results, (node) => node.props?.className?.startsWith("track-tile "));
searchTile.props.onClick();
assert.equal(radioSeed, track, "Search playback must seed song radio with selected track");
assert.equal(played, undefined, "Search playback must not queue search results");
searchTile.props.onContextMenu({ preventDefault() {}, clientX: 10, clientY: 20 });
assert.equal(action.playAsRadio, true, "Search context menu must also play song radio");
assert.equal(action.queueContext.length, 1);
assert.equal(action.queueContext[0], track);
find(results, (node) => node.props?.className === "track-artist-link").props.onClick({ stopPropagation() {} });
assert.equal(action, "artist:song");

const LibraryPage = load("../src/pages/library-page.tsx", "LibraryPage");
const collection = LibraryPage({ library, libraryFilter: "ALL", ...shared, onImportPlaylist: () => { action = "import"; }, onCreatePlaylist: () => { action = "create"; } });
find(collection, (node) => node.props?.children === "Import Spotify Playlist").props.onClick();
assert.equal(action, "import");
find(collection, (node) => node.props?.className === "media-card").props.onClick();
assert.equal(route.kind, "playlist");
assert.equal(route.playlist.tracks, library.favorites);
assert.equal(route.isLocal, true);

const ProfilePage = load("../src/pages/profile-page.tsx", "ProfilePage");
const profile = ProfilePage({ library, profileName: "Ari", downloadsCount: 2, onOpenLibrary: () => { action = "library"; } });
assert(nodes(profile).some((node) => node.props?.children === 3));
assert(nodes(profile).some((node) => node.type === "img" && String(node.props?.src || "").startsWith("https://api.dicebear.com/9.x/notionists/svg?seed=Ari")));
assert(nodes(profile).some((node) => node.props?.children === "Ultra Pro Max"));
const editBtn = find(profile, (node) => node.props?.["aria-label"] === "Edit Profil");
assert.equal(editBtn.props?.className, "profile-card-edit-icon-btn");
assert(!nodes(profile).some((node) => node.props?.children === "Edit Profil"), "Edit Profil trigger should be icon-only");
find(profile, (node) => node.props?.["aria-label"] === "Buka Koleksi Kamu").props.onClick();
assert.equal(action, "library");
assert(!nodes(profile).some((node) => node.props?.children === "Buka Pengaturan Desktop"), "ProfilePage must not render redundant Settings button");

const profileSignedIn = ProfilePage({
  library,
  profileName: "Ari",
  downloadsCount: 2,
  accountSession: { userId: "u1", username: "ari_blexsy", name: "Ari Haryanto", createdAt: 1700000000, deviceId: "dev-pc", deviceName: "PC", expiresAt: 1900000000 },
  accountDevices: [
    { id: "dev-pc", name: "PC", lastSeen: 1700000000, online: true },
    { id: "dev-phone", name: "Phone", lastSeen: 1700000000, online: true },
  ],
  accountPlayer: {
    deviceId: "dev-phone",
    revision: 3,
    updatedAt: 1000,
    serverTime: 1005,
    conflict: false,
    state: { track: { ...track, durationMs: 60000 }, youtubeId: "dQw4w9WgXcQ", positionMs: 10000, playing: true, queue: [] },
  },
  onAccountSync: () => { action = "account-sync"; },
  onAccountResumeHere: () => { action = "account-resume"; },
  onAccountTransferDevice: (id) => { action = `transfer:${id}`; },
});
find(profileSignedIn, (node) => node.props?.["aria-label"] === "Sinkronkan Akun").props.onClick();
assert.equal(action, "account-sync");
assert(!nodes(profileSignedIn).some((node) => node.props?.className === "profile-handoff-row"), "ProfilePage must not render saved playback handoff row");
assert(!nodes(profileSignedIn).some((node) => node.props?.["aria-label"] === "Lanjutkan di perangkat ini"));
find(profileSignedIn, (node) => node.props?.["aria-label"] === "Kirim pemutaran ke Phone").props.onClick();
assert.equal(action, "transfer:dev-phone");

const mergeAccountLibrary = load("../src/lib/account-sync.ts", "mergeAccountLibrary");
const computeSyncedPositionMs = load("../src/lib/account-sync.ts", "computeSyncedPositionMs");
const merged = mergeAccountLibrary(
  {
    ...library,
    playlists: [{ id: "pl-local", name: "Local", tracks: [] }, { id: "cloud-1", name: "Old", tracks: [] }],
    followed_artists: [
      { id: "local-art", name: "Local Art" },
      { id: "1uNFoZAHBGtllmzznpCI3s", name: "Unfollowed Cloud Artist" },
    ],
  },
  {
    playlists: [{ id: "cloud-1", name: "Cloud", tracks: [track] }],
    history: [{ ...track, id: "h1", title: "Cloud Hist" }],
    followedArtists: [{ id: "06HL4z0CvFAxyc27GXpf02", name: "Taylor Swift" }],
  }
);
assert.equal(merged.playlists.length, 2);
assert.equal(merged.playlists[0].name, "Cloud");
assert.equal(merged.recent[0].id, "h1");
assert.equal(merged.followed_artists.length, 2);
assert.equal(merged.followed_artists[0].id, "06HL4z0CvFAxyc27GXpf02");
assert.equal(merged.followed_artists[1].id, "local-art");
assert.equal(
  computeSyncedPositionMs({ revision: 1, updatedAt: 100, serverTime: 105, conflict: false, state: { track: { ...track, durationMs: 30000 }, youtubeId: "dQw4w9WgXcQ", positionMs: 10000, playing: true, queue: [] } }),
  15000
);

for (const [file, name, props, text] of [
  ["artist-page", "ArtistPage", { artistDetail: null }, "Memuat halaman artis..."],
  ["album-page", "AlbumPage", { albumDetail: null }, "Memuat album..."],
  ["genre-page", "GenrePage", { genreDetail: null, currentRoute: { kind: "genre", title: "Genre" } }, "Memuat kategori..."],
]) {
  const Page = load(`../src/pages/${file}.tsx`, name);
  assert(nodes(Page({ ...props, isLoadingDetail: true })).some((node) => node.props?.children === text));
}
const BioHtml = load("../src/lib/bio-html.tsx", "BioHtml");
let bioRoute = "";
const bioTree = BioHtml({
  html: '<b>Rock</b> &amp; <i>Roll</i> <a href="spotify:artist:ar99">Friend</a> <script>alert(1)</script><a href="javascript:alert(2)">Bad</a>',
  onArtist: (id) => { bioRoute = `artist:${id}`; },
});
const bioFlat = nodes(bioTree);
assert(bioFlat.some((n) => n.type === "strong" && n.props?.children?.[0] === "Rock"), "BioHtml must render <b> as <strong>");
assert(bioFlat.some((n) => n.type === "em" && n.props?.children?.[0] === "Roll"), "BioHtml must render <i> as <em>");
assert(!JSON.stringify(bioTree).includes("alert(1)"), "BioHtml must strip <script> content");
assert(!bioFlat.some((n) => n.type === "a" && String(n.props?.href || "").startsWith("javascript:")), "BioHtml must block javascript: hrefs");
const bioArtistLink = find(bioTree, (n) => n.props?.className === "bio-link" && n.props?.role === "link");
bioArtistLink.props.onClick({ stopPropagation() {} });
assert.equal(bioRoute, "artist:ar99");

const ArtistPage = load("../src/pages/artist-page.tsx", "ArtistPage");
const artistView = ArtistPage({
  ...shared,
  isLoadingDetail: false,
  library,
  toggleFollowArtist: (a) => { action = `follow:${a.id}`; },
  onBiography: () => { action = "bio"; },
  artistDetail: {
    id: "ar1",
    name: "Artist",
    image: "img.jpg",
    banner: "banner.jpg",
    gallery: ["gal.jpg"],
    verified: true,
    monthlyListeners: 500000,
    followers: 100000,
    worldRank: 12,
    biography: "Great artist bio",
    topTracks: [track],
    albums: [{ id: "alb1", title: "Album 1", year: "2024" }],
    singlesAndEps: [{ id: "sg1", title: "Single 1", year: "2025" }],
    similarArtists: [{ id: "sim1", name: "Similar" }],
    topCities: [{ city: "Jakarta", country: "ID", numberOfListeners: 50000 }],
    externalLinks: [],
    pinnedPick: { title: "Pick Album", type: "album", id: "alb1" },
  },
});
find(artistView, (node) => node.props?.["aria-label"] === "Putar Artist").props.onClick();
assert.equal(played[0], track);
find(artistView, (node) => node.props?.children === "Ikuti").props.onClick();
assert.equal(action, "follow:ar1");
assert(!nodes(artistView).some((node) => node.props?.children === "Tentang Artis"), "Top Tentang Artis button must be removed");
assert(!nodes(artistView).some((node) => node.props?.children === "Kota Pendengar Teratas"), "Inline Top Cities card must be removed");
find(artistView, (node) => node.props?.["aria-label"] === "Tentang Artist").props.onClick();
assert.equal(action, "bio");
assert(nodes(artistView).some((node) => node.props?.children === "Diposting Oleh Artist"), "Artist pick pill must show Diposting Oleh <artist>");
const AlbumPage = load("../src/pages/album-page.tsx", "AlbumPage");
const albumView = AlbumPage({
  ...shared,
  isLoadingDetail: false,
  library,
  toggleSaveAlbum: (al) => { action = `save:${al.id}`; },
  onArtistClick: (t) => { action = `album-artist:${t.id}`; },
  albumDetail: { id: "al1", title: "My Album", artist: "Artist", artistId: "ar1", year: "2025", tracks: [track] },
});
find(albumView, (node) => node.props?.["aria-label"] === "Putar My Album").props.onClick();
assert.equal(played[0], track);
find(albumView, (node) => node.props?.className === "track-artist-link").props.onClick({ stopPropagation() {} });
assert.equal(action, "album-artist:song");

const PlaylistPage = load("../src/pages/playlist-page.tsx", "PlaylistPage");
const playlist = PlaylistPage({
  ...shared,
  currentRoute: { kind: "playlist", isLocal: true, playlist: { name: "Local", tracks: [track] } },
  onArtistClick: (t) => { action = `pl-artist:${t.id}`; },
});
find(playlist, (node) => node.props?.["aria-label"] === "Putar Local").props.onClick();
assert.equal(played[0], track);
assert.equal(played[2], "Local");
find(playlist, (node) => node.props?.className === "track-artist-link").props.onClick({ stopPropagation() {} });
assert.equal(action, "pl-artist:song");

const SettingsDialog = load("../src/components/settings-dialog.tsx", "SettingsDialog");
const settings = { closeToTray: true, audioNormalization: true, autoplayEnabled: true, discordRpcEnabled: false };
const dialog = SettingsDialog({ settings, onNormalization: (value) => { action = value; }, onSettingsChange: (value) => { settingsChange = value; }, onClearCache: () => { action = "cache"; } });
const switches = nodes(dialog).filter((node) => node.props?.className?.startsWith("fluent-switch "));
switches[0].props.onClick();
assert.equal(action, false);
switches[1].props.onClick();
assert.equal(settingsChange.eqEnabled, true);
assert.equal(settingsChange.eqBands.length, 10);
switches[2].props.onClick();
assert.equal(settingsChange.autoplayEnabled, false);
switches[3].props.onClick();
assert.equal(settingsChange.closeToTray, false);
assert.equal(settingsChange.audioNormalization, true);
const eqOpenDialog = SettingsDialog({
  settings: { ...settings, eqEnabled: true, eqPreset: "Flat", eqBands: Array(10).fill(0) },
  onSettingsChange: (value) => { settingsChange = value; },
});
find(eqOpenDialog, (node) => node.props?.children === "Bass Boost").props.onClick();
assert.equal(settingsChange.eqPreset, "Bass Boost");
assert.equal(settingsChange.eqBands[0], 6);
find(dialog, (node) => node.props?.children === "Bersihkan Cache").props.onClick();
assert.equal(action, "cache");
let openedUrl = null;
const updateDialog = SettingsDialog({
  settings,
  updateInfo: {
    currentVersion: "1.0.6",
    latestVersion: "1.0.7",
    hasUpdate: true,
    releaseName: "1.0.7",
    releaseUrl: "https://github.com/ariblekk/blexsy-music/releases/tag/1.0.7",
    downloadUrl: "https://github.com/ariblekk/blexsy-music/releases/download/1.0.7/Blexsy_1.0.7_x64-setup.exe",
    notes: "Catatan rilis",
    publishedAt: "2026-11-29T00:00:00Z",
  },
  onCheckUpdate: () => { action = "check-update"; },
  onOpenExternalUrl: (u) => { openedUrl = u; },
});
find(updateDialog, (node) => node.props?.children === "Cek Update").props.onClick();
assert.equal(action, "check-update");
find(updateDialog, (node) => Array.isArray(node.props?.children) && node.props.children.join("") === "Unduh v1.0.7").props.onClick();
assert.equal(openedUrl, "https://github.com/ariblekk/blexsy-music/releases/download/1.0.7/Blexsy_1.0.7_x64-setup.exe");

const DownloadsPage = load("../src/pages/downloads-page.tsx", "DownloadsPage");
const downloaded = [{ track, filePath: "C:\\Music\\Blexsy\\Artist - Song.m4a", fileName: "Artist - Song.m4a", sizeBytes: 3_145_728, downloadedAt: 1 }];
const dlPage = DownloadsPage({
  downloads: downloaded,
  activeDownloads: [
    { track: { id: "dl1", title: "Live", artist: "Artist" }, downloadedBytes: 1_048_576, totalBytes: 2_097_152, percent: 50, status: "downloading" },
    { track: { id: "dl2", title: "Broken", artist: "Artist" }, downloadedBytes: 0, totalBytes: null, percent: 0, status: "error", error: "Timeout" },
  ],
  currentTrack: null,
  playTrack: (...args) => { played = args; },
  setContextMenu: (v) => { action = v; },
  onOpenFolder: (p) => { action = p || "folder"; },
  onDeleteDownload: (id) => { action = `delete:${id}`; },
  onRetryDownload: (t) => { action = `retry:${t.id}`; },
  onDismissDownloadJob: (id) => { action = `dismiss:${id}`; },
});
assert.equal(find(dlPage, (node) => node.props?.role === "progressbar").props["aria-valuenow"], 50);
find(dlPage, (node) => node.props?.["aria-label"] === "Coba unduh lagi Broken").props.onClick();
assert.equal(action, "retry:dl2");
find(dlPage, (node) => node.props?.["aria-label"] === "Buka lokasi Song").props.onClick({ stopPropagation() {} });
assert.equal(action, "C:\\Music\\Blexsy\\Artist - Song.m4a");
find(dlPage, (node) => node.props?.["aria-label"] === "Hapus unduhan Song").props.onClick({ stopPropagation() {} });
assert.equal(action, "delete:song");

const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
assert(app.includes("await ensurePlaybackOwnership();"), "Desktop audio must validate ownership before starting");
assert(!app.includes("forceClaim"), "Player state updates must not claim ownership");
const decideRemotePlaybackAction = load("../src/lib/account-sync.ts", "decideRemotePlaybackAction");
const baseSnap = {
  deviceId: "dev-pc",
  revision: 3,
  updatedAt: 1700000100,
  serverTime: 1700000101,
  conflict: false,
  state: { track, youtubeId: "dQw4w9WgXcQ", positionMs: 12000, playing: true, queue: [] },
};
assert.equal(
  decideRemotePlaybackAction({
    myDeviceId: "dev-pc",
    isLocallyPlaying: true,
    prevSnapshot: baseSnap,
    nextSnapshot: { ...baseSnap, deviceId: "dev-phone", revision: 4 },
    lastPushedRevision: 3,
  }),
  "pause_yield"
);
assert.equal(
  decideRemotePlaybackAction({
    myDeviceId: "dev-phone",
    isLocallyPlaying: false,
    prevSnapshot: baseSnap,
    nextSnapshot: { ...baseSnap, deviceId: "dev-phone", revision: 4 },
    lastPushedRevision: 2,
  }),
  "takeover_play"
);
// A foreign device that merely owns a paused/dead session must NOT stop audio playing here.
// Only a foreign owner that is actually producing audio may make this device yield.
assert.equal(
  decideRemotePlaybackAction({
    myDeviceId: "dev-pc",
    isLocallyPlaying: true,
    prevSnapshot: baseSnap,
    nextSnapshot: { ...baseSnap, deviceId: "dev-phone", revision: 3, state: { ...baseSnap.state, playing: false } },
    lastPushedRevision: 3,
  }),
  "none"
);
assert.equal(
  decideRemotePlaybackAction({
    myDeviceId: "dev-pc",
    isLocallyPlaying: true,
    prevSnapshot: baseSnap,
    nextSnapshot: { ...baseSnap, deviceId: "dev-phone", revision: 3, state: { ...baseSnap.state, playing: true } },
    lastPushedRevision: 3,
  }),
  "pause_yield"
);
assert.equal(decideRemotePlaybackAction({
  myDeviceId: "dev-pc", isLocallyPlaying: true, prevSnapshot: baseSnap,
  nextSnapshot: { ...baseSnap, deviceId: "dev-phone", revision: 2 }, lastPushedRevision: 3,
}), "none", "Stale events must not interrupt newer ownership");

const restore = load("../src/lib/account-sync.ts", "pausedAccountPlayback");
const recent = { ...track, id: "recent" };
const restored = restore({ ...baseSnap, state: { ...baseSnap.state, playing: false, queue: [recent] } }, recent);
assert.deepEqual(Array.from(restored.queue, t => t.id), [track.id, recent.id]);
assert.equal(restored.positionMs, baseSnap.state.positionMs);
assert.equal(restore({ ...baseSnap, state: null }, recent).queue[0], recent);
assert.equal(restore({ ...baseSnap, state: null }, recent).positionMs, 0);
assert.equal(restore({ ...baseSnap, state: null }), null);
const desktopConfig = JSON.parse(readFileSync(new URL("../src-tauri/tauri.conf.json", import.meta.url), "utf8"));
assert.equal(desktopConfig.app.windows.find(w => w.label === "main")?.dragDropEnabled, false, "Windows WebView must allow HTML drag-and-drop for queue reordering");
const reorderQueueWithIndex = load("../src/lib/queue-reorder.ts", "reorderQueueWithIndex");
assert.equal(JSON.stringify(reorderQueueWithIndex(["a", "b", "c", "d"], 1, 1, 3)), JSON.stringify({ items: ["a", "c", "d", "b"], activeIndex: 3 }));
assert.equal(JSON.stringify(reorderQueueWithIndex(["a", "b", "c", "d"], 2, 0, 3)), JSON.stringify({ items: ["b", "c", "d", "a"], activeIndex: 1 }));
assert.equal(JSON.stringify(reorderQueueWithIndex(["a", "b", "c", "d"], 1, 3, 0)), JSON.stringify({ items: ["d", "a", "b", "c"], activeIndex: 2 }));
assert.equal(JSON.stringify(reorderQueueWithIndex(["a", "b"], 0, -1, 1)), JSON.stringify({ items: ["a", "b"], activeIndex: 0 }));

const normalizeEqBands = load("../src/lib/audio-eq.ts", "normalizeEqBands");
assert.equal(JSON.stringify(normalizeEqBands([20, -25, 3.24]).slice(0, 4)), JSON.stringify([12, -12, 3, 0]));
assert.equal(normalizeEqBands().length, 10);

const MiniPlayer = load("../src/components/mini-player.tsx", "MiniPlayer");
let exitedMini = false;
const miniTree = MiniPlayer({
  currentTrack: track,
  isPlaying: true,
  positionMs: 2500,
  durationMs: 60000,
  isMuted: false,
  volume: 0.8,
  lyricsData: { isSynced: true, lines: [{ timeMs: 0, text: "First line" }, { timeMs: 2000, text: "Active line" }] },
  onTogglePlayPause() {},
  onPrevious() {},
  onNext() {},
  onSeek() {},
  onToggleMute() {},
  onExitMiniPlayer: () => { exitedMini = true; },
});
assert(nodes(miniTree).some((n) => n.props?.children === "Active line"), "MiniPlayer must show active lyric line");
find(miniTree, (n) => n.props?.["aria-label"] === "Kembali ke jendela penuh").props.onClick();
assert.equal(exitedMini, true);

console.log("9 pages, Downloads, MiniPlayer, EQ, Queue Reorder and Settings dialog checks passed");
