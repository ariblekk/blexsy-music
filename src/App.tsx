import { SettingsDialog } from "@/components/settings-dialog";
import { LibrarySidebar } from "@/components/library-sidebar";
import { RightDock } from "@/components/right-dock";
import { DeviceConnectPopover } from "@/components/device-connect-popover";
import { MiniPlayer } from "@/components/mini-player";
import { Slider } from "@/components/ui/slider";
import { useAudioEngine } from "@/hooks/use-audio-engine";
import { reorderQueueWithIndex } from "@/lib/queue-reorder";
import { HomePage } from "@/pages/home-page";
import { SearchPage } from "@/pages/search-page";
import { LibraryPage } from "@/pages/library-page";
import { DownloadsPage } from "@/pages/downloads-page";
import { LyricsPage } from "@/pages/lyrics-page";
import { ProfilePage } from "@/pages/profile-page";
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
import {
  computeSyncedPositionMs,
  decideRemotePlaybackAction,
  isCloudPlaylistId,
  mergeAccountLibrary,
  pausedAccountPlayback,
  resolveAccountAvatarUrl,
} from "@/lib/account-sync";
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
  MonitorSpeaker,
  PictureInPicture2,
} from "lucide-react";
import type {
  AccountDevice,
  AccountPlayerSnapshot,
  AccountSessionView,
  AccountSseEvent,
  AccountStats,
  AccountSyncPayload,
  AlbumDetail,
  AlbumSummary,
  AppUpdateInfo,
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
  const libraryRef = useRef<LibrarySnapshot>(library);
  libraryRef.current = library;

  // Spotifree-rs Cloud Account State
  const [accountSession, setAccountSession] = useState<AccountSessionView | null>(null);
  const accountSessionRef = useRef<AccountSessionView | null>(null);
  accountSessionRef.current = accountSession;
  const [accountStats, setAccountStats] = useState<AccountStats | null>(null);
  const [defaultDeviceName, setDefaultDeviceName] = useState("Blexsy Desktop");
  const [accountDevices, setAccountDevices] = useState<AccountDevice[]>([]);
  const accountDevicesRef = useRef<AccountDevice[]>([]);
  accountDevicesRef.current = accountDevices;
  const [accountPlayer, setAccountPlayer] = useState<AccountPlayerSnapshot | null>(null);
  const [isAccountSyncing, setIsAccountSyncing] = useState(false);
  const [devicePopoverAnchor, setDevicePopoverAnchor] = useState<"top" | "bottom" | null>(null);
  const accountPlayerRevisionRef = useRef(0);
  const accountLastPushedRevisionRef = useRef(0);
  const accountPlayerRef = useRef<AccountPlayerSnapshot | null>(null);
  const yieldedToRemoteRef = useRef(false);
  const ownershipRequestsRef = useRef(0);

  // Audio Player State
  const [currentTrack, setCurrentTrack] = useState<Track | null>(null);
  const currentTrackRef = useRef(currentTrack);
  currentTrackRef.current = currentTrack;
  const radioSeedRef = useRef<Track | null>(null);
  const queueSourceRef = useRef<"CONTEXT" | "RADIO">("CONTEXT");
  const remoteEditRef = useRef<(body: Record<string, unknown>) => Promise<boolean>>(() => Promise.resolve(false));
  const applyRemotePlayerSnapshotRef = useRef<(snap: AccountPlayerSnapshot) => void>(() => {});
  const [queue, setQueue] = useState<Track[]>([]);
  const [queueIndex, setQueueIndex] = useState<number>(-1);
  const [queueSource, setQueueSource] = useState<"CONTEXT" | "RADIO">("CONTEXT");
  const [contextTitle, setContextTitle] = useState<string | null>(null);
  const [radioSeed, setRadioSeed] = useState<Track | null>(null);
  const [isRadioLoading, setIsRadioLoading] = useState(false);
  const [radioError, setRadioError] = useState<string | null>(null);
  const [radioRetryAt, setRadioRetryAt] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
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
    const cleanName = nextName.trim().slice(0, 100) || "Blexsy Listener";
    setProfileName(cleanName);
    try {
      localStorage.setItem("blexsy.profileName", cleanName);
    } catch {
      // ignore storage errors
    }
  }, []);
  const [scrubMs, setScrubMs] = useState<number | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isMiniPlayer, setIsMiniPlayer] = useState(false);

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
  const [updateInfo, setUpdateInfo] = useState<AppUpdateInfo | null>(null);
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);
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
  const [toastState, setToastState] = useState<{
    message: string;
    actionLabel?: string;
    onAction?: () => void;
  } | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const [showCommandPalette, setShowCommandPalette] = useState(false);
  const [cmdQuery, setCmdQuery] = useState("");
  const [cmdResults, setCmdResults] = useState<SearchResultData | null>(null);
  const [isCmdSearching, setIsCmdSearching] = useState(false);

  // Audio Element & Web Audio API Engine (10-Band EQ + Loudness Normalization + Stream Prefetch)
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioFadeRef = useRef(createAudioFadeController());
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const {
    ensureWebAudioChain,
    applyAudioNodes,
    prefetchTrackStream,
    resolveOrPrefetchStream,
    invalidatePrefetchCache,
  } = useAudioEngine(audioRef);
  const playbackRequestIdRef = useRef(0);
  const localPlaybackRequestedRef = useRef(false);
  const playbackRetryRef = useRef<{ trackId: string; count: number } | null>(null);
  const lastPrefetchedTrackIdRef = useRef<string | null>(null);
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

  const showToast = useCallback(
    (msg: string, action?: { label: string; onClick: () => void }) => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      setToastState({
        message: msg,
        actionLabel: action?.label,
        onAction: action?.onClick,
      });
      toastTimerRef.current = window.setTimeout(
        () => {
          setToastState(null);
          toastTimerRef.current = null;
        },
        action ? 8000 : 2800
      );
    },
    []
  );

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

  useEffect(() => {
    applyAudioNodes(
      settings.audioNormalization,
      Boolean(settings.eqEnabled),
      settings.eqBands
    );
  }, [applyAudioNodes, settings.audioNormalization, settings.eqEnabled, settings.eqBands]);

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
        const [loadedSettings, loadedLib, snapshot, dirPath, loadedDownloads, devName, savedAccount] = await Promise.all([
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
          invoke<string>("account_default_device_name").catch(() => "Blexsy Desktop"),
          invoke<AccountSessionView | null>("account_get_session").catch(() => null),
        ]);

        setSettings(loadedSettings);
        setVolume(loadedSettings.playerVolume ?? 0.8);
        setLibrary(loadedLib);
        libraryRef.current = loadedLib;
        setDataDirPath(dirPath);
        setDownloads(loadedDownloads);
        setDefaultDeviceName(devName || "Blexsy Desktop");
        if (savedAccount) {
          setAccountSession(savedAccount);
          if (savedAccount.name?.trim()) {
            updateProfileName(savedAccount.name);
          }
        }

        if (snapshot?.lastTrack && !localPlaybackRequestedRef.current) {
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
        const feed = await invoke<HomeFeedData>("get_home_feed");
        setHomeFeed(feed);
      } catch {
        // Ignore network error
      }

      invoke<BrowseCategory[]>("get_browse_categories")
        .then(setBrowseCategories)
        .catch(() => {});

      invoke<AppUpdateInfo>("check_app_update")
        .then((info) => {
          setUpdateInfo(info);
          if (info.hasUpdate) {
            showToast(`Update Blexsy v${info.latestVersion} tersedia`, {
              label: "Unduh",
              onClick: () => {
                invoke("open_external_url", { url: info.downloadUrl }).catch((err) =>
                  showToast(String(err))
                );
              },
            });
          }
        })
        .catch(() => {});
    })();
  }, []);

  // Hydrate once on startup/login. Never use the play/transfer path for restoration.
  useEffect(() => {
    if (!accountSession) return;
    let cancelled = false;
    const librarySync = invoke<AccountSyncPayload>("account_sync_library").then(cloud => {
      if (cancelled) return null;
      persistLibrary(mergeAccountLibrary(libraryRef.current, cloud));
      if (cloud.stats) setAccountStats(cloud.stats);
      return cloud.history[0];
    }).catch(() => null);
    invoke<AccountDevice[]>("account_get_devices").then(devices => {
      if (!cancelled) setAccountDevices(devices);
    }).catch(() => {});
    invoke<AccountPlayerSnapshot>("account_get_player").then(async fetched => {
      if (cancelled) return;
      if (!accountPlayerRef.current || fetched.revision >= accountPlayerRef.current.revision) {
        accountPlayerRef.current = fetched;
        accountPlayerRevisionRef.current = fetched.revision;
        setAccountPlayer(fetched);
      }
      const recent = accountPlayerRef.current.state ? null : await librarySync;
      if (cancelled || localPlaybackRequestedRef.current) return;
      const snap = accountPlayerRef.current;
      // A foreign owner is mirrored directly by the bar; leave the local queue alone.
      if (!snap || (snap.state && snap.deviceId && snap.deviceId !== accountSession.deviceId)) return;
      const restored = pausedAccountPlayback(snap, recent);
      if (!restored) return;
      setCurrentTrack(restored.queue[0]);
      setQueue(restored.queue);
      setQueueIndex(0);
      setDurationMs(restored.queue[0].durationMs || 0);
      setPositionMs(restored.positionMs);
      setQueueSource("CONTEXT");
      setContextTitle(null);
      setRadioSeed(null);
      resetRadioSession([]);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [accountSession?.userId, accountSession?.deviceId, persistLibrary, resetRadioSession]);

  const handleCheckUpdate = useCallback(
    async (silent = false) => {
      setIsCheckingUpdate(true);
      setUpdateError(null);
      try {
        const info = await invoke<AppUpdateInfo>("check_app_update");
        setUpdateInfo(info);
        if (info.hasUpdate) {
          showToast(`Update Blexsy v${info.latestVersion} tersedia`);
        } else if (!silent) {
          showToast(`Blexsy sudah versi terbaru (v${info.currentVersion})`);
        }
      } catch (err) {
        const msg = String(err);
        setUpdateError(msg);
        if (!silent) showToast(msg);
      } finally {
        setIsCheckingUpdate(false);
      }
    },
    [showToast]
  );

  /**
   * Sends a track selection to the remote owner. Resolves `true` when the remote device
   * accepted it, `false` when playback has no owner any more (caller should play locally).
   */
  const selectRemoteTrack = useCallback(async (track: Track, upcoming: Track[], snapHint?: AccountPlayerSnapshot | null): Promise<boolean> => {
    const myDevId = accountSessionRef.current?.deviceId;
    if (!myDevId) return false;
    const send = async (snap: AccountPlayerSnapshot) => {
      if (!snap.deviceId || snap.deviceId === myDevId) return false;
      const next = await invoke<AccountPlayerSnapshot>("account_select_track", {
        revision: snap.revision,
        deviceId: snap.deviceId,
        track,
        queue: upcoming.slice(0, 100),
      });
      applyRemotePlayerSnapshotRef.current(next);
      return true;
    };
    const cur = snapHint ?? accountPlayerRef.current;
    try {
      if (cur?.deviceId && cur.deviceId !== myDevId) return await send(cur);
    } catch {
      // Retry once with fresh revision below
    }
    const fresh = await invoke<AccountPlayerSnapshot>("account_get_player");
    applyRemotePlayerSnapshotRef.current(fresh);
    if (fresh.deviceId && fresh.deviceId !== myDevId) return await send(fresh);
    return false;
  }, []);

  const ensurePlaybackOwnership = useCallback(async (explicit = false, selection?: { track: Track; queue: Track[] }) => {
    if (!accountSession) return;
    ownershipRequestsRef.current++;
    try {
      let snap = await invoke<AccountPlayerSnapshot>("account_get_player");
      if (snap.deviceId && snap.deviceId !== accountSession.deviceId && !explicit) {
        if (!selection) throw new Error("Pilih perangkat lewat Hubungkan ke perangkat.");
        const next = await invoke<AccountPlayerSnapshot>("account_select_track", { ...selection, revision: snap.revision, deviceId: snap.deviceId });
        applyRemotePlayerSnapshotRef.current(next);
        return "remote";
      }
      if (snap.deviceId !== accountSession.deviceId) {
        snap = await invoke<AccountPlayerSnapshot>("account_transfer_device", {
          revision: snap.revision,
          deviceId: accountSession.deviceId,
        });
      }
      if (snap.conflict || snap.deviceId !== accountSession.deviceId) {
        throw new Error("Pemutaran sudah berpindah perangkat. Coba Putar di sini lagi.");
      }
      if (snap.revision < accountPlayerRevisionRef.current) {
        throw new Error("Status perangkat berubah. Coba lagi.");
      }
      accountPlayerRevisionRef.current = snap.revision;
      accountPlayerRef.current = snap;
      setAccountPlayer(snap);
      yieldedToRemoteRef.current = false;
    } finally {
      ownershipRequestsRef.current--;
    }
  }, [accountSession]);

  // Load and play a track at a specific queue index
  const loadAndPlayQueueIndex = useCallback(
    async (
      targetQueue: Track[],
      targetIdx: number,
      startPosMs = 0,
      autoPlay = true,
      forceRefresh = false
    ) => {
      if (targetIdx < 0 || targetIdx >= targetQueue.length) return;
      localPlaybackRequestedRef.current = true;
      const reqId = ++playbackRequestIdRef.current;
      waitingForRadioRef.current = false;
      const track = targetQueue[targetIdx];
      playbackRetryRef.current = { trackId: track.id, count: forceRefresh ? 1 : 0 };
      setCurrentTrack(track);
      setQueueIndex(targetIdx);
      setPositionMs(startPosMs);
      setDurationMs(track.durationMs || 0);
      spinRecordedRef.current = false;
      pendingSeekMsRef.current = startPosMs > 0 ? startPosMs : null;

      if (!autoPlay) return;

      try {
        if (await ensurePlaybackOwnership(false, { track, queue: targetQueue.slice(targetIdx + 1, targetIdx + 101) }) === "remote") return;
      } catch (err) {
        if (reqId === playbackRequestIdRef.current) showToast(String(err));
        return;
      }
      if (reqId !== playbackRequestIdRef.current) return;

      try {
        const res = await resolveOrPrefetchStream(track, forceRefresh);
        if (reqId !== playbackRequestIdRef.current) return;
        const updatedTrack: Track = { ...track, youtubeId: res.youtubeId };
        setCurrentTrack(updatedTrack);

        const audioEl = audioRef.current;
        if (audioEl) {
          audioFadeRef.current.cancel();
          ensureWebAudioChain(
            settings.audioNormalization,
            Boolean(settings.eqEnabled),
            settings.eqBands
          );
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
          if (reqId !== playbackRequestIdRef.current) return;
          setIsPlaying(true);
        }
      } catch (err) {
        if (reqId !== playbackRequestIdRef.current) return;
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (!forceRefresh) {
          invalidatePrefetchCache(track.id);
          await loadAndPlayQueueIndexRef.current(
            targetQueue,
            targetIdx,
            startPosMs,
            autoPlay,
            true
          );
          return;
        }
        showToast(`Gagal memutar: ${String(err)}`);
        setIsPlaying(false);
      }
    },
    [
      ensurePlaybackOwnership,
      ensureWebAudioChain,
      invalidatePrefetchCache,
      isMuted,
      resolveOrPrefetchStream,
      settings.audioNormalization,
      settings.eqBands,
      settings.eqEnabled,
      showToast,
      volume,
    ]
  );

  const loadAndPlayQueueIndexRef = useRef(loadAndPlayQueueIndex);
  loadAndPlayQueueIndexRef.current = loadAndPlayQueueIndex;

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
      const startLocal = () => {
        resetRadioSession([]);
        setQueueSource("CONTEXT");
        setContextTitle(ctxTitle ?? null);
        setRadioSeed(null);
        setQueue(normalized);
        loadAndPlayQueueIndex(normalized, targetIdx, 0, true);
      };
      const remoteSnap = accountPlayerRef.current;
      if (accountSessionRef.current && remoteSnap?.deviceId && remoteSnap.deviceId !== accountSessionRef.current.deviceId) {
        void selectRemoteTrack(track, normalized.slice(targetIdx + 1, targetIdx + 101), remoteSnap)
          .then((handled) => {
            // Owner vanished (closed/slept): fall through to local playback.
            if (!handled) startLocal();
          })
          .catch((err) => showToast(String(err)));
        return;
      }
      startLocal();
    },
    [loadAndPlayQueueIndex, resetRadioSession, selectRemoteTrack, showToast]
  );

  // Seamless Start Song Radio: NEVER restarts the currently playing song from 0:00!
  const startSongRadio = useCallback(
    (seed: Track, fromRemote = false) => {
      const startLocal = () => {
        const isSameTrack = !fromRemote && currentTrack != null && sameTrack(currentTrack, seed);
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
      };
      const remoteSnap = accountPlayerRef.current;
      if (!fromRemote && accountSessionRef.current && remoteSnap?.deviceId && remoteSnap.deviceId !== accountSessionRef.current.deviceId) {
        void remoteEditRef
          .current({ radioSeed: seed })
          .then((handled) => {
            // Owner vanished (closed/slept): start the radio locally.
            if (!handled) startLocal();
          })
          .catch((err) => showToast(String(err)));
        return;
      }
      startLocal();
    },
    [currentTrack, fetchAndAppendRadio, loadAndPlayQueueIndex, resetRadioSession, showToast]
  );

  const togglePlayPause = useCallback(async () => {
    const remoteSnap = accountPlayerRef.current;
    if (remoteSnap?.deviceId && accountSessionRef.current && remoteSnap.deviceId !== accountSessionRef.current.deviceId) {
      void invoke<AccountPlayerSnapshot>("account_set_playing", {
        revision: remoteSnap.revision,
        deviceId: remoteSnap.deviceId,
        playing: !remoteSnap.state?.playing,
      })
        .then((next) => applyRemotePlayerSnapshotRef.current(next))
        .catch(async (err) => {
          // Owner may have gone offline; refresh so the bar leaves remote mode.
          const fresh = await invoke<AccountPlayerSnapshot>("account_get_player").catch(() => null);
          if (fresh) applyRemotePlayerSnapshotRef.current(fresh);
          showToast(String(err));
        });
      return;
    }
    waitingForRadioRef.current = false;
    const audioEl = audioRef.current;
    if (!audioEl || !currentTrack) return;
    if (!audioEl.src) {
      loadAndPlayQueueIndex(queue, Math.max(0, queueIndex), positionMs, true);
      return;
    }
    const targetVol = isMuted ? 0 : volume;
    if (audioEl.paused || audioFadeRef.current.isPausing) {
      const reqId = ++playbackRequestIdRef.current;
      try {
        await ensurePlaybackOwnership();
      } catch (err) {
        showToast(String(err));
        return;
      }
      if (reqId !== playbackRequestIdRef.current) return;
      const wasPaused = audioEl.paused;
      audioFadeRef.current.cancel();
      ensureWebAudioChain(
        settings.audioNormalization,
        Boolean(settings.eqEnabled),
        settings.eqBands
      );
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
    ensurePlaybackOwnership,
    ensureWebAudioChain,
    isMuted,
    loadAndPlayQueueIndex,
    positionMs,
    queue,
    queueIndex,
    settings.audioNormalization,
    settings.eqBands,
    settings.eqEnabled,
    showToast,
    volume,
  ]);

  const playNext = useCallback(() => {
    const advanceLocal = () => {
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
    };
    const remoteSnap = accountPlayerRef.current;
    if (remoteSnap?.deviceId && accountSessionRef.current && remoteSnap.deviceId !== accountSessionRef.current.deviceId) {
      const upcoming = remoteSnap.state?.queue ?? [];
      if (upcoming[0]) {
        void selectRemoteTrack(upcoming[0], upcoming.slice(1), remoteSnap)
          .then((handled) => {
            // Owner vanished: advance the local queue instead of doing nothing.
            if (!handled) advanceLocal();
          })
          .catch((err) => showToast(String(err)));
      }
      return;
    }
    advanceLocal();
  }, [currentTrack, loadAndPlayQueueIndex, queue, queueIndex, repeatMode, selectRemoteTrack, showToast, startSongRadio,
    queueSource, radioSeed, radioRetryAt, settings.autoplayEnabled, fetchAndAppendRadio]);

  useEffect(() => {
    if (!waitingForRadioRef.current || queueIndex + 1 >= queue.length) return;
    waitingForRadioRef.current = false;
    loadAndPlayQueueIndex(queue, queueIndex + 1, 0, true);
  }, [queue, queueIndex, loadAndPlayQueueIndex]);

  const playPrevious = useCallback(() => {
    const remoteSnap = accountPlayerRef.current;
    if (remoteSnap?.deviceId && accountSessionRef.current && remoteSnap.deviceId !== accountSessionRef.current.deviceId) {
      return;
    }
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
      const remoteSnap = accountPlayerRef.current;
      if (
        remoteSnap?.deviceId &&
        accountSession &&
        remoteSnap.deviceId !== accountSession.deviceId
      ) {
        return;
      }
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
    [durationMs, accountSession]
  );

  const remoteQueue = (): Track[] | null => {
    const snap = accountPlayerRef.current;
    if (!snap?.deviceId || !accountSessionRef.current || snap.deviceId === accountSessionRef.current.deviceId) return null;
    return snap.state?.track ? [snap.state.track, ...snap.state.queue] : null;
  };

  const addToQueue = useCallback(
    (track: Track, isNext: boolean) => {
      const mirror = remoteQueue();
      if (mirror) {
        const entry: Track = { ...track, queueEntryId: `${track.id}-${Date.now()}`, queueTier: "USER_QUEUE" };
        if (isNext) mirror.splice(1, 0, entry);
        else mirror.push(entry);
        remoteEditRef.current({ queue: mirror.slice(1) }).catch(() => {});
        showToast(isNext ? "Diputar berikutnya" : "Ditambahkan ke antrean");
        return;
      }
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
      const mirror = remoteQueue();
      if (mirror) {
        if (targetIdx === 0 || targetIdx >= mirror.length) return;
        mirror.splice(targetIdx, 1);
        remoteEditRef.current({ queue: mirror.slice(1) }).catch(() => {});
        return;
      }
      if (targetIdx === queueIndex) return;
      setQueue((prev) => prev.filter((_, idx) => idx !== targetIdx));
      if (targetIdx < queueIndex) {
        setQueueIndex((i) => Math.max(0, i - 1));
      }
    },
    [queueIndex]
  );

  const reorderQueue = useCallback((fromIdx: number, toIdx: number) => {
    const mirror = remoteQueue();
    if (mirror) {
      if (fromIdx === 0 || toIdx === 0 || fromIdx >= mirror.length || toIdx >= mirror.length) return;
      const [moved] = mirror.splice(fromIdx, 1);
      mirror.splice(toIdx, 0, moved);
      remoteEditRef.current({ queue: mirror.slice(1) }).catch(() => {});
      return;
    }
    const { items, activeIndex } = reorderQueueWithIndex(
      queueRef.current,
      queueIndexRef.current,
      fromIdx,
      toIdx
    );
    setQueue(items);
    setQueueIndex(activeIndex);
  }, []);

  const toggleMiniPlayer = useCallback(async () => {
    const next = !isMiniPlayer;
    try {
      await invoke<boolean>("set_mini_player_mode", { enabled: next });
      setIsMiniPlayer(next);
      if (next) {
        setIsFullscreen(false);
        setShowFullLyrics(false);
        setDevicePopoverAnchor(null);
      }
    } catch {
      // Ignore window resize errors in non-Tauri preview
      setIsMiniPlayer(next);
    }
  }, [isMiniPlayer]);

  const toggleMute = useCallback(() => {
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
  }, [isMuted, volume]);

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
        // Tell the account this device stopped playing so the other device does not
        // keep mirroring a player that is about to exit (best-effort, exit never waits).
        const playerSnap = accountPlayerRef.current;
        if (
          playerSnap?.deviceId &&
          playerSnap.deviceId === accountSessionRef.current?.deviceId &&
          playerSnap.state
        ) {
          invoke("account_set_playing", {
            revision: playerSnap.revision,
            deviceId: playerSnap.deviceId,
            playing: false,
          }).catch(() => {});
        }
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

  // Update Windows SMTC Media Session & System Tray Tooltip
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
    const tooltip = currentTrack
      ? `${isPlaying ? "Blexsy" : "Blexsy (Dijeda)"} — ${currentTrack.title} • ${currentTrack.artist}`
      : "Blexsy Music";
    invoke("set_tray_tooltip", { tooltip }).catch(() => {});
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

  // Spotifree-rs Cloud Account Actions & Sync
  const pushRemoteEdit = useCallback(
    (body: Record<string, unknown>) => {
      /** Resolves `true` when the remote owner accepted the edit. */
      const run = async (): Promise<boolean> => {
        const myDevId = accountSessionRef.current?.deviceId;
        const send = async (snap: AccountPlayerSnapshot) => {
          if (!snap.deviceId || snap.deviceId === myDevId) return false;
          const next = await invoke<AccountPlayerSnapshot>("account_remote_edit", {
            ...body,
            revision: snap.revision,
            deviceId: snap.deviceId,
          });
          applyRemotePlayerSnapshotRef.current(next);
          return true;
        };
        const cur = accountPlayerRef.current;
        try {
          if (cur?.deviceId && cur.deviceId !== myDevId) return await send(cur);
        } catch {
          // Retry once with fresh revision below
        }
        const fresh = await invoke<AccountPlayerSnapshot>("account_get_player");
        applyRemotePlayerSnapshotRef.current(fresh);
        if (fresh.deviceId && fresh.deviceId !== myDevId) return await send(fresh);
        return false;
      };
      return run();
    },
    []
  );
  remoteEditRef.current = pushRemoteEdit;

  const applyRemotePlayerSnapshot = useCallback(
    (snap: AccountPlayerSnapshot, devicesList?: AccountDevice[]) => {
      const prev = accountPlayerRef.current;
      if (prev && snap.revision < prev.revision) return;
      accountPlayerRevisionRef.current = snap.revision;
      accountPlayerRef.current = snap;
      setAccountPlayer(snap);

      const myDeviceId = accountSession?.deviceId;
      if (!myDeviceId) return;
      if (snap.deviceId && snap.deviceId !== myDeviceId) {
        if (ownershipRequestsRef.current === 0) ++playbackRequestIdRef.current;
        waitingForRadioRef.current = false;
        yieldedToRemoteRef.current = true;
      }

      const audioEl = audioRef.current;
      const locallyPlaying = Boolean(audioEl && !audioEl.paused);
      if (snap.deviceId === myDeviceId && snap.state?.transport && prev?.revision !== snap.revision) {
        if (!snap.state.playing) { ++playbackRequestIdRef.current; audioEl?.pause(); return; }
        if (audioEl?.src && currentTrackRef.current?.id === snap.state.track.id) {
          audioFadeRef.current.cancel();
          void audioEl.play().catch(err => showToast(String(err)));
          return;
        }
      }
      const remoteState = snap.state;
      if (snap.deviceId === myDeviceId && remoteState && prev?.revision !== snap.revision) {
        if (remoteState.remote_radio && remoteState.radio_seed) {
          startSongRadio(remoteState.radio_seed, true);
          return;
        }
        if (remoteState.remote_queue) {
          setQueue([remoteState.track, ...remoteState.queue]);
          setQueueIndex(0);
        }
      }
      const needsReload = Boolean(
        snap.deviceId === myDeviceId &&
        snap.state?.transport &&
        snap.state.playing &&
        prev?.revision !== snap.revision &&
        (!audioEl?.src || currentTrackRef.current?.id !== snap.state.track.id)
      );
      const action = snap.deviceId === myDeviceId && (snap.state?.selection || needsReload) && prev?.revision !== snap.revision ? "takeover_play" : decideRemotePlaybackAction({
        myDeviceId,
        isLocallyPlaying: locallyPlaying,
        prevSnapshot: prev,
        nextSnapshot: snap,
        lastPushedRevision: accountLastPushedRevisionRef.current,
      });

      if (action === "pause_yield") {
        yieldedToRemoteRef.current = true;
        if (audioEl && !audioEl.paused) {
          setIsPlaying(false);
          audioFadeRef.current.fadeTo(audioEl, 0, 180, { pauseOnComplete: true });
        }
        const devName =
          (devicesList || accountDevicesRef.current).find((d) => d.id === snap.deviceId)?.name ||
          "perangkat lain";
        showToast(`Dijeda — sedang diputar di ${devName}`);
      } else if (action === "takeover_play" && ownershipRequestsRef.current === 0 && snap.state?.track) {
        yieldedToRemoteRef.current = false;
        accountLastPushedRevisionRef.current = snap.revision;
        const st = snap.state;
        const syncedPos = computeSyncedPositionMs(snap);
        const mergedQueue: Track[] = [
          st.track,
          ...st.queue.filter((t) => t.id !== st.track.id),
        ].map((t, i) => ({
          ...t,
          youtubeId: i === 0 && st.youtubeId ? st.youtubeId : t.youtubeId,
          queueEntryId: `${t.id}-handoff-${i}-${Date.now()}`,
          queueTier: "CONTEXT",
        }));
        const handoffRadio = st.radio_enabled ? st.radio_seed ?? null : null;
        resetRadioSession(handoffRadio ? [handoffRadio] : []);
        setQueueSource(handoffRadio ? "RADIO" : "CONTEXT");
        setContextTitle(handoffRadio ? null : "Lanjutan Perangkat");
        setRadioSeed(handoffRadio);
        setQueue(mergedQueue);
        loadAndPlayQueueIndexRef.current(mergedQueue, 0, syncedPos, true).catch(() => {});
        if (handoffRadio) fetchAndAppendRadio(handoffRadio);
        showToast(`Melanjutkan "${st.track.title}" di perangkat ini`);
      }
    },
    [accountSession?.deviceId, resetRadioSession, showToast, startSongRadio, fetchAndAppendRadio]
  );
  applyRemotePlayerSnapshotRef.current = applyRemotePlayerSnapshot;

  const refreshAccountDevicesAndPlayer = useCallback(async () => {
    try {
      const [devices, playerSnap] = await Promise.all([
        invoke<AccountDevice[]>("account_get_devices").catch(() => []),
        invoke<AccountPlayerSnapshot>("account_get_player").catch(() => null),
      ]);
      setAccountDevices(devices);
      if (playerSnap) {
        applyRemotePlayerSnapshot(playerSnap, devices);
      }
    } catch {
      // Ignore transient network errors
    }
  }, [applyRemotePlayerSnapshot]);

  const syncAccountLibrary = useCallback(
    async (silent = false) => {
      setIsAccountSyncing(true);
      try {
        const cloud = await invoke<AccountSyncPayload>("account_sync_library");
        const merged = mergeAccountLibrary(libraryRef.current, cloud);
        persistLibrary(merged);
        if (cloud.stats) setAccountStats(cloud.stats);
        await refreshAccountDevicesAndPlayer();
        if (!silent) {
          showToast(
            `Tersinkron: ${cloud.favorites?.length ?? 0} disukai, ${cloud.playlists.length} playlist, ${cloud.savedAlbums?.length ?? 0} album & ${cloud.followedArtists?.length ?? 0} artis`
          );
        }
      } catch (err) {
        const msg = String(err);
        if (msg.includes("kedaluwarsa")) {
          setAccountSession(null);
          setAccountStats(null);
          setAccountDevices([]);
          setAccountPlayer(null);
        }
        if (!silent) showToast(msg);
      } finally {
        setIsAccountSyncing(false);
      }
    },
    [persistLibrary, refreshAccountDevicesAndPlayer, showToast]
  );

  const handleAccountLogin = useCallback(
    async (username: string, password: string, deviceName: string) => {
      const sess = await invoke<AccountSessionView>("account_login", {
        username,
        password,
        deviceName,
      });
      setAccountSession(sess);
      updateProfileName(sess.name || sess.username);
      showToast(`Masuk sebagai ${sess.name || `@${sess.username}`}`);
    },
    [showToast, updateProfileName]
  );

  const handleAccountRegister = useCallback(
    async (username: string, password: string, deviceName: string, displayName?: string) => {
      const sess = await invoke<AccountSessionView>("account_register", {
        username,
        password,
        deviceName,
        name: displayName?.trim() || null,
      });
      setAccountSession(sess);
      updateProfileName(sess.name || sess.username);
      showToast(`Akun ${sess.name || `@${sess.username}`} dibuat & tersambung`);
    },
    [showToast, updateProfileName]
  );

  const handleUpdateProfileName = useCallback(
    async (nextName: string) => {
      const cleanName = nextName.trim().slice(0, 100) || "Blexsy Listener";
      updateProfileName(cleanName);
      if (!accountSession) return;
      try {
        const updated = await invoke<AccountSessionView>("account_update_profile", {
          name: cleanName,
        });
        setAccountSession(updated);
        updateProfileName(updated.name || updated.username);
        showToast("Profil disimpan ke akun");
      } catch (err) {
        const msg = String(err);
        if (msg.includes("kedaluwarsa")) {
          setAccountSession(null);
        }
        showToast(msg);
      }
    },
    [accountSession, showToast, updateProfileName]
  );

  const handleUpdateProfileAvatarSeed = useCallback(
    async (seed: string | null) => {
      if (!accountSession) return;
      const updated = await invoke<AccountSessionView>("account_update_profile", {
        avatarSeed: seed,
        clearAvatarSeed: seed === null,
      });
      setAccountSession(updated);
      showToast(seed ? "Seed avatar diperbarui" : "Seed avatar direset");
    },
    [accountSession, showToast]
  );

  const handleUploadProfileAvatar = useCallback(
    async (base64Data: string) => {
      if (!accountSession) return;
      try {
        const updated = await invoke<AccountSessionView>("account_upload_avatar", {
          base64Data,
        });
        setAccountSession(updated);
        showToast("Foto avatar berhasil diunggah");
      } catch (err) {
        showToast(String(err));
      }
    },
    [accountSession, showToast]
  );

  const handleDeleteProfileAvatar = useCallback(async () => {
    if (!accountSession) return;
    try {
      const updated = await invoke<AccountSessionView>("account_delete_avatar");
      setAccountSession(updated);
      showToast("Foto avatar dihapus");
    } catch (err) {
      showToast(String(err));
    }
  }, [accountSession, showToast]);

  const handleAccountLogout = useCallback(async () => {
    await invoke("account_logout").catch(() => {});
    setAccountSession(null);
    setAccountStats(null);
    setAccountDevices([]);
    setAccountPlayer(null);
    accountPlayerRef.current = null;
    accountPlayerRevisionRef.current = 0;
    accountLastPushedRevisionRef.current = 0;
    yieldedToRemoteRef.current = false;
    showToast("Keluar dari akun Blexsy");
  }, [showToast]);

  const handleAccountRenameDevice = useCallback(
    async (deviceId: string, name: string) => {
      if (!accountSession) return;
      try {
        const clean = await invoke<string>("account_rename_device", { deviceId, name });
        if (deviceId === accountSession.deviceId) {
          setAccountSession((prev) => (prev ? { ...prev, deviceName: clean } : prev));
        }
        await refreshAccountDevicesAndPlayer();
        showToast(`Nama perangkat diubah ke "${clean}"`);
      } catch (err) {
        showToast(String(err));
      }
    },
    [accountSession, refreshAccountDevicesAndPlayer, showToast]
  );

  const handleAccountRevokeDevice = useCallback(
    async (deviceId: string) => {
      if (!accountSession) return;
      try {
        await invoke("account_revoke_device", { deviceId });
        if (deviceId === accountSession.deviceId) {
          setAccountSession(null);
          setAccountStats(null);
          setAccountDevices([]);
          setAccountPlayer(null);
          showToast("Sesi perangkat ini dicabut");
        } else {
          await refreshAccountDevicesAndPlayer();
          showToast("Perangkat dikeluarkan dari akun");
        }
      } catch (err) {
        showToast(String(err));
      }
    },
    [accountSession, refreshAccountDevicesAndPlayer, showToast]
  );

  const handleAccountChangePassword = useCallback(
    async (currentPassword: string, newPassword: string, revokeOtherSessions: boolean) => {
      await invoke("account_change_password", {
        currentPassword,
        newPassword,
        revokeOtherSessions,
      });
      if (revokeOtherSessions) {
        await refreshAccountDevicesAndPlayer();
      }
      showToast("Password akun berhasil diubah");
    },
    [refreshAccountDevicesAndPlayer, showToast]
  );

  const handleAccountDeleteAccount = useCallback(
    async (password: string) => {
      await invoke("account_delete_account", { password });
      setAccountSession(null);
      setAccountStats(null);
      setAccountDevices([]);
      setAccountPlayer(null);
      accountPlayerRef.current = null;
      accountPlayerRevisionRef.current = 0;
      accountLastPushedRevisionRef.current = 0;
      showToast("Akun berhasil dihapus permanen");
    },
    [showToast]
  );

  const handleAccountResumeHere = useCallback(async () => {
    if (!accountSession) return;
    try {
      await ensurePlaybackOwnership(true);
      const snap = accountPlayerRef.current;
      if (!snap?.state?.track) {
        showToast("Belum ada pemutaran tersimpan di akun.");
        return;
      }
      const st = snap.state;
      if (!st) return;
      const syncedPos = computeSyncedPositionMs(snap);
      const mergedQueue = [
        st.track,
        ...st.queue.filter((t) => t.id !== st.track.id),
      ].map((t, i) => ({
        ...t,
        youtubeId: i === 0 && st.youtubeId ? st.youtubeId : t.youtubeId,
        queueEntryId: `${t.id}-handoff-${i}-${Date.now()}`,
        queueTier: "CONTEXT",
      }));
      resetRadioSession([]);
      setQueueSource("CONTEXT");
      setContextTitle("Lanjutan Perangkat");
      setRadioSeed(null);
      setQueue(mergedQueue);
      await loadAndPlayQueueIndex(mergedQueue, 0, syncedPos, true);
      showToast(`Melanjutkan "${st.track.title}" di perangkat ini`);
    } catch (err) {
      showToast(String(err));
    }
  }, [accountSession, ensurePlaybackOwnership, loadAndPlayQueueIndex, resetRadioSession, showToast]);

  const handleAccountTransferDevice = useCallback(
    async (targetDeviceId: string) => {
      if (!accountSession) return;
      try {
        const snap = await invoke<AccountPlayerSnapshot>("account_transfer_device", {
          revision: accountPlayerRevisionRef.current,
          deviceId: targetDeviceId,
        });
        if (snap.conflict || snap.deviceId !== targetDeviceId) {
          applyRemotePlayerSnapshot(snap);
          throw new Error("Gagal memindahkan pemutaran. Coba lagi.");
        }
        accountPlayerRevisionRef.current = snap.revision;
        accountLastPushedRevisionRef.current = snap.revision;
        accountPlayerRef.current = snap;
        setAccountPlayer(snap);
        if (targetDeviceId !== accountSession.deviceId) ++playbackRequestIdRef.current;
        if (targetDeviceId !== accountSession.deviceId && audioRef.current && !audioRef.current.paused) {
          yieldedToRemoteRef.current = true;
          setIsPlaying(false);
          audioFadeRef.current.fadeTo(audioRef.current, 0, 180, { pauseOnComplete: true });
        }
        await refreshAccountDevicesAndPlayer();
        showToast("Pemutaran dialihkan ke perangkat tujuan");
      } catch (err) {
        showToast(String(err));
      }
    },
    [accountSession, applyRemotePlayerSnapshot, refreshAccountDevicesAndPlayer, showToast]
  );

  const refreshAccountProfile = useCallback(() => {
    invoke<AccountSessionView | null>("account_get_session")
      .then((fresh) => {
        if (!fresh) return;
        setAccountSession((prev) => {
          if (
            prev &&
            prev.userId === fresh.userId &&
            prev.name === fresh.name &&
            prev.avatarUrl === fresh.avatarUrl &&
            prev.avatarSeed === fresh.avatarSeed &&
            prev.deviceName === fresh.deviceName
          ) {
            return prev;
          }
          return fresh;
        });
      })
      .catch(() => {});
  }, []);

  // Refresh profile, devices & remote player whenever user opens Profile tab while signed in
  useEffect(() => {
    if (!accountSession?.userId || activeTab !== "profile" || currentRoute.kind !== "tab") return;
    refreshAccountProfile();
    refreshAccountDevicesAndPlayer();
    invoke<AccountStats>("account_get_stats")
      .then(setAccountStats)
      .catch(() => {});
  }, [
    accountSession?.userId,
    activeTab,
    currentRoute.kind,
    refreshAccountDevicesAndPlayer,
    refreshAccountProfile,
  ]);

  // Low-frequency fallback polling (primary real-time sync arrives via SSE /v1/me/events)
  useEffect(() => {
    if (!accountSession) return;
    const interval = setInterval(() => {
      invoke<AccountPlayerSnapshot>("account_get_player")
        .then((snap) => {
          if (snap) applyRemotePlayerSnapshot(snap);
        })
        .catch(() => {});
    }, 20000);
    return () => clearInterval(interval);
  }, [accountSession, applyRemotePlayerSnapshot]);

  useEffect(() => {
    radioSeedRef.current = radioSeed;
    queueSourceRef.current = queueSource;
  }, [radioSeed, queueSource]);

  // State writes never claim ownership; only explicit transfer before audio starts may do that.
  const pushAccountPlayerState = useCallback(
    async () => {
      if (!accountSession || !localPlaybackRequestedRef.current) return;
      const cur = latestSnapshotRef.current;
      const track = cur.currentTrack;
      if (!track || !track.youtubeId) return;
      const upcoming = cur.queue.slice(Math.max(0, queueIndexRef.current + 1), queueIndexRef.current + 51);
      const playingNow = Boolean(
        audioRef.current && !audioRef.current.paused && !audioFadeRef.current.isPausing
      );
      const effectiveVol = isMuted ? 0 : volume;
      const repeatWire = repeatMode === "ONE" ? "track" : repeatMode === "ALL" ? "context" : "off";

      if (yieldedToRemoteRef.current) return;
      const owner = accountPlayerRef.current?.deviceId;
      if (owner && owner !== accountSession.deviceId) return;
      try {
        const snap = await invoke<AccountPlayerSnapshot>("account_push_player", {
          revision: accountPlayerRevisionRef.current,
          track,
          youtubeId: track.youtubeId,
          positionMs: Math.floor(latestPositionMsRef.current),
          playing: playingNow,
          queue: upcoming,
          volume: effectiveVol,
          shuffle: false,
          repeat: repeatWire,
          radioSeed: queueSourceRef.current === "RADIO" ? radioSeedRef.current : null,
        });
        if (snap.conflict) {
          applyRemotePlayerSnapshot(snap);
          return;
        }
        if (snap.revision < accountPlayerRevisionRef.current) return;
        accountPlayerRevisionRef.current = snap.revision;
        accountLastPushedRevisionRef.current = snap.revision;
        accountPlayerRef.current = snap;
        setAccountPlayer(snap);
      } catch {
        // Best-effort cloud player sync
      }
    },
    [accountSession, applyRemotePlayerSnapshot, isMuted, repeatMode, volume]
  );

  const syncAccountLibraryRef = useRef(syncAccountLibrary);
  syncAccountLibraryRef.current = syncAccountLibrary;
  const lastSsePlayerRevRef = useRef<number | null>(null);
  const lastSseLibrarySyncAtRef = useRef(0);

  // Real-time SSE listener (/v1/me/events) for instant device handoff, auto-pause, & library/profile sync
  useEffect(() => {
    if (!accountSession) {
      lastSsePlayerRevRef.current = null;
      return;
    }
    let disposed = false;
    let unlistenSse: (() => void) | null = null;
    let unlistenRevoked: (() => void) | null = null;
    let librarySyncTimer: number | null = null;
    let seenInitialSync = false;

    const scheduleSilentSync = () => {
      const now = Date.now();
      const waitMs = Math.max(350, 2000 - (now - lastSseLibrarySyncAtRef.current));
      if (librarySyncTimer !== null) window.clearTimeout(librarySyncTimer);
      librarySyncTimer = window.setTimeout(() => {
        librarySyncTimer = null;
        if (disposed) return;
        lastSseLibrarySyncAtRef.current = Date.now();
        refreshAccountProfile();
        syncAccountLibraryRef.current(true).catch(() => {});
      }, waitMs);
    };

    listen<AccountSseEvent>("account-sse-event", (ev) => {
      if (disposed) return;
      const payload = ev.payload;
      const incomingRev = payload.player?.revision ?? null;
      const isPlayerRevChange =
        incomingRev !== null &&
        lastSsePlayerRevRef.current !== null &&
        incomingRev !== lastSsePlayerRevRef.current;
      if (incomingRev !== null) {
        lastSsePlayerRevRef.current = incomingRev;
      }

      if (payload.event === "sync") {
        if (seenInitialSync) {
          scheduleSilentSync();
        }
        seenInitialSync = true;
      } else if (payload.event === "change" && !isPlayerRevChange) {
        scheduleSilentSync();
      }

      if (payload.player) {
        applyRemotePlayerSnapshot(payload.player);
      }
    }).then((fn) => {
      if (disposed) fn();
      else unlistenSse = fn;
    });

    listen("account-session-revoked", () => {
      if (disposed) return;
      setAccountSession(null);
      setAccountStats(null);
      setAccountDevices([]);
      setAccountPlayer(null);
      showToast("Sesi akun dicabut dari perangkat lain");
    }).then((fn) => {
      if (disposed) fn();
      else unlistenRevoked = fn;
    });

    return () => {
      disposed = true;
      if (librarySyncTimer !== null) window.clearTimeout(librarySyncTimer);
      unlistenSse?.();
      unlistenRevoked?.();
    };
  }, [accountSession?.userId, applyRemotePlayerSnapshot, refreshAccountProfile, showToast]);

  useEffect(() => {
    if (!accountSession || !currentTrack?.youtubeId) return;
    if (yieldedToRemoteRef.current) return;
    const timer = setTimeout(() => {
      pushAccountPlayerState();
    }, 300);
    return () => clearTimeout(timer);
  }, [accountSession, currentTrack?.id, currentTrack?.youtubeId, isPlaying, pushAccountPlayerState]);

  useEffect(() => {
    if (!accountSession || !isPlaying || !currentTrack?.youtubeId) return;
    const interval = setInterval(() => {
      pushAccountPlayerState();
    }, 15000);
    return () => clearInterval(interval);
  }, [accountSession, isPlaying, currentTrack?.youtubeId, pushAccountPlayerState]);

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

  // Global Keyboard Shortcuts (Space, F11, Escape, Ctrl+K/F/M, M, L, Arrows, Ctrl+Left/Right)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      const isInput = tag === "INPUT" || tag === "TEXTAREA";
      const keyLower = e.key.toLowerCase();

      if (e.key === "F11") {
        e.preventDefault();
        toggleFullscreen();
      } else if (e.key === "Escape") {
        if (isMiniPlayer) toggleMiniPlayer();
        else if (devicePopoverAnchor) setDevicePopoverAnchor(null);
        else if (showCommandPalette) setShowCommandPalette(false);
        else if (contextMenu) setContextMenu(null);
        else if (artistPickerTrack) setArtistPickerTrack(null);
        else if (showArtistBioModal) setShowArtistBioModal(false);
        else if (showSettingsModal) setShowSettingsModal(false);
        else if (showFullLyrics) setShowFullLyrics(false);
        else if (routeStack.length > 1) popRoute();
        else if (isFullscreen) toggleFullscreen();
      } else if ((e.ctrlKey || e.metaKey) && keyLower === "k") {
        e.preventDefault();
        if (isMiniPlayer) return;
        setShowCommandPalette((v) => !v);
      } else if (e.ctrlKey && keyLower === "f") {
        e.preventDefault();
        if (isMiniPlayer) return;
        setShowFullLyrics(false);
        setActiveTab("search");
        setRouteStack([{ kind: "tab" }]);
        searchInputRef.current?.focus();
      } else if (e.ctrlKey && keyLower === "m") {
        e.preventDefault();
        toggleMute();
      } else if (e.ctrlKey && e.key === "ArrowRight") {
        e.preventDefault();
        playNext();
      } else if (e.ctrlKey && e.key === "ArrowLeft") {
        e.preventDefault();
        playPrevious();
      } else if (!isInput && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.code === "Space") {
          e.preventDefault();
          togglePlayPause();
        } else if (keyLower === "m") {
          e.preventDefault();
          toggleMute();
        } else if (keyLower === "l" && currentTrack && !isMiniPlayer) {
          e.preventDefault();
          setShowFullLyrics((v) => !v);
        } else if (e.key === "ArrowRight" && currentTrack) {
          e.preventDefault();
          seekToMs(latestPositionMsRef.current + 5000);
        } else if (e.key === "ArrowLeft" && currentTrack) {
          e.preventDefault();
          seekToMs(latestPositionMsRef.current - 5000);
        } else if (e.key === "ArrowUp") {
          e.preventDefault();
          handleVolumeUpdate(volume + 0.05);
        } else if (e.key === "ArrowDown") {
          e.preventDefault();
          handleVolumeUpdate(volume - 0.05);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    artistPickerTrack,
    contextMenu,
    currentTrack,
    devicePopoverAnchor,
    handleVolumeUpdate,
    isFullscreen,
    isMiniPlayer,
    playNext,
    playPrevious,
    popRoute,
    routeStack.length,
    seekToMs,
    showArtistBioModal,
    showCommandPalette,
    showFullLyrics,
    showSettingsModal,
    toggleFullscreen,
    toggleMiniPlayer,
    toggleMute,
    togglePlayPause,
    volume,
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
      if (accountSession) {
        if (exists) {
          invoke("account_remove_favorite", { trackId: track.id }).catch(() => {});
        } else {
          invoke("account_save_favorite", { track }).catch(() => {});
        }
      }
      showToast(exists ? "Dihapus dari Liked Bangers" : "Disimpan ke Liked Bangers");
    },
    [accountSession, library, persistLibrary, showToast]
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
      if (accountSession) {
        if (exists) {
          invoke("account_remove_artist", { artistId: artist.id }).catch(() => {});
        } else {
          invoke("account_save_artist", { artist }).catch(() => {});
        }
      }
      showToast(exists ? `Berhenti mengikuti ${artist.name}` : `Mengikuti ${artist.name}`);
    },
    [accountSession, library, persistLibrary, showToast]
  );

  const toggleSaveAlbum = useCallback(
    (album: AlbumSummary) => {
      const exists = library.saved_albums.some((a) => a.id === album.id);
      const next = exists
        ? library.saved_albums.filter((a) => a.id !== album.id)
        : [album, ...library.saved_albums];
      persistLibrary({ ...library, saved_albums: next });
      if (accountSession) {
        if (exists) {
          invoke("account_remove_album", { albumId: album.id }).catch(() => {});
        } else {
          invoke("account_save_album", { album }).catch(() => {});
        }
      }
      showToast(exists ? "Album dihapus dari Library" : "Album disimpan ke Library");
    },
    [accountSession, library, persistLibrary, showToast]
  );

  const handleUpdatePlaylist = useCallback(
    async (
      playlistId: string,
      patch: { name?: string; description?: string; image?: string | null }
    ) => {
      const currentPl = libraryRef.current.playlists.find((p) => p.id === playlistId);
      if (!currentPl) return;
      if (accountSession && isCloudPlaylistId(playlistId)) {
        try {
          await invoke("account_update_playlist", {
            playlistId,
            name: patch.name ?? null,
            description: patch.description ?? null,
            image: patch.image ?? null,
            clearImage: patch.image === null,
          });
        } catch (err) {
          showToast(String(err));
          return;
        }
      }
      const updatedPl: Playlist = {
        ...currentPl,
        name: patch.name ?? currentPl.name,
        description: patch.description !== undefined ? patch.description || null : currentPl.description,
        coverImage: patch.image !== undefined ? patch.image : currentPl.coverImage,
      };
      persistLibrary({
        ...libraryRef.current,
        playlists: libraryRef.current.playlists.map((p) => (p.id === playlistId ? updatedPl : p)),
      });
      setRouteStack((prev) =>
        prev.map((r) =>
          r.kind === "playlist" && r.isLocal && r.playlist.id === playlistId
            ? { ...r, playlist: updatedPl }
            : r
        )
      );
      showToast("Metadata playlist diperbarui");
    },
    [accountSession, persistLibrary, showToast]
  );

  const handleReorderPlaylistTracks = useCallback(
    async (playlistId: string, fromIndex: number, toIndex: number) => {
      const currentPl = libraryRef.current.playlists.find((p) => p.id === playlistId);
      if (!currentPl) return;
      if (
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= currentPl.tracks.length ||
        toIndex >= currentPl.tracks.length ||
        fromIndex === toIndex
      ) {
        return;
      }
      const nextTracks = [...currentPl.tracks];
      const [moved] = nextTracks.splice(fromIndex, 1);
      nextTracks.splice(toIndex, 0, moved);
      const updatedPl: Playlist = { ...currentPl, tracks: nextTracks };
      persistLibrary({
        ...libraryRef.current,
        playlists: libraryRef.current.playlists.map((p) => (p.id === playlistId ? updatedPl : p)),
      });
      setRouteStack((prev) =>
        prev.map((r) =>
          r.kind === "playlist" && r.isLocal && r.playlist.id === playlistId
            ? { ...r, playlist: updatedPl }
            : r
        )
      );
      if (accountSession && isCloudPlaylistId(playlistId)) {
        const insertBefore = toIndex > fromIndex ? toIndex + 1 : toIndex;
        invoke("account_reorder_playlist_tracks", {
          playlistId,
          rangeStart: fromIndex,
          rangeLength: 1,
          insertBefore,
        }).catch((err) => showToast(String(err)));
      }
    },
    [accountSession, persistLibrary, showToast]
  );

  useEffect(
    () => () => {
      audioFadeRef.current.cancel();
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    },
    []
  );

  useEffect(() => {
    setScrubMs(null);
    lastPrefetchedTrackIdRef.current = null;
  }, [currentTrack?.id]);

  const displayPositionMs = scrubMs ?? positionMs;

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
          // Preload next track stream URL ~15s before current track ends for instant transitions
          if (dur > 20000 && dur - curMs <= 15000) {
            const nextTrack =
              queueRef.current[queueIndexRef.current + 1] ??
              (repeatMode === "ALL" ? queueRef.current[0] : null);
            if (nextTrack && nextTrack.id !== lastPrefetchedTrackIdRef.current) {
              lastPrefetchedTrackIdRef.current = nextTrack.id;
              prefetchTrackStream(nextTrack);
            }
          }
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
          if (accountSession) {
            const playedAt = Math.floor(Date.now() / 1000);
            invoke("account_record_history", {
              eventId: `${currentTrack.id}-${playedAt}`,
              track: currentTrack,
              playedAt,
            }).catch(() => {});
          }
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
        if (repeatMode === "ONE") {
          loadAndPlayQueueIndex(queue, queueIndex, 0, true);
        } else {
          playNext();
        }
      }}
      onPlay={() => setIsPlaying(true)}
      onPause={() => { waitingForRadioRef.current = false; setIsPlaying(false); }}
      onError={(e) => {
        if (!e.currentTarget.src || !currentTrack) return;
        const retryState = playbackRetryRef.current;
        if (!retryState || retryState.trackId !== currentTrack.id || retryState.count < 1) {
          playbackRetryRef.current = { trackId: currentTrack.id, count: 1 };
          invalidatePrefetchCache(currentTrack.id);
          const resumeMs = Number.isFinite(e.currentTarget.currentTime)
            ? e.currentTarget.currentTime * 1000
            : 0;
          loadAndPlayQueueIndexRef.current(
            queueRef.current,
            queueIndexRef.current,
            resumeMs,
            true,
            true
          );
          return;
        }
        setIsPlaying(false);
        showToast(`Gagal memutar: ${currentTrack.title}`);
      }}
    />
  );

  const isRemoteDeviceActive = Boolean(
    accountSession &&
      accountPlayer?.state &&
      accountPlayer.deviceId &&
      accountPlayer.deviceId !== accountSession.deviceId
  );

  // Mirror the account snapshot in the bar without changing the local queue or audio.
  const barPlaying = isRemoteDeviceActive ? !!accountPlayer?.state?.playing : isPlaying;
  const toggleBarPlaying = () => {
    if (!isRemoteDeviceActive || !accountPlayer) return togglePlayPause();
    void invoke<AccountPlayerSnapshot>("account_set_playing", { revision: accountPlayer.revision, deviceId: accountPlayer.deviceId, playing: !barPlaying })
      .then(snap => applyRemotePlayerSnapshot(snap))
      .catch(async (err) => {
        // Owner may have gone offline; refresh so the bar leaves remote mode.
        const fresh = await invoke<AccountPlayerSnapshot>("account_get_player").catch(() => null);
        if (fresh) applyRemotePlayerSnapshot(fresh);
        showToast(String(err));
      });
  };
  const barTrack = isRemoteDeviceActive ? accountPlayer?.state?.track : currentTrack;

  // Prewarm the mirrored remote track's stream URL so handing playback back to this desktop
  // only has to buffer, not resolve. Metadata only; no audio is fetched.
  const mirroredYoutubeId = isRemoteDeviceActive ? accountPlayer?.state?.youtubeId : null;
  useEffect(() => {
    if (!isRemoteDeviceActive || !barTrack) return;
    prefetchTrackStream({ ...barTrack, youtubeId: mirroredYoutubeId || barTrack.youtubeId });
  }, [isRemoteDeviceActive, barTrack?.id, mirroredYoutubeId, prefetchTrackStream]);
  const [remoteElapsed, setRemoteElapsed] = useState(0);
  useEffect(() => {
    setRemoteElapsed(0);
    if (!isRemoteDeviceActive || !barPlaying) return;
    const start = performance.now();
    const timer = window.setInterval(() => setRemoteElapsed(performance.now() - start), 500);
    return () => clearInterval(timer);
  }, [isRemoteDeviceActive, barPlaying, accountPlayer]);
  const barPositionMs = isRemoteDeviceActive ? Math.min(barTrack?.durationMs || Infinity, computeSyncedPositionMs(accountPlayer) + (barPlaying ? remoteElapsed : 0)) : displayPositionMs;
  const barDurationMs = isRemoteDeviceActive ? (barTrack?.durationMs ?? 0) : durationMs;
  const maxSeekMs = Math.max(1000, Math.round(barDurationMs));

  const toggleDevicePopover = useCallback(
    (anchor: "top" | "bottom", e: React.MouseEvent) => {
      e.stopPropagation();
      const willOpen = devicePopoverAnchor !== anchor;
      setDevicePopoverAnchor(willOpen ? anchor : null);
      if (willOpen && accountSession) {
        refreshAccountDevicesAndPlayer();
      }
    },
    [accountSession, devicePopoverAnchor, refreshAccountDevicesAndPlayer]
  );

  const openBarDetails = (e: React.MouseEvent) => {
    if (isRemoteDeviceActive) return toggleDevicePopover("bottom", e);
    setRightDockMode("NOW_PLAYING");
    setShowRightDock(!(showRightDock && rightDockMode === "NOW_PLAYING"));
  };

  return (
    <div
      className="app-shell"
      onClick={() => {
        if (contextMenu) setContextMenu(null);
        if (devicePopoverAnchor) setDevicePopoverAnchor(null);
      }}
    >
      {audioElement}

      {isMiniPlayer ? (
        <MiniPlayer
          currentTrack={currentTrack}
          isPlaying={isPlaying}
          positionMs={displayPositionMs}
          durationMs={durationMs}
          isMuted={isMuted}
          volume={volume}
          lyricsData={lyricsData}
          onTogglePlayPause={togglePlayPause}
          onPrevious={playPrevious}
          onNext={playNext}
          onSeek={seekToMs}
          onToggleMute={toggleMute}
          onExitMiniPlayer={toggleMiniPlayer}
        />
      ) : (
        <>
      {/* Global Top Bar */}
      <header className="desktop-topbar">
        <div className="topbar-left">
          <button
            className="topbar-brand-btn"
            onClick={() => selectTab("home")}
            title="Blexsy Beranda"
          >
            <img
              src="/desktop-icon.png"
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
          <div className="device-connect-wrap">
            <button
              className={`topbar-circle-btn ${
                devicePopoverAnchor === "top" || isRemoteDeviceActive ? "active" : ""
              }`}
              onClick={(e) => toggleDevicePopover("top", e)}
              title="Hubungkan ke perangkat"
              aria-label="Hubungkan ke perangkat"
            >
              <MonitorSpeaker size={17} />
              {isRemoteDeviceActive && <span className="device-connect-live-dot" />}
            </button>
            {devicePopoverAnchor === "top" && (
              <DeviceConnectPopover
                anchor="top"
                session={accountSession}
                devices={accountDevices}
                player={accountPlayer}
                isLocallyPlaying={isPlaying}
                onRefresh={() => refreshAccountDevicesAndPlayer()}
                onTransfer={handleAccountTransferDevice}
                onResumeHere={handleAccountResumeHere}
                onOpenAccount={() => selectTab("profile")}
                onClose={() => setDevicePopoverAnchor(null)}
              />
            )}
          </div>
          <button
            className="topbar-circle-btn"
            style={{ position: "relative" }}
            onClick={() => setShowSettingsModal(true)}
            title={
              updateInfo?.hasUpdate
                ? `Pengaturan Desktop • Update v${updateInfo.latestVersion} tersedia`
                : "Pengaturan Desktop"
            }
            aria-label="Pengaturan Desktop"
          >
            <Settings size={17} />
            {updateInfo?.hasUpdate && <span className="device-connect-live-dot" />}
          </button>
          <button
            className={`topbar-avatar-btn ${activeTab === "profile" && currentRoute.kind === "tab" ? "active" : ""}`}
            onClick={() => selectTab("profile")}
            title={`${profileName} • Ultra Pro Max`}
            aria-label={`Profil ${profileName}`}
          >
            <img
              src={resolveAccountAvatarUrl(accountSession, profileName)}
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
              onUpdatePlaylist={handleUpdatePlaylist}
              onReorderPlaylistTracks={handleReorderPlaylistTracks}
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
              startSongRadio={startSongRadio}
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
              onUpdateProfileName={handleUpdateProfileName}
              onUpdateProfileAvatarSeed={handleUpdateProfileAvatarSeed}
              onUploadProfileAvatar={handleUploadProfileAvatar}
              onDeleteProfileAvatar={handleDeleteProfileAvatar}
              onOpenLibrary={() => selectTab("library")}
              accountSession={accountSession}
              accountStats={accountStats}
              defaultDeviceName={defaultDeviceName}
              accountDevices={accountDevices}
              accountPlayer={accountPlayer}
              isAccountSyncing={isAccountSyncing}
              onAccountLogin={handleAccountLogin}
              onAccountRegister={handleAccountRegister}
              onAccountLogout={handleAccountLogout}
              onAccountSync={() => syncAccountLibrary(false)}
              onAccountRefreshDevices={refreshAccountDevicesAndPlayer}
              onAccountResumeHere={handleAccountResumeHere}
              onAccountTransferDevice={handleAccountTransferDevice}
              onAccountRenameDevice={handleAccountRenameDevice}
              onAccountRevokeDevice={handleAccountRevokeDevice}
              onAccountChangePassword={handleAccountChangePassword}
              onAccountDeleteAccount={handleAccountDeleteAccount}
              onPlayTrack={playTrack}
            />
          )}
            </>
          )}
        </main>

        {/* Right Now Playing / Queue Dock */}
        {showRightDock && barTrack && (
          <RightDock
            currentTrack={barTrack}
            queueSource={isRemoteDeviceActive ? (accountPlayer?.state?.radio_enabled ? "RADIO" : "CONTEXT") : queueSource}
            radioSeed={isRemoteDeviceActive ? (accountPlayer?.state?.radio_seed ?? null) : radioSeed}
            contextTitle={isRemoteDeviceActive ? (accountPlayer?.state?.radio_enabled ? null : "Perangkat Aktif") : contextTitle}
            mode={rightDockMode}
            isFullLyrics={showFullLyrics}
            onToggleFullLyrics={() => setShowFullLyrics((v) => !v)}
            onClose={() => setShowRightDock(false)}
            isLiked={isTrackLiked(barTrack.id)}
            onToggleFavorite={() => toggleFavoriteTrack(barTrack)}
            isDownloaded={!!findDownloadedTrack(barTrack.id)}
            isDownloading={downloadingIds.includes(barTrack.id)}
            onDownload={() => downloadTrack(barTrack)}
            onArtist={(id) => pushRoute({ kind: "artist", id })}
            onAlbum={(id) => pushRoute({ kind: "album", id })}
            onTrackArtist={() => openTrackArtist(barTrack)}
            lyricsData={isRemoteDeviceActive ? null : lyricsData}
            isLoadingLyrics={isRemoteDeviceActive ? false : isLoadingLyrics}
            positionMs={barPositionMs}
            onSeek={seekToMs}
            artistProfile={isRemoteDeviceActive ? null : dockArtist}
            isLoadingArtist={isRemoteDeviceActive ? false : isLoadingDockArtist}
            isArtistFollowed={library.followed_artists.some(
              (a) => a.id === ((!isRemoteDeviceActive && dockArtist?.id) || barTrack.artistIds?.[0])
            )}
            onToggleFollowArtist={toggleFollowArtist}
            trackCredits={isRemoteDeviceActive ? null : dockCredits}
            isLoadingCredits={isRemoteDeviceActive ? false : isLoadingDockCredits}
            onOpenCredits={() => {
              setCreditsModalTrack(barTrack);
              setCreditsData(isRemoteDeviceActive ? null : dockCredits);
              if (isRemoteDeviceActive || !dockCredits) {
                invoke<TrackCredits>("get_track_credits", { track: barTrack })
                  .then((res) => {
                    dockCreditsCacheRef.current[barTrack.id] = res;
                    if (!isRemoteDeviceActive) setDockCredits(res);
                    setCreditsData(res);
                  })
                  .catch(() => {});
              }
            }}
            queue={isRemoteDeviceActive && accountPlayer?.state ? [accountPlayer.state.track, ...accountPlayer.state.queue] : queue}
            queueIndex={isRemoteDeviceActive && accountPlayer?.state ? 0 : queueIndex}
            isRadioLoading={isRadioLoading}
            radioError={radioError}
            onRefreshRadio={() => {
              if (isRemoteDeviceActive) remoteEditRef.current({ radioSeed: barTrack }).catch((err) => showToast(String(err)));
              else startSongRadio(barTrack);
            }}
            onPlayQueueIndex={(index) => {
              if (isRemoteDeviceActive && accountPlayer?.state) {
                const full = [accountPlayer.state.track, ...accountPlayer.state.queue];
                const picked = full[index];
                if (picked) {
                  void selectRemoteTrack(picked, full.slice(index + 1), accountPlayer)
                    .then((handled) => {
                      // Owner vanished: play the picked track locally instead of doing nothing.
                      if (!handled) loadAndPlayQueueIndex(full, index, 0, true);
                    })
                    .catch((err) => showToast(String(err)));
                }
                return;
              }
              loadAndPlayQueueIndex(queue, index, 0, true);
            }}
            onRemoveQueueIndex={removeFromQueue}
            onReorderQueue={reorderQueue}
          />
        )}
      </div>

      {/* DOCKED BOTTOM PLAYER BAR */}
      {barTrack && (
        <footer className="bottom-player-bar" aria-label="Kontrol Pemutar">
          {/* Left: Cover + Title + Artist + Like */}
          <div className="bottom-player-left">
            <div
              className="bottom-player-cover"
              onClick={openBarDetails}
              title={isRemoteDeviceActive ? "Hubungkan ke perangkat" : showRightDock && rightDockMode === "NOW_PLAYING" ? "Tutup panel Sedang Diputar" : "Buka panel Sedang Diputar"}
            >
              {barTrack.image ? (
                <img src={barTrack.image} alt={barTrack.title} />
              ) : (
                <Music2 size={20} color="var(--text-tertiary)" />
              )}
            </div>
            <div className="bottom-player-meta">
              <div
                className="bottom-player-title"
                onClick={openBarDetails}
                title={isRemoteDeviceActive ? "Hubungkan ke perangkat" : "Tampilkan panel Sedang Diputar"}
              >
                {barTrack.title}
              </div>
              <div
                className="bottom-player-artist"
                onClick={(e) => isRemoteDeviceActive ? toggleDevicePopover("bottom", e) : openTrackArtist(barTrack)}
              >
                {isRemoteDeviceActive
                  ? `Diputar di ${accountDevices.find((d) => d.id === accountPlayer?.deviceId)?.name || "perangkat lain"}`
                  : barTrack.artist}
              </div>
            </div>
            <button
              className="icon-btn bottom-bar-icon-btn"
              onClick={() => toggleFavoriteTrack(barTrack)}
              title={isTrackLiked(barTrack.id) ? "Hapus dari Liked Bangers" : "Simpan ke Liked Bangers"}
              aria-label="Sukai lagu"
            >
              <Heart
                size={16}
                color={isTrackLiked(barTrack.id) ? "var(--danger)" : "rgba(255,255,255,0.75)"}
                fill={isTrackLiked(barTrack.id) ? "var(--danger)" : "none"}
              />
            </button>
          </div>

          {/* Center: Transport + Progress Bar */}
          <div className="bottom-player-center">
            <div className="bottom-player-controls">
              <button className="icon-btn bottom-bar-icon-btn" disabled={isRemoteDeviceActive} onClick={playPrevious} title="Sebelumnya" aria-label="Sebelumnya">
                <SkipBack size={17} />
              </button>
              <button
                className="bottom-play-btn"
                onClick={toggleBarPlaying}
                title={barPlaying ? "Jeda" : "Putar"}
                aria-label={barPlaying ? "Jeda" : "Putar"}
              >
                {barPlaying ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" style={{ marginLeft: 2 }} />}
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
              <span className="mono bottom-time">{formatTime(barPositionMs)}</span>
              <Slider
                className="bottom-bar-slider bottom-progress-slider"
                aria-label="Posisi pemutaran"
                min={0}
                max={maxSeekMs}
                step={500}
                disabled={barDurationMs <= 0 || isRemoteDeviceActive}
                value={[Math.min(maxSeekMs, Math.max(0, Math.round(barPositionMs)))]}
                onValueChange={([v]) => setScrubMs(v)}
                onValueCommit={([v]) => {
                  setScrubMs(null);
                  seekToMs(v);
                }}
              />
              <span className="mono bottom-time">{formatTime(barDurationMs)}</span>
            </div>
          </div>

          {/* Right: Download, Lyrics Dock, Queue Dock, Sleep Timer, Volume Slider, Fullscreen */}
          <div className="bottom-player-right">
            <button
              className={`icon-btn bottom-bar-icon-btn ${findDownloadedTrack(barTrack.id) ? "active" : ""}`}
              onClick={() => downloadTrack(barTrack)}
              disabled={downloadingIds.includes(barTrack.id)}
              title={
                downloadingIds.includes(barTrack.id)
                  ? "Mengunduh..."
                  : findDownloadedTrack(barTrack.id)
                  ? "Sudah diunduh (klik untuk buka)"
                  : "Unduh lagu"
              }
              aria-label="Unduh lagu"
            >
              {downloadingIds.includes(barTrack.id) ? (
                <Loader2 size={15} className="spin-icon" />
              ) : findDownloadedTrack(barTrack.id) ? (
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

            <div className="device-connect-wrap">
              <button
                className={`icon-btn bottom-bar-icon-btn ${
                  devicePopoverAnchor === "bottom" || isRemoteDeviceActive ? "active" : ""
                }`}
                onClick={(e) => toggleDevicePopover("bottom", e)}
                title="Hubungkan ke perangkat"
                aria-label="Hubungkan ke perangkat"
              >
                <MonitorSpeaker size={15} />
                {isRemoteDeviceActive && <span className="device-connect-live-dot" />}
              </button>
              {devicePopoverAnchor === "bottom" && (
                <DeviceConnectPopover
                  anchor="bottom"
                  session={accountSession}
                  devices={accountDevices}
                  player={accountPlayer}
                  isLocallyPlaying={isPlaying}
                  onRefresh={() => refreshAccountDevicesAndPlayer()}
                  onTransfer={handleAccountTransferDevice}
                  onResumeHere={handleAccountResumeHere}
                  onOpenAccount={() => selectTab("profile")}
                  onClose={() => setDevicePopoverAnchor(null)}
                />
              )}
            </div>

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
                onClick={toggleMute}
                title={`Volume ${Math.round((isMuted ? 0 : volume) * 100)}% (M / Klik mute / Scroll)`}
                aria-label="Mute volume"
              >
                {isMuted || volume === 0 ? <VolumeX size={16} /> : <Volume2 size={16} />}
              </button>
            </div>

            <button
              className={`icon-btn bottom-bar-icon-btn ${isMiniPlayer ? "active" : ""}`}
              onClick={toggleMiniPlayer}
              title="Mini Player (Always on Top)"
              aria-label="Mini Player"
            >
              <PictureInPicture2 size={15} />
            </button>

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
              if (contextMenu.playAsRadio) startSongRadio(contextMenu.track);
              else playTrack(contextMenu.track, contextMenu.queueContext);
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
          updateInfo={updateInfo}
          isCheckingUpdate={isCheckingUpdate}
          updateError={updateError}
          onClose={() => setShowSettingsModal(false)}
          onSettingsChange={(next) => {
            persistSettings(next);
            if (next.eqEnabled) {
              ensureWebAudioChain(next.audioNormalization, true, next.eqBands);
            }
          }}
          onNormalization={(enabled) => {
            persistSettings({ ...settings, audioNormalization: enabled });
            ensureWebAudioChain(enabled, Boolean(settings.eqEnabled), settings.eqBands);
          }}
          onClearCache={async () => {
            try {
              await invoke("clear_app_cache");
              showToast("Cache stream berhasil dibersihkan");
            } catch {
              showToast("Gagal membersihkan cache. Coba lagi.");
            }
          }}
          onCheckUpdate={() => handleCheckUpdate(false)}
          onOpenExternalUrl={(url) => {
            invoke("open_external_url", { url }).catch((err) => showToast(String(err)));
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
                  onClick={async () => {
                    const name = newPlaylistName.trim();
                    if (!name) return;
                    let newPl: Playlist = {
                      id: `pl-${Date.now()}`,
                      name,
                      tracks: [],
                    };
                    if (accountSession) {
                      try {
                        newPl = await invoke<Playlist>("account_create_playlist", { name });
                      } catch (err) {
                        showToast(`Playlist lokal dibuat (cloud gagal: ${String(err)})`);
                      }
                    }
                    persistLibrary({
                      ...libraryRef.current,
                      playlists: [newPl, ...libraryRef.current.playlists],
                    });
                    setNewPlaylistName("");
                    setShowCreatePlaylistModal(false);
                    showToast(`Playlist "${newPl.name}" dibuat`);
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
                      if (accountSession && isCloudPlaylistId(pl.id)) {
                        if (exists) {
                          invoke("account_remove_playlist_track", {
                            playlistId: pl.id,
                            trackId: addToPlaylistTrack.id,
                          }).catch(() => {});
                        } else {
                          invoke("account_add_playlist_track", {
                            playlistId: pl.id,
                            track: addToPlaylistTrack,
                          }).catch(() => {});
                        }
                      }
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
                    toggleMiniPlayer();
                  }}
                >
                  <PictureInPicture2 size={15} />
                  <span style={{ flex: 1 }}>Mode Mini Player (Always on Top)</span>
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
        </>
      )}

      {/* TOAST NOTIFICATION */}
      {toastState && (
        <div className="toast-container">
          <div className="toast-pill">
            <CheckCircle2 size={15} color="var(--primary)" />
            <span>{toastState.message}</span>
            {toastState.actionLabel && toastState.onAction && (
              <button
                type="button"
                className="toast-action-btn"
                onClick={() => {
                  const fn = toastState.onAction;
                  setToastState(null);
                  fn?.();
                }}
              >
                {toastState.actionLabel}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
