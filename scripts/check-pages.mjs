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
const results = SearchPage({
  ...shared,
  searchQuery: "Song",
  searchSuggestions: [],
  browseCategories: [],
  searchResults: { artists: [], tracks: [track], albums: [] },
  isTrackLiked: () => false,
  onArtistClick: (t) => { action = `artist:${t.id}`; },
});
find(results, (node) => node.props?.className?.startsWith("track-tile ")).props.onClick();
assert.equal(played[0], track);
assert.equal(played[2], "Search: Song");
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
assert(nodes(profile).some((node) => node.props?.["aria-label"] === "Edit Profil"));
find(profile, (node) => node.props?.["aria-label"] === "Buka Koleksi Kamu").props.onClick();
assert.equal(action, "library");
assert(!nodes(profile).some((node) => node.props?.children === "Buka Pengaturan Desktop"), "ProfilePage must not render redundant Settings button");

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
assert.equal(settingsChange.autoplayEnabled, false);
switches[2].props.onClick();
assert.equal(settingsChange.closeToTray, false);
assert.equal(settingsChange.audioNormalization, true);
find(dialog, (node) => node.props?.children === "Bersihkan Cache").props.onClick();
assert.equal(action, "cache");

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
console.log("9 pages, Downloads and Settings dialog checks passed");
