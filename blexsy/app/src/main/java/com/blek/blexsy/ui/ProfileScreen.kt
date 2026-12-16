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
import androidx.compose.ui.draw.rotate
import com.blek.blexsy.data.SpotifyMetadata
import androidx.compose.ui.graphics.Color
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
import com.blek.blexsy.data.BlexsyAccountTopArtist
import com.blek.blexsy.data.LibraryRepository
import com.blek.blexsy.model.Playlist
import com.blek.blexsy.model.Track
import com.blek.blexsy.player.BlexsyAudioPlayer
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@Composable
private fun AccountAvatarImage(
    session: BlexsyAccountSession?,
    fallbackName: String,
    contentDescription: String?,
    modifier: Modifier = Modifier
) {
    val avatarBytes by produceState<ByteArray?>(initialValue = null, session) {
        value = if (BlexsyAccountRules.isPrivateAvatarUrl(session)) {
            BlexsyAccountManager.fetchAvatarBytes()
        } else {
            null
        }
    }
    AsyncImage(
        model = avatarBytes ?: BlexsyAccountRules.resolveAvatarUrl(session, fallbackName),
        contentDescription = contentDescription,
        contentScale = ContentScale.Crop,
        modifier = modifier
    )
}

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
    val avatarShape = MaterialShapes.Sunny.toShape()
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
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 20.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        if (isLoading) {
                            Box(
                                modifier = Modifier
                                    .size(88.dp)
                                    .skeleton(avatarShape)
                            )

                            Spacer(modifier = Modifier.width(16.dp))

                            Column(modifier = Modifier.weight(1f)) {
                                SkeletonLine(modifier = Modifier.fillMaxWidth(0.8f), height = 28.dp)
                            }
                        } else {
                            Box(
                                modifier = Modifier
                                    .size(88.dp)
                                    .clip(avatarShape)
                                    .background(BlexsyColors.SurfaceContainerHigh),
                                contentAlignment = Alignment.Center
                            ) {
                                Text(
                                    text = userName.trim().take(1).uppercase().ifEmpty { "B" },
                                    color = BlexsyColors.TextPrimary,
                                    fontSize = 28.sp,
                                    fontWeight = FontWeight.Bold
                                )
                                AccountAvatarImage(
                                    session = blexsySession,
                                    fallbackName = userName,
                                    contentDescription = stringResource(R.string.a11y_profile_avatar),
                                    modifier = Modifier.fillMaxSize()
                                )
                            }

                            Spacer(modifier = Modifier.width(16.dp))

                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = userName.ifEmpty { stringResource(R.string.profile_default_user) },
                                    style = BlexsyTypography.Hero.copy(fontSize = 28.sp, lineHeight = 32.sp),
                                    maxLines = 2,
                                    overflow = TextOverflow.Ellipsis
                                )

                            }

                        }
                    }

                    // Collection counts only; total plays already live in the listening capsule.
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
                        } else {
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

                    if (blexsySession != null) {
                        Spacer(modifier = Modifier.height(12.dp))
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp),
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            if (isLoading) {
                                SkeletonBox(
                                    modifier = Modifier.weight(1f).height(44.dp),
                                    shape = CircleShape
                                )
                            } else {
                                BlexsyButton(
                                    text = "Edit profil",
                                    onClick = { showEditProfileSheet = true },
                                    leadingIcon = IcPencilSimple,
                                    variant = ButtonVariant.Secondary,
                                    modifier = Modifier.weight(1f)
                                )
                            }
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

            item {
                if (isLoading) {
                    ProfileListSkeleton()
                } else {
                    ProfileListeningCards(
                        totalPlays = if (isGuest) recentTracks.size else maxOf(totalSpins, blexsyStats?.totalPlays ?: 0),
                        topArtist = blexsyStats?.topArtists?.firstOrNull(),
                        onOpenArtist = onOpenArtist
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
                        label = "Edit Profil",
                        icon = IcPencilSimple,
                        onClick = {
                            showMoreSheet = false
                            showEditProfileSheet = true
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
            userEmail = userEmail,
            onDismiss = { showEditProfileSheet = false },
            onSessionChanged = { updated ->
                onSessionChanged?.invoke(updated)
            },
            onChangePassword = {
                showEditProfileSheet = false
                showChangePasswordSheet = true
            },
            onDeleteAccount = {
                showEditProfileSheet = false
                showDeleteAccountSheet = true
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
        BlexsyAlertDialog(
            onDismissRequest = { showLogoutConfirm = false },
            title = stringResource(R.string.profile_logout_title),
            message = stringResource(R.string.profile_logout_desc),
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

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun ProfileListeningCards(
    totalPlays: Int,
    topArtist: BlexsyAccountTopArtist?,
    onOpenArtist: ((String) -> Unit)?
) {
    val topArtistName = topArtist?.name
    var artistImage by remember(topArtistName) { mutableStateOf<String?>(null) }
    LaunchedEffect(topArtistName) {
        if (!topArtistName.isNullOrBlank()) {
            artistImage = runCatching {
                SpotifyMetadata.search(topArtistName, limit = 5).artists
                    .firstOrNull { it.name.equals(topArtistName, ignoreCase = true) }?.image
            }.getOrNull()
        }
    }
    // One capsule split by a seam: outer corners are rounded by the shared container, so the two
    // halves never show a broken edge at the join.
    val cardShape = RoundedCornerShape(24.dp)
    val artistShape = MaterialShapes.Cookie4Sided.toShape()
    val bars = remember(totalPlays) {
        val seed = totalPlays.coerceAtLeast(1)
        FloatArray(18) { i ->
            val w = kotlin.math.sin((i + seed % 7) * 0.9f) * 0.35f +
                kotlin.math.sin((i * 2 + seed % 5) * 0.45f) * 0.4f + 0.55f
            w.coerceIn(0.22f, 1f)
        }
    }
    // ponytail: stats expose all-time play counts, not listening duration; switch when API measures time.
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 20.dp, vertical = 12.dp)
            .clip(cardShape)
            .background(BlexsyColors.Surface)
            .height(IntrinsicSize.Min),
        verticalAlignment = Alignment.Top
    ) {
        Column(
            modifier = Modifier
                .weight(1f)
                .fillMaxHeight()
                .background(BlexsyColors.Surface)
                .padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Text(
                text = "Sepanjang waktu",
                color = Color.Black,
                fontSize = 10.sp,
                fontWeight = FontWeight.SemiBold,
                modifier = Modifier.clip(CircleShape).background(Color.White)
                    .padding(horizontal = 9.dp, vertical = 3.dp)
            )
            Text(
                "Total putaran",
                style = BlexsyTypography.Caption,
                color = BlexsyColors.TextSecondary
            )
            Text(
                text = formatStatCount(totalPlays),
                style = BlexsyTypography.Hero.copy(
                    fontFamily = SansFont,
                    fontSize = 30.sp,
                    lineHeight = 34.sp,
                    fontWeight = FontWeight.Bold
                ),
                color = Color.White,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            Row(
                modifier = Modifier.height(22.dp),
                verticalAlignment = Alignment.Bottom,
                horizontalArrangement = Arrangement.spacedBy(3.dp)
            ) {
                bars.forEach { amp ->
                    Box(
                        modifier = Modifier
                            .width(4.dp)
                            .height((5 + amp * 17).dp)
                            .clip(RoundedCornerShape(2.dp))
                            .background(BlexsyColors.Primary.copy(alpha = 0.45f + amp * 0.5f))
                    )
                }
            }
        }
        Column(
            modifier = Modifier
                .weight(1f)
                .fillMaxHeight()
                .background(Color.White)
                .clickable(enabled = topArtistName != null && onOpenArtist != null) {
                    topArtistName?.let { onOpenArtist?.invoke(it) }
                }
                .padding(12.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text(
                    "Artis teratas",
                    color = Color.White,
                    fontSize = 10.sp,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.clip(CircleShape).background(BlexsyColors.Surface)
                        .padding(horizontal = 9.dp, vertical = 3.dp)
                )
                Spacer(Modifier.weight(1f))
                if (topArtistName != null && onOpenArtist != null) {
                    Icon(IcArrowLeft, contentDescription = null, tint = Color.Black,
                        modifier = Modifier.size(16.dp).rotate(135f))
                }
            }
            Box(
                modifier = Modifier
                    .size(72.dp)
                    .clip(artistShape)
                    .background(Color(0xFFE5E5E5)),
                contentAlignment = Alignment.Center
            ) {
                Icon(IcUser, contentDescription = null, tint = Color.DarkGray, modifier = Modifier.size(34.dp))
                AsyncImage(
                    model = artistImage,
                    contentDescription = null,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize()
                )
            }
            Text(
                text = topArtistName ?: "Belum ada artis",
                color = Color.Black,
                fontSize = 14.sp,
                fontWeight = FontWeight.SemiBold,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis
            )
            if (topArtist != null && topArtist.playCount > 0) {
                Text(
                    text = "${formatStatCount(topArtist.playCount)} putaran",
                    color = Color(0xFF6B6B6B),
                    fontSize = 11.sp
                )
            }
        }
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
                fontFamily = SansFont,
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
    onSessionChanged: (BlexsyAccountSession?) -> Unit = {},
    onChangePassword: () -> Unit = {},
    onDeleteAccount: () -> Unit = {},
    userEmail: String? = null
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val liveSession by BlexsyAccountManager.session.collectAsState()
    val active = liveSession ?: session

    var editDisplayName by remember(active.name, active.username) {
        mutableStateOf(active.displayName)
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
                    AccountAvatarImage(
                        session = active,
                        fallbackName = active.displayName,
                        contentDescription = "Avatar akun",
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

            if (!userEmail.isNullOrBlank()) {
                Text(
                    text = userEmail,
                    style = BlexsyTypography.Caption,
                    color = BlexsyColors.TextSecondary
                )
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

            val profileChanged = editDisplayName.trim() != active.displayName
            BlexsyButton(
                text = "Simpan Perubahan",
                onClick = {
                    errorMessage = null
                    statusMessage = null
                    isSavingProfile = true
                    scope.launch {
                        // The DiceBear seed is no longer editable here; keep whatever the account has.
                        val res = BlexsyAccountManager.updateProfile(name = editDisplayName)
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

            HorizontalDivider(
                color = BlexsyColors.Border.copy(alpha = 0.5f),
                modifier = Modifier.padding(vertical = 4.dp)
            )
            Text(
                text = "Keamanan akun",
                style = BlexsyTypography.Caption.copy(fontWeight = FontWeight.Bold, letterSpacing = 0.6.sp),
                color = BlexsyColors.TextSecondary
            )
            BlexsyButton(
                text = "Ganti Password",
                onClick = onChangePassword,
                variant = ButtonVariant.Secondary,
                leadingIcon = IcSealCheck,
                modifier = Modifier.fillMaxWidth()
            )
            BlexsyButton(
                text = "Hapus Akun",
                onClick = onDeleteAccount,
                variant = ButtonVariant.Danger,
                leadingIcon = IcTrashOutline,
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
            errorMessage?.let { message ->
                BlexsyAlertDialog(
                    onDismissRequest = { errorMessage = null },
                    title = "Password belum diubah",
                    message = message,
                    confirmButton = {
                        TextButton(onClick = { errorMessage = null }) { Text("Mengerti") }
                    }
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
            errorMessage?.let { message ->
                BlexsyAlertDialog(
                    onDismissRequest = { errorMessage = null },
                    title = "Akun belum dihapus",
                    message = message,
                    confirmButton = {
                        TextButton(onClick = { errorMessage = null }) { Text("Mengerti") }
                    }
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
