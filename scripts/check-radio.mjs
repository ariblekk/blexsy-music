import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
function compile(source, context) {
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, context);
}
const policy = { exports: {} };
compile(read("../src/lib/radio-policy.ts"), policy);
const { sameTrack, uniqueRadioTracks, radioRetryDelay } = policy.exports;
const seed = { id: "catalog", title: "Song", artist: "Artist", youtubeId: "abcdefghijk" };
const fresh = { id: "fresh", title: "Fresh", artist: "Artist" };
assert(sameTrack(seed, { ...seed, id: "alias" }));
assert(!sameTrack(seed, { ...seed, id: "version", youtubeId: "12345678901" }));
assert(sameTrack(seed, { id: "abcdefghijk", title: "Other", artist: "Other" }));
assert.equal(uniqueRadioTracks([seed], [{ ...seed, id: "alias" }, fresh, fresh, { ...fresh, id: "other" }], [], 20).length, 1);
assert.equal(uniqueRadioTracks([], [fresh], [fresh], 20).length, 0);
assert.equal(uniqueRadioTracks([], [fresh], [], 0).length, 0);
assert.equal(uniqueRadioTracks([], [{ ...fresh, id: " " }, { ...fresh, isPlayable: false }], [], 20).length, 0);
assert.equal(radioRetryDelay(1), 5000);
assert.equal(radioRetryDelay(5), 60000);

// Exercise the actual App callback with deferred backend responses, not a copy.
const app = read("../src/App.tsx");
const commands = read("../src-tauri/src/lib.rs");
const radioCommand = commands.slice(commands.indexOf("async fn get_radio_tracks("), commands.indexOf("async fn get_lyrics("));
assert(radioCommand.includes("state.innertube.get_radio_tracks(&seed, continuation).await"), "Desktop radio must use InnerTube with continuation");
assert(!radioCommand.includes("spotify"), "Radio must not use Spotify recommendations");
const homeCommand = commands.slice(commands.indexOf("async fn get_home_feed("), commands.indexOf("async fn search_catalog("));
assert(homeCommand.includes('sp.get_charts("id")') && homeCommand.includes("sp.get_dynamic_sections()"), "Desktop home stays on Spotify");
assert(!homeCommand.includes("state.innertube"), "Desktop home must not switch to YouTube");
const android = read("../blexsy/app/src/main/java/com/blek/blexsy/AndroidBlexsyAudioPlayer.kt");
assert(android.includes("InnerTubeService.getRadioTracks(videoId, radioContinuation)"), "Android radio must use InnerTube with continuation");
assert(!android.includes("SpotifyMetadata"), "Android radio must not search Spotify for recommendations");
assert.equal((android.match(/radioContinuation = null/g) || []).length, 2, "Both session resets must clear continuation");
const catalog = read("../blexsy/app/src/main/java/com/blek/blexsy/data/BlexsyApiClient.kt");
assert(catalog.includes("SpotifyMetadata.getCharts(") && catalog.includes("SpotifyMetadata.search(q, limit = 12)"), "Android home stays on Spotify");
assert(!catalog.includes("InnerTubeService.getHome("), "Home must not switch to YouTube recommendations");
const start = app.indexOf("  const fetchAndAppendRadio =");
const end = app.indexOf("\n  useEffect", start);
function setup() {
  const pending = [];
  const refs = {
    radioSessionRef: { current: 1 }, radioRequestRef: { current: null },
    radioContinuationRef: { current: null }, radioRecentRef: { current: [seed] },
    radioRetryAttemptRef: { current: 0 }, queueRef: { current: [seed] }, queueIndexRef: { current: 0 },
  };
  const state = { queue: [seed], loading: false, error: null, retry: 0 };
  const context = {
    ...refs, ...policy.exports, Date, crypto,
    useCallback: (fn) => fn,
    invoke: (_, args) => new Promise((resolve, reject) => pending.push({ args, resolve, reject })),
    setIsRadioLoading: (v) => { state.loading = v; },
    setRadioError: (v) => { state.error = v; },
    setRadioRetryAt: (v) => { state.retry = v; },
    setQueue: (fn) => { state.queue = fn(state.queue); refs.queueRef.current = state.queue; },
  };
  compile(app.slice(start, end) + "\nglobalThis.run = fetchAndAppendRadio;", context);
  return { ...refs, state, pending, run: context.run };
}
const s = setup();
const old = s.run(seed);
s.radioSessionRef.current++;
const current = s.run(fresh);
assert.equal(s.pending[1].args.seed, fresh, "Radio must retain its session seed rather than rotate recent tracks");
s.pending[0].resolve({ tracks: [fresh], continuation: "stale" });
await old;
assert.equal(s.state.queue.length, 1);
assert.equal(s.radioContinuationRef.current, null);
assert.equal(s.state.loading, true, "Old finally must not reset the new request");
s.pending[1].resolve({ tracks: [fresh, fresh], continuation: "next" });
await current;
assert.equal(s.state.queue.length, 2);
assert.equal(s.radioContinuationRef.current, "next");
const failed = s.run(fresh);
assert.equal(s.pending[2].args.continuation, "next", "Refill must forward the InnerTube continuation token");
s.pending[2].reject(new Error("offline"));
await failed;
assert(s.state.retry > Date.now());
assert(s.state.error);
assert.equal(s.radioContinuationRef.current, "next", "Transient failure preserves the token");
assert.equal(s.state.loading, false);
const bounded = setup();
bounded.queueRef.current = [seed, ...Array.from({ length: 19 }, (_, i) => ({ ...fresh, id: `q${i}`, title: `Q${i}` }))];
bounded.state.queue = bounded.queueRef.current;
const fill = bounded.run(seed);
bounded.pending[0].resolve({ tracks: [fresh, { ...fresh, id: "another", title: "Another" }], continuation: "more" });
await fill;
assert.equal(bounded.state.queue.length, 21, "Limit upcoming tracks to 20, excluding current");
// Run the actual refill effect with a deterministic timer and settings.
const effectEnd = app.indexOf("  // ponytail: retain 10", end);
function refillEffect({ source = "CONTEXT", autoplay = true, repeat = "OFF", retryAt = 0 } = {}) {
  let requested;
  let scheduled;
  let reset = false;
  const context = {
    ...policy.exports, queue: [seed], queueIndex: 0, queueSource: source, radioSeed: seed,
    currentTrack: seed, repeatMode: repeat, settings: { autoplayEnabled: autoplay }, radioRetryAt: retryAt,
    Date, Math,
    useEffect: (effect) => effect(),
    resetRadioSession: () => { reset = true; },
    setQueueSource() {}, setRadioSeed() {},
    fetchAndAppendRadio: (track) => { requested = track; },
    setTimeout: (callback, delay) => { scheduled = { callback, delay }; return 1; }, clearTimeout() {},
  };
  compile(app.slice(end, effectEnd), context);
  return { requested, scheduled, reset };
}
assert.equal(refillEffect({ autoplay: false }).requested, undefined);
assert.equal(refillEffect({ repeat: "ALL" }).requested, undefined);
assert.equal(refillEffect({ repeat: "ONE" }).requested, undefined);
assert.equal(refillEffect().requested, seed);
assert.equal(refillEffect().reset, true);
const timed = refillEffect({ source: "RADIO", retryAt: Date.now() + 60000 });
assert(timed.scheduled.delay > 59000);
assert.equal(timed.requested, undefined);
timed.scheduled.callback();
console.log("Radio policy, stale sessions, dedupe, retry, continuation, autoplay and queue limit checks passed");
