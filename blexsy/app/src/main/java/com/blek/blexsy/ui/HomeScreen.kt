package com.blek.blexsy.ui

import android.widget.Toast
import androidx.compose.ui.platform.LocalContext
import com.blek.blexsy.BuildConfig
import com.blek.blexsy.R
import com.blek.blexsy.data.AppUpdateChecker
import com.blek.blexsy.data.AppUpdateInfo
import androidx.compose.ui.res.stringResource
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.blek.blexsy.data.BlexsyAccountManager
import com.blek.blexsy.data.BlexsyAccountPlayerSnapshot
import com.blek.blexsy.data.BlexsyAccountRules
import com.blek.blexsy.data.BlexsyApiClient
import com.blek.blexsy.data.InnerTubeService
import com.blek.blexsy.data.LibraryRepository
import com.blek.blexsy.data.RemotePlaybackAction
import com.blek.blexsy.data.SpotifyBrowseCategory
import com.blek.blexsy.data.SpotifyMetadata
import com.blek.blexsy.model.ArtistSummary
import com.blek.blexsy.model.ChartFeed
import com.blek.blexsy.model.HomeSection
import com.blek.blexsy.model.HomeSectionItem
import com.blek.blexsy.player.RemoteAwareBlexsyAudioPlayer
import com.blek.blexsy.model.Playlist
import com.blek.blexsy.model.Track
import com.blek.blexsy.model.TrackCredits
import com.blek.blexsy.model.isCatalogArtistId
import com.blek.blexsy.player.BlexsyAudioPlayer
import com.blek.blexsy.player.PlaybackRepeatMode
import kotlinx.coroutines.delay
import kotlinx.coroutines.joinAll
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

@OptIn(ExperimentalMaterial3Api::class, ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun HomeScreen(
    api: BlexsyApiClient,
    player: BlexsyAudioPlayer,
    library: LibraryRepository,
    initialUserName: String = "User Blexsy"
) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val localPlayer = (player as? RemoteAwareBlexsyAudioPlayer)?.localPlayer() ?: player

    var screenStack by remember { mutableStateOf<List<BlexsyScreen>>(listOf(BlexsyScreen.Main)) }
    var selectedTab by remember { mutableStateOf(0) } // 0: Home, 1: Search, 2: Library, 3: Profile

    val homeListState = rememberLazyListState()
    val homeHeaderAlpha by remember {
        derivedStateOf {
            if (homeListState.firstVisibleItemIndex > 0) 1f
            else ((homeListState.firstVisibleItemScrollOffset - 80f) / 160f).coerceIn(0f, 1f)
        }
    }

    var tracks by remember { mutableStateOf<List<Track>>(emptyList()) }
    var chartTitle by remember { mutableStateOf<String?>(null) }
    // Spotify's ranked chart, when one loaded: its tracks already carry rank position and
    // movement, so the shelves only need the feed to decorate their headers.
    var chartFeed by remember { mutableStateOf<ChartFeed?>(null) }
    var dynamicSections by remember { mutableStateOf<List<HomeSectionItem>>(emptyList()) }

    // Song shelves only: album/artist/playlist cards would need a YouTube detail page, and this
    // app reads metadata from Spotify, so those cards are dropped instead of half-working.
    fun applyHomeSections(sections: List<HomeSection>) {
        val parsedList = sections.mapNotNull { sec ->
            // Skip trending / charts from YouTube home since Spotify supplies canonical charts & trending
            val titleLower = sec.title.lowercase()
            if (titleLower.contains("trending") || titleLower.contains("tangga") || titleLower.contains("chart")) {
                return@mapNotNull null
            }
            val songs = sec.items.mapNotNull { it.track }
            if (songs.isEmpty()) {
                null
            } else {
                HomeSectionItem(id = sec.id, title = sec.title, variant = "song", tracks = songs)
            }
        }
        dynamicSections = parsedList
    }

    // Likes, playlists, and recent spins come from the local-first repository: changes show up instantly
    // and are synced to the server in the background.
    val favorites by library.favorites.collectAsState()
    val playlists by library.playlists.collectAsState()
    val recentSpins by library.recentTracks.collectAsState()
    val playCounts by library.playCounts.collectAsState()
    val recentTracks = remember(recentSpins) { recentSpins.take(10) }

    // Any track in Liked Songs OR in any user playlist shows the green Spotify checkmark (`✓`).
    val savedTracks = remember(favorites, playlists) {
        (favorites + playlists.flatMap { it.tracks }).distinctBy { it.id }
    }

    val followedArtists by library.followedArtists.collectAsState()
    val savedAlbums by library.savedAlbums.collectAsState()

    val localAccountLabel = stringResource(R.string.profile_local_account)
    val likedBangersTitle = stringResource(R.string.library_liked_bangers)

    // Favorite artists on Home strictly shows artists the user followed.
    val favoriteArtistList = remember(followedArtists) {
        followedArtists.distinctBy { it.id }
    }
    val collectionPlaylists = remember(playlists, favorites, likedBangersTitle) {
        buildList {
            if (favorites.isNotEmpty()) {
                add(Playlist(id = "liked-songs", name = likedBangersTitle, tracks = favorites))
            }
            addAll(playlists)
        }
    }

    // Search lives outside this shell: the tab is display-only and the actual typing
    // happens on a full-screen page layered on top of it.
    val searchState = rememberBlexsySearchState(api)
    var showSearchPage by remember { mutableStateOf(false) }

    var isLoadingHome by remember { mutableStateOf(true) }
    var browseCategories by remember { mutableStateOf<List<SpotifyBrowseCategory>>(emptyList()) }
    var isLoadingCategories by remember { mutableStateOf(false) }
    var showFullPlayer by remember { mutableStateOf(false) }

    // One three-dot context sheet shared by every track list (tabs and detail screens).
    var optionsTrack by remember { mutableStateOf<Track?>(null) }
    var optionsQueue by remember { mutableStateOf<List<Track>>(emptyList()) }
    var addToPlaylistTrack by remember { mutableStateOf<Track?>(null) }
    var trackForNewPlaylist by remember { mutableStateOf<Track?>(null) }
    var creditsTrack by remember { mutableStateOf<Track?>(null) }
    var creditsData by remember { mutableStateOf<TrackCredits?>(null) }
    var isLoadingCredits by remember { mutableStateOf(false) }

    // User profile state & linked Blexsy Cloud Account session
    LaunchedEffect(context) {
        BlexsyAccountManager.init(context)
    }
    val blexsyAccountSession by BlexsyAccountManager.session.collectAsState()
    var userName by remember { mutableStateOf(initialUserName) }
    var userEmail by remember { mutableStateOf(localAccountLabel) }
    var userTotalSpins by remember { mutableIntStateOf(0) }

    var restoredAccount by remember(player) { mutableStateOf<String?>(null) }
    LaunchedEffect(
        blexsyAccountSession?.token,
        blexsyAccountSession?.userId,
        blexsyAccountSession?.username,
        blexsyAccountSession?.name
    ) {
        val cloud = blexsyAccountSession
        if (cloud != null) {
            userName = cloud.displayName
            userEmail = "@${cloud.username} • ${cloud.deviceName}"
            val summary = BlexsyAccountManager.syncLibrary(library).getOrNull()
            val snap = BlexsyAccountManager.remotePlayer.value
            if (restoredAccount != cloud.token && snap != null && BlexsyAccountManager.session.value?.token == cloud.token) {
                restoredAccount = cloud.token
                val state = snap.state
                if (state == null) {
                    summary?.latestHistoryTrack?.let { player.restorePaused(it, listOf(it), 0L) }
                } else if (snap.deviceId == null || snap.deviceId == cloud.deviceId) {
                    val track = state.track.copy(youtubeId = state.youtubeId.ifBlank { state.track.youtubeId })
                    player.restorePaused(track, listOf(track) + state.queue.filterNot { it.id == track.id }, BlexsyAccountRules.computeSyncedPositionMs(snap))
                }
            }
        } else {
            restoredAccount = null
            userName = initialUserName
            userEmail = localAccountLabel
        }
    }

    // Dialogs
    var showCreatePlaylistDialog by remember { mutableStateOf(false) }
    var newPlaylistName by remember { mutableStateOf("") }
    var showImportSpotifyDialog by remember { mutableStateOf(false) }
    var spotifyPlaylistInput by remember { mutableStateOf("") }
    var importSpotifyError by remember { mutableStateOf<String?>(null) }
    var isImportingSpotify by remember { mutableStateOf(false) }
    var showPlaylistOptionsSheet by remember { mutableStateOf(false) }
    var showProfileOptionsSheet by remember { mutableStateOf(false) }
    var showAuthSheet by remember { mutableStateOf(false) }
    var showChangePasswordSheet by remember { mutableStateOf(false) }
    var showDeviceConnectSheet by remember { mutableStateOf(false) }
    var availableAppUpdate by remember { mutableStateOf<AppUpdateInfo?>(null) }
    var showLogoutConfirmDialog by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        AppUpdateChecker.checkLatestRelease(BuildConfig.VERSION_NAME)
            .onSuccess { info ->
                if (info.hasUpdate) {
                    availableAppUpdate = info
                }
            }
    }
    var isHomeRefreshing by remember { mutableStateOf(false) }

    fun refreshAllData(forceRefresh: Boolean = false) {
        // Library data is local-first, so it is shown immediately and synced in the
        // background; only the feed below keeps the loading skeleton.
        library.refresh()
        scope.launch {
            if (forceRefresh) {
                runCatching { api.clearHomeFeedCache() }
                if (BlexsyAccountManager.session.value != null) {
                    launch { BlexsyAccountManager.syncLibrary(library) }
                }
            }
            if (tracks.isEmpty()) isLoadingHome = true

            // Both feed calls are independent: run them together so the home screen waits for
            // the slowest one instead of their sum.
            val feed = listOf(
                launch {
                    val sectionsResult = runCatching { api.homeSections(refresh = forceRefresh) }
                    if (sectionsResult.isSuccess) {
                        applyHomeSections(sectionsResult.getOrNull().orEmpty())
                    }
                },
                launch {
                    // Always keep a chart around: it feeds the hero carousel and the chart shelf.
                    runCatching { api.chart(limit = 50, refresh = forceRefresh) }.onSuccess { feed ->
                        chartFeed = feed
                        if (feed.tracks.isNotEmpty()) {
                            tracks = feed.tracks
                            chartTitle = feed.title.ifBlank { null }
                        }
                    }
                },
                launch {
                    isLoadingCategories = true
                    runCatching { SpotifyMetadata.getBrowse() }.onSuccess { cats ->
                        if (cats.isNotEmpty()) browseCategories = cats
                    }
                    isLoadingCategories = false
                }
            )
            withTimeoutOrNull(8_000) { feed.joinAll() }
            isLoadingHome = false

            // Profile bits are local-only unless Blexsy cloud account is linked.
            userTotalSpins = playCounts.values.sum()
            val activeCloud = BlexsyAccountManager.session.value
            if (activeCloud != null) {
                userName = activeCloud.displayName
                userEmail = "@${activeCloud.username} • ${activeCloud.deviceName}"
            } else {
                userEmail = localAccountLabel
            }
            isHomeRefreshing = false
        }
    }

    LaunchedEffect(player) {
        player.onSpinRecorded = {
            userTotalSpins++
        }
    }

    LaunchedEffect(Unit) {
        // Paint immediately from the disk cache, then refresh from the network.
        // Cold start therefore shows the last known feed instead of a skeleton.
        val cachedSections = runCatching { api.homeSectionsSnapshot() }.getOrNull()
        if (!cachedSections.isNullOrEmpty()) {
            applyHomeSections(cachedSections)
        }
        runCatching { api.chartSnapshot() }.getOrNull()?.let { feed ->
            if (feed.tracks.isNotEmpty()) {
                chartFeed = feed
                tracks = feed.tracks
                chartTitle = feed.title
                isLoadingHome = false
            }
        }
        refreshAllData()
    }

    val activeTrack by player.currentTrack.collectAsState()
    val isPlaying by player.isPlaying.collectAsState()
    var yieldedToRemote by remember { mutableStateOf(false) }
    var prevRemotePlayer by remember { mutableStateOf<BlexsyAccountPlayerSnapshot?>(null) }

    val handleResumeRemotePlayback: (BlexsyAccountPlayerSnapshot) -> Unit = { snap ->
        val state = snap.state
        if (state != null) {
            yieldedToRemote = false
            prevRemotePlayer = snap
            val trackWithYt = if (state.youtubeId.isNotBlank() && state.track.youtubeId.isNullOrBlank()) {
                state.track.copy(youtubeId = state.youtubeId)
            } else {
                state.track
            }
            val handoffQueue = if (state.queue.isNotEmpty()) {
                listOf(trackWithYt) + state.queue.filterNot { it.id == trackWithYt.id }
            } else {
                listOf(trackWithYt)
            }
            val seekTargetMs = BlexsyAccountRules.computeSyncedPositionMs(snap)
            // Start at the synced position directly: no audible 0:00 jump, no delayed seek.
            localPlayer.play(trackWithYt, handoffQueue, null, seekTargetMs)
            if (state.radioEnabled && state.radioSeed != null) localPlayer.adoptRadio(state.radioSeed)
        }
    }

    fun applyRemotePlayerSnapshot(snap: BlexsyAccountPlayerSnapshot) {
        val prev = prevRemotePlayer
        if (prev != null && snap.revision < prev.revision) return
        prevRemotePlayer = snap
        val myDevId = BlexsyAccountManager.session.value?.deviceId ?: return

        if (snap.deviceId == myDevId && snap.state?.transport == true && prev?.revision != snap.revision) {
            if (!snap.state.playing) localPlayer.pause()
            else if (localPlayer.currentTrack.value?.id == snap.state.track.id) localPlayer.resume()
            else handleResumeRemotePlayback(snap)
            return
        }
        val action = if (snap.deviceId == myDevId && snap.state?.selection == true && prev?.revision != snap.revision) RemotePlaybackAction.TAKEOVER_PLAY else BlexsyAccountRules.decideRemotePlaybackAction(
            myDeviceId = myDevId,
            isLocallyPlaying = (player as? RemoteAwareBlexsyAudioPlayer)?.localIsPlaying() ?: player.isPlaying.value,
            prevSnapshot = prev,
            nextSnapshot = snap,
            lastPushedRevision = BlexsyAccountManager.lastPushedRevision
        )
        when (action) {
            RemotePlaybackAction.PAUSE_YIELD -> {
                yieldedToRemote = true
                localPlayer.pause()
                val devName = BlexsyAccountManager.devices.value
                    .firstOrNull { it.id == snap.deviceId }?.name ?: "perangkat lain"
                Toast.makeText(context, "Dijeda — sedang diputar di $devName", Toast.LENGTH_SHORT).show()
            }
            RemotePlaybackAction.TAKEOVER_PLAY -> {
                if (BlexsyAccountManager.isCheckingPlaybackOwnership) return
                handleResumeRemotePlayback(snap)
                val title = snap.state?.track?.displayTitle ?: "lagu"
                Toast.makeText(context, "Melanjutkan \"$title\" di perangkat ini", Toast.LENGTH_SHORT).show()
            }
            RemotePlaybackAction.NONE -> Unit
        }
    }

    // Live SSE event stream (/v1/me/events) for instant handoff and auto-pause
    LaunchedEffect(blexsyAccountSession?.token) {
        if (blexsyAccountSession == null) {
            prevRemotePlayer = null
            yieldedToRemote = false
            return@LaunchedEffect
        }
        launch {
            BlexsyAccountManager.sessionRevoked.collect {
                prevRemotePlayer = null
                yieldedToRemote = false
                Toast.makeText(context, "Sesi akun dicabut dari perangkat lain", Toast.LENGTH_SHORT).show()
            }
        }
        launch {
            var seenInitialSync = false
            var lastSyncAtMs = 0L
            var pendingSyncJob: kotlinx.coroutines.Job? = null
            fun scheduleLibrarySync() {
                pendingSyncJob?.cancel()
                pendingSyncJob = launch {
                    val waitMs = maxOf(350L, 2_000L - (System.currentTimeMillis() - lastSyncAtMs))
                    delay(waitMs)
                    lastSyncAtMs = System.currentTimeMillis()
                    BlexsyAccountManager.syncLibrary(library)
                }
            }
            BlexsyAccountManager.sseEvents.collect { ev ->
                ev.player?.let { applyRemotePlayerSnapshot(it) }
                if (ev.event == "sync") {
                    if (seenInitialSync) scheduleLibrarySync()
                    seenInitialSync = true
                } else if (ev.isAccountMutation) {
                    scheduleLibrarySync()
                }
            }
        }
        // Low-frequency fallback polling (primary real-time updates arrive via SSE above)
        while (true) {
            delay(20_000L)
            BlexsyAccountManager.refreshDevicesAndPlayer()
            BlexsyAccountManager.remotePlayer.value?.let { applyRemotePlayerSnapshot(it) }
        }
    }

    // Prewarm the stream URL of the mirrored remote track. URL resolution is the slow part of a
    // handoff, so doing it while this phone merely mirrors makes "Putar di sini" much faster.
    // Only metadata is resolved here; no audio bytes are fetched.
    val mirroredRemote by BlexsyAccountManager.remotePlayer.collectAsState()
    LaunchedEffect(mirroredRemote?.deviceId, mirroredRemote?.state?.track?.id) {
        val snap = mirroredRemote ?: return@LaunchedEffect
        val state = snap.state ?: return@LaunchedEffect
        val myDev = blexsyAccountSession?.deviceId ?: return@LaunchedEffect
        if (snap.deviceId == null || snap.deviceId == myDev) return@LaunchedEffect
        val track = state.track
        val withYt = if (state.youtubeId.isBlank()) track else track.copy(youtubeId = state.youtubeId)
        runCatching { InnerTubeService.resolveTrackStream(context.applicationContext, withYt) }
    }

    var hasPlayedLocally by remember(blexsyAccountSession?.token, player) { mutableStateOf(false) }
    // Push playback state only after actual playback, not while hydrating a paused session.
    LaunchedEffect(blexsyAccountSession?.token, activeTrack?.id, activeTrack?.youtubeId, isPlaying) {
        if (blexsyAccountSession == null) return@LaunchedEffect
        val track = activeTrack ?: return@LaunchedEffect
        // Push when this device owns playback, or when nobody owns it yet (the push claims it).
        // Mirroring another device is the only case that must never push.
        val owner = BlexsyAccountManager.remotePlayer.value?.deviceId
        if (owner != null && owner != blexsyAccountSession?.deviceId) return@LaunchedEffect
        if (isPlaying) {
            hasPlayedLocally = true
            yieldedToRemote = false
        }
        if (!hasPlayedLocally || (!isPlaying && yieldedToRemote)) return@LaunchedEffect
        val ytId = track.youtubeId?.takeIf { BlexsyAccountRules.isYoutubeVideoId(it) }
            ?: InnerTubeService.cachedVideoIdFor(track)?.takeIf { BlexsyAccountRules.isYoutubeVideoId(it) }
            ?: return@LaunchedEffect

        val repeatWire = when (player.repeatMode.value) {
            PlaybackRepeatMode.ONE -> "track"
            PlaybackRepeatMode.ALL -> "context"
            PlaybackRepeatMode.OFF -> "off"
        }
        val pushed = BlexsyAccountManager.pushPlayerState(
            track = track,
            youtubeId = ytId,
            positionMs = player.positionMs.value,
            playing = isPlaying,
            queue = player.queue.value,
            repeat = repeatWire,
            radioSeed = player.currentRadioSeed
        )
        if (pushed?.conflict == true) {
            applyRemotePlayerSnapshot(pushed)
        } else if (pushed != null) {
            prevRemotePlayer = pushed
        }
        if (isPlaying) {
            while (true) {
                delay(15_000L)
                val cur = player.currentTrack.value ?: break
                if (!player.isPlaying.value) break
                val curYt = cur.youtubeId?.takeIf { BlexsyAccountRules.isYoutubeVideoId(it) }
                    ?: InnerTubeService.cachedVideoIdFor(cur)?.takeIf { BlexsyAccountRules.isYoutubeVideoId(it) }
                    ?: continue
                val curRepeatWire = when (player.repeatMode.value) {
                    PlaybackRepeatMode.ONE -> "track"
                    PlaybackRepeatMode.ALL -> "context"
                    PlaybackRepeatMode.OFF -> "off"
                }
                val hb = BlexsyAccountManager.pushPlayerState(
                    track = cur,
                    youtubeId = curYt,
                    positionMs = player.positionMs.value,
                    playing = true,
                    queue = player.queue.value,
                    repeat = curRepeatWire,
                    radioSeed = player.currentRadioSeed
                )
                if (hb?.conflict == true) {
                    applyRemotePlayerSnapshot(hb)
                    break
                } else if (hb != null) {
                    prevRemotePlayer = hb
                }
            }
        }
    }

    fun navigateTo(screen: BlexsyScreen) {
        screenStack = screenStack + screen
    }

    fun popBack() {
        if (screenStack.size > 1) {
            screenStack = screenStack.dropLast(1)
        }
    }

    fun openArtistFor(rawArtistRefOrName: String) {
        val trimmed = rawArtistRefOrName.trim()
        if (trimmed.isBlank()) return
        // Open straight away: the artist page resolves a bare name itself while it loads,
        // so the tap never sits on the current screen waiting for a lookup.
        navigateTo(BlexsyScreen.Artist(trimmed))
    }

    fun openAlbumFor(track: Track) {
        val directAlbumId = track.albumId?.trim()?.takeIf { it.isNotBlank() }
        if (directAlbumId != null) {
            navigateTo(BlexsyScreen.Album(directAlbumId))
            return
        }
        scope.launch {
            val albumName = track.album.trim()
            val query = if (albumName.isNotBlank()) {
                "$albumName ${track.artist}"
            } else {
                val spTrack = runCatching { SpotifyMetadata.getTrack(track.id) }.getOrNull()
                val spAlbum = spTrack?.track?.album?.trim().orEmpty()
                if (spAlbum.isNotBlank()) "$spAlbum ${track.artist}" else "${track.title} ${track.artist}"
            }
            val searchRes = runCatching { SpotifyMetadata.search(query, limit = 3) }.getOrNull()
            val foundAlbumId = searchRes?.albums?.firstOrNull()?.id
            if (foundAlbumId != null) {
                navigateTo(BlexsyScreen.Album(foundAlbumId))
            }
        }
    }

    fun playTrack(track: Track, queue: List<Track>, contextTitle: String? = null) {
        player.play(track, queue, contextTitle)
    }

    fun showTrackOptions(track: Track, queue: List<Track>) {
        optionsQueue = queue
        optionsTrack = track
    }

    fun handlePlusOrCheckTrack(track: Track) {
        val isSaved = savedTracks.any { it.id == track.id }
        if (!isSaved) {
            // 1st tap on '+': immediately save to Liked Songs
            library.toggleFavorite(track)
        } else {
            // Tap on green '✓': open the Spotify-style "Save to" playlist & Liked Songs picker
            addToPlaylistTrack = track
        }
    }

    val currentScreen = screenStack.lastOrNull()
    val currentArtistId = (currentScreen as? BlexsyScreen.Artist)?.id
    val currentAlbumId = (currentScreen as? BlexsyScreen.Album)?.id

    // Placed before the screen switch on purpose: detail screens `return` early, and this
    // sheet has to be able to open on top of them too.
    optionsTrack?.let { track ->
        val artistRef = track.primaryArtistRef
            ?: track.artist.split(",", "&", "feat.", "ft.").firstOrNull()?.trim()?.takeIf { it.isNotBlank() }
            ?: track.artist.trim().takeIf { it.isNotBlank() }
        val canOpenArtist = currentScreen !is BlexsyScreen.Artist
        val openableArtistRef = artistRef.takeIf { canOpenArtist }

        val activeUserPlaylistId = (currentScreen as? BlexsyScreen.PlaylistDetail)
            ?.takeIf { it.isUserCreated && playlists.any { pl -> pl.id == it.playlist.id } }
            ?.playlist
            ?.id

        TrackOptionsSheet(
            track = track,
            isFavorite = savedTracks.any { it.id == track.id },
            onDismiss = { optionsTrack = null },
            onToggleFavorite = { handlePlusOrCheckTrack(track) },
            onAddToPlaylist = { addToPlaylistTrack = track },
            onRemoveFromPlaylist = activeUserPlaylistId?.let { plId ->
                { library.removeTrackFromPlaylist(plId, track.id) }
            },
            onAddToQueue = { player.addToQueue(track, isNext = false) },
            onOpenAlbum = { openAlbumFor(track) },
            onOpenArtist = openableArtistRef?.let { ref -> { openArtistFor(ref) } },
            onStartRadio = { player.startRadio(track) },
            onViewCredits = {
                val targetTrack = track
                creditsTrack = targetTrack
                creditsData = null
                isLoadingCredits = true
                scope.launch {
                    creditsData = runCatching { api.credits(targetTrack) }.getOrNull()
                    isLoadingCredits = false
                }
            }
        )
    }

    addToPlaylistTrack?.let { track ->
        AddToPlaylistSheet(
            track = track,
            playlists = playlists,
            isLiked = favorites.any { it.id == track.id },
            likedCount = favorites.size,
            onToggleLiked = { library.toggleFavorite(track) },
            onDismiss = { addToPlaylistTrack = null },
            onSelectPlaylist = { selectedPlaylist ->
                val alreadyIn = selectedPlaylist.tracks.any { it.id == track.id }
                if (alreadyIn) {
                    library.removeTrackFromPlaylist(selectedPlaylist.id, track.id)
                } else {
                    library.addTrackToPlaylist(selectedPlaylist, track)
                }
            },
            onCreatePlaylist = {
                trackForNewPlaylist = track
                newPlaylistName = ""
                showCreatePlaylistDialog = true
            }
        )
    }

    creditsTrack?.let { trk ->
        PlayerCreditsSheet(
            track = trk,
            credits = creditsData,
            isLoading = isLoadingCredits,
            onDismiss = {
                creditsTrack = null
                creditsData = null
                isLoadingCredits = false
            }
        )
    }

    if (showPlaylistOptionsSheet) {
        ActionSheet(
            title = stringResource(R.string.profile_stat_crates),
            onDismiss = { showPlaylistOptionsSheet = false },
            items = listOf(
                ActionSheetItem(
                    label = stringResource(R.string.action_cook_crate),
                    icon = IcPlus,
                    onClick = {
                        newPlaylistName = ""
                        showCreatePlaylistDialog = true
                    }
                )
            )
        )
    }

    val handleLogout: () -> Unit = {
        showProfileOptionsSheet = false
        BlexsyAccountManager.logout()
        library.signOut()
        userName = initialUserName
        userEmail = localAccountLabel
        userTotalSpins = 0
        screenStack = listOf(BlexsyScreen.Main)
    }

    if (showProfileOptionsSheet) {
        ActionSheet(
            title = stringResource(R.string.nav_profile),
            onDismiss = { showProfileOptionsSheet = false },
            items = listOfNotNull(
                ActionSheetItem(
                    label = "Riwayat Dengar",
                    icon = IcHistory,
                    onClick = {
                        showProfileOptionsSheet = false
                        navigateTo(BlexsyScreen.ListeningHistory)
                    }
                ),
                if (blexsyAccountSession == null) {
                    ActionSheetItem(
                        label = "Masuk / Daftar Akun Blexsy",
                        icon = IcSignIn,
                        onClick = {
                            showProfileOptionsSheet = false
                            showAuthSheet = true
                        }
                    )
                } else null,
                if (blexsyAccountSession != null) {
                    ActionSheetItem(
                        label = "Ganti Password",
                        icon = IcSealCheck,
                        onClick = {
                            showProfileOptionsSheet = false
                            showChangePasswordSheet = true
                        }
                    )
                } else null,
                ActionSheetItem(
                    label = stringResource(R.string.profile_more_settings),
                    icon = IcGearSix,
                    onClick = {
                        showProfileOptionsSheet = false
                        navigateTo(BlexsyScreen.Settings)
                    }
                ),
                ActionSheetItem(
                    label = stringResource(R.string.profile_more_logout),
                    icon = IcSignOut,
                    tint = BlexsyColors.Danger,
                    onClick = {
                        showProfileOptionsSheet = false
                        showLogoutConfirmDialog = true
                    }
                )
            )
        )
    }

    if (showChangePasswordSheet && blexsyAccountSession != null) {
        ChangePasswordBottomSheet(
            onDismiss = { showChangePasswordSheet = false }
        )
    }

    if (showLogoutConfirmDialog) {
        AlertDialog(
            onDismissRequest = { showLogoutConfirmDialog = false },
            containerColor = BlexsyColors.SurfaceContainerHigh,
            title = {
                Text(
                    text = stringResource(R.string.profile_logout_title),
                    style = BlexsyTypography.Title.copy(fontWeight = FontWeight.Bold),
                    color = BlexsyColors.TextPrimary
                )
            },
            text = {
                Text(
                    text = stringResource(R.string.profile_logout_desc),
                    style = BlexsyTypography.Body.copy(color = BlexsyColors.TextSecondary)
                )
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        showLogoutConfirmDialog = false
                        handleLogout()
                    }
                ) {
                    Text(
                        text = stringResource(R.string.profile_sign_out),
                        color = MaterialTheme.colorScheme.error,
                        fontWeight = FontWeight.Bold
                    )
                }
            },
            dismissButton = {
                TextButton(onClick = { showLogoutConfirmDialog = false }) {
                    Text(
                        text = stringResource(R.string.profile_cancel),
                        color = BlexsyColors.TextSecondary
                    )
                }
            }
        )
    }

    // System back / predictive back: pop the detail screen instead of exiting the app.
    BackHandler(enabled = screenStack.size > 1) { popBack() }

    val layout = rememberBlexsyLayoutSpec()
    val detailBottomNav: (@Composable () -> Unit)? = if (layout.useSideNav) null else {
        {
            BottomNav(
                selectedIndex = selectedTab,
                artworkUrl = activeTrack?.image,
                onSelect = { index ->
                    selectedTab = index
                    screenStack = listOf(BlexsyScreen.Main)
                }
            )
        }
    }

    CompositionLocalProvider(
        LocalOpenDeviceConnect provides { showDeviceConnectSheet = true }
    ) {
    Row(
        modifier = Modifier
            .fillMaxSize()
            .background(BlexsyColors.Background)
    ) {
        if (layout.useSideNav) {
            BlexsySideNav(
                selectedIndex = selectedTab,
                expanded = layout.sideNavExpanded,
                onSelect = { index ->
                    selectedTab = index
                    if (index != 1) {
                        showSearchPage = false
                        searchState.clearQuery()
                    }
                    if (screenStack.size > 1) {
                        screenStack = listOf(BlexsyScreen.Main)
                    }
                }
            )
        }

        Box(
            modifier = Modifier
                .weight(1f)
                .fillMaxHeight()
        ) {
            // Detail screens rendering
            if (screenStack.last() != BlexsyScreen.Main) {
                when (val current = screenStack.last()) {
                    is BlexsyScreen.Artist -> {
                        key(current.id) {
                            ArtistDetailScreen(
                                artistId = current.id,
                                api = api,
                                player = player,
                                onBack = ::popBack,
                                onOpenAlbum = { albumId -> navigateTo(BlexsyScreen.Album(albumId)) },
                                onOpenArtist = { artistId -> navigateTo(BlexsyScreen.Artist(artistId)) },
                                favorites = savedTracks,
                                onToggleFavorite = ::handlePlusOrCheckTrack,
                                followedArtists = followedArtists,
                                onToggleFollowArtist = library::toggleFollowArtist,
                                onTrackOptions = ::showTrackOptions,
                                onExpandPlayer = { showFullPlayer = true },
                                bottomNav = detailBottomNav
                            )
                        }
                    }
                    is BlexsyScreen.Album -> {
                        AlbumDetailScreen(
                            albumId = current.id,
                            api = api,
                            player = player,
                            onBack = ::popBack,
                            onOpenArtist = { artistId -> navigateTo(BlexsyScreen.Artist(artistId)) },
                            favorites = savedTracks,
                            onToggleFavorite = ::handlePlusOrCheckTrack,
                            savedAlbums = savedAlbums,
                            onToggleSaveAlbum = library::toggleSaveAlbum,
                            onTrackOptions = ::showTrackOptions,
                            onExpandPlayer = { showFullPlayer = true },
                            bottomNav = detailBottomNav
                        )
                    }
                    is BlexsyScreen.ListeningHistory -> {
                        ListeningHistoryScreen(
                            player = player,
                            library = library,
                            onBack = ::popBack,
                            onTrackOptions = ::showTrackOptions,
                            onOpenArtist = ::openArtistFor,
                            onExpandPlayer = { showFullPlayer = true },
                            bottomNav = detailBottomNav
                        )
                    }
                    is BlexsyScreen.Profile -> {
                        ProfileScreen(
                            userName = userName,
                            userEmail = userEmail,
                            totalSpins = userTotalSpins,
                            player = player,
                            library = library,
                            onBack = ::popBack,
                            onLogout = handleLogout,
                            onOpenHistory = { navigateTo(BlexsyScreen.ListeningHistory) },
                            onOpenAuth = { showAuthSheet = true },
                            onSessionChanged = { sess ->
                                if (sess != null) {
                                    userName = sess.displayName
                                    userEmail = "@${sess.username} • ${sess.deviceName}"
                                } else {
                                    userName = initialUserName
                                    userEmail = localAccountLabel
                                }
                            },
                            onOpenSettings = { navigateTo(BlexsyScreen.Settings) },
                            onOpenArtist = ::openArtistFor,
                            onExpandPlayer = { showFullPlayer = true },
                            bottomNav = detailBottomNav
                        )
                    }
                    is BlexsyScreen.Settings -> {
                        SettingsScreen(
                            player = player,
                            onBack = ::popBack,
                            onOpenEqualizer = { navigateTo(BlexsyScreen.Equalizer) },
                            onOpenPrivateVault = { navigateTo(BlexsyScreen.PrivateVault) }
                        )
                    }
                    is BlexsyScreen.Equalizer -> {
                        EqualizerScreen(onBack = ::popBack)
                    }
                    is BlexsyScreen.PrivateVault -> {
                        PrivateVaultScreen(onBack = ::popBack)
                    }
                    is BlexsyScreen.PlaylistDetail -> {
                        // Every playlist here is local now (liked songs, profile playlists, library rows):
                        // resolve the live playlist state so adding/removing tracks updates immediately.
                        val isLocalPlaylist = current.isUserCreated
                        val livePlaylist = when {
                            current.playlist.id == "liked-songs" -> current.playlist.copy(tracks = favorites)
                            else -> playlists.firstOrNull { it.id == current.playlist.id } ?: current.playlist
                        }
                        PlaylistDetailScreen(
                            title = livePlaylist.name,
                            imageUrl = livePlaylist.coverImage,
                            description = livePlaylist.description?.takeIf { it.isNotBlank() }
                                ?: "By ${if (isLocalPlaylist) userName else BlexsyThemeConfig.appName}",
                            tracks = livePlaylist.tracks,
                            isLoading = false,
                            player = player,
                            onBack = ::popBack,
                            onDeletePlaylist = if (isLocalPlaylist) {
                                {
                                    // Optimistic: the row disappears now, the server delete is queued.
                                    library.deletePlaylist(livePlaylist)
                                    popBack()
                                }
                            } else null,
                            onEditPlaylist = if (isLocalPlaylist && livePlaylist.id != "liked-songs") {
                                { name, desc, img ->
                                    library.updatePlaylist(
                                        playlistId = livePlaylist.id,
                                        name = name,
                                        description = desc,
                                        image = img,
                                        clearImage = img == null
                                    )
                                }
                            } else null,
                            onReorderTrack = if (isLocalPlaylist && livePlaylist.id != "liked-songs") {
                                { fromIdx, toIdx ->
                                    library.reorderPlaylistTracks(livePlaylist.id, fromIdx, toIdx)
                                }
                            } else null,
                            favorites = savedTracks,
                            onToggleFavorite = ::handlePlusOrCheckTrack,
                            onTrackOptions = ::showTrackOptions,
                            onExpandPlayer = { showFullPlayer = true },
                            bottomNav = detailBottomNav
                        )
                    }
                    is BlexsyScreen.Genre -> key(current.id) {
                        GenreDetailScreen(
                            genreId = current.id,
                            genreTitle = current.title,
                            genreImage = current.imageUrl,
                            api = api,
                            player = player,
                            onBack = ::popBack,
                            onOpenPlaylist = { playlistId, name ->
                                scope.launch {
                                    runCatching { api.playlistDetail(playlistId) }.onSuccess { (fetchedName, tracks) ->
                                        navigateTo(
                                            BlexsyScreen.PlaylistDetail(
                                                Playlist(
                                                    id = playlistId,
                                                    name = fetchedName.ifBlank { name },
                                                    tracks = tracks
                                                ),
                                                isUserCreated = false
                                            )
                                        )
                                    }
                                }
                            },
                            onOpenAlbum = { albumId -> navigateTo(BlexsyScreen.Album(albumId)) },
                            onOpenGenre = { nextId, nextTitle, nextImage ->
                                navigateTo(BlexsyScreen.Genre(nextId, nextTitle, imageUrl = nextImage))
                            },
                            onExpandPlayer = { showFullPlayer = true },
                            bottomNav = detailBottomNav
                        )
                    }
                    is BlexsyScreen.Main -> {}
                }
            } else {

    val tabTitle = when (selectedTab) {
        0 -> stringResource(R.string.nav_home)
        1 -> stringResource(R.string.nav_search)
        2 -> stringResource(R.string.tab_your_stash)
        else -> stringResource(R.string.nav_profile)
    }

    val topInset = WindowInsets.statusBars.asPaddingValues().calculateTopPadding()
    val bottomInset = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
    val contentTopPadding = topInset + 64.dp
    val contentBottomPadding = bottomInset + if (layout.useSideNav) {
        if (activeTrack != null) 88.dp else 24.dp
    } else {
        if (activeTrack != null) 160.dp else 90.dp
    }

    Box(modifier = Modifier.fillMaxSize().background(BlexsyColors.Background)) {
        Box(modifier = Modifier.fillMaxSize()) {
            when (selectedTab) {
                0 -> {
                    val pullRefreshState = rememberPullToRefreshState()
                    PullToRefreshBox(
                        isRefreshing = isHomeRefreshing,
                        onRefresh = {
                            isHomeRefreshing = true
                            refreshAllData(forceRefresh = true)
                        },
                        state = pullRefreshState,
                        indicator = {
                            PullToRefreshDefaults.LoadingIndicator(
                                state = pullRefreshState,
                                isRefreshing = isHomeRefreshing,
                                modifier = Modifier
                                    .align(Alignment.TopCenter)
                                    .padding(top = topInset + 8.dp),
                                containerColor = BlexsyColors.SurfaceContainerHigh,
                                color = BlexsyColors.Primary
                            )
                        },
                        modifier = Modifier.fillMaxSize()
                    ) {
                        val displayChartTitle = chartTitle?.ifBlank { null } ?: "Top 50 Indonesia"
                        ListenNowTab(
                            contentTopPadding = contentTopPadding,
                            contentBottomPadding = contentBottomPadding,
                            topInset = topInset,
                            listState = homeListState,
                            chartTitle = chartTitle,
                            chartFeed = chartFeed,
                            tracks = tracks,
                            recentTracks = recentTracks,
                            favorites = favorites,
                            favoriteArtists = favoriteArtistList,
                            collectionPlaylists = collectionPlaylists,
                            dynamicSections = dynamicSections,
                            playCounts = playCounts,
                            activeTrack = activeTrack,
                            isPlaying = isPlaying,
                            isLoading = isLoadingHome,
                            onPlayChart = { track, queue -> playTrack(track, queue, displayChartTitle) },
                            onTogglePlayPause = { player.togglePlayPause() },
                            onSeeAllChart = {
                                navigateTo(
                                    BlexsyScreen.PlaylistDetail(
                                        Playlist(
                                            id = "top50",
                                            name = displayChartTitle,
                                            tracks = tracks
                                        ),
                                        false
                                    )
                                )
                            },
                            onPlayRecent = { list -> player.play(list.first(), list) },
                            onOpenArtist = { artistId -> navigateTo(BlexsyScreen.Artist(artistId)) },
                            onOpenPlaylist = { p -> navigateTo(BlexsyScreen.PlaylistDetail(p, isUserCreated = p.id != "liked-songs")) },
                            onSeeAllPlaylists = { selectedTab = 2 }
                        )
                    }
                }

                1 -> SearchTab(
                    contentBottomPadding = contentBottomPadding,
                    searchHistory = searchState.history,
                    categories = browseCategories,
                    isLoading = isLoadingHome || (isLoadingCategories && browseCategories.isEmpty()),
                    onOpenSearch = { showSearchPage = true },
                    onHistoryClick = { showSearchPage = true; searchState.submit(it, immediate = true) },
                    onCategoryClick = { category ->
                        navigateTo(
                            BlexsyScreen.Genre(
                                id = category.id,
                                title = category.title,
                                imageUrl = category.imageUrl
                            )
                        )
                    },
                    onClearHistory = searchState::clearHistory,
                    onRemoveHistory = searchState::removeHistory
                )

                2 -> LibraryTab(
                    contentTopPadding = contentTopPadding,
                    contentBottomPadding = contentBottomPadding,
                    favorites = favorites,
                    playlists = playlists,
                    savedAlbums = savedAlbums,
                    followedArtists = followedArtists,
                    onOpenLiked = {
                        navigateTo(
                            BlexsyScreen.PlaylistDetail(
                                Playlist(
                                    id = "liked-songs",
                                    name = likedBangersTitle,
                                    tracks = favorites
                                ),
                                isUserCreated = false
                            )
                        )
                    },
                    onOpenPlaylist = { p -> navigateTo(BlexsyScreen.PlaylistDetail(p, isUserCreated = true)) },
                    onOpenAlbum = { albumId -> navigateTo(BlexsyScreen.Album(albumId)) },
                    onOpenArtist = { artistId -> navigateTo(BlexsyScreen.Artist(artistId)) }
                )

                else -> ProfileScreen(
                    userName = userName,
                    userEmail = userEmail,
                    totalSpins = userTotalSpins,
                    player = player,
                    library = library,
                    onBack = {},
                    onLogout = handleLogout,
                    onOpenHistory = { navigateTo(BlexsyScreen.ListeningHistory) },
                    onOpenAuth = { showAuthSheet = true },
                    onSessionChanged = { sess ->
                        if (sess != null) {
                            userName = sess.displayName
                            userEmail = "@${sess.username} • ${sess.deviceName}"
                        } else {
                            userName = initialUserName
                            userEmail = localAccountLabel
                        }
                    },
                    onOpenSettings = { navigateTo(BlexsyScreen.Settings) },
                    onOpenArtist = ::openArtistFor,
                    embedded = true,
                    embeddedTopPadding = contentTopPadding,
                    embeddedBottomPadding = contentBottomPadding,
                    onExpandPlayer = { showFullPlayer = true }
                )
            }
        }

        // Top app bar (Search provides its own sticky header; Home fades in on scroll)
        val showMasthead = when (selectedTab) {
            0 -> homeHeaderAlpha > 0.01f
            1 -> false
            else -> true
        }

        if (showMasthead) {
            Masthead(
                title = tabTitle,
                modifier = Modifier
                    .align(Alignment.TopCenter)
                    .then(
                        if (selectedTab == 0) Modifier.graphicsLayer { alpha = homeHeaderAlpha }
                        else Modifier
                    ),
                actions = {
                    when (selectedTab) {
                        2 -> IconButton(
                            onClick = {
                                newPlaylistName = ""
                                showCreatePlaylistDialog = true
                            },
                            modifier = Modifier.size(44.dp)
                        ) {
                            Icon(
                                imageVector = IcPlus,
                                contentDescription = stringResource(R.string.a11y_menu_playlist),
                                tint = BlexsyColors.TextPrimary,
                                modifier = Modifier.size(24.dp)
                            )
                        }
                        3 -> IconButton(
                            onClick = { showProfileOptionsSheet = true },
                            modifier = Modifier.size(44.dp)
                        ) {
                            Icon(
                                imageVector = IcDotsThreeVertical,
                                contentDescription = stringResource(R.string.a11y_profile_options),
                                tint = BlexsyColors.TextPrimary,
                                modifier = Modifier.size(24.dp)
                            )
                        }
                    }
                }
            )
        }

        // Mini player + navigation bar
        Column(
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .fillMaxWidth()
        ) {
            MiniPlayer(
                player = player,
                onExpand = { showFullPlayer = true },
                includeNavigationBars = layout.useSideNav
            )
            if (!layout.useSideNav) {
                BottomNav(
                    selectedIndex = selectedTab,
                    artworkUrl = activeTrack?.image,
                    onSelect = { index ->
                        selectedTab = index
                        if (index != 1) {
                            searchState.clearQuery()
                        }
                    }
                )
            }
        }
    }
    // Full-screen search page: the Search tab only shows a display surface, typing
    // happens here (Spotify behaviour).
    BackHandler(enabled = showSearchPage) {
        showSearchPage = false
        searchState.clearQuery()
    }
    if (showSearchPage) {
        SearchPage(
            state = searchState,
            contentBottomPadding = contentBottomPadding,
            isLoading = isLoadingHome,
            recentTracks = recentSpins.take(20),
            favorites = savedTracks,
            activeTrack = activeTrack,
            onClose = {
                showSearchPage = false
                searchState.clearQuery()
            },
            onPlay = { track, list ->
                if (list.isNotEmpty()) {
                    player.play(track, list)
                } else {
                    player.startRadio(track)
                }
            },
            onToggleFavorite = ::handlePlusOrCheckTrack,
            onOpenArtist = { artistId -> navigateTo(BlexsyScreen.Artist(artistId)) },
            onTrackOptions = { track, list -> showTrackOptions(track, list) },
            bottomBar = {
                Column(modifier = Modifier.fillMaxWidth()) {
                    MiniPlayer(
                        player = player,
                        onExpand = { showFullPlayer = true },
                        includeNavigationBars = layout.useSideNav
                    )
                    if (!layout.useSideNav) {
                        BottomNav(
                            selectedIndex = selectedTab,
                            artworkUrl = activeTrack?.image,
                            onSelect = { index ->
                                selectedTab = index
                                if (index != 1) {
                                    showSearchPage = false
                                    searchState.clearQuery()
                                }
                            }
                        )
                    }
                }
            }
        )
    }

            }
        }
    }
    }

    if (showAuthSheet) {
        BlexsyAuthBottomSheet(
            library = library,
            onDismiss = { showAuthSheet = false },
            onSessionChanged = { sess ->
                userName = sess.displayName
                userEmail = "@${sess.username} • ${sess.deviceName}"
            }
        )
    }

    if (availableAppUpdate != null) {
        AppUpdateAvailableDialog(
            info = availableAppUpdate!!,
            onDismiss = { availableAppUpdate = null }
        )
    }

    // Full Player Modal
    if (showFullPlayer) {
        CompositionLocalProvider(
            LocalOpenDeviceConnect provides { showDeviceConnectSheet = true }
        ) {
            FullPlayerModal(
                player = player,
                api = api,
                library = library,
                onDismiss = { showFullPlayer = false },
                onOpenArtist = { artistId ->
                    showFullPlayer = false
                    navigateTo(BlexsyScreen.Artist(artistId))
                },
                onOpenAlbum = { albumId ->
                    showFullPlayer = false
                    navigateTo(BlexsyScreen.Album(albumId))
                },
                onOpenEqualizer = {
                    showFullPlayer = false
                    navigateTo(BlexsyScreen.Equalizer)
                }
            )
        }
    }

    // Compose after the full player so the device sheet opens above it.
    if (showDeviceConnectSheet) {
        DeviceConnectBottomSheet(
            onDismiss = { showDeviceConnectSheet = false },
            onResumeRemotePlayback = handleResumeRemotePlayback,
            onTransferredAway = {
                yieldedToRemote = true
                localPlayer.pause()
            },
            onOpenAuth = {
                showAuthSheet = true
            }
        )
    }

    if (showCreatePlaylistDialog) {
        CreatePlaylistDialog(
            name = newPlaylistName,
            onNameChange = { newPlaylistName = it },
            onDismiss = {
                showCreatePlaylistDialog = false
                trackForNewPlaylist = null
            },
            onCreate = { name ->
                val track = trackForNewPlaylist
                if (track != null) {
                    library.createPlaylist(name, listOf(track))
                } else {
                    library.createPlaylist(name)
                }
                newPlaylistName = ""
                trackForNewPlaylist = null
                showCreatePlaylistDialog = false
            }
        )
    }

    if (showImportSpotifyDialog) {
        ImportSpotifyDialog(
            input = spotifyPlaylistInput,
            onInputChange = {
                spotifyPlaylistInput = it
                importSpotifyError = null
            },
            error = importSpotifyError,
            isImporting = isImportingSpotify,
            onDismiss = {
                showImportSpotifyDialog = false
                importSpotifyError = null
            },
            onInvalidInput = { importSpotifyError = "Enter a valid playlist link or ID." },
            onImport = { playlistId ->
                scope.launch {
                    isImportingSpotify = true
                    importSpotifyError = null
                    try {
                        val (name, tracks) = api.playlistDetail(playlistId)
                        if (tracks.isEmpty()) {
                            importSpotifyError = "Playlist is empty or not found."
                        } else {
                            library.createPlaylist(name, tracks)
                            showImportSpotifyDialog = false
                            spotifyPlaylistInput = ""
                        }
                    } catch (e: Exception) {
                        importSpotifyError = e.message ?: "Failed to import playlist."
                    } finally {
                        isImportingSpotify = false
                    }
                }
            }
        )
    }
}
