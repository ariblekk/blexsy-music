package com.blek.blexsy.ui

import android.net.Uri
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.material3.pulltorefresh.PullToRefreshDefaults
import androidx.compose.material3.pulltorefresh.rememberPullToRefreshState
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import com.blek.blexsy.R
import com.blek.blexsy.data.BlexsyAccountManager
import com.blek.blexsy.data.BlexsyAccountRules
import com.blek.blexsy.data.BlexsyAccountSession
import com.blek.blexsy.data.LibraryRepository
import com.blek.blexsy.model.Playlist
import com.blek.blexsy.model.Track
import com.blek.blexsy.player.BlexsyAudioPlayer
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@OptIn(
    ExperimentalMaterial3Api::class,
    ExperimentalMaterial3ExpressiveApi::class
)
@Composable
fun ProfileScreen(
    userName: String,
    userEmail: String? = null,
    totalSpins: Int = 0,
    player: BlexsyAudioPlayer,
    library: LibraryRepository? = null,
    onBack: () -> Unit = {},
    onLogout: (() -> Unit)? = null,
    onOpenSettings: (() -> Unit)? = null,
    onOpenHistory: (() -> Unit)? = null,
    onOpenAuth: (() -> Unit)? = null,
    onSessionChanged: ((BlexsyAccountSession?) -> Unit)? = null,
    onOpenArtist: ((String) -> Unit)? = null,
    embedded: Boolean = false,
    embeddedTopPadding: Dp = 0.dp,
    embeddedBottomPadding: Dp = 0.dp,
    onExpandPlayer: () -> Unit = {},
    bottomNav: (@Composable () -> Unit)? = null
) {
    val scope = rememberCoroutineScope()
    val blexsySession by BlexsyAccountManager.session.collectAsState()
    val blexsyStats by BlexsyAccountManager.stats.collectAsState()
    val isGuest = blexsySession == null
    var isPullRefreshing by remember { mutableStateOf(false) }

    var isLoading by remember { mutableStateOf(true) }

    var recentTracks by remember { mutableStateOf<List<Track>>(emptyList()) }
    var favoriteTracks by remember { mutableStateOf<List<Track>>(emptyList()) }
    var userPlaylists by remember { mutableStateOf<List<Playlist>>(emptyList()) }
    var showMoreSheet by remember { mutableStateOf(false) }
    var showEditProfileSheet by remember { mutableStateOf(false) }
    var showChangePasswordSheet by remember { mutableStateOf(false) }
    var showDeleteAccountSheet by remember { mutableStateOf(false) }
    var showLogoutConfirm by remember { mutableStateOf(false) }

    // Mirror the local-first library so a like or a new playlist shows up here instantly,
    // without waiting for the network round-trip.
    LaunchedEffect(library) {
        val repo = library
        if (repo != null) {
            repo.favorites.collect { favs ->
                favoriteTracks = favs
            }
        }
    }
    LaunchedEffect(library) {
        val repo = library
        if (repo != null) {
            repo.playlists.collect { lists ->
                userPlaylists = lists
            }
        }
    }
    LaunchedEffect(library) {
        val repo = library
        if (repo != null) {
            repo.recentTracks.collect { recents ->
                recentTracks = recents
            }
        }
    }

    LaunchedEffect(Unit) {
        isLoading = true
        try {
            // Likes, playlists, and recent spins come from the local-first repository above; this only
            // kicks off the background reconciliation with the server.
            library?.refresh()
            if (BlexsyAccountManager.session.value != null) {
                BlexsyAccountManager.refreshMe()
                BlexsyAccountManager.refreshStats()
            }
        } finally {
            isLoading = false
        }
    }

    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        contentWindowInsets = if (embedded) WindowInsets(0, 0, 0, 0) else ScaffoldDefaults.contentWindowInsets,
        topBar = {
            if (!embedded) {
                DetailAppBar(
                    title = stringResource(R.string.profile_title),
                    onBack = onBack,
                    trailing = {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            if (isGuest && onOpenAuth != null) {
                                FilledTonalIconButton(
                                    onClick = onOpenAuth,
                                    shape = CircleShape,
                                    modifier = Modifier.size(40.dp)
                                ) {
                                    Icon(
                                        IcSignIn,
                                        contentDescription = stringResource(R.string.profile_lock_in),
                                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                        modifier = Modifier.size(20.dp)
                                    )
                                }
                            }
                            IconButton(
                                onClick = { showMoreSheet = true },
                                modifier = Modifier.size(40.dp)
                            ) {
                                Icon(
                                    IcDotsThreeVertical,
                                    contentDescription = stringResource(R.string.a11y_more_options),
                                    tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                    modifier = Modifier.size(22.dp)
                                )
                            }
                        }
                    }
                )
            }
        },
        bottomBar = {
            if (!embedded) {
                Column {
                    MiniPlayer(
                        player = player,
                        onExpand = onExpandPlayer,
                        includeNavigationBars = bottomNav == null
                    )
                    bottomNav?.invoke()
                }
            }
        }
    ) { padding ->
        val pullRefreshState = rememberPullToRefreshState()
        PullToRefreshBox(
            isRefreshing = isPullRefreshing,
            onRefresh = {
                scope.launch {
                    isPullRefreshing = true
                    try {
                        library?.refresh()
                        if (blexsySession != null) {
                            BlexsyAccountManager.refreshMe()
                            BlexsyAccountManager.refreshStats()
                            if (library != null) {
                                BlexsyAccountManager.syncLibrary(library)
                            }
                        }
                    } finally {
                        isPullRefreshing = false
                    }
                }
            },
            state = pullRefreshState,
            indicator = {
                PullToRefreshDefaults.LoadingIndicator(
                    state = pullRefreshState,
                    isRefreshing = isPullRefreshing,
                    modifier = Modifier
                        .align(Alignment.TopCenter)
                        .padding(top = if (embedded) embeddedTopPadding + 8.dp else padding.calculateTopPadding() + 8.dp),
                    containerColor = BlexsyColors.SurfaceContainerHigh,
                    color = BlexsyColors.Primary
                )
            },
            modifier = Modifier.fillMaxSize()
        ) {
        LazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .padding(if (embedded) PaddingValues() else padding),
            contentPadding = PaddingValues(
                top = if (embedded) embeddedTopPadding else 0.dp,
                bottom = if (embedded) embeddedBottomPadding else 28.dp
            )
        ) {
                item {
                    Spacer(modifier = Modifier.height(8.dp))

                    // Social media style header: Avatar on the left, Name on the right
                    val avatarSeed = userName
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 20.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        if (isLoading) {
                            Box(
                                modifier = Modifier
                                    .size(76.dp)
                                    .skeleton(CircleShape)
                            )

                            Spacer(modifier = Modifier.width(16.dp))

                            Column(modifier = Modifier.weight(1f)) {
                                SkeletonLine(modifier = Modifier.width(140.dp), height = 22.dp)
                                Spacer(modifier = Modifier.height(8.dp))
                                SkeletonLine(modifier = Modifier.width(180.dp), height = 14.dp)
                            }
                        } else {
                            Box(
                                modifier = Modifier
                                    .size(76.dp)
                                    .clip(CircleShape)
                                    .background(BlexsyColors.SurfaceContainerHigh),
                                contentAlignment = Alignment.Center
                            ) {
                                Text(
                                    text = userName.trim().take(1).uppercase().ifEmpty { "B" },
                                    color = BlexsyColors.TextPrimary,
                                    fontSize = 28.sp,
                                    fontWeight = FontWeight.Bold
                                )
                                AsyncImage(
                                    model = BlexsyAccountRules.resolveAvatarUrl(blexsySession, userName),
                                    contentDescription = stringResource(R.string.a11y_profile_avatar),
                                    contentScale = ContentScale.Crop,
                                    modifier = Modifier.fillMaxSize()
                                )
                            }

                            Spacer(modifier = Modifier.width(16.dp))

                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = userName.ifEmpty { stringResource(R.string.profile_default_user) },
                                    style = BlexsyTypography.Hero.copy(fontSize = 22.sp, lineHeight = 26.sp),
                                    maxLines = 2,
                                    overflow = TextOverflow.Ellipsis
                                )

                                if (!userEmail.isNullOrBlank()) {
                                    Spacer(modifier = Modifier.height(4.dp))
                                    Text(
                                        text = userEmail,
                                        style = BlexsyTypography.Caption,
                                        color = BlexsyColors.TextSecondary
                                    )
                                }
                            }

                            if (blexsySession != null) {
                                Spacer(modifier = Modifier.width(8.dp))
                                FilledTonalIconButton(
                                    onClick = { showEditProfileSheet = true },
                                    shape = CircleShape,
                                    colors = IconButtonDefaults.filledTonalIconButtonColors(
                                        containerColor = BlexsyColors.SurfaceContainerHigh,
                                        contentColor = BlexsyColors.TextPrimary
                                    ),
                                    modifier = Modifier.size(38.dp)
                                ) {
                                    Icon(
                                        imageVector = IcPencilSimple,
                                        contentDescription = "Edit Profil",
                                        modifier = Modifier.size(18.dp)
                                    )
                                }
                            }
                        }
                    }

                    // Instagram-style stats counter row (denormalized total_spins, favorites, playlists)
                    val displaySpins = if (isGuest) recentTracks.size else maxOf(totalSpins, recentTracks.size, blexsyStats?.totalPlays ?: 0)
                    Spacer(modifier = Modifier.height(18.dp))
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 20.dp, vertical = 6.dp),
                        horizontalArrangement = Arrangement.SpaceEvenly,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        if (isLoading) {
                            ProfileStatSkeleton()
                            Box(
                                modifier = Modifier
                                    .width(1.dp)
                                    .height(26.dp)
                                    .background(BlexsyColors.Border.copy(alpha = 0.35f))
                            )
                            ProfileStatSkeleton()
                            Box(
                                modifier = Modifier
                                    .width(1.dp)
                                    .height(26.dp)
                                    .background(BlexsyColors.Border.copy(alpha = 0.35f))
                            )
                            ProfileStatSkeleton()
                        } else {
                            ProfileStatItem(
                                count = displaySpins,
                                label = stringResource(R.string.profile_stat_spins),
                                onClick = onOpenHistory
                            )
                            Box(
                                modifier = Modifier
                                    .width(1.dp)
                                    .height(26.dp)
                                    .background(BlexsyColors.Border.copy(alpha = 0.35f))
                            )
                            ProfileStatItem(
                                count = favoriteTracks.size,
                                label = stringResource(R.string.profile_stat_hearts)
                            )
                            Box(
                                modifier = Modifier
                                    .width(1.dp)
                                    .height(26.dp)
                                    .background(BlexsyColors.Border.copy(alpha = 0.35f))
                            )
                            ProfileStatItem(
                                count = userPlaylists.size,
                                label = stringResource(R.string.profile_stat_crates)
                            )
                        }
                    }

                    Spacer(modifier = Modifier.height(8.dp))

                    if (blexsySession == null && onOpenAuth != null) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 20.dp, vertical = 6.dp)
                                .clip(RoundedCornerShape(14.dp))
                                .background(BlexsyColors.SurfaceContainer)
                                .border(1.dp, BlexsyColors.Border, RoundedCornerShape(14.dp))
                                .padding(14.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(12.dp)
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = "Akun Blexsy Cloud",
                                    style = BlexsyTypography.Body.copy(fontWeight = FontWeight.Bold),
                                    color = BlexsyColors.TextPrimary
                                )
                                Text(
                                    text = "Sinkronkan playlist, riwayat, & lanjutkan putar antar perangkat.",
                                    style = BlexsyTypography.Caption,
                                    color = BlexsyColors.TextSecondary
                                )
                            }
                            BlexsyButton(
                                text = "Masuk",
                                onClick = onOpenAuth,
                                size = ButtonSize.Sm,
                                leadingIcon = IcSignIn
                            )
                        }
                    }
                }

            // Global Cross-Device Listening Stats (moved from Account screen)
            if (isLoading) {
                item {
                    ProfileListSkeleton()
                }
            } else {
                val curStats = blexsyStats
                if (curStats != null && (curStats.topTracks.isNotEmpty() || curStats.topArtists.isNotEmpty())) {
                    item {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 20.dp, vertical = 10.dp)
                                .clip(RoundedCornerShape(16.dp))
                                .background(BlexsyColors.SurfaceContainer)
                                .border(1.dp, BlexsyColors.Border, RoundedCornerShape(16.dp))
                                .padding(16.dp),
                            verticalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            Text(
                                text = "STATISTIK GLOBAL (${curStats.totalPlays} PUTARAN)",
                                style = BlexsyTypography.Caption.copy(
                                    fontWeight = FontWeight.Bold,
                                    letterSpacing = 0.8.sp
                                ),
                                color = BlexsyColors.TextSecondary
                            )
                            if (curStats.topTracks.isNotEmpty()) {
                                Text(
                                    text = "Lagu Teratas",
                                    style = BlexsyTypography.Caption.copy(fontWeight = FontWeight.SemiBold),
                                    color = BlexsyColors.Primary
                                )
                                val topTrackList = curStats.topTracks.map { it.track }
                                curStats.topTracks.take(5).forEachIndexed { idx, item ->
                                    Row(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .clip(RoundedCornerShape(10.dp))
                                            .clickable { player.play(item.track, topTrackList) }
                                            .padding(vertical = 4.dp, horizontal = 4.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                                    ) {
                                        Text(
                                            text = "${idx + 1}.",
                                            style = BlexsyTypography.Caption,
                                            color = BlexsyColors.TextTertiary
                                        )
                                        Column(modifier = Modifier.weight(1f)) {
                                            Text(
                                                text = item.track.displayTitle,
                                                style = BlexsyTypography.Body,
                                                color = BlexsyColors.TextPrimary,
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis
                                            )
                                            Text(
                                                text = item.track.artist,
                                                style = BlexsyTypography.Caption,
                                                color = BlexsyColors.TextSecondary,
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis
                                            )
                                        }
                                        Text(
                                            text = "${item.playCount}x",
                                            style = BlexsyTypography.Caption.copy(fontWeight = FontWeight.Bold),
                                            color = BlexsyColors.Primary
                                        )
                                    }
                                }
                            }
                            if (curStats.topArtists.isNotEmpty()) {
                                HorizontalDivider(color = BlexsyColors.Border.copy(alpha = 0.4f))
                                Text(
                                    text = "Artis Teratas",
                                    style = BlexsyTypography.Caption.copy(fontWeight = FontWeight.SemiBold),
                                    color = BlexsyColors.Primary
                                )
                                curStats.topArtists.take(5).forEachIndexed { idx, art ->
                                    Row(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .clip(RoundedCornerShape(10.dp))
                                            .clickable(enabled = onOpenArtist != null) {
                                                onOpenArtist?.invoke(art.name)
                                            }
                                            .padding(vertical = 4.dp, horizontal = 4.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                                    ) {
                                        Text(
                                            text = "${idx + 1}.",
                                            style = BlexsyTypography.Caption,
                                            color = BlexsyColors.TextTertiary
                                        )
                                        Text(
                                            text = art.name,
                                            style = BlexsyTypography.Body,
                                            color = BlexsyColors.TextPrimary,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                            modifier = Modifier.weight(1f)
                                        )
                                        Text(
                                            text = "${art.playCount}x",
                                            style = BlexsyTypography.Caption.copy(fontWeight = FontWeight.Bold),
                                            color = BlexsyColors.Primary
                                        )
                                    }
                                }
                            }
                        }
                    }
                } else if (blexsySession != null) {
                    item {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 24.dp, vertical = 28.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            Text(
                                text = "Putar beberapa lagu untuk melihat statistik mendengarkan global kamu.",
                                style = BlexsyTypography.Caption,
                                color = BlexsyColors.TextSecondary
                            )
                        }
                    }
                }
            }

            if (blexsySession != null) {
                item {
                    Spacer(modifier = Modifier.height(12.dp))
                    BlexsyButton(
                        text = "Hapus Akun",
                        onClick = { showDeleteAccountSheet = true },
                        variant = ButtonVariant.Danger,
                        leadingIcon = IcTrashOutline,
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 20.dp)
                    )
                }
            }
        }
        }
    }

    if (showMoreSheet) {
        ActionSheet(
            title = stringResource(R.string.nav_profile),
            onDismiss = { showMoreSheet = false },
            items = listOfNotNull(
                if (onOpenHistory != null) {
                    ActionSheetItem(
                        label = "Riwayat Dengar",
                        icon = IcHistory,
                        onClick = {
                            showMoreSheet = false
                            onOpenHistory()
                        }
                    )
                } else null,
                if (blexsySession == null && onOpenAuth != null) {
                    ActionSheetItem(
                        label = "Masuk / Daftar Akun Blexsy",
                        icon = IcSignIn,
                        onClick = {
                            showMoreSheet = false
                            onOpenAuth()
                        }
                    )
                } else null,
                if (blexsySession != null) {
                    ActionSheetItem(
                        label = "Ganti Password",
                        icon = IcSealCheck,
                        onClick = {
                            showMoreSheet = false
                            showChangePasswordSheet = true
                        }
                    )
                } else null,
                if (onOpenSettings != null) {
                    ActionSheetItem(
                        label = stringResource(R.string.profile_more_settings),
                        icon = IcGearSix,
                        onClick = {
                            showMoreSheet = false
                            onOpenSettings()
                        }
                    )
                } else null,
                if (onLogout != null) {
                    ActionSheetItem(
                        label = stringResource(R.string.profile_more_logout),
                        icon = IcSignOut,
                        tint = BlexsyColors.Danger,
                        onClick = {
                            showMoreSheet = false
                            showLogoutConfirm = true
                        }
                    )
                } else null
            )
        )
    }

    val activeSessionForEdit = blexsySession
    if (showEditProfileSheet && activeSessionForEdit != null) {
        EditProfileBottomSheet(
            session = activeSessionForEdit,
            onDismiss = { showEditProfileSheet = false },
            onSessionChanged = { updated ->
                onSessionChanged?.invoke(updated)
            }
        )
    }

    if (showChangePasswordSheet && blexsySession != null) {
        ChangePasswordBottomSheet(
            onDismiss = { showChangePasswordSheet = false }
        )
    }

    if (showDeleteAccountSheet && blexsySession != null) {
        DeleteAccountBottomSheet(
            onDismiss = { showDeleteAccountSheet = false },
            onDeleted = {
                showDeleteAccountSheet = false
                onSessionChanged?.invoke(null)
            }
        )
    }

    if (showLogoutConfirm) {
        AlertDialog(
            onDismissRequest = { showLogoutConfirm = false },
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
                        showLogoutConfirm = false
                        onLogout?.invoke()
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
                TextButton(onClick = { showLogoutConfirm = false }) {
                    Text(
                        text = stringResource(R.string.profile_cancel),
                        color = BlexsyColors.TextSecondary
                    )
                }
            }
        )
    }
}

internal fun formatHistoryDate(
    playedAt: String?,
    todayLabel: String = "Today",
    yesterdayLabel: String = "Yesterday",
    recentLabel: String = "Recent"
): String {
    if (playedAt.isNullOrBlank()) return recentLabel
    val formats = arrayOf(
        "yyyy-MM-dd'T'HH:mm:ss.SSSX",
        "yyyy-MM-dd'T'HH:mm:ssX",
        "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",
        "yyyy-MM-dd'T'HH:mm:ss'Z'",
        "yyyy-MM-dd HH:mm:ss",
        "yyyy-MM-dd"
    )
    for (pattern in formats) {
        try {
            val sdf = java.text.SimpleDateFormat(pattern, java.util.Locale.US)
            sdf.timeZone = java.util.TimeZone.getTimeZone("UTC")
            val date = sdf.parse(playedAt)
            if (date != null) return formatHistoryCalendar(date, todayLabel, yesterdayLabel)
        } catch (_: Exception) {}
    }
    if (playedAt.length >= 10 && playedAt[4] == '-' && playedAt[7] == '-') {
        try {
            val sdf = java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.US)
            val date = sdf.parse(playedAt.substring(0, 10))
            if (date != null) return formatHistoryCalendar(date, todayLabel, yesterdayLabel)
        } catch (_: Exception) {}
    }
    playedAt.toLongOrNull()?.let { millis ->
        return formatHistoryCalendar(java.util.Date(millis), todayLabel, yesterdayLabel)
    }
    return recentLabel
}

private fun formatHistoryCalendar(
    date: java.util.Date,
    todayLabel: String,
    yesterdayLabel: String
): String {
    val todayStart = java.util.Calendar.getInstance().apply {
        set(java.util.Calendar.HOUR_OF_DAY, 0)
        set(java.util.Calendar.MINUTE, 0)
        set(java.util.Calendar.SECOND, 0)
        set(java.util.Calendar.MILLISECOND, 0)
    }
    val yesterdayStart = (todayStart.clone() as java.util.Calendar).apply {
        add(java.util.Calendar.DAY_OF_YEAR, -1)
    }
    if (date.time >= todayStart.timeInMillis) return todayLabel
    if (date.time >= yesterdayStart.timeInMillis) return yesterdayLabel

    val now = java.util.Calendar.getInstance()
    val itemCal = java.util.Calendar.getInstance().apply { time = date }
    val pattern = if (now.get(java.util.Calendar.YEAR) == itemCal.get(java.util.Calendar.YEAR)) "MMM d" else "MMM d, yyyy"
    return java.text.SimpleDateFormat(pattern, java.util.Locale.getDefault()).format(date)
}

@Composable
private fun ProfileStatItem(
    count: Int,
    label: String,
    onClick: (() -> Unit)? = null
) {
    Column(
        modifier = Modifier
            .clip(RoundedCornerShape(10.dp))
            .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
            .padding(horizontal = 16.dp, vertical = 4.dp),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Text(
            text = formatStatCount(count),
            style = BlexsyTypography.Hero.copy(
                fontFamily = MonoFont,
                fontSize = 19.sp,
                fontWeight = FontWeight.Bold
            ),
            color = BlexsyColors.TextPrimary
        )
        Spacer(modifier = Modifier.height(2.dp))
        Text(
            text = label,
            style = BlexsyTypography.Caption.copy(fontSize = 12.sp),
            color = BlexsyColors.TextSecondary
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun EditProfileBottomSheet(
    session: BlexsyAccountSession,
    onDismiss: () -> Unit,
    onSessionChanged: (BlexsyAccountSession?) -> Unit = {}
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val liveSession by BlexsyAccountManager.session.collectAsState()
    val active = liveSession ?: session

    var editDisplayName by remember(active.name, active.username) {
        mutableStateOf(active.displayName)
    }
    var editAvatarSeed by remember(active.avatarSeed) {
        mutableStateOf(active.avatarSeed.orEmpty())
    }
    var isUploadingAvatar by remember { mutableStateOf(false) }
    var isSavingProfile by remember { mutableStateOf(false) }
    var statusMessage by remember { mutableStateOf<String?>(null) }
    var errorMessage by remember { mutableStateOf<String?>(null) }

    val avatarPicker = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.GetContent()
    ) { uri: Uri? ->
        if (uri == null) return@rememberLauncherForActivityResult
        errorMessage = null
        statusMessage = null
        isUploadingAvatar = true
        scope.launch {
            val bytes = withContext(Dispatchers.IO) {
                runCatching {
                    context.contentResolver.openInputStream(uri)?.use { it.readBytes() }
                }.getOrNull()
            }
            if (bytes == null) {
                isUploadingAvatar = false
                errorMessage = "Gagal membaca file gambar."
                return@launch
            }
            BlexsyAccountManager.uploadAvatar(bytes)
                .onSuccess { updated ->
                    onSessionChanged(updated)
                    statusMessage = "Foto profil diperbarui."
                }
                .onFailure { err ->
                    errorMessage = err.message ?: "Gagal mengunggah avatar."
                }
            isUploadingAvatar = false
        }
    }

    val fieldColors = OutlinedTextFieldDefaults.colors(
        focusedContainerColor = BlexsyColors.SurfaceContainerHighest,
        unfocusedContainerColor = BlexsyColors.SurfaceContainerHighest,
        focusedBorderColor = BlexsyColors.Primary,
        unfocusedBorderColor = BlexsyColors.Border,
        focusedTextColor = BlexsyColors.TextPrimary,
        unfocusedTextColor = BlexsyColors.TextPrimary,
        cursorColor = BlexsyColors.Primary,
        focusedLabelColor = BlexsyColors.Primary,
        unfocusedLabelColor = BlexsyColors.TextSecondary
    )

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = BlexsyColors.SurfaceContainer,
        dragHandle = { BottomSheetDefaults.DragHandle(color = BlexsyColors.TextTertiary) }
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .imePadding()
                .padding(horizontal = 20.dp)
                .padding(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Text(
                text = "Edit Profil",
                style = BlexsyTypography.Title.copy(fontWeight = FontWeight.Bold),
                color = BlexsyColors.TextPrimary
            )

            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(14.dp)
            ) {
                Box(
                    modifier = Modifier
                        .size(64.dp)
                        .clip(CircleShape)
                        .background(BlexsyColors.SurfaceContainerHigh),
                    contentAlignment = Alignment.Center
                ) {
                    AsyncImage(
                        model = BlexsyAccountRules.resolveAvatarUrl(active, active.displayName),
                        contentDescription = "Avatar akun",
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.fillMaxSize()
                    )
                }
                Row(
                    modifier = Modifier.weight(1f),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    BlexsyButton(
                        text = if (isUploadingAvatar) "Mengunggah..." else "Unggah Foto",
                        onClick = { avatarPicker.launch("image/*") },
                        variant = ButtonVariant.Secondary,
                        size = ButtonSize.Sm,
                        enabled = !isUploadingAvatar,
                        modifier = Modifier.weight(1f)
                    )
                    if (!active.avatarUrl.isNullOrBlank()) {
                        BlexsyButton(
                            text = "Hapus",
                            onClick = {
                                errorMessage = null
                                statusMessage = null
                                scope.launch {
                                    BlexsyAccountManager.deleteAvatar()
                                        .onSuccess { updated ->
                                            onSessionChanged(updated)
                                            statusMessage = "Foto profil dihapus."
                                        }
                                        .onFailure { err -> errorMessage = err.message }
                                }
                            },
                            variant = ButtonVariant.Danger,
                            size = ButtonSize.Sm
                        )
                    }
                }
            }

            OutlinedTextField(
                value = editDisplayName,
                onValueChange = { if (it.length <= 100) editDisplayName = it },
                label = { Text("Nama Tampilan") },
                singleLine = true,
                colors = fieldColors,
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier.fillMaxWidth()
            )

            OutlinedTextField(
                value = editAvatarSeed,
                onValueChange = { if (it.length <= 100) editAvatarSeed = it },
                label = { Text("Seed Avatar DiceBear (opsional)") },
                placeholder = { Text("Kosongkan untuk default", color = BlexsyColors.TextTertiary) },
                singleLine = true,
                colors = fieldColors,
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier.fillMaxWidth()
            )

            if (!statusMessage.isNullOrBlank()) {
                Text(
                    text = statusMessage!!,
                    style = BlexsyTypography.Caption,
                    color = BlexsyColors.Primary
                )
            }
            if (!errorMessage.isNullOrBlank()) {
                Text(
                    text = errorMessage!!,
                    style = BlexsyTypography.Caption,
                    color = BlexsyColors.Danger
                )
            }

            val profileChanged = editDisplayName.trim() != active.displayName ||
                editAvatarSeed.trim() != active.avatarSeed.orEmpty()
            BlexsyButton(
                text = "Simpan Perubahan",
                onClick = {
                    errorMessage = null
                    statusMessage = null
                    isSavingProfile = true
                    scope.launch {
                        val seedTrim = editAvatarSeed.trim()
                        val res = BlexsyAccountManager.updateProfile(
                            name = editDisplayName,
                            avatarSeed = seedTrim.ifEmpty { null },
                            clearAvatarSeed = seedTrim.isEmpty()
                        )
                        isSavingProfile = false
                        res.onSuccess { updated ->
                            onSessionChanged(updated)
                            Toast.makeText(context, "Profil diperbarui", Toast.LENGTH_SHORT).show()
                            onDismiss()
                        }.onFailure { err ->
                            errorMessage = err.message ?: "Gagal memperbarui profil."
                        }
                    }
                },
                isLoading = isSavingProfile,
                enabled = !isSavingProfile && profileChanged,
                leadingIcon = IcCheck,
                modifier = Modifier.fillMaxWidth()
            )
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ChangePasswordBottomSheet(
    onDismiss: () -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var curPassword by remember { mutableStateOf("") }
    var newPassword by remember { mutableStateOf("") }
    var revokeOthers by remember { mutableStateOf(true) }
    var isSubmitting by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(null) }

    val fieldColors = OutlinedTextFieldDefaults.colors(
        focusedContainerColor = BlexsyColors.SurfaceContainerHighest,
        unfocusedContainerColor = BlexsyColors.SurfaceContainerHighest,
        focusedBorderColor = BlexsyColors.Primary,
        unfocusedBorderColor = BlexsyColors.Border,
        focusedTextColor = BlexsyColors.TextPrimary,
        unfocusedTextColor = BlexsyColors.TextPrimary,
        cursorColor = BlexsyColors.Primary,
        focusedLabelColor = BlexsyColors.Primary,
        unfocusedLabelColor = BlexsyColors.TextSecondary
    )

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = BlexsyColors.SurfaceContainer,
        dragHandle = { BottomSheetDefaults.DragHandle(color = BlexsyColors.TextTertiary) }
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .imePadding()
                .padding(horizontal = 20.dp)
                .padding(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Text(
                text = "Ganti Password",
                style = BlexsyTypography.Title.copy(fontWeight = FontWeight.Bold),
                color = BlexsyColors.TextPrimary
            )
            OutlinedTextField(
                value = curPassword,
                onValueChange = { curPassword = it },
                label = { Text("Password Saat Ini") },
                singleLine = true,
                visualTransformation = PasswordVisualTransformation(),
                colors = fieldColors,
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier.fillMaxWidth()
            )
            OutlinedTextField(
                value = newPassword,
                onValueChange = { if (it.length <= 128) newPassword = it },
                label = { Text("Password Baru (min 12 karakter)") },
                singleLine = true,
                visualTransformation = PasswordVisualTransformation(),
                colors = fieldColors,
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier.fillMaxWidth()
            )
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Checkbox(
                    checked = revokeOthers,
                    onCheckedChange = { revokeOthers = it }
                )
                Text(
                    text = "Keluar dari semua perangkat lain",
                    style = BlexsyTypography.Caption,
                    color = BlexsyColors.TextSecondary
                )
            }
            if (!errorMessage.isNullOrBlank()) {
                Text(
                    text = errorMessage!!,
                    style = BlexsyTypography.Caption,
                    color = BlexsyColors.Danger
                )
            }
            BlexsyButton(
                text = "Simpan Password Baru",
                onClick = {
                    errorMessage = null
                    isSubmitting = true
                    scope.launch {
                        BlexsyAccountManager.changePassword(curPassword, newPassword, revokeOthers)
                            .onSuccess {
                                Toast.makeText(context, "Password akun diperbarui", Toast.LENGTH_SHORT).show()
                                onDismiss()
                            }
                            .onFailure { err -> errorMessage = err.message }
                        isSubmitting = false
                    }
                },
                isLoading = isSubmitting,
                enabled = !isSubmitting && curPassword.isNotEmpty() && newPassword.length >= 12,
                modifier = Modifier.fillMaxWidth()
            )
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DeleteAccountBottomSheet(
    onDismiss: () -> Unit,
    onDeleted: () -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var deletePassword by remember { mutableStateOf("") }
    var isSubmitting by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(null) }

    val fieldColors = OutlinedTextFieldDefaults.colors(
        focusedContainerColor = BlexsyColors.SurfaceContainerHighest,
        unfocusedContainerColor = BlexsyColors.SurfaceContainerHighest,
        focusedBorderColor = BlexsyColors.Danger,
        unfocusedBorderColor = BlexsyColors.Border,
        focusedTextColor = BlexsyColors.TextPrimary,
        unfocusedTextColor = BlexsyColors.TextPrimary,
        cursorColor = BlexsyColors.Danger,
        focusedLabelColor = BlexsyColors.Danger,
        unfocusedLabelColor = BlexsyColors.TextSecondary
    )

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = BlexsyColors.SurfaceContainer,
        dragHandle = { BottomSheetDefaults.DragHandle(color = BlexsyColors.TextTertiary) }
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .imePadding()
                .padding(horizontal = 20.dp)
                .padding(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Text(
                text = "Hapus Akun Permanen",
                style = BlexsyTypography.Title.copy(fontWeight = FontWeight.Bold),
                color = BlexsyColors.Danger
            )
            Text(
                text = "Semua playlist, lagu disukai, artis favorit, riwayat, avatar, dan sesi perangkat akan dihapus secara permanen dan tidak bisa dikembalikan.",
                style = BlexsyTypography.Caption,
                color = BlexsyColors.TextSecondary
            )
            OutlinedTextField(
                value = deletePassword,
                onValueChange = { deletePassword = it },
                label = { Text("Konfirmasi Password") },
                singleLine = true,
                visualTransformation = PasswordVisualTransformation(),
                colors = fieldColors,
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier.fillMaxWidth()
            )
            if (!errorMessage.isNullOrBlank()) {
                Text(
                    text = errorMessage!!,
                    style = BlexsyTypography.Caption,
                    color = BlexsyColors.Danger
                )
            }
            BlexsyButton(
                text = "Hapus Akun Permanen",
                onClick = {
                    errorMessage = null
                    isSubmitting = true
                    scope.launch {
                        BlexsyAccountManager.deleteAccount(deletePassword)
                            .onSuccess {
                                Toast.makeText(context, "Akun berhasil dihapus", Toast.LENGTH_SHORT).show()
                                onDeleted()
                            }
                            .onFailure { err -> errorMessage = err.message }
                        isSubmitting = false
                    }
                },
                variant = ButtonVariant.Danger,
                isLoading = isSubmitting,
                enabled = !isSubmitting && deletePassword.isNotEmpty(),
                modifier = Modifier.fillMaxWidth()
            )
        }
    }
}

@Composable
private fun ProfileStatSkeleton() {
    Column(
        modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        SkeletonLine(modifier = Modifier.width(36.dp), height = 18.dp)
        Spacer(modifier = Modifier.height(4.dp))
        SkeletonLine(modifier = Modifier.width(44.dp), height = 11.dp)
    }
}

// ponytail: format large count like Instagram (e.g. 1.2k, 1M). Upgrade when localization requires full ICU NumberFormatter.
internal fun formatStatCount(count: Int): String {
    return when {
        count >= 1_000_000 -> "${count / 1_000_000}M"
        count >= 10_000 -> "${count / 1_000}k"
        count >= 1_000 -> String.format(java.util.Locale.US, "%.1fk", count / 1000.0)
        else -> count.toString()
    }
}
