import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";

const require = createRequire(import.meta.url);
function load(path, name, useState) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const context = {
    exports: {},
    require(module) {
      if (module === "react") return { useState: useState || ((initial) => [typeof initial === "function" ? initial() : initial, () => {}]) };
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
assert(nodes(profile).some((node) => node.props?.children === "3"), "Listening summary must show total plays");
assert.equal(nodes(profile).filter((node) => node.props?.className === "profile-listening-card").length, 2);
assert(nodes(profile).some((node) => node.props?.children === "Belum ada artis"));
assert(nodes(profile).some((node) => node.type === "img" && String(node.props?.src || "").startsWith("https://api.dicebear.com/9.x/notionists/svg?seed=Ari")));
assert(!JSON.stringify(profile).includes("Ultra Pro Max"), "Profile must not show a fake plan badge");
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
  accountStats: { totalPlays: 42, topTracks: [{ track, playCount: 15 }], topArtists: [{ name: "Rick Astley", playCount: 20 }] },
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
assert(!nodes(profileSignedIn).some((node) => node.props?.["aria-label"] === "Sinkronkan Akun"), "Manual sync card must be removed");
assert(!nodes(profileSignedIn).some((node) => node.props?.className === "profile-account-panel"), "Signed-in profile must not show a sync card");
assert(!JSON.stringify(profileSignedIn).includes("Statistik Global"));
assert(!nodes(profileSignedIn).some((node) => node.props?.className === "profile-global-stats"));
assert(nodes(profileSignedIn).some((node) => node.props?.children === "42"));
assert(nodes(profileSignedIn).some((node) => node.props?.children === "Rick Astley"));
assert(!nodes(profileSignedIn).some((node) => node.props?.className === "profile-devices-block"), "Desktop profile must not render connected devices");
assert(!JSON.stringify(profileSignedIn).includes("Perangkat Terhubung"));
assert(!nodes(profileSignedIn).some((node) => node.props?.className === "profile-handoff-row"), "ProfilePage must not render saved playback handoff row");
assert(!nodes(profileSignedIn).some((node) => node.props?.["aria-label"] === "Lanjutkan di perangkat ini"));
assert(!nodes(profileSignedIn).some((node) => node.props?.["aria-label"] === "Kirim pemutaran ke Phone"), "Remote transfer must not be offered");

// Stateful profile flow: logout placement, native collapse, and password-confirmed deletion.
const profileState = [];
let profileHook = 0;
const StatefulProfile = load("../src/pages/profile-page.tsx", "ProfilePage", (initial) => {
  const index = profileHook++;
  if (!(index in profileState)) profileState[index] = typeof initial === "function" ? initial() : initial;
  return [profileState[index], (next) => { profileState[index] = typeof next === "function" ? next(profileState[index]) : next; }];
});
let deletedPassword = null;
let rejectDelete = true;
const securityProps = {
  library,
  accountSession: { userId: "u1", username: "ari", deviceId: "pc", deviceName: "PC" },
  onAccountLogout: () => { action = "logout"; },
  onAccountChangePassword: async () => {},
  onAccountDeleteAccount: async (password) => {
    deletedPassword = password;
    if (rejectDelete) throw new Error("Password salah");
  },
};
const renderSecurity = () => { profileHook = 0; return StatefulProfile(securityProps); };
let security = renderSecurity();
const headerActions = find(security, (node) => node.props?.className === "profile-card-overlap-right");
find(headerActions, (node) => node.props?.["aria-label"] === "Edit Profil");
find(headerActions, (node) => node.props?.["aria-label"] === "Keluar Akun").props.onClick();
assert.equal(action, "logout");
const collapse = find(security, (node) => node.type === "details");
assert(!collapse.props.open, "Security starts collapsed");
assert(nodes(collapse).some((node) => node.type === "summary"));
assert(!nodes(collapse).some((node) => node.props?.children === "Hapus Akun"), "Delete action belongs below the password collapse");
assert(!find(security, (node) => node.type === "Dialog").props.open);
find(security, (node) => node.type === "button" && nodes(node).some((child) => child.props?.children === "Hapus Akun")).props.onClick();
assert.equal(deletedPassword, null, "Opening dialog must never delete account");
security = renderSecurity();
let deleteDialog = find(security, (node) => node.type === "Dialog");
assert(deleteDialog.props.open);
find(deleteDialog, (node) => node.type === "input").props.onChange({ target: { value: "wrong-password" } });
security = renderSecurity();
deleteDialog = find(security, (node) => node.type === "Dialog");
await find(deleteDialog, (node) => node.type === "form").props.onSubmit({ preventDefault() {} });
security = renderSecurity();
deleteDialog = find(security, (node) => node.type === "Dialog");
assert(deleteDialog.props.open, "Failed deletion must keep password dialog open");
assert(nodes(deleteDialog).some((node) => node.props?.role === "alert"));
rejectDelete = false;
await find(deleteDialog, (node) => node.type === "form").props.onSubmit({ preventDefault() {} });
assert.equal(deletedPassword, "wrong-password");
assert(!find(renderSecurity(), (node) => node.type === "Dialog").props.open, "Successful deletion closes dialog");

// Auth keeps server device metadata without exposing another input in either mode.
profileState.length = 0;
let authCall = null;
const authProps = {
  library,
  defaultDeviceName: "Test Desktop",
  onAccountLogin: async (...args) => { authCall = ["login", ...args]; },
  onAccountRegister: async (...args) => { authCall = ["register", ...args]; },
};
const renderAuth = () => { profileHook = 0; return StatefulProfile(authProps); };
for (const mode of ["login", "register"]) {
  let auth = renderAuth();
  if (mode === "register") {
    find(auth, (node) => node.props?.role === "tab" && node.props.children === "Daftar").props.onClick();
    auth = renderAuth();
  }
  assert(!JSON.stringify(auth).includes("Nama Perangkat"), "Auth must not ask for device name");
  const authForm = find(auth, (node) => node.props?.className === "profile-auth-form");
  assert(!nodes(authForm).some((node) => node.type === "input" && node.props?.value === "Test Desktop"));
  find(authForm, (node) => node.type === "input" && node.props?.autoComplete === "username").props.onChange({ target: { value: "ari_test" } });
  find(authForm, (node) => node.type === "input" && node.props?.type === "password").props.onChange({ target: { value: "safe-password-123" } });
  await find(renderAuth(), (node) => node.type === "form").props.onSubmit({ preventDefault() {} });
  assert.deepEqual(authCall.slice(0, 4), [mode, "ari_test", "safe-password-123", "Test Desktop"]);
}
const dialogSource = readFileSync(new URL("../src/components/ui/dialog.tsx", import.meta.url), "utf8");
assert(dialogSource.includes('"modal-backdrop"') && dialogSource.includes('"fluent-dialog relative"'), "Dialogs reuse existing app backdrop and surface");
assert(!dialogSource.includes("bg-background") && !dialogSource.includes("bg-black/80"), "Default dialog theme must not override app theme");
assert(dialogSource.includes("DialogPrimitive.Content") && dialogSource.includes("DialogPrimitive.Title"), "Theme changes preserve accessible modal primitives");
assert.equal(find(deleteDialog, (node) => node.type === "form").props.className, "profile-edit-dialog-body");

const mergeAccountLibrary = load("../src/lib/account-sync.ts", "mergeAccountLibrary");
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
assert(!app.includes("ensurePlaybackOwnership"), "Desktop playback must not depend on account ownership");
assert(!app.includes("forceClaim"), "Player state updates must not claim ownership");
console.log("9 pages, Downloads, MiniPlayer, EQ, Queue Reorder and Settings dialog checks passed");
