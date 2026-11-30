import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (name) => readFileSync(new URL(`../blexsy/app/src/main/java/com/blek/blexsy/ui/${name}.kt`, import.meta.url), "utf8");
const home = read("HomeScreen");
const tab = read("ListenNowTab");
const library = read("LibraryTab");

assert(!/"liked"/.test(home + tab), "Liked songs must use the same ID in cards and live detail updates");
assert(home.includes('add(Playlist(id = "liked-songs"'));
assert(home.includes('current.playlist.id == "liked-songs" -> current.playlist.copy(tracks = favorites)'));
assert(home.includes('isUserCreated = p.id != "liked-songs"'), "Liked songs must not expose user-playlist editing/deletion");
assert(tab.includes('val isLiked = playlist.id == "liked-songs"'));
assert(!library.includes("isLoading"), "Local Library must not wait for the home feed");
assert(!/madeForYouPlaylists|loadingAlbumId|onSeeAllLiked|onToggleFavorite|onTrackOptions|FeaturedCustomHero|FeaturedCardLayout|isPausedThis/.test(tab));
const player = readFileSync(new URL("../blexsy/app/src/main/java/com/blek/blexsy/AndroidBlexsyAudioPlayer.kt", import.meta.url), "utf8");
assert.equal((player.match(/exoPlayer\.play\(\)/g) || []).length, 1, "All audio starts must pass ownership validation");
assert(/ensurePlaybackOwnership\(\)\.getOrThrow\(\)[\s\S]*?ensureActive\(\)[\s\S]*?exoPlayer\.play\(\)/.test(player));
assert(!home.includes("forceClaim"), "State updates must never take ownership implicitly");
console.log("Android Home, liked-song routing, local Library and playback ownership checks passed");
