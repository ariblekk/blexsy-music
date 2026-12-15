import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const android = read("blexsy/app/src/main/java/com/blek/blexsy/data/BlexsyApiClient.kt");
const desktop = read("src-tauri/src/lyrics.rs");
for (const source of [android.slice(android.indexOf("suspend fun lyrics("), android.indexOf("suspend fun searchSuggest(")), desktop]) {
  assert(source.includes("https://blexsy.blek.my.id/v1/track/"));
  assert(!/lyrics-api\.|lyricsplus\.|lrclib\.net|lrc\.red\/|unison\.boidu|api-lyrics\.simpmusic|lyrics\.kugou/.test(source), "Lyrics must come only from the backend");
}
assert(!android.includes("TTL_LYRICS_MS") && !android.includes('"lyrics:'), "Old provider cache must not override administrator lyrics");
assert(android.includes("track.id.isSpotifyCatalogId()"));
assert(desktop.includes("c.is_ascii_alphanumeric()"));
assert(android.includes("parseBackendLyrics(") && desktop.includes("parse_backend_lyrics("));
console.log("Android and desktop backend-only lyrics checks passed");
