import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";

const require = createRequire(import.meta.url);
const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const app = read("../src/App.tsx");
const css = read("../src/styles.css");
for (const path of ["../src/App.tsx", "../src/pages/profile-page.tsx", "../index.html"]) {
  const source = read(path);
  assert(source.includes('"/desktop-icon.png"') && !source.includes('"/icon.png"'), `${path} must use the new desktop brand icon`);
}
const tauriConfig = JSON.parse(read("../src-tauri/tauri.conf.json"));
assert(tauriConfig.bundle.icon.includes("icons/128x128.png"), "Native icon must come from the regenerated desktop icon set");
const nativeApp = read("../src-tauri/src/lib.rs");
assert(nativeApp.includes('Image::from_bytes(include_bytes!("../icons/128x128.png"))?'), "Native app must embed the new desktop icon");
assert(nativeApp.includes("window.set_icon(app_icon.clone())?"), "Windows title bar must explicitly use the new icon");
assert(/TrayIconBuilder::with_id\("main-tray"\)\s*\.icon\(app_icon\)/.test(nativeApp), "Tray must share the title bar icon");
assert(!app.includes("requestAnimationFrame"), "App must not own karaoke frame updates");
assert(css.includes("prefers-reduced-motion: reduce"));
assert(/\.np-cover-art\s*\{[^}]*box-shadow: none/s.test(css));
assert(/\.right-dock\s*\{[^}]*overflow-y:\s*auto/s.test(css));
assert(/\.right-dock-header\s*\{[^}]*position:\s*sticky/s.test(css));

function load(path, states, visible = true) {
  let slot = 0;
  const context = {
    exports: {},
    setInterval: (...args) => globalThis.setInterval(...args),
    clearInterval: (...args) => globalThis.clearInterval(...args),
    matchMedia: () => ({ matches: false }),
    require(name) {
      if (name === "react") return {
        memo: (component) => component,
        useState: (initial) => [slot < states.length ? states[slot++] : (typeof initial === "function" ? initial() : initial), () => {}],
        useEffect: () => {},
        useRef: () => ({ current: null }),
        useMemo: (callback) => callback(),
      };
      if (name === "react/jsx-runtime") return require(name);
      if (name.endsWith("use-active-lyric-visible")) return { useActiveLyricVisible: () => visible };
      if (name.endsWith("use-screen-wake-lock")) return { useScreenWakeLock: () => ({ enabled: false, supported: true, toggle() {} }) };
      if (name.endsWith("format-time")) return { formatTime: (value) => String(value) };
      if (name.endsWith("bio-html")) return { BioHtml: ({ html }) => html };
      if (name.endsWith("utils")) return { cn: (...args) => args.filter((value) => typeof value === "string").join(" ") };
      return new Proxy({}, { get: (_, key) => String(key) });
    },
  };
  const { outputText } = ts.transpileModule(read(path), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } });
  vm.runInNewContext(outputText, context);
  return context.exports;
}
function nodes(tree) {
  if (!tree || typeof tree !== "object") return [];
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  return [tree, ...nodes(tree.props?.children)];
}
const props = {
  trackId: "track", lyricsData: { isSynced: true, lines: [{ timeMs: 0, text: "bersama", words: [] }] },
  loading: false, positionMs: 0, isPlaying: false, showTranslation: false,
  translatedLines: {}, active: true, onToggleTranslation() {}, onSeek() {}, onError() {},
};
for (const [scrolled, visible, resume] of [[false, true, false], [true, true, false], [true, false, true]]) {
  const { LyricsPanel } = load("../src/components/lyrics-panel.tsx", [0, scrolled, false], visible);
  const elements = nodes(LyricsPanel(props));
  assert(elements.some((node) => node.props?.["aria-label"] === "Keep awake"));
  assert(elements.some((node) => node.props?.["aria-label"] === "Terjemahkan lirik ke Bahasa Indonesia"));
  assert.equal(elements.some((node) => node.props?.children === "Resume autoscroll"), resume);
}
{
  const { LyricsPanel } = load("../src/components/lyrics-panel.tsx", [0, true, false], false);
  const elements = nodes(LyricsPanel({ ...props, showControls: false }));
  assert(!elements.some((node) => node.props?.["aria-label"] === "Keep awake"));
  assert(!elements.some((node) => node.props?.["aria-label"] === "Terjemahkan lirik ke Bahasa Indonesia"));
  assert(!elements.some((node) => node.props?.children === "Resume autoscroll"));
}
const { CoverArt } = load("../src/components/cover-art.tsx", ["old.jpg", "old.jpg"]);
const images = nodes(CoverArt({ src: "new.jpg", alt: "New song" })).filter((node) => node.type === "img");
assert.equal(images.length, 2);
assert.equal(images[0].props.src, "old.jpg");
assert.equal(images[0].props["aria-hidden"], "true");
assert.equal(images[1].props.alt, "New song");
const { RightDock } = load("../src/components/right-dock.tsx", []);
let artist;
let toggledFull = false;
let openedCredits = false;
const dockBase = {
  currentTrack: { id: "track", title: "Song", artist: "Singer", artistIds: ["artist-id"] },
  queueSource: "TRACK", radioSeed: null, contextTitle: null,
  isFullLyrics: false,
  onToggleFullLyrics: () => { toggledFull = true; },
  onClose() {}, isLiked: false, onToggleFavorite() {}, isDownloaded: false, isDownloading: false, onDownload() {},
  onArtist: (id) => { artist = id; },
  lyricsData: {
    isSynced: true,
    lines: Array.from({ length: 10 }, (_, i) => ({ timeMs: i * 2000, text: `Line ${i + 1}`, words: [] })),
  },
  isLoadingLyrics: false, positionMs: 2500, onSeek() {},
  artistProfile: { id: "artist-id", name: "Singer", monthlyListeners: 120000, biography: "Bio", gallery: [], verified: true, topTracks: [], albums: [], singlesAndEps: [], similarArtists: [], topCities: [], externalLinks: [] },
  trackCredits: { trackId: "track", title: "Song", roles: [{ title: "Produser", people: [{ name: "Producer A" }] }], sources: ["Blexsy"] },
  onOpenCredits: () => { openedCredits = true; },
  queue: [{ id: "q1", title: "Next Song", artist: "Next Artist" }], queueIndex: 0, isRadioLoading: false, onRefreshRadio() {}, onPlayQueueIndex() {}, onRemoveQueueIndex() {},
};
const dock = nodes(RightDock({ ...dockBase, mode: "NOW_PLAYING" }));
assert(!dock.some((node) => node.props?.role === "tab"), "RightDock must not render Lirik/Antrean tabs");
const previewLines = dock.filter((node) => node.type === "button" && node.props?.className?.includes("right-dock-preview-line"));
assert.equal(previewLines.length, 5, "RightDock lyrics preview must cap lines to 5");
const moreBtn = dock.find((node) => node.props?.children === "Tampilkan lebih banyak");
assert(moreBtn, "RightDock lyrics preview must include Tampilkan lebih banyak button");
assert(dock.indexOf(moreBtn) > dock.indexOf(previewLines[previewLines.length - 1]), "Tampilkan lebih banyak must sit below preview lines");
moreBtn.props.onClick();
assert.equal(toggledFull, true);
assert(dock.some((node) => node.props?.children === "Producer A"), "RightDock must render song credits");
const creditsBtn = dock.find((node) => node.props?.children === "Tampilkan semua");
creditsBtn.props.onClick();
assert.equal(openedCredits, true);
const artistLink = dock.find((node) => node.props?.className === "right-dock-artist");
artistLink.props.onClick();
assert.equal(artist, "artist-id");

const queueDock = nodes(RightDock({ ...dockBase, mode: "QUEUE" }));
assert(!queueDock.some((node) => node.props?.role === "tab"), "Queue dock must not render tabs");
assert(!queueDock.some((node) => node.props?.className === "right-dock-track"), "Queue dock must not render cover/title/artist");
assert(!queueDock.some((node) => node.props?.["aria-label"] === "Kredit lagu"), "Queue dock must not render credits");
assert(!queueDock.some((node) => node.props?.["aria-label"] === "Profil artis"), "Queue dock must not render artist profile");
assert(queueDock.some((node) => node.props?.children === "Next Song"), "Queue dock must render queue items");

const { LyricsPage } = load("../src/pages/lyrics-page.tsx", []);
let closedLyrics = false;
const fullLyrics = nodes(LyricsPage({
  track: { id: "track", title: "Song", artist: "Singer", artistIds: ["artist-id"] },
  lyricsData: { isSynced: true, lines: [{ timeMs: 0, text: "bersama", words: [] }] },
  loading: false, positionMs: 0, isPlaying: false, showTranslation: false, translatedLines: {},
  isLiked: false, isDownloaded: false, isDownloading: false,
  onToggleTranslation() {}, onSeek() {}, onToast() {}, onToggleFavorite() {}, onDownload() {},
  onArtist() {}, onClose: () => { closedLyrics = true; },
}));
const closeLyricsBtn = fullLyrics.find((node) => node.props?.["aria-label"] === "Tutup Lirik Penuh");
assert(closeLyricsBtn);
closeLyricsBtn.props.onClick();
assert.equal(closedLyrics, true);

const { getTrackArtists } = load("../src/lib/track-artists.ts", []);
const artistsOf = (track) => structuredClone(getTrackArtists(track));
assert.deepEqual(artistsOf({ artist: "Tyler, The Creator", artistIds: ["a1"] }), [
  { id: "a1", name: "Tyler, The Creator" },
]);
assert.deepEqual(artistsOf({ artist: "Lady Gaga, Bruno Mars", artistIds: ["a1", "a2"] }), [
  { id: "a1", name: "Lady Gaga" },
  { id: "a2", name: "Bruno Mars" },
]);
assert.deepEqual(artistsOf({ artist: "Tyler, The Creator, Kali Uchis", artistIds: ["a1", "a2"] }), [
  { id: "a1", name: "Tyler, The Creator" },
  { id: "a2", name: "Kali Uchis" },
]);
assert.deepEqual(artistsOf({ artist: "Artis A, Artis B", artistIds: [] }), [
  { id: "Artis A", name: "Artis A" },
  { id: "Artis B", name: "Artis B" },
]);
assert(app.includes('showFullLyrics || activeTab !== "search"'), "Search input must exit full lyrics view");
assert(app.includes("MiniPlayer") && app.includes("set_mini_player_mode"), "Mini player mode must be wired");
assert(app.includes("set_tray_tooltip") && app.includes("prefetchTrackStream"), "Tray tooltip and stream prefetch must be wired");

// Lyrics credit sits at the bottom inside .lyrics-scroll (not sticky above it)
{
  const { LyricsPanel } = load("../src/components/lyrics-panel.tsx", [0, false, false], true);
  const tree = LyricsPanel({
    ...props,
    lyricsData: { isSynced: true, source: "LRCLIB", lines: [{ timeMs: 0, text: "bersama", words: [] }] },
  });
  const scrollNode = nodes(tree).find((node) => node.props?.className === "lyrics-scroll");
  assert(scrollNode, "LyricsPanel must render .lyrics-scroll");
  const insideScroll = nodes(scrollNode);
  const sourceIdx = insideScroll.findIndex((node) => node.props?.className === "lyrics-source");
  const lastLineIdx = insideScroll.reduce((acc, node, idx) => (node.props?.["data-lyric-idx"] !== undefined ? idx : acc), -1);
  assert(sourceIdx > lastLineIdx && lastLineIdx >= 0, "Lyrics credit must appear at the bottom inside .lyrics-scroll");
}
assert(!css.includes(".artist-about-card.is-clickable:hover .artist-about-bg"), "About card photo must not zoom on hover");
assert(/\.artist-pick-card\s*\{[^}]*aspect-ratio:\s*1\s*\/\s*1/s.test(css), "Artist pick card must be square");
assert(
  css.includes("container-name: main-stage") &&
    css.indexOf("@container main-stage") > css.indexOf(".artist-overview-grid.has-pick"),
  "Artist container queries must come after base artist grid rules"
);
assert(!/\.bottom-play-btn:hover\s*\{[^}]*scale\(/s.test(css), "Bottom play button must not scale up on hover");
assert(!/\.bottom-(bar|volume)-slider:hover\s*>\s*span:first-child\s*\{[^}]*height:/s.test(css), "Bottom sliders must not grow taller on hover");
assert(/\.right-dock-lyrics-preview\s*\{[^}]*overflow-anchor:\s*none;/s.test(css), "RightDock lyrics preview must disable scroll anchoring");
assert(/\.right-dock-preview-lines\s*\{[^}]*height:\s*\d+px;[^}]*overflow:\s*hidden;/s.test(css), "RightDock lyrics preview lines must keep fixed height to prevent scroll jump");
assert(/\.bottom-bar-slider\s+\[role="slider"\],\s*\.bottom-volume-slider\s+\[role="slider"\]\s*\{[^}]*opacity:\s*0/s.test(css), "Progress & volume sliders must hide thumb circle");
assert(app.includes("const barTrack = isRemoteDeviceActive ? accountPlayer?.state?.track : currentTrack") && app.includes("{barTrack && (") && app.includes("{barTrack.title}") && app.includes("src={barTrack.image}"), "Bottom bar must show the remote owner's track even without a local track");
assert(app.includes("bottom-progress-slider"), "Bottom track progress must use draggable Slider");
assert(app.includes('orientation="vertical"') && app.includes("bottom-volume-popover"), "Bottom volume must use vertical hover popover slider");
assert(!css.includes(".bottom-bar-secondary"), "Bottom player bar must not hide controls via responsive shrink rules");
assert(css.includes(".collection-hero") && css.includes(".track-tile:hover .track-idx-play"), "Collection hero and track index hover play styles must exist");
assert(/@media\s*\(max-width:\s*1120px\)\s*\{[^}]*\.library-sidebar\s*\{[^}]*width:\s*72px/s.test(css), "Left sidebar must collapse to icon-only rail on narrow windows");

{
  const { LibrarySidebar } = load("../src/components/library-sidebar.tsx", []);
  let toggled = false;
  const collapsedTree = LibrarySidebar({
    library: { favorites: [], playlists: [], recent: [], counts: {}, followed_artists: [], saved_albums: [] },
    downloads: [],
    activeTab: "home",
    currentRoute: { kind: "tab" },
    libraryFilter: "ALL",
    setLibraryFilter() {},
    onSelectTab() {},
    pushRoute() {},
    onCreatePlaylist() {},
    onImportPlaylist() {},
    isCollapsed: true,
    onToggleCollapse: () => { toggled = true; },
  });
  assert(collapsedTree.props.className.includes("is-collapsed"), "LibrarySidebar must apply is-collapsed class");
  assert(!nodes(collapsedTree).some((n) => n.props?.["aria-label"] === "Tampilkan Semua Koleksi"), "Rightmost maximize icon must be removed");
  assert(nodes(collapsedTree).some((n) => n.props?.["aria-label"] === "Buat Playlist Baru"), "Create playlist button must remain");
  assert(nodes(collapsedTree).some((n) => n.props?.["aria-label"] === "Import Spotify Playlist"), "Import playlist button must remain");
  assert(css.includes(".library-sidebar.is-collapsed .library-sidebar-actions"), "Collapsed sidebar actions must stack vertically");
  const toggleBtn = nodes(collapsedTree).find((n) => n.props?.["aria-label"] === "Perluas Koleksi Kamu");
  assert(toggleBtn, "Collapsed sidebar must expose expand button");
  toggleBtn.props.onClick();
  assert(toggled, "Clicking library header button must toggle collapse");
}

{
  const { HorizontalCarousel } = load("../src/components/horizontal-carousel.tsx", []);
  const tree = HorizontalCarousel({ title: "Album", children: [] });
  const header = nodes(tree).find((node) => node.props?.className === "section-header");
  const wrapper = nodes(tree).find((node) => node.props?.className === "carousel-wrapper");
  const leftBtn = nodes(header).find((node) => node.props?.["aria-label"] === "Geser kiri");
  const rightBtn = nodes(header).find((node) => node.props?.["aria-label"] === "Geser kanan");
  assert(leftBtn && leftBtn.props.disabled === true, "Left arrow must be in section header and disabled at start");
  assert(rightBtn && rightBtn.props.disabled === false, "Right arrow must be in section header");
  assert(!nodes(wrapper).some((node) => node.props?.className?.includes("carousel-arrow")), "Carousel arrows must not overlay cards");
}
{
  const { createAudioFadeController } = load("../src/lib/audio-fade.ts", []);
  let clock = 0;
  let tick = null;
  const origSetInterval = globalThis.setInterval;
  const origClearInterval = globalThis.clearInterval;
  globalThis.setInterval = (fn) => { tick = fn; return 1; };
  globalThis.clearInterval = () => { tick = null; };
  try {
    const ctrl = createAudioFadeController(() => clock);
    let pausedCount = 0;
    const fakeAudio = { volume: 0.8, paused: false, pause() { pausedCount++; this.paused = true; } };
    ctrl.fadeTo(fakeAudio, 0, 180, { pauseOnComplete: true });
    assert.equal(ctrl.isPausing, true);
    clock = 90;
    tick();
    assert(fakeAudio.volume > 0.35 && fakeAudio.volume < 0.45, "Mid-fade volume should ease smoothly");
    assert.equal(pausedCount, 0);
    // Rapid resume mid-fade cancels pause cleanly
    ctrl.cancel();
    assert.equal(ctrl.isPausing, false);
    assert.equal(pausedCount, 0);
    // Complete fade-out pauses at 0
    ctrl.fadeTo(fakeAudio, 0, 180, { pauseOnComplete: true });
    clock = 270;
    tick();
    assert.equal(fakeAudio.volume, 0);
    assert.equal(pausedCount, 1);
    assert.equal(ctrl.isPausing, false);
  } finally {
    globalThis.setInterval = origSetInterval;
    globalThis.clearInterval = origClearInterval;
  }
}
{
  const { DeviceConnectPopover } = load("../src/components/device-connect-popover.tsx", []);
  let transferred = null;
  let resumed = false;
  const tree = DeviceConnectPopover({
    anchor: "bottom",
    session: { userId: "u1", username: "ari", name: "Ari", createdAt: 0, deviceId: "dev-pc", deviceName: "Blexsy PC", expiresAt: 0 },
    devices: [
      { id: "dev-pc", name: "Blexsy PC", lastSeen: 1000, online: true },
      { id: "dev-phone", name: "Galaxy S24", lastSeen: 1000, online: true },
    ],
    player: {
      deviceId: "dev-phone",
      revision: 5,
      updatedAt: 1000,
      serverTime: 1005,
      conflict: false,
      state: { track: { id: "t1", title: "Song", artist: "Artist", album: "" }, youtubeId: "dQw4w9WgXcQ", positionMs: 0, playing: true, queue: [] },
    },
    isLocallyPlaying: false,
    onRefresh() {},
    onTransfer: (id) => { transferred = id; },
    onResumeHere: () => { resumed = true; },
    onOpenAccount() {},
    onClose() {},
  });
  const all = nodes(tree);
  assert(all.some((n) => n.props?.children === "Galaxy S24"), "Active remote device must appear as current device");
  assert(!all.some((n) => n.props?.["aria-label"] === "Jeda perangkat aktif"), "Retired remote command buttons must be removed");
  const resumeBtn = all.find((n) => n.props?.className === "btn-primary device-connect-resume-btn");
  assert(resumeBtn, "Resume-here handoff button must appear when another device is playing");
  resumeBtn.props.onClick();
  assert.equal(resumed, true);
  assert.equal(transferred, null);
  assert(app.includes("DeviceConnectPopover") && app.includes("MonitorSpeaker"), "App must wire DeviceConnectPopover in navbar & player bar");
  assert(!app.includes("account_send_player_command") && !app.includes("account_ack_player_command"), "Retired 410 player command invocations must be removed");
}
console.log("Full Lyrics, RightDock sticky tabs, and extracted player checks passed");
