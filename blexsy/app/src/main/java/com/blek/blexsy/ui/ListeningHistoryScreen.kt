package com.blek.blexsy.ui

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.material3.pulltorefresh.PullToRefreshDefaults
import androidx.compose.material3.pulltorefresh.rememberPullToRefreshState
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.blek.blexsy.R
import com.blek.blexsy.data.BlexsyAccountManager
import com.blek.blexsy.data.LibraryRepository
import com.blek.blexsy.model.Track
import com.blek.blexsy.player.BlexsyAudioPlayer
import kotlinx.coroutines.launch

@OptIn(ExperimentalMaterial3Api::class, ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun ListeningHistoryScreen(
    player: BlexsyAudioPlayer,
    library: LibraryRepository,
    onBack: () -> Unit,
    onTrackOptions: ((Track, List<Track>) -> Unit)? = null,
    onOpenArtist: ((String) -> Unit)? = null,
    onExpandPlayer: () -> Unit = {},
    bottomNav: (@Composable () -> Unit)? = null
) {
    val scope = rememberCoroutineScope()
    val activeTrack by player.currentTrack.collectAsState()
    val recentTracks by library.recentTracks.collectAsState()
    val favoriteTracks by library.favorites.collectAsState()
    val userPlaylists by library.playlists.collectAsState()
    val blexsySession by BlexsyAccountManager.session.collectAsState()
    var isRefreshing by remember { mutableStateOf(false) }

    val todayLabel = stringResource(R.string.history_date_today)
    val yesterdayLabel = stringResource(R.string.history_date_yesterday)
    val recentLabel = stringResource(R.string.history_date_recent)

    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        topBar = {
            DetailAppBar(
                title = "Riwayat Dengar",
                onBack = onBack
            )
        },
        bottomBar = {
            Column {
                MiniPlayer(
                    player = player,
                    onExpand = onExpandPlayer,
                    includeNavigationBars = bottomNav == null
                )
                bottomNav?.invoke()
            }
        }
    ) { padding ->
        val pullRefreshState = rememberPullToRefreshState()
        PullToRefreshBox(
            isRefreshing = isRefreshing,
            onRefresh = {
                scope.launch {
                    isRefreshing = true
                    try {
                        library.refresh()
                        if (blexsySession != null) {
                            BlexsyAccountManager.syncLibrary(library)
                        }
                    } finally {
                        isRefreshing = false
                    }
                }
            },
            state = pullRefreshState,
            indicator = {
                PullToRefreshDefaults.LoadingIndicator(
                    state = pullRefreshState,
                    isRefreshing = isRefreshing,
                    modifier = Modifier
                        .align(Alignment.TopCenter)
                        .padding(top = padding.calculateTopPadding() + 8.dp),
                    containerColor = BlexsyColors.SurfaceContainerHigh,
                    color = BlexsyColors.Primary
                )
            },
            modifier = Modifier.fillMaxSize()
        ) {
            LazyColumn(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(padding),
                contentPadding = PaddingValues(bottom = 28.dp)
            ) {
                if (recentTracks.isEmpty()) {
                    item {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(48.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                Icon(
                                    IcHistory,
                                    contentDescription = null,
                                    tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                    modifier = Modifier.size(36.dp)
                                )
                                Spacer(modifier = Modifier.height(10.dp))
                                Text(
                                    stringResource(R.string.profile_spins_empty_title),
                                    style = BlexsyTypography.SectionTitle
                                )
                                Spacer(modifier = Modifier.height(4.dp))
                                Text(
                                    stringResource(R.string.profile_spins_empty_desc),
                                    style = BlexsyTypography.Caption
                                )
                            }
                        }
                    }
                } else {
                    val grouped = recentTracks.groupBy {
                        formatHistoryDate(it.playedAt, todayLabel, yesterdayLabel, recentLabel)
                    }
                    grouped.forEach { (dateHeader, tracksForDate) ->
                        item {
                            Text(
                                text = dateHeader.uppercase(),
                                style = BlexsyTypography.Caption.copy(
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold,
                                    letterSpacing = 1.sp,
                                    color = BlexsyColors.TextMuted
                                ),
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(start = 16.dp, end = 16.dp, top = 16.dp, bottom = 4.dp)
                            )
                        }
                        itemsIndexed(tracksForDate) { index, track ->
                            val isSaved = favoriteTracks.any { it.id == track.id } ||
                                userPlaylists.any { pl -> pl.tracks.any { it.id == track.id } }
                            TrackTile(
                                track = track,
                                index = index,
                                isPlayingThis = activeTrack?.id == track.id,
                                isFavorite = isSaved,
                                onToggleFavorite = { library.toggleFavorite(track) },
                                onOpenArtist = onOpenArtist,
                                onClick = { player.play(track, recentTracks) },
                                onMore = onTrackOptions?.let { cb -> { cb(track, recentTracks) } }
                            )
                        }
                    }
                }
            }
        }
    }
}
