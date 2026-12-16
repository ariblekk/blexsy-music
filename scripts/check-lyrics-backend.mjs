import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const android = read("blexsy/app/src/main/java/com/blek/blexsy/data/BlexsyApiClient.kt");
const desktop = read("src-tauri/src/lyrics.rs");
for (const source of [android.slice(android.indexOf("suspend fun lyrics("), android.indexOf("suspend fun searchSuggest(")), desktop]) {
  assert(source.includes("https://blexsy.blek.my.id/v1/track/"));
  assert(source.includes('https://blexsy.blek.my.id/v1/lyrics"'), "Non-Spotify tracks fetch lyrics directly by metadata");
  for (const field of ["title", "artist", "album", "duration_secs"]) {
    assert(source.includes(`"${field}"`), `Metadata lyrics include ${field}`);
  }
  assert(!/resolve_catalog_id|SpotifyMetadata\.search/.test(source), "YouTube lyrics must not depend on Spotify search");
  assert(!/lyrics-api\.|lyricsplus\.|lrclib\.net|lrc\.red\/|unison\.boidu|api-lyrics\.simpmusic|lyrics\.kugou/.test(source), "Lyrics must come only from the backend");
}
assert(!android.includes("TTL_LYRICS_MS") && !android.includes('"lyrics:'), "Old provider cache must not override administrator lyrics");
assert(android.includes("track.id.isSpotifyCatalogId()"));
assert(desktop.includes("is_spotify_catalog_id(&track.id)"));
assert(android.includes("div(1000L)") && desktop.includes("ms / 1000"), "Metadata duration must use seconds, not milliseconds");
assert(android.includes("parseBackendLyrics(") && desktop.includes("parse_backend_lyrics("));
console.log("Android and desktop backend-only lyrics checks passed");
