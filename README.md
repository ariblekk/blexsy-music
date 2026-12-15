# Blexsy Music

A cross-platform music player built around Spotify catalog metadata and direct YouTube Music InnerTube studio audio streaming, targeting **Windows Desktop** (Tauri 2 + React + Rust) and **Android** (Kotlin + Jetpack Compose).

## Features

- **Spotify Metadata + Direct InnerTube Audio**: Search tracks, artists, albums, playlists, charts, genres, and song credits while streaming studio audio directly from YouTube Music InnerTube, plus anonymous public Spotify playlist URL import.
- **Blexsy Cloud Account & Spotify Connect-Style Handoff**: Sync playlists (create, edit metadata, reorder tracks), liked tracks, saved albums, history, listening stats, and custom profile avatars across Desktop and Android; switch active playback devices in one click/tap via the navbar & player Connect picker with real-time SSE sync and remote Play/Pause/Prev/Next control.
- **Highest Native Quality Streaming & Downloads**: Automatically selects the best native stereo stream (Opus/AAC) without transcoding, with chunked offline downloads and Explorer reveal on Desktop.
- **Synchronized Lyrics & Translation**: LRC and TTML synced lyrics with word/line highlighting, tap-to-seek, automatic Indonesian translation, keep-screen-awake, and full-screen lyrics view.
- **Infinite Radio & Persistent Playback**: Automix song radio, editable queue, playback history, favorites, custom/imported playlists, and automatic playback state recovery across restarts.
- **Desktop Integration**: Collapsible 3-column layout, system tray controls, Windows SMTC media keys, smooth cosine audio fade on play/pause/mute/quit, vertical hover volume slider, and Discord Rich Presence.
- **Android Audio DSP**: 10-band parametric biquad equalizer with presets, crossfade, gapless playback, waveform scrubber, swipeable mini-player, and lyrics share cards.
- **Built-in Release Update Checker**: Automatically checks GitHub Releases tags on startup and manually from Settings on both Desktop and Android, linking directly to the latest Windows installer or Android APK.

## Repository Structure

```text
src/               Desktop frontend (React 18, TypeScript, Tailwind CSS, Radix UI)
src-tauri/         Desktop backend (Rust, Tauri 2, InnerTube proxy, Spotify/Lyrics/Account clients, Discord RPC)
scripts/           Frontend UI and policy verification scripts
blexsy/            Android app (Kotlin, Jetpack Compose, Media3 ExoPlayer)
changelogs.md      Release history
```

## Desktop (Windows)

### Requirements

- Node.js 20+ and npm
- Rust toolchain (`rustup`, `cargo`)
- Microsoft Edge WebView2 & MSVC C++ Build Tools (for Tauri on Windows)

### Development & Build

```bash
# Install frontend dependencies
npm install

# Run desktop app in development mode
npm run tauri dev

# Build production frontend + Windows installers (NSIS & MSI)
npm run tauri build

# Build NSIS installer only (.exe) -> src-tauri/target/release/bundle/nsis/
npm run tauri build -- --bundles nsis
```

### Verification

```bash
# Type-check and build frontend
npm run build

# Run frontend invariant checks
node scripts/check-now-playing-ui.mjs
node scripts/check-pages.mjs

# Run Rust backend tests
cargo test --manifest-path src-tauri/Cargo.toml --lib
```

## Android

See [`blexsy/README.md`](blexsy/README.md) for Android SDK setup, build commands, and Gradle options.

```bash
cd blexsy
./gradlew :app:assembleDebug
./gradlew :app:assembleRelease -PsplitAbi   # Build per-ABI APKs (armeabi-v7a, arm64-v8a, x86, x86_64) + universal APK
./gradlew :app:testDebugUnitTest
```

## Changelog

See [`changelogs.md`](changelogs.md) for detailed release notes.

## License

MIT — see [`LICENSE.txt`](LICENSE.txt).
