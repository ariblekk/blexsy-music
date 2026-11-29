package com.blek.blexsy.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import com.blek.blexsy.R
import androidx.compose.ui.res.stringResource
import com.blek.blexsy.model.Track
import com.blek.blexsy.model.toHighResArtwork
import com.blek.blexsy.player.BlexsyAudioPlayer

@Composable
fun PlaylistDetailScreen(
    title: String,
    imageUrl: String?,
    description: String? = null,
    tracks: List<Track>,
    isLoading: Boolean = false,
    player: BlexsyAudioPlayer,
    onBack: () -> Unit,
    onDeletePlaylist: (() -> Unit)? = null,
    onEditPlaylist: ((name: String, description: String, image: String?) -> Unit)? = null,
    onReorderTrack: ((fromIndex: Int, toIndex: Int) -> Unit)? = null,
    favorites: List<Track> = emptyList(),
    onToggleFavorite: ((Track) -> Unit)? = null,
    onTrackOptions: (Track, List<Track>) -> Unit,
    onExpandPlayer: () -> Unit = {},
    bottomNav: (@Composable () -> Unit)? = null
) {
    var showDeleteConfirm by remember { mutableStateOf(false) }
    var showEditDialog by remember { mutableStateOf(false) }
    var editName by remember(title) { mutableStateOf(title) }
    var editDesc by remember(description) { mutableStateOf(description.orEmpty()) }
    var editImage by remember(imageUrl) { mutableStateOf(imageUrl.orEmpty()) }
    val activeTrack by player.currentTrack.collectAsState()
    val isPlaying by player.isPlaying.collectAsState()
    val listState = rememberLazyListState()
    val dominantColor = BlexsyColors.Background
    val topBarAlpha by remember {
        derivedStateOf {
            if (listState.firstVisibleItemIndex > 0) 1f
            else ((listState.firstVisibleItemScrollOffset - 180f) / 220f).coerceIn(0f, 1f)
        }
    }

    val layout = rememberBlexsyLayoutSpec()
    val bottomInset = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
    val contentBottomPadding = if (bottomNav != null) {
        bottomInset + (if (activeTrack != null) 160.dp else 90.dp)
    } else {
        bottomInset + (if (activeTrack != null) 88.dp else 28.dp)
    }

    val isPlaylistPlaying = isPlaying && tracks.any { it.id == activeTrack?.id }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(
                Brush.verticalGradient(
                    0.00f to dominantColor,
                    0.45f to dominantColor,
                    0.85f to BlexsyColors.Background,
                    1.00f to BlexsyColors.Background
                )
            )
    ) {
        if (layout.useTwoPaneDetail) {
            Row(
                modifier = Modifier
                    .fillMaxSize()
                    .statusBarsPadding()
                    .padding(horizontal = 16.dp),
                horizontalArrangement = Arrangement.spacedBy(24.dp)
            ) {
                // Left Pane: Pinned Playlist Cover, Metadata & Play CTA
                Column(
                    modifier = Modifier
                        .width(300.dp)
                        .fillMaxHeight()
                        .padding(top = 8.dp, bottom = contentBottomPadding),
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        IconButton(
                            onClick = onBack,
                            modifier = Modifier.size(44.dp)
                        ) {
                            Icon(
                                imageVector = IcArrowLeft,
                                contentDescription = stringResource(R.string.action_back),
                                tint = BlexsyColors.TextPrimary,
                                modifier = Modifier.size(24.dp)
                            )
                        }
                        Spacer(modifier = Modifier.weight(1f))
                        if (onEditPlaylist != null) {
                            IconButton(
                                onClick = {
                                    editName = title
                                    editDesc = description.orEmpty()
                                    editImage = imageUrl.orEmpty()
                                    showEditDialog = true
                                },
                                modifier = Modifier.size(40.dp)
                            ) {
                                Icon(
                                    imageVector = IcPencilSimple,
                                    contentDescription = "Edit playlist",
                                    tint = BlexsyColors.TextPrimary,
                                    modifier = Modifier.size(20.dp)
                                )
                            }
                        }
                        if (onDeletePlaylist != null) {
                            IconButton(
                                onClick = { showDeleteConfirm = true },
                                modifier = Modifier.size(40.dp)
                            ) {
                                Icon(
                                    imageVector = IcTrashFilled,
                                    contentDescription = stringResource(R.string.playlist_delete_content_desc),
                                    tint = MaterialTheme.colorScheme.error,
                                    modifier = Modifier.size(22.dp)
                                )
                            }
                        }
                    }

                    Spacer(modifier = Modifier.height(12.dp))

                    CoverImage(
                        url = imageUrl,
                        size = 0,
                        shapeRadius = 12,
                        modifier = Modifier
                            .widthIn(max = 240.dp)
                            .fillMaxWidth()
                            .aspectRatio(1f)
                    )

                    Spacer(modifier = Modifier.height(16.dp))

                    Text(
                        text = title,
                        style = BlexsyTypography.Display.copy(
                            fontSize = 24.sp,
                            lineHeight = 28.sp,
                            fontWeight = FontWeight.Bold,
                            color = Color.White
                        ),
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        textAlign = TextAlign.Center
                    )

                    Spacer(modifier = Modifier.height(6.dp))

                    description?.let { desc ->
                        Text(
                            text = desc,
                            style = BlexsyTypography.Subtitle.copy(
                                fontSize = 13.sp,
                                color = Color.White.copy(alpha = 0.85f)
                            ),
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                            textAlign = TextAlign.Center
                        )
                        Spacer(modifier = Modifier.height(4.dp))
                    }

                    if (isLoading) {
                        SkeletonLine(modifier = Modifier.width(96.dp), height = 12.dp)
                    } else {
                        Text(
                            text = stringResource(R.string.playlist_tracks_bangers, tracks.size),
                            style = BlexsyTypography.Caption.copy(
                                color = Color.White.copy(alpha = 0.8f)
                            ),
                            textAlign = TextAlign.Center
                        )
                    }

                    if (!isLoading && tracks.isNotEmpty()) {
                        Spacer(modifier = Modifier.height(18.dp))
                        BlexsyButton(
                            text = stringResource(if (isPlaylistPlaying) R.string.player_pause else R.string.player_play),
                            onClick = {
                                if (isPlaylistPlaying) {
                                    player.pause()
                                } else {
                                    player.play(tracks.first(), tracks, title)
                                }
                            },
                            leadingIcon = if (isPlaylistPlaying) IcPause else IcPlay,
                            variant = ButtonVariant.Primary,
                            size = ButtonSize.Md,
                            modifier = Modifier.widthIn(min = 160.dp, max = 220.dp)
                        )
                    }
                }

                // Right Pane: Scrollable Track List
                LazyColumn(
                    state = listState,
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxHeight(),
                    contentPadding = PaddingValues(top = 16.dp, bottom = contentBottomPadding)
                ) {
                    if (isLoading) {
                        items(8) { SkeletonTrackRow() }
                    } else {
                        itemsIndexed(tracks) { index, track ->
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Box(modifier = Modifier.weight(1f)) {
                                    TrackTile(
                                        track = track,
                                        index = index,
                                        isPlayingThis = activeTrack?.id == track.id,
                                        isFavorite = favorites.any { it.id == track.id },
                                        onToggleFavorite = onToggleFavorite?.let { cb -> { cb(track) } },
                                        onClick = { player.play(track, tracks, title) },
                                        onMore = { onTrackOptions(track, tracks) }
                                    )
                                }
                                if (onReorderTrack != null && tracks.size > 1) {
                                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                        IconButton(
                                            onClick = { onReorderTrack(index, index - 1) },
                                            enabled = index > 0,
                                            modifier = Modifier.size(28.dp)
                                        ) {
                                            Icon(
                                                imageVector = IcCaretUp,
                                                contentDescription = "Pindah ke atas",
                                                tint = if (index > 0) BlexsyColors.TextSecondary else BlexsyColors.TextTertiary.copy(alpha = 0.35f),
                                                modifier = Modifier.size(16.dp)
                                            )
                                        }
                                        IconButton(
                                            onClick = { onReorderTrack(index, index + 1) },
                                            enabled = index < tracks.lastIndex,
                                            modifier = Modifier.size(28.dp)
                                        ) {
                                            Icon(
                                                imageVector = IcCaretDown,
                                                contentDescription = "Pindah ke bawah",
                                                tint = if (index < tracks.lastIndex) BlexsyColors.TextSecondary else BlexsyColors.TextTertiary.copy(alpha = 0.35f),
                                                modifier = Modifier.size(16.dp)
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        } else {
            LazyColumn(
                state = listState,
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(bottom = contentBottomPadding)
            ) {
                // Full Width Playlist Hero extending down to the play button
                item {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(380.dp)
                            .clipToBounds()
                    ) {
                        AsyncImage(
                            model = imageUrl.toHighResArtwork(),
                            contentDescription = title,
                            contentScale = ContentScale.Crop,
                            modifier = Modifier
                                .fillMaxSize()
                                .graphicsLayer {
                                    translationY = listState.firstVisibleItemScrollOffset * 0.45f
                                }
                        )
                        // Top shadow scrim for status bar / back button readability
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(100.dp)
                                .background(
                                    Brush.verticalGradient(
                                        0f to Color.Black.copy(alpha = 0.55f),
                                        1f to Color.Transparent
                                    )
                                )
                        )
                        // Bottom shadow gradient blending smoothly into the screen background
                        Box(
                            modifier = Modifier
                                .fillMaxSize()
                                .background(
                                    Brush.verticalGradient(
                                        0.00f to Color.Transparent,
                                        0.45f to Color.Transparent,
                                        0.70f to dominantColor.copy(alpha = 0.50f),
                                        0.88f to dominantColor.copy(alpha = 0.90f),
                                        1.00f to dominantColor
                                    )
                                )
                        )
                        // Centered playlist info and elongated play button
                        Column(
                            modifier = Modifier
                                .align(Alignment.BottomCenter)
                                .fillMaxWidth()
                                .padding(horizontal = 20.dp, vertical = 20.dp)
                                .graphicsLayer {
                                    alpha = (1f - (listState.firstVisibleItemScrollOffset / 400f)).coerceIn(0f, 1f)
                                },
                            horizontalAlignment = Alignment.CenterHorizontally
                        ) {
                            Text(
                                text = title,
                                style = BlexsyTypography.Display.copy(
                                    fontSize = 28.sp,
                                    lineHeight = 32.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = Color.White
                                ),
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis,
                                textAlign = TextAlign.Center
                            )
                            Spacer(modifier = Modifier.height(6.dp))
                            description?.let { desc ->
                                Text(
                                    text = desc,
                                    style = BlexsyTypography.Subtitle.copy(
                                        fontSize = 13.sp,
                                        color = Color.White.copy(alpha = 0.85f)
                                    ),
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    textAlign = TextAlign.Center
                                )
                                Spacer(modifier = Modifier.height(4.dp))
                            }
                            if (isLoading) {
                                SkeletonLine(modifier = Modifier.width(96.dp), height = 12.dp)
                            } else {
                                Text(
                                    text = stringResource(R.string.playlist_tracks_bangers, tracks.size),
                                    style = BlexsyTypography.Caption.copy(
                                        color = Color.White.copy(alpha = 0.8f)
                                    ),
                                    textAlign = TextAlign.Center
                                )
                            }
                            if (!isLoading && tracks.isNotEmpty()) {
                                Spacer(modifier = Modifier.height(18.dp))
                                BlexsyButton(
                                    text = stringResource(if (isPlaylistPlaying) R.string.player_pause else R.string.player_play),
                                    onClick = {
                                        if (isPlaylistPlaying) {
                                            player.pause()
                                        } else {
                                            player.play(tracks.first(), tracks, title)
                                        }
                                    },
                                    leadingIcon = if (isPlaylistPlaying) IcPause else IcPlay,
                                    variant = ButtonVariant.Primary,
                                    size = ButtonSize.Md,
                                    modifier = Modifier.widthIn(min = 160.dp, max = 220.dp)
                                )
                            }
                        }
                    }
                }

                item { Spacer(modifier = Modifier.height(8.dp)) }

                if (isLoading) {
                    // Placeholder rows while a remote playlist is being fetched: keeps the hero
                    // (title + cover are already known) and avoids flashing a single "Unknown track".
                    items(8) { SkeletonTrackRow() }
                } else {
                    itemsIndexed(tracks) { index, track ->
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Box(modifier = Modifier.weight(1f)) {
                                TrackTile(
                                    track = track,
                                    index = index,
                                    isPlayingThis = activeTrack?.id == track.id,
                                    isFavorite = favorites.any { it.id == track.id },
                                    onToggleFavorite = onToggleFavorite?.let { cb -> { cb(track) } },
                                    onClick = { player.play(track, tracks, title) },
                                    onMore = { onTrackOptions(track, tracks) }
                                )
                            }
                            if (onReorderTrack != null && tracks.size > 1) {
                                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                    IconButton(
                                        onClick = { onReorderTrack(index, index - 1) },
                                        enabled = index > 0,
                                        modifier = Modifier.size(28.dp)
                                    ) {
                                        Icon(
                                            imageVector = IcCaretUp,
                                            contentDescription = "Pindah ke atas",
                                            tint = if (index > 0) BlexsyColors.TextSecondary else BlexsyColors.TextTertiary.copy(alpha = 0.35f),
                                            modifier = Modifier.size(16.dp)
                                        )
                                    }
                                    IconButton(
                                        onClick = { onReorderTrack(index, index + 1) },
                                        enabled = index < tracks.lastIndex,
                                        modifier = Modifier.size(28.dp)
                                    ) {
                                        Icon(
                                            imageVector = IcCaretDown,
                                            contentDescription = "Pindah ke bawah",
                                            tint = if (index < tracks.lastIndex) BlexsyColors.TextSecondary else BlexsyColors.TextTertiary.copy(alpha = 0.35f),
                                            modifier = Modifier.size(16.dp)
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        if (!layout.useTwoPaneDetail) {
            Surface(
                modifier = Modifier
                    .fillMaxWidth()
                    .align(Alignment.TopCenter),
                color = BlexsyColors.Background.copy(alpha = topBarAlpha),
                shadowElevation = if (topBarAlpha > 0.8f) 4.dp else 0.dp
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .statusBarsPadding()
                        .padding(start = 4.dp, end = 8.dp, top = 6.dp, bottom = 6.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    IconButton(
                        onClick = onBack,
                        modifier = Modifier.size(44.dp)
                    ) {
                        Icon(
                            imageVector = IcArrowLeft,
                            contentDescription = stringResource(R.string.action_back),
                            tint = BlexsyColors.TextPrimary,
                            modifier = Modifier.size(24.dp)
                        )
                    }
                    Spacer(modifier = Modifier.width(4.dp))
                    Text(
                        text = title,
                        style = BlexsyTypography.Title.copy(
                            fontSize = 17.sp,
                            fontWeight = FontWeight.Bold,
                            color = BlexsyColors.TextPrimary
                        ),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier
                            .weight(1f)
                            .graphicsLayer { alpha = topBarAlpha }
                    )
                    if (onEditPlaylist != null) {
                        IconButton(
                            onClick = {
                                editName = title
                                editDesc = description.orEmpty()
                                editImage = imageUrl.orEmpty()
                                showEditDialog = true
                            },
                            modifier = Modifier.size(40.dp)
                        ) {
                            Icon(
                                imageVector = IcPencilSimple,
                                contentDescription = "Edit playlist",
                                tint = BlexsyColors.TextPrimary,
                                modifier = Modifier.size(20.dp)
                            )
                        }
                    }
                    if (onDeletePlaylist != null) {
                        IconButton(
                            onClick = { showDeleteConfirm = true },
                            modifier = Modifier.size(40.dp)
                        ) {
                            Icon(
                                imageVector = IcTrashFilled,
                                contentDescription = stringResource(R.string.playlist_delete_content_desc),
                                tint = MaterialTheme.colorScheme.error,
                                modifier = Modifier.size(22.dp)
                            )
                        }
                    }
                }
            }
        }

        Column(
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .fillMaxWidth()
        ) {
            MiniPlayer(
                player = player,
                onExpand = onExpandPlayer,
                includeNavigationBars = bottomNav == null
            )
            bottomNav?.invoke()
        }
    }

    if (showDeleteConfirm && onDeletePlaylist != null) {
        AlertDialog(
            onDismissRequest = { showDeleteConfirm = false },
            title = { Text(stringResource(R.string.playlist_delete_dialog_title), style = BlexsyTypography.SectionTitle) },
            text = { Text(stringResource(R.string.playlist_delete_dialog_desc, title), style = BlexsyTypography.BodyMuted) },
            confirmButton = {
                FilledTonalButton(
                    onClick = {
                        showDeleteConfirm = false
                        onDeletePlaylist()
                        onBack()
                    },
                    shape = CircleShape,
                    colors = ButtonDefaults.filledTonalButtonColors(
                        containerColor = MaterialTheme.colorScheme.errorContainer,
                        contentColor = MaterialTheme.colorScheme.onErrorContainer
                    )
                ) {
                    Text(stringResource(R.string.playlist_delete_dialog_confirm), fontWeight = FontWeight.Bold)
                }
            },
            dismissButton = {
                TextButton(onClick = { showDeleteConfirm = false }) {
                    Text(stringResource(R.string.playlist_delete_dialog_dismiss), color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            },
            containerColor = MaterialTheme.colorScheme.surfaceContainerHigh,
            shape = RoundedCornerShape(12.dp)
        )
    }

    if (showEditDialog && onEditPlaylist != null) {
        AlertDialog(
            onDismissRequest = { showEditDialog = false },
            title = { Text("Edit Playlist", style = BlexsyTypography.SectionTitle) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    OutlinedTextField(
                        value = editName,
                        onValueChange = { if (it.length <= 200) editName = it },
                        label = { Text("Nama Playlist") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = editDesc,
                        onValueChange = { if (it.length <= 500) editDesc = it },
                        label = { Text("Deskripsi (opsional)") },
                        maxLines = 3,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = editImage,
                        onValueChange = { editImage = it },
                        label = { Text("URL Sampul HTTPS (opsional)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            },
            confirmButton = {
                BlexsyButton(
                    text = "Simpan",
                    onClick = {
                        val cleanName = editName.trim()
                        if (cleanName.isNotEmpty()) {
                            onEditPlaylist(cleanName, editDesc.trim(), editImage.trim().ifEmpty { null })
                            showEditDialog = false
                        }
                    },
                    size = ButtonSize.Sm
                )
            },
            dismissButton = {
                TextButton(onClick = { showEditDialog = false }) {
                    Text("Batal", color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            },
            containerColor = MaterialTheme.colorScheme.surfaceContainerHigh,
            shape = RoundedCornerShape(12.dp)
        )
    }
}
