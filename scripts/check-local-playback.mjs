import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const android = "blexsy/app/src/main/java/com/blek/blexsy/";
const app = read("src/App.tsx");
const player = read(`${android}AndroidBlexsyAudioPlayer.kt`);
const home = read(`${android}ui/HomeScreen.kt`);
const account = read(`${android}data/BlexsyAccountManager.kt`);
const ipc = read("src-tauri/src/lib.rs");

for (const source of [app, player, home]) {
  assert(!/ensurePlaybackOwnership|sendSelectionIfRemote|applyRemotePlayerSnapshot|pushPlayerState|account_(get_player|push_player|transfer_device|set_playing|select_track|remote_edit)/.test(source), "Playback must not read, write, claim, or control account playback");
}
assert(!/RemoteAwareBlexsyAudioPlayer|DeviceConnect/.test(read(`${android}App.kt`) + home + app));
assert(!existsSync(new URL(`../${android}player/RemoteAwareBlexsyAudioPlayer.kt`, import.meta.url)));
assert(!existsSync(new URL("../src/components/device-connect-popover.tsx", import.meta.url)));
assert(!/\/v1\/me\/player|BlexsyAccountPlayer|RemotePlaybackAction/.test(account), "Android must not retain account playback APIs or models");
assert(!/AccountPlayer|RemotePlaybackAction|computeSyncedPositionMs/.test(read("src/lib/account-sync.ts") + read("src/types.ts")), "Desktop must not retain account playback models or routing helpers");
assert(read("src/types.ts").includes("playerRevision?: number | null"), "Legacy playback events retain only revision for library-sync filtering");
assert(!/async fn account_(get_player|push_player|transfer_device|set_playing|select_track|remote_edit)/.test(ipc), "Remote playback IPC must be removed");
assert(player.includes("exoPlayer.play()") && player.includes("playSelectedHere(track, newQueue, contextTitle, startPositionMs)"));
assert(app.includes('invoke<AccountSyncPayload>("account_sync_library")') && app.includes('listen<AccountSseEvent>("account-sse-event"'));
assert(home.includes("BlexsyAccountManager.syncLibrary(library)") && home.includes("BlexsyAccountManager.sseEvents.collect"));
assert(account.includes("suspend fun login(") && account.includes("suspend fun refreshDevices()"));
const version = JSON.parse(read("package.json")).version;
assert.equal(version, "1.0.10");
assert.equal(JSON.parse(read("src-tauri/tauri.conf.json")).version, version);
assert(read("src-tauri/Cargo.toml").includes(`version = "${version}"`));
assert(read("blexsy/app/build.gradle.kts").includes(`versionName = "${version}"`));
assert(read("blexsy/app/build.gradle.kts").includes("versionCode = 6"));
console.log("Local-only playback, account sync, and release version checks passed");
