import { SettingsDialog } from "@/components/settings-dialog";
import { LibrarySidebar } from "@/components/library-sidebar";
import { RightDock } from "@/components/right-dock";
import { Slider } from "@/components/ui/slider";
import { HomePage } from "@/pages/home-page";
import { SearchPage } from "@/pages/search-page";
import { LibraryPage } from "@/pages/library-page";
import { DownloadsPage } from "@/pages/downloads-page";
import { LyricsPage } from "@/pages/lyrics-page";
import { ProfilePage, buildNotionistsAvatarUrl } from "@/pages/profile-page";
import { ArtistPage } from "@/pages/artist-page";
import { AlbumPage } from "@/pages/album-page";
import { PlaylistPage } from "@/pages/playlist-page";
import { GenrePage } from "@/pages/genre-page";
import React, { useEffect, useRef, useState, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { formatTime } from "@/lib/format-time";
import { createAudioFadeController } from "@/lib/audio-fade";
import { BioHtml } from "@/lib/bio-html";
import { getTrackArtists, type TrackArtistOption } from "@/lib/track-artists";
import { RADIO_TARGET, RADIO_REFILL_THRESHOLD, RADIO_HISTORY, radioRetryDelay, sameTrack, uniqueRadioTracks } from "@/lib/radio-policy";
import {
  Home,
  Search,
  User,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Repeat,
  Repeat1,
  Volume2,
  VolumeX,
  Heart,
  Radio,
  ListMusic,
  Plus,
  ChevronLeft,
  Maximize2,
  Timer,
  Info,
  CheckCircle2,
  Settings,
  X,
  ExternalLink,
  Disc,
  Music2,
  Download,
  Check,
  Loader2,
  Mic2,
  Compass,
  FolderOpen,
} from "lucide-react";
import type {
  AlbumDetail,
  AlbumSummary,
  ArtistDetail,
  ArtistSummary,
  BrowseCategory,
  DesktopSettings,
  DownloadedTrack,
  DownloadJob,
  DownloadProgressPayload,
  GenrePage as GenreDetail,
  HomeFeedData,
  LibrarySnapshot,
  LyricsResult,
  PlaybackSnapshot,
  Playlist,
  PlaylistDetail,
  RadioBatchResult,
  SearchResultData,
  Track,
  TrackCredits,
  TrackContextMenu,
  NavTab,
  ScreenRoute,
} from "./types";

const DEFAULT_SETTINGS: DesktopSettings = {
  closeToTray: true,
  minimizeToTray: false,
  discordRpcEnabled: true,
  discordClientId: "",
  playerVolume: 0.8,
  audioNormalization: true,
  autoplayEnabled: true,
  windowWidthDp: 1240,
  windowHeightDp: 800,
  windowMaximized: false,
};

export default function App() {
  // Navigation & Route Stack
  const [activeTab, setActiveTab] = useState<NavTab>("home");
  const [routeStack, setRouteStack] = useState<ScreenRoute[]>([{ kind: "tab" }]);
  const [showFullLyrics, setShowFullLyrics] = useState(false);
  const currentRoute = routeStack[routeStack.length - 1] || { kind: "tab" };

  const pushRoute = useCallback((route: ScreenRoute) => {
    setShowFullLyrics(false);
    setRouteStack((prev) => [...prev, route]);
  }, []);

  const popRoute = useCallback(() => {
    setShowFullLyrics(false);
    setRouteStack((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev));
  }, []);

  // Home & Catalog Data
  const [homeFeed, setHomeFeed] = useState<HomeFeedData | null>(null);
  const [isLoadingHome, setIsLoadingHome] = useState(true);
  const [browseCategories, setBrowseCategories] = useState<BrowseCategory[]>([]);

  // Search State
  const [searchQuery, setSearchQuery] = useState("");
  const [searchSuggestions, setSearchSuggestions] = useState<string[]>([]);
  const [searchResults, setSearchResults] = useState<SearchResultData | null>(null);
  const [isSearching, setIsSearching] = useState(false);

  // Library & Settings State
  const [library, setLibrary] = useState<LibrarySnapshot>({
    favorites: [],
    playlists: [],
    recent: [],
    counts: {},
    followed_artists: [],
    saved_albums: [],
  });
  const [libraryFilter, setLibraryFilter] = useState<"ALL" | "PLAYLISTS" | "ARTISTS" | "ALBUMS">("ALL");
  const [downloads, setDownloads] = useState<DownloadedTrack[]>([]);
  const [downloadingIds, setDownloadingIds] = useState<string[]>([]);
  const [downloadJobs, setDownloadJobs] = useState<Record<string, DownloadJob>>({});
  const [settings, setSettings] = useState<DesktopSettings>(DEFAULT_SETTINGS);
  const [dataDirPath, setDataDirPath] = useState("");
  const [discordStatus, setDiscordStatus] = useState("Siap");
  const [discordSyncNonce, setDiscordSyncNonce] = useState(0);
  const latestPositionMsRef = useRef(0);

  // Audio Player State
  const [currentTrack, setCurrentTrack] = useState<Track | null>(null);
  const [queue, setQueue] = useState<Track[]>([]);
  const [queueIndex, setQueueIndex] = useState<number>(-1);
  const [queueSource, setQueueSource] = useState<"CONTEXT" | "RADIO">("CONTEXT");
  const [contextTitle, setContextTitle] = useState<string | null>(null);
  const [radioSeed, setRadioSeed] = useState<Track | null>(null);
  const [isRadioLoading, setIsRadioLoading] = useState(false);
  const [radioError, setRadioError] = useState<string | null>(null);
  const [radioRetryAt, setRadioRetryAt] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [positionMs, setPositionMs] = useState(0);
  const [durationMs, setDurationMs] = useState(0);
  const [repeatMode, setRepeatMode] = useState<"ALL" | "ONE" | "OFF">("ALL");
  const [volume, setVolume] = useState(0.8);
  const [isMuted, setIsMuted] = useState(false);

  // Right Dock & Window State
  const [rightDockMode, setRightDockMode] = useState<"NOW_PLAYING" | "QUEUE">("NOW_PLAYING");
  const [showRightDock, setShowRightDock] = useState(true);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem("blexsy.sidebarCollapsed") === "1";
    } catch {
      return false;
    }
  });
  const [profileName, setProfileName] = useState(() => {
    try {
      return localStorage.getItem("blexsy.profileName")?.trim() || "Blexsy Listener";
    } catch {
      return "Blexsy Listener";
    }
  });
  const updateProfileName = useCallback((nextName: string) => {
    const cleanName = nextName.trim().slice(0, 48) || "Blexsy Listener";
    setProfileName(cleanName);
    try {
      localStorage.setItem("blexsy.profileName", cleanName);
    } catch {
      // ignore storage errors
    }
  }, []);
  const [scrubMs, setScrubMs] = useState<number | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Lyrics & Translation
  const [lyricsData, setLyricsData] = useState<LyricsResult | null>(null);
  const [isLoadingLyrics, setIsLoadingLyrics] = useState(false);
  const [showTranslation, setShowTranslation] = useState(false);
  const [translatedLines, setTranslatedLines] = useState<Record<number, string>>({});
  const translatedTrackIdRef = useRef<string | null>(null);

  // Detail Screen Data
  const [artistDetail, setArtistDetail] = useState<ArtistDetail | null>(null);
  const [albumDetail, setAlbumDetail] = useState<AlbumDetail | null>(null);
  const [playlistDetail, setPlaylistDetail] = useState<PlaylistDetail | null>(null);
  const [genreDetail, setGenreDetail] = useState<GenreDetail | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [showArtistBioModal, setShowArtistBioModal] = useState(false);

  // Modals & Context Menu
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showCreatePlaylistModal, setShowCreatePlaylistModal] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState("");
  const [showImportSpotifyModal, setShowImportSpotifyModal] = useState(false);
  const [spotifyImportInput, setSpotifyImportInput] = useState("");
  const [isImportingSpotify, setIsImportingSpotify] = useState(false);
  const [addToPlaylistTrack, setAddToPlaylistTrack] = useState<Track | null>(null);
  const [creditsModalTrack, setCreditsModalTrack] = useState<Track | null>(null);
  const [creditsData, setCreditsData] = useState<TrackCredits | null>(null);
  const [artistPickerTrack, setArtistPickerTrack] = useState<{
    title: string;
    artists: TrackArtistOption[];
  } | null>(null);
  const [dockArtist, setDockArtist] = useState<ArtistDetail | null>(null);
  const [isLoadingDockArtist, setIsLoadingDockArtist] = useState(false);
  const [dockCredits, setDockCredits] = useState<TrackCredits | null>(null);
  const [isLoadingDockCredits, setIsLoadingDockCredits] = useState(false);
  const dockArtistCacheRef = useRef<Record<string, ArtistDetail>>({});
  const dockCreditsCacheRef = useRef<Record<string, TrackCredits>>({});
  const [showSleepTimerModal, setShowSleepTimerModal] = useState(false);
  const [sleepTimerEndsAt, setSleepTimerEndsAt] = useState<number | null>(null);
  const [contextMenu, setContextMenu] = useState<TrackContextMenu | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [showCommandPalette, setShowCommandPalette] = useState(false);
  const [cmdQuery, setCmdQuery] = useState("");
  const [cmdResults, setCmdResults] = useState<SearchResultData | null>(null);
  const [isCmdSearching, setIsCmdSearching] = useState(false);

  // Audio Element & Web Audio API Normalization Nodes
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioFadeRef = useRef(createAudioFadeController());
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const compressorRef = useRef<DynamicsCompressorNode | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const waitingForRadioRef = useRef(false);
  const radioSessionRef = useRef(0);
  const radioRequestRef = useRef<number | null>(null);
  const radioContinuationRef = useRef<string | null>(null);
  const radioRecentRef = useRef<Track[]>([]);
  const radioRetryAttemptRef = useRef(0);
  const queueRef = useRef(queue);
  const queueIndexRef = useRef(queueIndex);
  queueRef.current = queue;
  queueIndexRef.current = queueIndex;

  const resetRadioSession = useCallback((tracks: Track[]) => {
    radioSessionRef.current++;
    waitingForRadioRef.current = false;
    radioRequestRef.current = null;
    radioContinuationRef.current = null;
    radioRecentRef.current = tracks.slice(-300);
    radioRetryAttemptRef.current = 0;
    setRadioRetryAt(0);
    setRadioError(null);
    setIsRadioLoading(false);
  }, []);

  useEffect(() => () => { radioSessionRef.current++; }, []);
  const spinRecordedRef = useRef(false);
  const pendingSeekMsRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((cur) => (cur === msg ? null : cur));
    }, 2800);
  }, []);

  // Persist Library helper
  const persistLibrary = useCallback((nextLib: LibrarySnapshot) => {
    setLibrary(nextLib);
    invoke("save_library", { snapshot: nextLib }).catch(() => {});
  }, []);

  // Persist Settings helper
  const persistSettings = useCallback((nextSettings: DesktopSettings) => {
    setSettings(nextSettings);
    invoke("save_settings", { settings: nextSettings })
      .then(() => {
        setDiscordSyncNonce((n) => n + 1);
      })
      .catch(() => {});
  }, []);

  // Setup Web Audio API chain for Real-Time Loudness Normalization
  const ensureWebAudioChain = useCallback(
    (normEnabled: boolean) => {
      const audioEl = audioRef.current;
      if (!audioEl) return;
      try {
        if (!audioCtxRef.current) {
          const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
          const ctx = new Ctx();
          const source = ctx.createMediaElementSource(audioEl);
          const comp = ctx.createDynamicsCompressor();
          comp.threshold.value = -22;
          comp.knee.value = 18;
          comp.ratio.value = 3.5;
          comp.attack.value = 0.005;
          comp.release.value = 0.22;

          const gain = ctx.createGain();
          gain.gain.value = normEnabled ? 1.22 : 1.0;

          source.connect(comp);
          comp.connect(gain);
          gain.connect(ctx.destination);

          audioCtxRef.current = ctx;
          compressorRef.current = comp;
          gainNodeRef.current = gain;
        }
        if (audioCtxRef.current.state === "suspended") {
          audioCtxRef.current.resume().catch(() => {});
        }
        if (compressorRef.current && gainNodeRef.current) {
          compressorRef.current.ratio.value = normEnabled ? 3.5 : 1.0;
          compressorRef.current.threshold.value = normEnabled ? -22 : 0;
          gainNodeRef.current.gain.value = normEnabled ? 1.22 : 1.0;
        }
      } catch {
        // Fallback to direct HTML5 audio if AudioContext already bound
      }
    },
    []
  );

  // Extract dominant & secondary ambient colors from current track artwork
  useEffect(() => {
    const imgUrl = currentTrack?.image;
    if (!imgUrl) return;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 24;
        canvas.height = 24;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, 24, 24);
        const data = ctx.getImageData(0, 0, 24, 24).data;
        let r1 = 0, g1 = 0, b1 = 0, c1 = 0;
        let r2 = 0, g2 = 0, b2 = 0, c2 = 0;
        const half = data.length / 2;
        for (let i = 0; i < data.length; i += 4) {
          const br = data[i] + data[i + 1] + data[i + 2];
          if (br > 45 && br < 680) {
            if (i < half) {
              r1 += data[i];
              g1 += data[i + 1];
              b1 += data[i + 2];
              c1++;
            } else {
              r2 += data[i];
              g2 += data[i + 1];
              b2 += data[i + 2];
              c2++;
            }
          }
        }
        if (c1 > 0) {
          const pR = Math.round(r1 / c1);
          const pG = Math.round(g1 / c1);
          const pB = Math.round(b1 / c1);
          document.documentElement.style.setProperty(
            "--ambient-primary",
            `rgba(${pR}, ${pG}, ${pB}, 0.34)`
          );
        }
        if (c2 > 0) {
          const sR = Math.round(r2 / c2);
          const sG = Math.round(g2 / c2);
          const sB = Math.round(b2 / c2);
          document.documentElement.style.setProperty(
            "--ambient-secondary",
            `rgba(${sR}, ${sG}, ${sB}, 0.28)`
          );
        }
      } catch {
        // Ignore CORS tainted canvas
      }
    };
    img.src = imgUrl;
  }, [currentTrack?.image]);

  // Initial Bootstrap: Load settings, library, playback snapshot, and Home Feed
  useEffect(() => {
    (async () => {
      try {
        const [loadedSettings, loadedLib, snapshot, dirPath, loadedDownloads] = await Promise.all([
          invoke<DesktopSettings>("load_settings").catch(() => DEFAULT_SETTINGS),
          invoke<LibrarySnapshot>("load_library").catch(() => ({
            favorites: [],
            playlists: [],
            recent: [],
            counts: {},
            followed_artists: [],
            saved_albums: [],
          })),
          invoke<PlaybackSnapshot>("load_playback_snapshot").catch(() => null),
          invoke<string>("get_data_dir_path").catch(() => ""),
          invoke<DownloadedTrack[]>("load_downloads").catch(() => []),
        ]);

        setSettings(loadedSettings);
        setVolume(loadedSettings.playerVolume ?? 0.8);
        setLibrary(loadedLib);
        setDataDirPath(dirPath);
        setDownloads(loadedDownloads);

        if (snapshot?.lastTrack) {
          const restoredQueue =
            snapshot.lastQueue && snapshot.lastQueue.length > 0
              ? snapshot.lastQueue
              : [snapshot.lastTrack];
          const idx = Math.max(
            0,
            restoredQueue.findIndex((t) => t.id === snapshot.lastTrack?.id)
          );
          setCurrentTrack(snapshot.lastTrack);
          setQueue(restoredQueue);
          setQueueIndex(idx);
          setPositionMs(snapshot.lastPositionMs || 0);
          setDurationMs(snapshot.lastTrack.durationMs || 0);
          setQueueSource(snapshot.lastQueueSource === "RADIO" ? "RADIO" : "CONTEXT");
          setContextTitle(snapshot.lastContextTitle || null);
          if (snapshot.lastQueueSource === "RADIO") {
            resetRadioSession(restoredQueue);
            setRadioSeed(snapshot.lastRadioSeed || snapshot.lastTrack);
          }
        }
      } catch {
        // Ignore bootstrap errors
      }

      try {
        setIsLoadingHome(true);
        const feed = await invoke<HomeFeedData>("get_home_feed");
        setHomeFeed(feed);
      } catch {
        // Ignore network error
      } finally {
        setIsLoadingHome(false);
      }

      invoke<BrowseCategory[]>("get_browse_categories")
        .then(setBrowseCategories)
        .catch(() => {});
    })();
  }, []);

  // Load and play a track at a specific queue index
  const loadAndPlayQueueIndex = useCallback(
    async (
      targetQueue: Track[],
      targetIdx: number,
      startPosMs = 0,
      autoPlay = true
    ) => {
      if (targetIdx < 0 || targetIdx >= targetQueue.length) return;
      waitingForRadioRef.current = false;
      const track = targetQueue[targetIdx];
      setCurrentTrack(track);
      setQueueIndex(targetIdx);
      setPositionMs(startPosMs);
      setDurationMs(track.durationMs || 0);
      spinRecordedRef.current = false;
      pendingSeekMsRef.current = startPosMs > 0 ? startPosMs : null;

      if (!autoPlay) return;

      setIsBuffering(true);
      try {
        const res = await invoke<{ streamUrl: string; youtubeId: string }>(
          "resolve_track_stream",
          { track }
        );
        const updatedTrack: Track = { ...track, youtubeId: res.youtubeId };
        setCurrentTrack(updatedTrack);

        const audioEl = audioRef.current;
        if (audioEl) {
          audioFadeRef.current.cancel();
          ensureWebAudioChain(settings.audioNormalization);
          audioEl.src = res.streamUrl;
          audioEl.volume = isMuted ? 0 : volume;
          if (startPosMs > 0) {
            try {
              audioEl.currentTime = startPosMs / 1000;
            } catch {
              // Applied in onLoadedMetadata via pendingSeekMsRef
            }
          }
          await audioEl.play();
          setIsPlaying(true);
        }
      } catch (err) {
        showToast(`Gagal memutar: ${String(err)}`);
        setIsPlaying(false);
      } finally {
        setIsBuffering(false);
      }
    },
    [ensureWebAudioChain, isMuted, settings.audioNormalization, showToast, volume]
  );

  const fetchAndAppendRadio = useCallback(async (seed: Track) => {
    const session = radioSessionRef.current;
    if (radioRequestRef.current === session) return;
    radioRequestRef.current = session;
    setIsRadioLoading(true);
    const retry = () => {
      radioRetryAttemptRef.current++;
      setRadioError("Radio belum tersedia. Mencoba lagi otomatis…");
      setRadioRetryAt(Date.now() + radioRetryDelay(radioRetryAttemptRef.current));
    };
    try {
      const batch = await invoke<RadioBatchResult>("get_radio_tracks", {
        seed,
        continuation: radioContinuationRef.current,
      });
      if (session !== radioSessionRef.current) return;
      // Preserve the token on failure; an exhausted page restarts from the original seed.
      if (batch.tracks.length || batch.continuation) {
        radioContinuationRef.current = batch.continuation || null;
      }
      const latest = queueRef.current;
      const slots = Math.max(0, RADIO_TARGET - (latest.length - queueIndexRef.current - 1));
      const added = uniqueRadioTracks(latest, batch.tracks, radioRecentRef.current, slots)
        .map((track) => ({ ...track, queueEntryId: crypto.randomUUID(), queueTier: "AUTOPLAY" }));
      if (!added.length) {
        retry();
        return;
      }
      radioRecentRef.current = [...radioRecentRef.current, ...added].slice(-300);
      setQueue((prev) => session === radioSessionRef.current ? [...prev, ...added] : prev);
      radioRetryAttemptRef.current = 0;
      setRadioError(null);
      setRadioRetryAt(0);
    } catch {
      if (session === radioSessionRef.current) retry();
    } finally {
      if (session === radioSessionRef.current) {
        radioRequestRef.current = null;
        setIsRadioLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (queue.length === 0 || queueIndex < 0) return;
    if (queueSource !== "RADIO") {
      if (settings.autoplayEnabled && repeatMode === "OFF" && queueIndex === queue.length - 1 && currentTrack) {
        resetRadioSession(queue);
        setQueueSource("RADIO");
        setRadioSeed(currentTrack);
        fetchAndAppendRadio(currentTrack);
      }
      return;
    }
    if (!radioSeed || queue.length - queueIndex - 1 > RADIO_REFILL_THRESHOLD) return;
    const timer = setTimeout(() => fetchAndAppendRadio(radioSeed), Math.max(0, radioRetryAt - Date.now()));
    return () => clearTimeout(timer);
  }, [queue, queueIndex, queueSource, radioSeed, currentTrack, repeatMode,
    settings.autoplayEnabled, radioRetryAt, fetchAndAppendRadio, resetRadioSession]);

  // ponytail: retain 10 played entries for Previous; add separate history paging only if needed.
  useEffect(() => {
    if (queueSource !== "RADIO" || queueIndex <= RADIO_HISTORY) return;
    const drop = queueIndex - RADIO_HISTORY;
    setQueue((prev) => prev.slice(drop));
    setQueueIndex((index) => index - drop);
  }, [queueSource, queueIndex]);

  // Play track with context queue
  const playTrack = useCallback(
    (track: Track, contextList?: Track[], ctxTitle?: string | null) => {
      const rawList =
        contextList && contextList.length > 0 ? contextList : [track];
      const normalized = rawList.map((t, i) => ({
        ...t,
        queueEntryId: t.queueEntryId || `${t.id}-${i}-${Date.now()}`,
        queueTier: "CONTEXT",
      }));
      let targetIdx = normalized.findIndex((t) => t.id === track.id);
      if (targetIdx < 0) {
        normalized.unshift({
          ...track,
          queueEntryId: `${track.id}-0-${Date.now()}`,
          queueTier: "CONTEXT",
        });
        targetIdx = 0;
      }
      resetRadioSession([]);
      setQueueSource("CONTEXT");
      setContextTitle(ctxTitle ?? null);
      setRadioSeed(null);
      setQueue(normalized);
      loadAndPlayQueueIndex(normalized, targetIdx, 0, true);
    },
    [loadAndPlayQueueIndex, resetRadioSession]
  );

  // Seamless Start Song Radio: NEVER restarts the currently playing song from 0:00!
  const startSongRadio = useCallback(
    (seed: Track) => {
      const isSameTrack = currentTrack != null && sameTrack(currentTrack, seed);

      const effectiveSeed = isSameTrack && currentTrack ? currentTrack : seed;
      const headEntry: Track = {
        ...effectiveSeed,
        queueEntryId: effectiveSeed.queueEntryId || `${effectiveSeed.id}-radio-0`,
        queueTier: "CONTEXT",
      };

      resetRadioSession([effectiveSeed]);

      setQueueSource("RADIO");
      setContextTitle(null);
      setRadioSeed(effectiveSeed);
      queueRef.current = [headEntry];
      queueIndexRef.current = 0;
      setQueue([headEntry]);
      setQueueIndex(0);

      if (!isSameTrack) {
        loadAndPlayQueueIndex([headEntry], 0, 0, true);
      }

      fetchAndAppendRadio(effectiveSeed);
      showToast(`Membuat antrean Radio: ${effectiveSeed.title}`);
    },
    [currentTrack, fetchAndAppendRadio, loadAndPlayQueueIndex, resetRadioSession, showToast]
  );

  const togglePlayPause = useCallback(() => {
    waitingForRadioRef.current = false;
    const audioEl = audioRef.current;
    if (!audioEl || !currentTrack) return;
    if (!audioEl.src) {
      loadAndPlayQueueIndex(queue, Math.max(0, queueIndex), positionMs, true);
      return;
    }
    const targetVol = isMuted ? 0 : volume;
    if (audioEl.paused || audioFadeRef.current.isPausing) {
      const wasPaused = audioEl.paused;
      audioFadeRef.current.cancel();
      ensureWebAudioChain(settings.audioNormalization);
      setIsPlaying(true);
      if (wasPaused) {
        audioEl.volume = 0;
        audioEl
          .play()
          .then(() => {
            audioFadeRef.current.fadeTo(audioEl, targetVol, 180);
          })
          .catch(() => setIsPlaying(false));
      } else {
        audioFadeRef.current.fadeTo(audioEl, targetVol, 180);
      }
    } else {
      setIsPlaying(false);
      audioFadeRef.current.fadeTo(audioEl, 0, 180, { pauseOnComplete: true });
    }
  }, [
    currentTrack,
    ensureWebAudioChain,
    isMuted,
    loadAndPlayQueueIndex,
    positionMs,
    queue,
    queueIndex,
    settings.audioNormalization,
    volume,
  ]);

  const playNext = useCallback(() => {
    if (queueIndex + 1 < queue.length) {
      loadAndPlayQueueIndex(queue, queueIndex + 1, 0, true);
    } else if (queueSource === "RADIO" && radioSeed) {
      waitingForRadioRef.current = true;
      if (!radioRetryAt || Date.now() >= radioRetryAt) fetchAndAppendRadio(radioSeed);
    } else if (repeatMode === "ALL" && queue.length > 0) {
      loadAndPlayQueueIndex(queue, 0, 0, true);
    } else if (currentTrack && settings.autoplayEnabled && repeatMode === "OFF") {
      startSongRadio(currentTrack);
      waitingForRadioRef.current = true;
    }
  }, [currentTrack, loadAndPlayQueueIndex, queue, queueIndex, repeatMode, startSongRadio,
    queueSource, radioSeed, radioRetryAt, settings.autoplayEnabled, fetchAndAppendRadio]);

  useEffect(() => {
    if (!waitingForRadioRef.current || queueIndex + 1 >= queue.length) return;
    waitingForRadioRef.current = false;
    loadAndPlayQueueIndex(queue, queueIndex + 1, 0, true);
  }, [queue, queueIndex, loadAndPlayQueueIndex]);

  const playPrevious = useCallback(() => {
    const audioEl = audioRef.current;
    if (audioEl && audioEl.currentTime > 3) {
      audioEl.currentTime = 0;
      setPositionMs(0);
    } else if (queueIndex > 0) {
      loadAndPlayQueueIndex(queue, queueIndex - 1, 0, true);
    } else if (audioEl) {
      audioEl.currentTime = 0;
      setPositionMs(0);
    }
  }, [loadAndPlayQueueIndex, queue, queueIndex]);

  const seekToMs = useCallback(
    (ms: number) => {
      const clamped = Math.max(0, Math.min(durationMs || 0, ms));
      latestPositionMsRef.current = clamped;
      setPositionMs(clamped);
      const audioEl = audioRef.current;
      if (audioEl && audioEl.src) {
        pendingSeekMsRef.current = null;
        audioEl.currentTime = clamped / 1000;
      } else {
        pendingSeekMsRef.current = clamped;
      }
      setDiscordSyncNonce((n) => n + 1);
    },
    [durationMs]
  );

  const addToQueue = useCallback(
    (track: Track, isNext: boolean) => {
      setQueue((prev) => {
        const copy = [...prev];
        const entry: Track = {
          ...track,
          queueEntryId: `${track.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          queueTier: "USER_QUEUE",
        };
        const start = Math.max(0, queueIndex + 1);
        if (isNext) {
          copy.splice(start, 0, entry);
        } else {
          let insertIdx = copy.length;
          for (let i = start; i < copy.length; i++) {
            if (copy[i].queueTier !== "USER_QUEUE") {
              insertIdx = i;
              break;
            }
          }
          copy.splice(insertIdx, 0, entry);
        }
        return copy;
      });
      showToast(isNext ? "Diputar berikutnya" : "Ditambahkan ke antrean");
    },
    [queueIndex, showToast]
  );

  const removeFromQueue = useCallback(
    (targetIdx: number) => {
      if (targetIdx === queueIndex) return;
      setQueue((prev) => prev.filter((_, idx) => idx !== targetIdx));
      if (targetIdx < queueIndex) {
        setQueueIndex((i) => Math.max(0, i - 1));
      }
    },
    [queueIndex]
  );

  // Toggle Fullscreen (Native Tauri Win32 Window Fullscreen)
  const toggleFullscreen = useCallback(async () => {
    try {
      const win = getCurrentWindow();
      const cur = await win.isFullscreen();
      await win.setFullscreen(!cur);
      setIsFullscreen(!cur);
    } catch {
      // Ignore
    }
  }, []);

  // Listen to System Tray commands from Rust
  useEffect(() => {
    const unlistenPromise = listen<string>("tray-command", (ev) => {
      if (ev.payload === "play-pause") togglePlayPause();
      else if (ev.payload === "next") playNext();
      else if (ev.payload === "prev") playPrevious();
      else if (ev.payload === "quit") {
        const cur = latestSnapshotRef.current;
        if (cur.currentTrack) {
          invoke("save_playback_snapshot", {
            snapshot: {
              lastTrack: cur.currentTrack,
              lastQueue: cur.queue.slice(0, 100),
              lastPositionMs: Math.floor(cur.positionMs),
              lastQueueSource: cur.queueSource,
              lastContextTitle: cur.contextTitle,
              lastRadioSeed: cur.radioSeed,
            },
          }).catch(() => {});
        }
        const confirmExit = () => {
          invoke("confirm_app_exit").catch(() => {});
        };
        const audioEl = audioRef.current;
        if (audioEl && !audioEl.paused) {
          setIsPlaying(false);
          audioFadeRef.current.fadeTo(audioEl, 0, 180, {
            pauseOnComplete: true,
            onComplete: confirmExit,
          });
        } else {
          confirmExit();
        }
      }
    });
    return () => {
      unlistenPromise.then((u) => u());
    };
  }, [playNext, playPrevious, togglePlayPause]);

  latestPositionMsRef.current = positionMs;

  // Update Windows SMTC Media Session
  useEffect(() => {
    if ("mediaSession" in navigator && currentTrack) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: currentTrack.title,
        artist: currentTrack.artist,
        album: currentTrack.album || "Blexsy Music",
        artwork: currentTrack.image
          ? [{ src: currentTrack.image, sizes: "512x512", type: "image/jpeg" }]
          : [],
      });
      navigator.mediaSession.playbackState = isPlaying ? "playing" : "paused";
      navigator.mediaSession.setActionHandler("play", togglePlayPause);
      navigator.mediaSession.setActionHandler("pause", togglePlayPause);
      navigator.mediaSession.setActionHandler("previoustrack", playPrevious);
      navigator.mediaSession.setActionHandler("nexttrack", playNext);
    }
  }, [currentTrack, isPlaying, playNext, playPrevious, togglePlayPause]);

  // Update Discord Rich Presence (tracks play/pause, track switch, duration load, seek, and settings toggle)
  const durationSec = Math.floor((durationMs || currentTrack?.durationMs || 0) / 1000);
  useEffect(() => {
    let cancelled = false;
    invoke<string>("update_discord_rpc", {
      track: currentTrack,
      isPlaying,
      positionMs: Math.floor(latestPositionMsRef.current),
      durationMs: durationSec * 1000,
    })
      .then((status) => {
        if (!cancelled) setDiscordStatus(status);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [
    currentTrack?.id,
    currentTrack?.title,
    currentTrack?.artist,
    currentTrack?.image,
    isPlaying,
    durationSec,
    settings.discordRpcEnabled,
    settings.discordClientId,
    discordSyncNonce,
  ]);

  // Save Playback Snapshot immediately on track/state change, every 5s while playing, and on unload
  const latestSnapshotRef = useRef<{
    currentTrack: Track | null;
    queue: Track[];
    positionMs: number;
    queueSource: "CONTEXT" | "RADIO";
    contextTitle: string | null;
    radioSeed: Track | null;
  }>({
    currentTrack,
    queue,
    positionMs,
    queueSource,
    contextTitle,
    radioSeed,
  });
  latestSnapshotRef.current = {
    currentTrack,
    queue,
    positionMs,
    queueSource,
    contextTitle,
    radioSeed,
  };

  const flushPlaybackSnapshot = useCallback(() => {
    const cur = latestSnapshotRef.current;
    if (!cur.currentTrack) return;
    const snapshot: PlaybackSnapshot = {
      lastTrack: cur.currentTrack,
      lastQueue: cur.queue.slice(0, 100),
      lastPositionMs: Math.floor(cur.positionMs),
      lastQueueSource: cur.queueSource,
      lastContextTitle: cur.contextTitle,
      lastRadioSeed: cur.radioSeed,
    };
    invoke("save_playback_snapshot", { snapshot }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!currentTrack) return;
    flushPlaybackSnapshot();
  }, [currentTrack?.id, queue.length, queueSource, contextTitle, isPlaying, flushPlaybackSnapshot]);

  useEffect(() => {
    if (!currentTrack || !isPlaying) return;
    const interval = setInterval(flushPlaybackSnapshot, 5000);
    return () => clearInterval(interval);
  }, [currentTrack?.id, isPlaying, flushPlaybackSnapshot]);

  useEffect(() => {
    const onUnload = () => flushPlaybackSnapshot();
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, [flushPlaybackSnapshot]);

  // Fetch Synced Lyrics when currentTrack changes
  useEffect(() => {
    if (!currentTrack) {
      setLyricsData(null);
      setTranslatedLines({});
      translatedTrackIdRef.current = null;
      return;
    }
    let cancelled = false;
    setIsLoadingLyrics(true);
    setLyricsData(null);
    setTranslatedLines({});
    translatedTrackIdRef.current = null;
    invoke<LyricsResult>("get_lyrics", { track: currentTrack })
      .then((res) => {
        if (!cancelled) setLyricsData(res);
      })
      .catch(() => {
        if (!cancelled) setLyricsData(null);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingLyrics(false);
      });
    return () => {
      cancelled = true;
    };
  }, [currentTrack?.id]);

  // Load Artist Profile & Song Credits for Right Dock
  useEffect(() => {
    if (!showRightDock || rightDockMode !== "NOW_PLAYING" || !currentTrack) return;
    const artistKey = currentTrack.artistIds?.[0] || currentTrack.artist.split(",")[0]?.trim();
    if (!artistKey) {
      setDockArtist(null);
      return;
    }
    const cached = dockArtistCacheRef.current[artistKey];
    if (cached) {
      setDockArtist(cached);
      setIsLoadingDockArtist(false);
      return;
    }
    let cancelled = false;
    setIsLoadingDockArtist(true);
    setDockArtist(null);
    invoke<ArtistDetail>("get_artist_detail", { artistId: artistKey })
      .then((res) => {
        if (cancelled) return;
        dockArtistCacheRef.current[artistKey] = res;
        setDockArtist(res);
      })
      .catch(() => {
        if (!cancelled) setDockArtist(null);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingDockArtist(false);
      });
    return () => {
      cancelled = true;
    };
  }, [showRightDock, rightDockMode, currentTrack?.id, currentTrack?.artist, currentTrack?.artistIds?.[0]]);

  useEffect(() => {
    if (!showRightDock || rightDockMode !== "NOW_PLAYING" || !currentTrack) return;
    const cached = dockCreditsCacheRef.current[currentTrack.id];
    if (cached) {
      setDockCredits(cached);
      setIsLoadingDockCredits(false);
      return;
    }
    let cancelled = false;
    setIsLoadingDockCredits(true);
    setDockCredits(null);
    invoke<TrackCredits>("get_track_credits", { track: currentTrack })
      .then((res) => {
        if (cancelled) return;
        dockCreditsCacheRef.current[currentTrack.id] = res;
        setDockCredits(res);
      })
      .catch(() => {
        if (!cancelled) setDockCredits(null);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingDockCredits(false);
      });
    return () => {
      cancelled = true;
    };
  }, [showRightDock, rightDockMode, currentTrack?.id]);

  // Translate lyrics when showTranslation is enabled
  useEffect(() => {
    const trackId = currentTrack?.id;
    if (
      !showTranslation ||
      !trackId ||
      !lyricsData ||
      lyricsData.lines.length === 0 ||
      translatedTrackIdRef.current === trackId
    ) {
      return;
    }
    let cancelled = false;
    const rawTexts = lyricsData.lines.map((l) => (l.isGap ? "" : l.text));
    invoke<string[]>("translate_lyrics", { lines: rawTexts })
      .then((tr) => {
        if (cancelled) return;
        const map: Record<number, string> = {};
        tr.forEach((t, idx) => {
          const clean = t.trim();
          if (clean && !lyricsData.lines[idx]?.isGap) {
            map[idx] = clean;
          }
        });
        if (Object.keys(map).length > 0) {
          translatedTrackIdRef.current = trackId;
          setTranslatedLines(map);
        }
      })
      .catch(() => {
        if (!cancelled) showToast("Gagal menerjemahkan lirik");
      });
    return () => {
      cancelled = true;
    };
  }, [currentTrack?.id, lyricsData, showTranslation]);

  // Global Keyboard Shortcuts (Space, F11, Escape, Ctrl+K, Ctrl+M, Ctrl+Left/Right)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      const isInput = tag === "INPUT" || tag === "TEXTAREA";

      if (e.key === "F11") {
        e.preventDefault();
        toggleFullscreen();
      } else if (e.key === "Escape") {
        if (showCommandPalette) setShowCommandPalette(false);
        else if (contextMenu) setContextMenu(null);
        else if (artistPickerTrack) setArtistPickerTrack(null);
        else if (showArtistBioModal) setShowArtistBioModal(false);
        else if (showSettingsModal) setShowSettingsModal(false);
        else if (showFullLyrics) setShowFullLyrics(false);
        else if (routeStack.length > 1) popRoute();
        else if (isFullscreen) toggleFullscreen();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setShowCommandPalette((v) => !v);
      } else if (e.ctrlKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setShowFullLyrics(false);
        setActiveTab("search");
        setRouteStack([{ kind: "tab" }]);
        searchInputRef.current?.focus();
      } else if (!isInput && e.code === "Space") {
        e.preventDefault();
        togglePlayPause();
      } else if (e.ctrlKey && e.key === "ArrowRight") {
        e.preventDefault();
        playNext();
      } else if (e.ctrlKey && e.key === "ArrowLeft") {
        e.preventDefault();
        playPrevious();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    artistPickerTrack,
    contextMenu,
    isFullscreen,
    playNext,
    playPrevious,
    popRoute,
    routeStack.length,
    showArtistBioModal,
    showCommandPalette,
    showFullLyrics,
    showSettingsModal,
    toggleFullscreen,
    togglePlayPause,
  ]);

  // Command Palette (Ctrl + K) live search debounce
  useEffect(() => {
    if (!showCommandPalette) return;
    const q = cmdQuery.trim();
    if (!q) {
      setCmdResults(null);
      return;
    }
    const timer = setTimeout(async () => {
      setIsCmdSearching(true);
      try {
        const res = await invoke<SearchResultData>("search_catalog", {
          query: q,
          limit: 8,
          offset: 0,
        });
        setCmdResults(res);
      } catch {
        // Ignore
      } finally {
        setIsCmdSearching(false);
      }
    }, 240);
    return () => clearTimeout(timer);
  }, [cmdQuery, showCommandPalette]);

  // Search debounce & autocomplete
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults(null);
      setSearchSuggestions([]);
      return;
    }
    const t = setTimeout(async () => {
      setIsSearching(true);
      try {
        const [res, sug] = await Promise.all([
          invoke<SearchResultData>("search_catalog", { query: q, limit: 24, offset: 0 }),
          invoke<string[]>("search_suggest", { query: q }),
        ]);
        setSearchResults(res);
        setSearchSuggestions(sug.slice(0, 6));
      } catch {
        // Ignore
      } finally {
        setIsSearching(false);
      }
    }, 320);
    return () => clearTimeout(t);
  }, [searchQuery]);

  // Load detail screen data when route changes
  useEffect(() => {
    if (currentRoute.kind === "artist") {
      setIsLoadingDetail(true);
      setArtistDetail(null);
      invoke<ArtistDetail>("get_artist_detail", { artistId: currentRoute.id })
        .then(setArtistDetail)
        .catch((e) => showToast(String(e)))
        .finally(() => setIsLoadingDetail(false));
    } else if (currentRoute.kind === "album") {
      setIsLoadingDetail(true);
      setAlbumDetail(null);
      invoke<AlbumDetail>("get_album_detail", { albumId: currentRoute.id })
        .then(setAlbumDetail)
        .catch((e) => showToast(String(e)))
        .finally(() => setIsLoadingDetail(false));
    } else if (currentRoute.kind === "playlist" && !currentRoute.isLocal) {
      setIsLoadingDetail(true);
      setPlaylistDetail(null);
      invoke<PlaylistDetail>("get_playlist_detail", {
        playlistId: currentRoute.playlist.id,
      })
        .then(setPlaylistDetail)
        .catch((e) => showToast(String(e)))
        .finally(() => setIsLoadingDetail(false));
    } else if (currentRoute.kind === "genre") {
      setIsLoadingDetail(true);
      setGenreDetail(null);
      invoke<GenreDetail>("get_genre_page", { genreId: currentRoute.id })
        .then(setGenreDetail)
        .catch((e) => showToast(String(e)))
        .finally(() => setIsLoadingDetail(false));
    }
  }, [currentRoute, showToast]);

  // Sleep Timer watcher
  useEffect(() => {
    if (!sleepTimerEndsAt) return;
    const interval = setInterval(() => {
      if (Date.now() >= sleepTimerEndsAt) {
        if (audioRef.current && !audioRef.current.paused) {
          audioFadeRef.current.fadeTo(audioRef.current, 0, 350, { pauseOnComplete: true });
        }
        setIsPlaying(false);
        setSleepTimerEndsAt(null);
        showToast("Sleep Timer selesai — musik dijeda");
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [sleepTimerEndsAt, showToast]);

  // Library helpers
  const isTrackLiked = useCallback(
    (trackId: string) => library.favorites.some((t) => t.id === trackId),
    [library.favorites]
  );

  const toggleFavoriteTrack = useCallback(
    (track: Track) => {
      const exists = library.favorites.some((t) => t.id === track.id);
      const nextFavs = exists
        ? library.favorites.filter((t) => t.id !== track.id)
        : [track, ...library.favorites];
      persistLibrary({ ...library, favorites: nextFavs });
      showToast(exists ? "Dihapus dari Liked Bangers" : "Disimpan ke Liked Bangers");
    },
    [library, persistLibrary, showToast]
  );

  const selectTab = useCallback((tab: NavTab) => {
    setShowFullLyrics(false);
    setActiveTab(tab);
    setRouteStack([{ kind: "tab" }]);
  }, []);

  const openTrackArtist = useCallback(
    (track: Track) => {
      const artists = getTrackArtists(track);
      if (artists.length === 0) return;
      if (artists.length === 1) {
        pushRoute({ kind: "artist", id: artists[0].id });
      } else {
        setArtistPickerTrack({ title: track.title, artists });
      }
    },
    [pushRoute]
  );

  const findDownloadedTrack = useCallback(
    (trackId: string) => downloads.find((item) => item.track.id === trackId) || null,
    [downloads]
  );

  const openDownloadsFolder = useCallback(
    (filePath?: string) => {
      invoke("open_downloads_folder", { filePath: filePath ?? null }).catch((e) =>
        showToast(String(e))
      );
    },
    [showToast]
  );

  // Live Download Progress Listener
  useEffect(() => {
    const unlistenPromise = listen<DownloadProgressPayload>("download-progress", (event) => {
      const p = event.payload;
      setDownloadJobs((prev) => {
        const existing = prev[p.trackId];
        if (!existing) return prev;
        if (p.status === "done") {
          const next = { ...prev };
          delete next[p.trackId];
          return next;
        }
        return {
          ...prev,
          [p.trackId]: {
            ...existing,
            downloadedBytes: p.downloadedBytes,
            totalBytes: p.totalBytes,
            percent: p.percent,
            status: p.status,
            error: p.error ?? null,
          },
        };
      });
    });
    return () => {
      unlistenPromise.then((u) => u());
    };
  }, []);

  const dismissDownloadJob = useCallback((trackId: string) => {
    setDownloadJobs((prev) => {
      const next = { ...prev };
      delete next[trackId];
      return next;
    });
  }, []);

  const downloadTrack = useCallback(
    async (track: Track) => {
      const existing = findDownloadedTrack(track.id);
      if (existing) {
        openDownloadsFolder(existing.filePath);
        return;
      }
      if (downloadingIds.includes(track.id)) return;
      setDownloadingIds((prev) => [...prev, track.id]);
      setDownloadJobs((prev) => ({
        ...prev,
        [track.id]: {
          track,
          downloadedBytes: 0,
          totalBytes: null,
          percent: 0,
          status: "resolving",
          error: null,
        },
      }));
      showToast(`Mengunduh ${track.title}...`);
      try {
        const saved = await invoke<DownloadedTrack>("download_track", { track });
        setDownloads((prev) => [saved, ...prev.filter((item) => item.track.id !== saved.track.id)]);
        dismissDownloadJob(track.id);
        showToast(`Tersimpan: ${saved.fileName}`);
      } catch (err) {
        const msg = String(err);
        setDownloadJobs((prev) => ({
          ...prev,
          [track.id]: {
            track,
            downloadedBytes: prev[track.id]?.downloadedBytes ?? 0,
            totalBytes: prev[track.id]?.totalBytes ?? null,
            percent: prev[track.id]?.percent ?? 0,
            status: "error",
            error: msg,
          },
        }));
        showToast(msg);
      } finally {
        setDownloadingIds((prev) => prev.filter((id) => id !== track.id));
      }
    },
    [dismissDownloadJob, downloadingIds, findDownloadedTrack, openDownloadsFolder, showToast]
  );

  const deleteDownload = useCallback(
    async (trackId: string) => {
      try {
        await invoke("delete_download", { trackId });
        setDownloads((prev) => prev.filter((item) => item.track.id !== trackId));
        showToast("Unduhan dihapus");
      } catch (err) {
        showToast(String(err));
      }
    },
    [showToast]
  );

  const toggleFollowArtist = useCallback(
    (artist: ArtistSummary) => {
      const exists = library.followed_artists.some((a) => a.id === artist.id);
      const next = exists
        ? library.followed_artists.filter((a) => a.id !== artist.id)
        : [artist, ...library.followed_artists];
      persistLibrary({ ...library, followed_artists: next });
      showToast(exists ? `Berhenti mengikuti ${artist.name}` : `Mengikuti ${artist.name}`);
    },
    [library, persistLibrary, showToast]
  );

  const toggleSaveAlbum = useCallback(
    (album: AlbumSummary) => {
      const exists = library.saved_albums.some((a) => a.id === album.id);
      const next = exists
        ? library.saved_albums.filter((a) => a.id !== album.id)
        : [album, ...library.saved_albums];
      persistLibrary({ ...library, saved_albums: next });
      showToast(exists ? "Album dihapus dari Library" : "Album disimpan ke Library");
    },
    [library, persistLibrary, showToast]
  );

  const handleVolumeUpdate = useCallback(
    (newVol: number) => {
      const clamped = Math.max(0, Math.min(1, newVol));
      setVolume(clamped);
      setIsMuted(clamped === 0);
      if (audioRef.current) {
        if (audioFadeRef.current.isPausing) {
          audioFadeRef.current.cancel();
          audioRef.current.pause();
        } else {
          audioFadeRef.current.cancel();
        }
        audioRef.current.volume = clamped;
      }
      persistSettings({ ...settings, playerVolume: clamped });
    },
    [persistSettings, settings]
  );

  useEffect(() => () => audioFadeRef.current.cancel(), []);

  useEffect(() => {
    setScrubMs(null);
  }, [currentTrack?.id]);

  const displayPositionMs = scrubMs ?? positionMs;
  const maxSeekMs = Math.max(1000, Math.round(durationMs));

  const toggleTranslation = useCallback(() => setShowTranslation((value) => !value), []);

  // Hidden HTML5 Audio Element
  const audioElement = (
    <audio
      ref={audioRef}
      crossOrigin="anonymous"
      onTimeUpdate={(e) => {
        if (pendingSeekMsRef.current !== null && pendingSeekMsRef.current > 0) {
          return;
        }
        const curMs = e.currentTarget.currentTime * 1000;
        setPositionMs(curMs);
        const dur = e.currentTarget.duration * 1000;
        if (Number.isFinite(dur) && dur > 0) {
          setDurationMs(dur);
        }
        // Record recent & play count after 3s of playback
        if (!spinRecordedRef.current && currentTrack && curMs >= 3000) {
          spinRecordedRef.current = true;
          const nextRecent = [
            currentTrack,
            ...library.recent.filter((t) => t.id !== currentTrack.id),
          ].slice(0, 40);
          const nextCounts = {
            ...library.counts,
            [currentTrack.id]: (library.counts[currentTrack.id] || 0) + 1,
          };
          persistLibrary({ ...library, recent: nextRecent, counts: nextCounts });
        }
      }}
      onLoadedMetadata={(e) => {
        const dur = e.currentTarget.duration * 1000;
        if (Number.isFinite(dur) && dur > 0) {
          setDurationMs(dur);
        }
        if (pendingSeekMsRef.current !== null && pendingSeekMsRef.current > 0) {
          const targetSec = pendingSeekMsRef.current / 1000;
          pendingSeekMsRef.current = null;
          e.currentTarget.currentTime = targetSec;
          setPositionMs(targetSec * 1000);
        }
      }}
      onEnded={() => {
        if (repeatMode === "ONE" && audioRef.current) {
          audioFadeRef.current.cancel();
          audioRef.current.volume = isMuted ? 0 : volume;
          audioRef.current.currentTime = 0;
          audioRef.current.play().catch(() => {});
        } else {
          playNext();
        }
      }}
      onPlay={() => setIsPlaying(true)}
      onPause={() => { waitingForRadioRef.current = false; setIsPlaying(false); }}
    />
  );

  return (
    <div
      className="app-shell"
      onClick={() => {
        if (contextMenu) setContextMenu(null);
      }}
    >
      {audioElement}

      {/* Global Top Bar */}
      <header className="desktop-topbar">
        <div className="topbar-left">
          <button
            className="topbar-brand-btn"
            onClick={() => selectTab("home")}
            title="Blexsy Beranda"
          >
            <img
              src="/icon.png"
              alt="Blexsy"
              style={{ width: 28, height: 28, borderRadius: 7, objectFit: "cover" }}
            />
          </button>
          {currentRoute.kind !== "tab" && (
            <button
              className="topbar-circle-btn"
              onClick={popRoute}
              title="Kembali"
              aria-label="Kembali"
            >
              <ChevronLeft size={18} />
            </button>
          )}
        </div>

        <div className="topbar-center">
          <button
            className={`topbar-circle-btn ${!showFullLyrics && activeTab === "home" && currentRoute.kind === "tab" ? "active" : ""}`}
            onClick={() => selectTab("home")}
            title="Beranda"
            aria-label="Beranda"
          >
            <Home size={18} />
          </button>

          <div className="topbar-search">
            <Search size={17} color="var(--text-secondary)" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              placeholder="Apa yang ingin kamu putar?"
              onFocus={() => {
                if (showFullLyrics || activeTab !== "search" || currentRoute.kind !== "tab") {
                  selectTab("search");
                }
              }}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                if (showFullLyrics || activeTab !== "search" || currentRoute.kind !== "tab") {
                  selectTab("search");
                }
              }}
            />
            {searchQuery && (
              <button
                className="topbar-search-icon-btn"
                onClick={() => {
                  setSearchQuery("");
                  if (showFullLyrics) setShowFullLyrics(false);
                }}
                title="Bersihkan pencarian"
                aria-label="Bersihkan pencarian"
              >
                <X size={15} />
              </button>
            )}
            <span className="topbar-search-divider" />
            <button
              className={`topbar-search-icon-btn ${!showFullLyrics && activeTab === "search" && currentRoute.kind === "tab" && !searchQuery ? "active" : ""}`}
              onClick={() => {
                setSearchQuery("");
                selectTab("search");
              }}
              title="Jelajahi Kategori"
              aria-label="Jelajahi Kategori"
            >
              <Compass size={17} />
            </button>
            <button
              className="topbar-kbd-btn"
              onClick={() => setShowCommandPalette(true)}
              title="Quick Find (Ctrl+K)"
            >
              Ctrl K
            </button>
          </div>
        </div>

        <div className="topbar-right">
          <button
            className="topbar-circle-btn"
            onClick={() => setShowSettingsModal(true)}
            title="Pengaturan Desktop"
            aria-label="Pengaturan Desktop"
          >
            <Settings size={17} />
          </button>
          <button
            className={`topbar-avatar-btn ${activeTab === "profile" && currentRoute.kind === "tab" ? "active" : ""}`}
            onClick={() => selectTab("profile")}
            title={`${profileName} • Ultra Pro Max`}
            aria-label={`Profil ${profileName}`}
          >
            <img
              src={buildNotionistsAvatarUrl(profileName)}
              alt={profileName}
            />
          </button>
        </div>
      </header>

      {/* 3-Column Workspace */}
      <div className="workspace-grid">
        <LibrarySidebar
          library={library}
          downloads={downloads}
          activeDownloadCount={downloadingIds.length}
          activeTab={activeTab}
          currentRoute={currentRoute}
          libraryFilter={libraryFilter}
          setLibraryFilter={setLibraryFilter}
          onSelectTab={selectTab}
          pushRoute={pushRoute}
          onCreatePlaylist={() => setShowCreatePlaylistModal(true)}
          onImportPlaylist={() => setShowImportSpotifyModal(true)}
          isCollapsed={isSidebarCollapsed}
          onToggleCollapse={() =>
            setIsSidebarCollapsed((v) => {
              const next = !v;
              try {
                localStorage.setItem("blexsy.sidebarCollapsed", next ? "1" : "0");
              } catch {}
              return next;
            })
          }
        />

        {/* Center Main Stage */}
        <main className={`main-stage ${showFullLyrics && currentTrack ? "is-lyrics-full" : ""}`}>
          {showFullLyrics && currentTrack ? (
            <LyricsPage
              track={currentTrack}
              lyricsData={lyricsData}
              loading={isLoadingLyrics}
              positionMs={positionMs}
              isPlaying={isPlaying}
              showTranslation={showTranslation}
              translatedLines={translatedLines}
              isLiked={isTrackLiked(currentTrack.id)}
              isDownloaded={!!findDownloadedTrack(currentTrack.id)}
              isDownloading={downloadingIds.includes(currentTrack.id)}
              onToggleTranslation={toggleTranslation}
              onSeek={seekToMs}
              onToast={showToast}
              onToggleFavorite={() => toggleFavoriteTrack(currentTrack)}
              onDownload={() => downloadTrack(currentTrack)}
              onArtist={() => openTrackArtist(currentTrack)}
              onClose={() => setShowFullLyrics(false)}
            />
          ) : (
            <>
              {/* DETAIL ROUTE: ARTIST */}
          {currentRoute.kind === "artist" && (
            <ArtistPage
              key={currentRoute.id}
              artistDetail={artistDetail}
              isLoadingDetail={isLoadingDetail}
              library={library}
              currentTrack={currentTrack}
              playTrack={playTrack}
              pushRoute={pushRoute}
              setContextMenu={setContextMenu}
              toggleFollowArtist={toggleFollowArtist}
              onBiography={() => setShowArtistBioModal(true)}
            />
          )}

          {/* DETAIL ROUTE: ALBUM */}
          {currentRoute.kind === "album" && (
            <AlbumPage
              albumDetail={albumDetail}
              isLoadingDetail={isLoadingDetail}
              library={library}
              currentTrack={currentTrack}
              playTrack={playTrack}
              pushRoute={pushRoute}
              setContextMenu={setContextMenu}
              toggleSaveAlbum={toggleSaveAlbum}
              onArtistClick={openTrackArtist}
            />
          )}

          {/* DETAIL ROUTE: PLAYLIST */}
          {currentRoute.kind === "playlist" && (
            <PlaylistPage
              currentRoute={currentRoute}
              playlistDetail={playlistDetail}
              isLoadingDetail={isLoadingDetail}
              currentTrack={currentTrack}
              playTrack={playTrack}
              setContextMenu={setContextMenu}
              onArtistClick={openTrackArtist}
            />
          )}

          {/* DETAIL ROUTE: GENRE */}
          {currentRoute.kind === "genre" && (
            <GenrePage
              currentRoute={currentRoute}
              genreDetail={genreDetail}
              isLoadingDetail={isLoadingDetail}
              pushRoute={pushRoute}
            />
          )}

          {/* MAIN TABS */}
          {currentRoute.kind === "tab" && activeTab === "home" && (
            <HomePage
              homeFeed={homeFeed}
              library={library}
              downloads={downloads}
              currentTrack={currentTrack}
              playTrack={playTrack}
              pushRoute={pushRoute}
              setContextMenu={setContextMenu}
              onOpenDownloads={() => selectTab("downloads")}
            />
          )}

          {/* TAB: SEARCH */}
          {currentRoute.kind === "tab" && activeTab === "search" && (
            <SearchPage
              searchQuery={searchQuery}
              setSearchQuery={setSearchQuery}
              searchSuggestions={searchSuggestions}
              searchResults={searchResults}
              isSearching={isSearching}
              browseCategories={browseCategories}
              currentTrack={currentTrack}
              playTrack={playTrack}
              pushRoute={pushRoute}
              setContextMenu={setContextMenu}
              isTrackLiked={isTrackLiked}
              toggleFavoriteTrack={toggleFavoriteTrack}
              onArtistClick={openTrackArtist}
            />
          )}

          {/* TAB: LIBRARY */}
          {currentRoute.kind === "tab" && activeTab === "library" && (
            <LibraryPage
              library={library}
              downloadsCount={downloads.length}
              libraryFilter={libraryFilter}
              setLibraryFilter={setLibraryFilter}
              pushRoute={pushRoute}
              onImportPlaylist={() => setShowImportSpotifyModal(true)}
              onCreatePlaylist={() => setShowCreatePlaylistModal(true)}
              onOpenDownloads={() => selectTab("downloads")}
            />
          )}

          {/* TAB: DOWNLOADS */}
          {currentRoute.kind === "tab" && activeTab === "downloads" && (
            <DownloadsPage
              downloads={downloads}
              activeDownloads={Object.values(downloadJobs)}
              currentTrack={currentTrack}
              playTrack={playTrack}
              setContextMenu={setContextMenu}
              onOpenFolder={openDownloadsFolder}
              onDeleteDownload={deleteDownload}
              onRetryDownload={downloadTrack}
              onDismissDownloadJob={dismissDownloadJob}
            />
          )}

          {/* TAB: PROFILE */}
          {currentRoute.kind === "tab" && activeTab === "profile" && (
            <ProfilePage
              library={library}
              profileName={profileName}
              currentTrack={currentTrack}
              downloadsCount={downloads.length}
              onUpdateProfileName={updateProfileName}
              onOpenLibrary={() => selectTab("library")}
            />
          )}
            </>
          )}
        </main>

        {/* Right Now Playing / Queue Dock */}
        {showRightDock && currentTrack && (
          <RightDock
            currentTrack={currentTrack}
            queueSource={queueSource}
            radioSeed={radioSeed}
            contextTitle={contextTitle}
            mode={rightDockMode}
            isFullLyrics={showFullLyrics}
            onToggleFullLyrics={() => setShowFullLyrics((v) => !v)}
            onClose={() => setShowRightDock(false)}
            isLiked={isTrackLiked(currentTrack.id)}
            onToggleFavorite={() => toggleFavoriteTrack(currentTrack)}
            isDownloaded={!!findDownloadedTrack(currentTrack.id)}
            isDownloading={downloadingIds.includes(currentTrack.id)}
            onDownload={() => downloadTrack(currentTrack)}
            onArtist={(id) => pushRoute({ kind: "artist", id })}
            onAlbum={(id) => pushRoute({ kind: "album", id })}
            onTrackArtist={() => openTrackArtist(currentTrack)}
            lyricsData={lyricsData}
            isLoadingLyrics={isLoadingLyrics}
            positionMs={positionMs}
            onSeek={seekToMs}
            artistProfile={dockArtist}
            isLoadingArtist={isLoadingDockArtist}
            isArtistFollowed={library.followed_artists.some(
              (a) => a.id === (dockArtist?.id || currentTrack.artistIds?.[0])
            )}
            onToggleFollowArtist={toggleFollowArtist}
            trackCredits={dockCredits}
            isLoadingCredits={isLoadingDockCredits}
            onOpenCredits={() => {
              setCreditsModalTrack(currentTrack);
              setCreditsData(dockCredits);
              if (!dockCredits) {
                invoke<TrackCredits>("get_track_credits", { track: currentTrack })
                  .then((res) => {
                    dockCreditsCacheRef.current[currentTrack.id] = res;
                    setDockCredits(res);
                    setCreditsData(res);
                  })
                  .catch(() => {});
              }
            }}
            queue={queue}
            queueIndex={queueIndex}
            isRadioLoading={isRadioLoading}
            radioError={radioError}
            onRefreshRadio={() => startSongRadio(currentTrack)}
            onPlayQueueIndex={(index) => loadAndPlayQueueIndex(queue, index, 0, true)}
            onRemoveQueueIndex={removeFromQueue}
          />
        )}
      </div>

      {/* DOCKED BOTTOM PLAYER BAR */}
      {currentTrack && (
        <footer className="bottom-player-bar" aria-label="Kontrol Pemutar">
          {/* Left: Cover + Title + Artist + Like */}
          <div className="bottom-player-left">
            <div
              className="bottom-player-cover"
              onClick={() => {
                if (showRightDock && rightDockMode === "NOW_PLAYING") {
                  setShowRightDock(false);
                } else {
                  setRightDockMode("NOW_PLAYING");
                  setShowRightDock(true);
                }
              }}
              title={showRightDock && rightDockMode === "NOW_PLAYING" ? "Tutup panel Sedang Diputar" : "Buka panel Sedang Diputar"}
            >
              {currentTrack.image ? (
                <img src={currentTrack.image} alt={currentTrack.title} />
              ) : (
                <Music2 size={20} color="var(--text-tertiary)" />
              )}
            </div>
            <div className="bottom-player-meta">
              <div
                className="bottom-player-title"
                onClick={() => {
                  if (showRightDock && rightDockMode === "NOW_PLAYING") {
                    setShowRightDock(false);
                  } else {
                    setRightDockMode("NOW_PLAYING");
                    setShowRightDock(true);
                  }
                }}
                title="Tampilkan panel Sedang Diputar"
              >
                {currentTrack.title}
              </div>
              <div
                className="bottom-player-artist"
                onClick={() => openTrackArtist(currentTrack)}
              >
                {currentTrack.artist}
              </div>
            </div>
            <button
              className="icon-btn bottom-bar-icon-btn"
              onClick={() => toggleFavoriteTrack(currentTrack)}
              title={isTrackLiked(currentTrack.id) ? "Hapus dari Liked Bangers" : "Simpan ke Liked Bangers"}
              aria-label="Sukai lagu"
            >
              <Heart
                size={16}
                color={isTrackLiked(currentTrack.id) ? "var(--danger)" : "rgba(255,255,255,0.75)"}
                fill={isTrackLiked(currentTrack.id) ? "var(--danger)" : "none"}
              />
            </button>
          </div>

          {/* Center: Transport + Progress Bar */}
          <div className="bottom-player-center">
            <div className="bottom-player-controls">
              <button className="icon-btn bottom-bar-icon-btn" onClick={playPrevious} title="Sebelumnya" aria-label="Sebelumnya">
                <SkipBack size={17} />
              </button>
              <button
                className="bottom-play-btn"
                onClick={togglePlayPause}
                title="Putar / Jeda"
                aria-label={isPlaying ? "Jeda" : "Putar"}
              >
                {isPlaying ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" style={{ marginLeft: 2 }} />}
              </button>
              <button className="icon-btn bottom-bar-icon-btn" onClick={playNext} title="Berikutnya" aria-label="Berikutnya">
                <SkipForward size={17} />
              </button>
              <button
                className={`icon-btn bottom-bar-icon-btn ${repeatMode !== "OFF" ? "active" : ""}`}
                onClick={() =>
                  setRepeatMode((m) =>
                    m === "ALL" ? "ONE" : m === "ONE" ? "OFF" : "ALL"
                  )
                }
                title={`Repeat: ${repeatMode}`}
                aria-label={`Repeat ${repeatMode}`}
              >
                {repeatMode === "ONE" ? <Repeat1 size={16} /> : <Repeat size={16} />}
              </button>
            </div>

            <div className="bottom-progress-row">
              <span className="mono bottom-time">{formatTime(displayPositionMs)}</span>
              <Slider
                className="bottom-bar-slider bottom-progress-slider"
                aria-label="Posisi pemutaran"
                min={0}
                max={maxSeekMs}
                step={500}
                disabled={durationMs <= 0}
                value={[Math.min(maxSeekMs, Math.max(0, Math.round(displayPositionMs)))]}
                onValueChange={([v]) => setScrubMs(v)}
                onValueCommit={([v]) => {
                  setScrubMs(null);
                  seekToMs(v);
                }}
              />
              <span className="mono bottom-time">{formatTime(durationMs)}</span>
            </div>
          </div>

          {/* Right: Download, Lyrics Dock, Queue Dock, Sleep Timer, Volume Slider, Fullscreen */}
          <div className="bottom-player-right">
            <button
              className={`icon-btn bottom-bar-icon-btn ${findDownloadedTrack(currentTrack.id) ? "active" : ""}`}
              onClick={() => downloadTrack(currentTrack)}
              disabled={downloadingIds.includes(currentTrack.id)}
              title={
                downloadingIds.includes(currentTrack.id)
                  ? "Mengunduh..."
                  : findDownloadedTrack(currentTrack.id)
                  ? "Sudah diunduh (klik untuk buka)"
                  : "Unduh lagu"
              }
              aria-label="Unduh lagu"
            >
              {downloadingIds.includes(currentTrack.id) ? (
                <Loader2 size={15} className="spin-icon" />
              ) : findDownloadedTrack(currentTrack.id) ? (
                <Check size={15} />
              ) : (
                <Download size={15} />
              )}
            </button>

            <button
              className={`icon-btn bottom-bar-icon-btn ${showFullLyrics ? "active" : ""}`}
              onClick={() => setShowFullLyrics((v) => !v)}
              title={showFullLyrics ? "Tutup Lirik Penuh" : "Lirik Penuh"}
              aria-label="Lirik Penuh"
            >
              <Mic2 size={16} />
            </button>

            <button
              className={`icon-btn bottom-bar-icon-btn ${showRightDock && rightDockMode === "QUEUE" ? "active" : ""}`}
              onClick={() => {
                if (showRightDock && rightDockMode === "QUEUE") {
                  setShowRightDock(false);
                } else {
                  setRightDockMode("QUEUE");
                  setShowRightDock(true);
                }
              }}
              title="Panel Antrean"
              aria-label="Panel Antrean"
            >
              <ListMusic size={16} />
            </button>

            <button
              className={`icon-btn bottom-bar-icon-btn ${sleepTimerEndsAt ? "active" : ""}`}
              onClick={() => setShowSleepTimerModal(true)}
              title={sleepTimerEndsAt ? "Sleep Timer Aktif" : "Sleep Timer"}
              aria-label="Sleep Timer"
            >
              <Timer size={15} />
            </button>

            <div
              className="bottom-volume-group"
              onWheel={(e) => {
                e.preventDefault();
                const delta = e.deltaY < 0 ? 0.05 : -0.05;
                handleVolumeUpdate(volume + delta);
              }}
            >
              <div className="bottom-volume-popover">
                <div className="bottom-volume-popover-panel">
                  <Slider
                    orientation="vertical"
                    className="bottom-bar-slider bottom-volume-slider"
                    aria-label="Volume"
                    min={0}
                    max={100}
                    step={1}
                    value={[Math.round((isMuted ? 0 : volume) * 100)]}
                    onValueChange={([v]) => handleVolumeUpdate(v / 100)}
                  />
                </div>
              </div>
              <button
                className="icon-btn bottom-bar-icon-btn"
                onClick={() => {
                  const audioEl = audioRef.current;
                  if (isMuted || volume === 0) {
                    const nextVol = volume > 0 ? volume : 0.8;
                    if (volume === 0) setVolume(nextVol);
                    setIsMuted(false);
                    if (audioEl && !audioFadeRef.current.isPausing) {
                      if (audioEl.paused) {
                        audioEl.volume = nextVol;
                      } else {
                        audioFadeRef.current.fadeTo(audioEl, nextVol, 160);
                      }
                    }
                  } else {
                    setIsMuted(true);
                    if (audioEl && !audioFadeRef.current.isPausing) {
                      if (audioEl.paused) {
                        audioEl.volume = 0;
                      } else {
                        audioFadeRef.current.fadeTo(audioEl, 0, 160);
                      }
                    }
                  }
                }}
                title={`Volume ${Math.round((isMuted ? 0 : volume) * 100)}% (Klik mute / Scroll)`}
                aria-label="Mute volume"
              >
                {isMuted || volume === 0 ? <VolumeX size={16} /> : <Volume2 size={16} />}
              </button>
            </div>

            <button
              className={`icon-btn bottom-bar-icon-btn ${isFullscreen ? "active" : ""}`}
              onClick={toggleFullscreen}
              title={isFullscreen ? "Keluar Layar Penuh (F11)" : "Layar Penuh (F11)"}
              aria-label="Toggle Layar Penuh"
            >
              <Maximize2 size={15} />
            </button>
          </div>
        </footer>
      )}

      {/* RIGHT-CLICK / MORE OPTIONS CONTEXT MENU */}
      {contextMenu && (
        <div
          className="context-menu"
          style={{
            left: Math.min(window.innerWidth - 230, contextMenu.x),
            top: Math.min(window.innerHeight - 310, contextMenu.y),
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            className="context-menu-item"
            onClick={() => {
              playTrack(contextMenu.track, contextMenu.queueContext);
              setContextMenu(null);
            }}
          >
            <Play size={14} />
            <span>Putar Sekarang</span>
          </button>
          <button
            className="context-menu-item"
            onClick={() => {
              addToQueue(contextMenu.track, true);
              setContextMenu(null);
            }}
          >
            <SkipForward size={14} />
            <span>Putar Berikutnya</span>
          </button>
          <button
            className="context-menu-item"
            onClick={() => {
              addToQueue(contextMenu.track, false);
              setContextMenu(null);
            }}
          >
            <ListMusic size={14} />
            <span>Tambahkan ke Antrean</span>
          </button>
          <button
            className="context-menu-item"
            onClick={() => {
              const t = contextMenu.track;
              setContextMenu(null);
              if (showRightDock) setRightDockMode("QUEUE");
              startSongRadio(t);
            }}
          >
            <Radio size={14} color="var(--primary)" />
            <span>Start Song Radio</span>
          </button>
          <button
            className="context-menu-item"
            onClick={() => {
              toggleFavoriteTrack(contextMenu.track);
              setContextMenu(null);
            }}
          >
            <Heart size={14} />
            <span>
              {isTrackLiked(contextMenu.track.id)
                ? "Hapus dari Liked Bangers"
                : "Simpan ke Liked Bangers"}
            </span>
          </button>
          <button
            className="context-menu-item"
            onClick={() => {
              const t = contextMenu.track;
              setContextMenu(null);
              downloadTrack(t);
            }}
          >
            {downloadingIds.includes(contextMenu.track.id) ? (
              <Loader2 size={14} className="spin-icon" />
            ) : findDownloadedTrack(contextMenu.track.id) ? (
              <FolderOpen size={14} color="var(--primary)" />
            ) : (
              <Download size={14} />
            )}
            <span>
              {downloadingIds.includes(contextMenu.track.id)
                ? "Mengunduh Lagu..."
                : findDownloadedTrack(contextMenu.track.id)
                ? "Buka File Unduhan"
                : "Unduh Lagu"}
            </span>
          </button>
          <button
            className="context-menu-item"
            onClick={() => {
              setAddToPlaylistTrack(contextMenu.track);
              setContextMenu(null);
            }}
          >
            <Plus size={14} />
            <span>Tambahkan ke Playlist...</span>
          </button>
          <button
            className="context-menu-item"
            onClick={() => {
              const t = contextMenu.track;
              setContextMenu(null);
              openTrackArtist(t);
            }}
          >
            <User size={14} />
            <span>Lihat Artis</span>
          </button>
          {contextMenu.track.albumId && (
            <button
              className="context-menu-item"
              onClick={() => {
                const alId = contextMenu.track.albumId!;
                setContextMenu(null);
                setShowFullLyrics(false);
                pushRoute({ kind: "album", id: alId });
              }}
            >
              <Disc size={14} />
              <span>Lihat Album</span>
            </button>
          )}
          <button
            className="context-menu-item"
            onClick={() => {
              const t = contextMenu.track;
              setContextMenu(null);
              setCreditsModalTrack(t);
              setCreditsData(null);
              invoke<TrackCredits>("get_track_credits", { track: t })
                .then(setCreditsData)
                .catch(() => {});
            }}
          >
            <Info size={14} />
            <span>Lihat Kredit Lagu</span>
          </button>
        </div>
      )}

      {/* WINDOWS 11 FLUENT SETTINGS DIALOG */}
      {showSettingsModal && (
        <SettingsDialog
          settings={settings}
          discordStatus={discordStatus}
          dataDirPath={dataDirPath}
          onClose={() => setShowSettingsModal(false)}
          onSettingsChange={persistSettings}
          onNormalization={(enabled) => {
            persistSettings({ ...settings, audioNormalization: enabled });
            ensureWebAudioChain(enabled);
          }}
          onClearCache={async () => {
            try {
              await invoke("clear_app_cache");
              showToast("Cache stream berhasil dibersihkan");
            } catch {
              showToast("Gagal membersihkan cache. Coba lagi.");
            }
          }}
        />
      )}

      {/* CREATE PLAYLIST MODAL */}
      {showCreatePlaylistModal && (
        <div
          className="modal-backdrop"
          onClick={() => setShowCreatePlaylistModal(false)}
        >
          <div className="fluent-dialog" onClick={(e) => e.stopPropagation()}>
            <div style={{ padding: "16px 20px" }}>
              <h3 style={{ fontSize: 16, fontWeight: 700, marginBottom: 12 }}>
                Buat Playlist Baru
              </h3>
              <input
                type="text"
                value={newPlaylistName}
                onChange={(e) => setNewPlaylistName(e.target.value)}
                placeholder="Nama playlist..."
                autoFocus
                style={{
                  width: "100%",
                  height: 38,
                  borderRadius: 6,
                  border: "1px solid rgba(255,255,255,0.18)",
                  background: "#141418",
                  color: "#fff",
                  padding: "0 12px",
                  marginBottom: 14,
                }}
              />
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                <button
                  className="section-action"
                  onClick={() => setShowCreatePlaylistModal(false)}
                >
                  Batal
                </button>
                <button
                  className="section-action"
                  style={{
                    background: "var(--primary)",
                    color: "#0a0a0c",
                    fontWeight: 700,
                  }}
                  onClick={() => {
                    const name = newPlaylistName.trim();
                    if (!name) return;
                    const newPl: Playlist = {
                      id: `pl-${Date.now()}`,
                      name,
                      tracks: [],
                    };
                    persistLibrary({
                      ...library,
                      playlists: [newPl, ...library.playlists],
                    });
                    setNewPlaylistName("");
                    setShowCreatePlaylistModal(false);
                    showToast(`Playlist "${name}" dibuat`);
                  }}
                >
                  Simpan
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* IMPORT SPOTIFY PLAYLIST MODAL */}
      {showImportSpotifyModal && (
        <div
          className="modal-backdrop"
          onClick={() => setShowImportSpotifyModal(false)}
        >
          <div className="fluent-dialog" onClick={(e) => e.stopPropagation()}>
            <div style={{ padding: "16px 20px" }}>
              <h3 style={{ fontSize: 16, fontWeight: 700, marginBottom: 8 }}>
                Import Playlist dari Spotify
              </h3>
              <p style={{ fontSize: 12, color: "var(--text-secondary)", marginBottom: 12 }}>
                Masukkan link URL Spotify Playlist atau ID Playlist:
              </p>
              <input
                type="text"
                value={spotifyImportInput}
                onChange={(e) => setSpotifyImportInput(e.target.value)}
                placeholder="https://open.spotify.com/playlist/..."
                autoFocus
                style={{
                  width: "100%",
                  height: 38,
                  borderRadius: 6,
                  border: "1px solid rgba(255,255,255,0.18)",
                  background: "#141418",
                  color: "#fff",
                  padding: "0 12px",
                  marginBottom: 14,
                }}
              />
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                <button
                  className="section-action"
                  onClick={() => setShowImportSpotifyModal(false)}
                >
                  Batal
                </button>
                <button
                  className="section-action"
                  style={{
                    background: "var(--primary)",
                    color: "#0a0a0c",
                    fontWeight: 700,
                  }}
                  disabled={isImportingSpotify}
                  onClick={async () => {
                    const raw = spotifyImportInput.trim();
                    if (!raw) return;
                    const id = raw
                      .split("?")[0]
                      .split("/")
                      .pop()
                      ?.split(":")
                      .pop();
                    if (!id) return;
                    setIsImportingSpotify(true);
                    try {
                      const pl = await invoke<PlaylistDetail>("get_playlist_detail", {
                        playlistId: id,
                      });
                      const imported: Playlist = {
                        id: `sp-${pl.id}`,
                        name: pl.name,
                        coverImage: pl.image,
                        description: pl.description,
                        author: pl.owner,
                        tracks: pl.tracks,
                      };
                      persistLibrary({
                        ...library,
                        playlists: [
                          imported,
                          ...library.playlists.filter((p) => p.id !== imported.id),
                        ],
                      });
                      setSpotifyImportInput("");
                      setShowImportSpotifyModal(false);
                      showToast(`Playlist "${pl.name}" berhasil diimpor`);
                    } catch (e) {
                      showToast(`Gagal mengimpor: ${String(e)}`);
                    } finally {
                      setIsImportingSpotify(false);
                    }
                  }}
                >
                  {isImportingSpotify ? "Mengimpor..." : "Import"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ADD TO PLAYLIST DIALOG */}
      {addToPlaylistTrack && (
        <div
          className="modal-backdrop"
          onClick={() => setAddToPlaylistTrack(null)}
        >
          <div className="fluent-dialog" onClick={(e) => e.stopPropagation()}>
            <div
              style={{
                padding: "14px 20px",
                borderBottom: "1px solid rgba(255,255,255,0.08)",
                fontWeight: 700,
              }}
            >
              Simpan "{addToPlaylistTrack.title}" ke Playlist
            </div>
            <div style={{ padding: 14, display: "flex", flexDirection: "column", gap: 6 }}>
              {library.playlists.length === 0 ? (
                <div style={{ fontSize: 13, color: "var(--text-secondary)", padding: 12 }}>
                  Belum ada playlist. Buat playlist baru terlebih dahulu di menu Library.
                </div>
              ) : (
                library.playlists.map((pl) => (
                  <button
                    key={pl.id}
                    className="context-menu-item"
                    onClick={() => {
                      const exists = pl.tracks.some(
                        (t) => t.id === addToPlaylistTrack.id
                      );
                      const nextPlaylists = library.playlists.map((p) =>
                        p.id === pl.id
                          ? {
                              ...p,
                              tracks: exists
                                ? p.tracks.filter((t) => t.id !== addToPlaylistTrack.id)
                                : [...p.tracks, addToPlaylistTrack],
                            }
                          : p
                      );
                      persistLibrary({ ...library, playlists: nextPlaylists });
                      setAddToPlaylistTrack(null);
                      showToast(
                        exists
                          ? `Dihapus dari ${pl.name}`
                          : `Ditambahkan ke ${pl.name}`
                      );
                    }}
                  >
                    <Music2 size={15} />
                    <span style={{ flex: 1 }}>{pl.name}</span>
                    <span style={{ fontSize: 11, color: "var(--text-tertiary)" }}>
                      {pl.tracks.length} lagu
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ARTIST PICKER MODAL (when track has multiple artists) */}
      {artistPickerTrack && (
        <div
          className="modal-backdrop"
          onClick={() => setArtistPickerTrack(null)}
        >
          <div
            className="fluent-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="Pilih Artis"
            style={{ width: 380 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                padding: "14px 20px",
                borderBottom: "1px solid rgba(255,255,255,0.08)",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 10,
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 15 }}>Pilih Artis</div>
                <div
                  style={{
                    fontSize: 12,
                    color: "var(--text-secondary)",
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    marginTop: 2,
                  }}
                >
                  {artistPickerTrack.title}
                </div>
              </div>
              <button
                className="icon-btn"
                style={{ width: 28, height: 28 }}
                onClick={() => setArtistPickerTrack(null)}
                aria-label="Tutup dialog pilih artis"
              >
                <X size={15} />
              </button>
            </div>
            <div style={{ padding: "10px 12px 14px 12px", display: "flex", flexDirection: "column", gap: 4 }}>
              {artistPickerTrack.artists.map((artist) => (
                <button
                  key={`${artist.id}-${artist.name}`}
                  className="context-menu-item"
                  style={{
                    width: "100%",
                    padding: "10px 12px",
                    borderRadius: 8,
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    fontSize: 14,
                    fontWeight: 600,
                  }}
                  onClick={() => {
                    setArtistPickerTrack(null);
                    pushRoute({ kind: "artist", id: artist.id });
                  }}
                >
                  <User size={16} color="var(--text-secondary)" />
                  <span style={{ flex: 1, textAlign: "left", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {artist.name}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* CREDITS MODAL */}
      {creditsModalTrack && (
        <div
          className="modal-backdrop"
          onClick={() => setCreditsModalTrack(null)}
        >
          <div className="fluent-dialog" onClick={(e) => e.stopPropagation()}>
            <div
              style={{
                padding: "14px 20px",
                borderBottom: "1px solid rgba(255,255,255,0.08)",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <span style={{ fontWeight: 700 }}>Kredit Lagu</span>
              <button
                className="icon-btn"
                style={{ width: 28, height: 28 }}
                onClick={() => setCreditsModalTrack(null)}
              >
                <X size={15} />
              </button>
            </div>
            <div style={{ padding: "16px 20px", overflowY: "auto" }}>
              <div style={{ fontSize: 16, fontWeight: 800, marginBottom: 12 }}>
                {creditsModalTrack.title}
              </div>
              {!creditsData ? (
                <div style={{ color: "var(--text-secondary)", fontSize: 13 }}>
                  Memuat kredit dari Spotify...
                </div>
              ) : (
                creditsData.roles.map((r, i) => (
                  <div key={i} style={{ marginBottom: 12 }}>
                    <div className="section-kicker">{r.title}</div>
                    <div style={{ fontSize: 13.5, color: "#fff" }}>
                      {r.people.map((p) => p.name).join(", ")}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* SLEEP TIMER MODAL */}
      {showSleepTimerModal && (
        <div
          className="modal-backdrop"
          onClick={() => setShowSleepTimerModal(false)}
        >
          <div className="fluent-dialog" onClick={(e) => e.stopPropagation()}>
            <div
              style={{
                padding: "14px 20px",
                borderBottom: "1px solid rgba(255,255,255,0.08)",
                fontWeight: 700,
              }}
            >
              Sleep Timer
            </div>
            <div style={{ padding: 14, display: "flex", flexDirection: "column", gap: 6 }}>
              {[15, 30, 45, 60].map((mins) => (
                <button
                  key={mins}
                  className="context-menu-item"
                  onClick={() => {
                    setSleepTimerEndsAt(Date.now() + mins * 60_000);
                    setShowSleepTimerModal(false);
                    showToast(`Sleep Timer diatur ${mins} menit`);
                  }}
                >
                  <Timer size={14} />
                  <span>{mins} Menit</span>
                </button>
              ))}
              {sleepTimerEndsAt && (
                <button
                  className="context-menu-item"
                  style={{ color: "var(--danger)" }}
                  onClick={() => {
                    setSleepTimerEndsAt(null);
                    setShowSleepTimerModal(false);
                    showToast("Sleep Timer dimatikan");
                  }}
                >
                  <X size={14} />
                  <span>Matikan Timer</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ARTIST BIOGRAPHY MODAL (Spotify-style 2-column layout) */}
      {showArtistBioModal && artistDetail && (
        <div
          className="modal-backdrop"
          onClick={() => setShowArtistBioModal(false)}
        >
          <div
            className="artist-bio-modal"
            role="dialog"
            aria-modal="true"
            aria-label={`Tentang ${artistDetail.name}`}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              className="artist-bio-modal-close"
              onClick={() => setShowArtistBioModal(false)}
              aria-label="Tutup Tentang Artis"
            >
              <X size={18} />
            </button>

            {(artistDetail.gallery?.[0] || artistDetail.banner || artistDetail.image) && (
              <div className="artist-bio-modal-hero">
                <img
                  src={artistDetail.gallery?.[0] || artistDetail.banner || artistDetail.image || ""}
                  alt={artistDetail.name}
                />
              </div>
            )}

            <div className="artist-bio-modal-grid">
              {/* Left Column: Followers, Monthly Listeners, Top Cities, Social Links */}
              <div className="artist-bio-sidebar">
                {artistDetail.followers ? (
                  <div className="artist-bio-stat">
                    <div className="artist-bio-stat-value">
                      {artistDetail.followers.toLocaleString("id-ID")}
                    </div>
                    <div className="artist-bio-stat-label">Pengikut</div>
                  </div>
                ) : null}

                {artistDetail.monthlyListeners ? (
                  <div className="artist-bio-stat">
                    <div className="artist-bio-stat-value">
                      {artistDetail.monthlyListeners.toLocaleString("id-ID")}
                    </div>
                    <div className="artist-bio-stat-label">Pendengar Bulanan</div>
                  </div>
                ) : null}

                {artistDetail.topCities.length > 0 && (
                  <div className="artist-bio-cities">
                    {artistDetail.topCities.slice(0, 5).map((c, idx) => (
                      <div key={`${c.city}-${idx}`} className="artist-bio-city">
                        <div className="artist-bio-city-name">
                          {c.city}, {c.country}
                        </div>
                        <div className="artist-bio-city-count">
                          {c.numberOfListeners.toLocaleString("id-ID")} pendengar
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {artistDetail.externalLinks.length > 0 && (
                  <div className="artist-bio-links">
                    {artistDetail.externalLinks
                      .filter((link) => /^https?:\/\//i.test(link.url))
                      .map((link, idx) => {
                        const label = link.name
                          .toLowerCase()
                          .replace(/\b\w/g, (ch) => ch.toUpperCase());
                        return (
                          <a
                            key={`${link.name}-${idx}`}
                            href={link.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="artist-bio-link"
                          >
                            <ExternalLink size={15} />
                            <span>{label}</span>
                          </a>
                        );
                      })}
                  </div>
                )}
              </div>

              {/* Right Column: Full Biography + Posted By */}
              <div className="artist-bio-main">
                {artistDetail.biography ? (
                  <div className="artist-bio-text">
                    <BioHtml
                      html={artistDetail.biography}
                      onArtist={(id) => {
                        setShowArtistBioModal(false);
                        pushRoute({ kind: "artist", id });
                      }}
                      onAlbum={(id) => {
                        setShowArtistBioModal(false);
                        pushRoute({ kind: "album", id });
                      }}
                    />
                  </div>
                ) : (
                  <p className="artist-bio-text">
                    Biografi lengkap belum tersedia untuk {artistDetail.name}.
                  </p>
                )}

                <div className="artist-bio-posted">
                  {artistDetail.image && (
                    <img
                      src={artistDetail.image}
                      alt={artistDetail.name}
                      className="artist-bio-posted-avatar"
                    />
                  )}
                  <span>Diposting Oleh {artistDetail.name}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* COMMAND PALETTE (Ctrl + K) */}
      {showCommandPalette && (
        <div
          className="cmd-palette-backdrop"
          onClick={() => setShowCommandPalette(false)}
        >
          <div
            className="cmd-palette-box"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="cmd-palette-input-row">
              <Search size={17} color="var(--primary)" />
              <input
                type="text"
                className="cmd-palette-input"
                placeholder="Cari lagu, artis, album, atau jalankan perintah..."
                value={cmdQuery}
                onChange={(e) => setCmdQuery(e.target.value)}
                autoFocus
              />
              {cmdQuery && (
                <button
                  className="icon-btn"
                  style={{ width: 24, height: 24 }}
                  onClick={() => setCmdQuery("")}
                >
                  <X size={13} />
                </button>
              )}
              <span className="cmd-kbd">ESC</span>
            </div>

            <div className="cmd-palette-list">
              {isCmdSearching && (
                <div style={{ padding: "12px 14px", fontSize: 12.5, color: "var(--text-secondary)" }}>
                  Mencari "{cmdQuery}"...
                </div>
              )}

              {cmdResults && cmdResults.tracks.length > 0 && (
                <div>
                  <div className="cmd-group-label">LAGU</div>
                  {cmdResults.tracks.slice(0, 5).map((t) => (
                    <button
                      key={t.id}
                      className="cmd-item"
                      onClick={() => {
                        playTrack(t, cmdResults.tracks, `Search: ${cmdQuery}`);
                        setShowCommandPalette(false);
                      }}
                    >
                      <div
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: 6,
                          overflow: "hidden",
                          background: "#22222a",
                          flexShrink: 0,
                        }}
                      >
                        {t.image && (
                          <img
                            src={t.image}
                            alt=""
                            style={{ width: "100%", height: "100%", objectFit: "cover" }}
                          />
                        )}
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div
                          style={{
                            fontSize: 13.5,
                            fontWeight: 600,
                            whiteSpace: "nowrap",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                          }}
                        >
                          {t.title}
                        </div>
                        <div style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>
                          {t.artist}
                        </div>
                      </div>
                      <span className="cmd-kbd">Play</span>
                    </button>
                  ))}
                </div>
              )}

              {cmdResults && cmdResults.artists.length > 0 && (
                <div>
                  <div className="cmd-group-label">ARTIS</div>
                  {cmdResults.artists.slice(0, 3).map((a) => (
                    <button
                      key={a.id}
                      className="cmd-item"
                      onClick={() => {
                        setShowFullLyrics(false);
                        pushRoute({ kind: "artist", id: a.id });
                        setShowCommandPalette(false);
                      }}
                    >
                      <div
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: 8,
                          overflow: "hidden",
                          background: "#22222a",
                          flexShrink: 0,
                        }}
                      >
                        {a.image && (
                          <img
                            src={a.image}
                            alt=""
                            style={{ width: "100%", height: "100%", objectFit: "cover" }}
                          />
                        )}
                      </div>
                      <div style={{ flex: 1, fontSize: 13.5, fontWeight: 600 }}>
                        {a.name}
                      </div>
                      <span className="cmd-kbd">Artis</span>
                    </button>
                  ))}
                </div>
              )}

              <div>
                <div className="cmd-group-label">PERINTAH CEPAT</div>
                {currentTrack && (
                  <>
                    <button
                      className="cmd-item"
                      onClick={() => {
                        togglePlayPause();
                        setShowCommandPalette(false);
                      }}
                    >
                      {isPlaying ? <Pause size={15} /> : <Play size={15} />}
                      <span style={{ flex: 1 }}>
                        {isPlaying ? "Jeda Pemutaran" : "Lanjutkan Pemutaran"} ({currentTrack.title})
                      </span>
                      <span className="cmd-kbd">Space</span>
                    </button>
                    <button
                      className="cmd-item"
                      onClick={() => {
                        setShowCommandPalette(false);
                        startSongRadio(currentTrack);
                      }}
                    >
                      <Radio size={15} color="var(--primary)" />
                      <span style={{ flex: 1 }}>
                        Start Song Radio dari "{currentTrack.title}"
                      </span>
                    </button>
                    <button
                      className="cmd-item"
                      onClick={() => {
                        setShowFullLyrics((v) => !v);
                        setShowCommandPalette(false);
                      }}
                    >
                      <Mic2 size={15} />
                      <span style={{ flex: 1 }}>
                        {showFullLyrics ? "Tutup Lirik Penuh" : "Buka Lirik Penuh"}
                      </span>
                    </button>
                  </>
                )}
                <button
                  className="cmd-item"
                  onClick={() => {
                    setShowCommandPalette(false);
                    toggleFullscreen();
                  }}
                >
                  <Maximize2 size={15} />
                  <span style={{ flex: 1 }}>Toggle Fullscreen</span>
                  <span className="cmd-kbd">F11</span>
                </button>
                <button
                  className="cmd-item"
                  onClick={() => {
                    setShowCommandPalette(false);
                    setShowSettingsModal(true);
                  }}
                >
                  <Settings size={15} />
                  <span style={{ flex: 1 }}>Buka Pengaturan Desktop</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TOAST NOTIFICATION */}
      {toastMsg && (
        <div className="toast-container">
          <div className="toast-pill">
            <CheckCircle2 size={15} color="var(--primary)" />
            <span>{toastMsg}</span>
          </div>
        </div>
      )}
    </div>
  );
}
