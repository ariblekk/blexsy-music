package com.blek.blexsy.ui

import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import com.blek.blexsy.data.BlexsyAccountDevice
import com.blek.blexsy.data.BlexsyAccountManager
import com.blek.blexsy.data.BlexsyAccountPlayerSnapshot
import com.blek.blexsy.data.BlexsyAccountRules
import com.blek.blexsy.data.BlexsyAccountSession
import com.blek.blexsy.data.LibraryRepository
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@Composable
fun BlexsyAccountScreen(
    library: LibraryRepository,
    onBack: () -> Unit,
    onResumeRemotePlayback: (BlexsyAccountPlayerSnapshot) -> Unit = {},
    onTransferredAway: () -> Unit = {},
    onSessionChanged: (BlexsyAccountSession?) -> Unit = {}
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val session by BlexsyAccountManager.session.collectAsState()
    val devices by BlexsyAccountManager.devices.collectAsState()
    val stats by BlexsyAccountManager.stats.collectAsState()
    val remotePlayer by BlexsyAccountManager.remotePlayer.collectAsState()
    val isSyncing by BlexsyAccountManager.isSyncing.collectAsState()

    var isRegisterMode by remember { mutableStateOf(false) }
    var username by remember { mutableStateOf("") }
    var displayName by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var deviceName by remember { mutableStateOf(BlexsyAccountManager.defaultDeviceName()) }

    var editDisplayName by remember(session?.name, session?.username) {
        mutableStateOf(session?.displayName.orEmpty())
    }
    var editAvatarSeed by remember(session?.avatarSeed) {
        mutableStateOf(session?.avatarSeed.orEmpty())
    }
    var isSavingProfile by remember { mutableStateOf(false) }
    var isUploadingAvatar by remember { mutableStateOf(false) }
    var isSubmitting by remember { mutableStateOf(false) }
    var statusMessage by remember { mutableStateOf<String?>(null) }
    var errorMessage by remember { mutableStateOf<String?>(null) }

    // Device rename dialog state
    var renamingDevice by remember { mutableStateOf<BlexsyAccountDevice?>(null) }
    var renameDeviceDraft by remember { mutableStateOf("") }

    // Security section state
    var showSecurity by remember { mutableStateOf(false) }
    var curPassword by remember { mutableStateOf("") }
    var newPassword by remember { mutableStateOf("") }
    var revokeOthers by remember { mutableStateOf(true) }
    var deletePassword by remember { mutableStateOf("") }
    var isSubmittingSec by remember { mutableStateOf(false) }

    LaunchedEffect(session?.token) {
        if (session != null) {
            BlexsyAccountManager.refreshDevicesAndPlayer()
            BlexsyAccountManager.refreshStats()
        }
    }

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
                    statusMessage = "Foto avatar berhasil diunggah."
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

    Scaffold(
        containerColor = BlexsyColors.Background,
        topBar = {
            DetailAppBar(
                title = "AKUN BLEXSY",
                onBack = onBack
            )
        }
    ) { padding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding),
            contentAlignment = Alignment.TopCenter
        ) {
            LazyColumn(
                modifier = Modifier
                    .widthIn(max = 600.dp)
                    .fillMaxSize(),
                contentPadding = PaddingValues(horizontal = 20.dp, vertical = 16.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp)
            ) {
                if (session == null) {
                    item {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(16.dp))
                                .background(BlexsyColors.SurfaceContainer)
                                .border(1.dp, BlexsyColors.Border, RoundedCornerShape(16.dp))
                                .padding(20.dp),
                            verticalArrangement = Arrangement.spacedBy(14.dp)
                        ) {
                            Text(
                                text = if (isRegisterMode) "Buat Akun Blexsy" else "Masuk ke Akun Blexsy",
                                style = BlexsyTypography.Title.copy(fontWeight = FontWeight.Bold),
                                color = BlexsyColors.TextPrimary
                            )
                            Text(
                                text = "Sinkronkan lagu disukai, album, playlist, statistik global, dan kendali real-time antar perangkat (Android & Desktop).",
                                style = BlexsyTypography.Caption,
                                color = BlexsyColors.TextSecondary
                            )

                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                BlexsyButton(
                                    text = "Masuk",
                                    onClick = {
                                        isRegisterMode = false
                                        errorMessage = null
                                    },
                                    variant = if (!isRegisterMode) ButtonVariant.Primary else ButtonVariant.Secondary,
                                    size = ButtonSize.Sm,
                                    modifier = Modifier.weight(1f)
                                )
                                BlexsyButton(
                                    text = "Daftar",
                                    onClick = {
                                        isRegisterMode = true
                                        errorMessage = null
                                    },
                                    variant = if (isRegisterMode) ButtonVariant.Primary else ButtonVariant.Secondary,
                                    size = ButtonSize.Sm,
                                    modifier = Modifier.weight(1f)
                                )
                            }

                            OutlinedTextField(
                                value = username,
                                onValueChange = { if (it.length <= 32) username = it },
                                label = { Text("Username") },
                                placeholder = { Text("contoh: ari_blexsy", color = BlexsyColors.TextTertiary) },
                                singleLine = true,
                                colors = fieldColors,
                                shape = RoundedCornerShape(12.dp),
                                keyboardOptions = KeyboardOptions(
                                    keyboardType = KeyboardType.Ascii,
                                    imeAction = ImeAction.Next
                                ),
                                modifier = Modifier.fillMaxWidth()
                            )

                            if (isRegisterMode) {
                                OutlinedTextField(
                                    value = displayName,
                                    onValueChange = { if (it.length <= 100) displayName = it },
                                    label = { Text("Nama Tampilan (opsional)") },
                                    placeholder = { Text("contoh: Ari Haryanto", color = BlexsyColors.TextTertiary) },
                                    singleLine = true,
                                    colors = fieldColors,
                                    shape = RoundedCornerShape(12.dp),
                                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Next),
                                    modifier = Modifier.fillMaxWidth()
                                )
                            }

                            OutlinedTextField(
                                value = password,
                                onValueChange = { if (it.length <= 128) password = it },
                                label = { Text("Password (min 12 karakter)") },
                                placeholder = { Text("Minimal 12 karakter", color = BlexsyColors.TextTertiary) },
                                singleLine = true,
                                visualTransformation = PasswordVisualTransformation(),
                                colors = fieldColors,
                                shape = RoundedCornerShape(12.dp),
                                keyboardOptions = KeyboardOptions(
                                    keyboardType = KeyboardType.Password,
                                    imeAction = ImeAction.Next
                                ),
                                modifier = Modifier.fillMaxWidth()
                            )

                            OutlinedTextField(
                                value = deviceName,
                                onValueChange = { if (it.length <= 80) deviceName = it },
                                label = { Text("Nama Perangkat") },
                                singleLine = true,
                                colors = fieldColors,
                                shape = RoundedCornerShape(12.dp),
                                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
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
                                text = if (isRegisterMode) "Buat Akun & Masuk" else "Masuk",
                                onClick = {
                                    errorMessage = null
                                    statusMessage = null
                                    isSubmitting = true
                                    scope.launch {
                                        val res = if (isRegisterMode) {
                                            BlexsyAccountManager.register(
                                                username = username,
                                                password = password,
                                                deviceName = deviceName,
                                                displayName = displayName.ifBlank { null }
                                            )
                                        } else {
                                            BlexsyAccountManager.login(
                                                username = username,
                                                password = password,
                                                deviceName = deviceName
                                            )
                                        }
                                        isSubmitting = false
                                        res.onSuccess { sess ->
                                            password = ""
                                            onSessionChanged(sess)
                                            statusMessage = "Tersambung sebagai ${sess.displayName} (@${sess.username})"
                                            BlexsyAccountManager.syncLibrary(library)
                                        }.onFailure { err ->
                                            errorMessage = err.message ?: "Gagal autentikasi."
                                        }
                                    }
                                },
                                isLoading = isSubmitting,
                                enabled = !isSubmitting && username.isNotBlank() && password.isNotEmpty(),
                                leadingIcon = IcSignIn,
                                modifier = Modifier.fillMaxWidth()
                            )
                        }
                    }
                } else {
                    val active = session!!

                    // Profile + Avatar + Sync Card
                    item {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(16.dp))
                                .background(BlexsyColors.SurfaceContainer)
                                .border(1.dp, BlexsyColors.Border, RoundedCornerShape(16.dp))
                                .padding(20.dp),
                            verticalArrangement = Arrangement.spacedBy(12.dp)
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(12.dp)
                            ) {
                                Box(
                                    modifier = Modifier
                                        .size(56.dp)
                                        .clip(CircleShape)
                                        .background(BlexsyColors.PrimaryDim),
                                    contentAlignment = Alignment.Center
                                ) {
                                    AsyncImage(
                                        model = BlexsyAccountRules.resolveAvatarUrl(active, active.displayName),
                                        contentDescription = "Avatar akun",
                                        contentScale = ContentScale.Crop,
                                        modifier = Modifier.fillMaxSize()
                                    )
                                }
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        text = active.displayName,
                                        style = BlexsyTypography.Title.copy(fontWeight = FontWeight.Bold),
                                        color = BlexsyColors.TextPrimary,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    Text(
                                        text = "@${active.username} • ${active.deviceName}",
                                        style = BlexsyTypography.Caption,
                                        color = BlexsyColors.TextSecondary,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                }
                            }

                            Row(
                                modifier = Modifier.fillMaxWidth(),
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
                                        text = "Hapus Foto",
                                        onClick = {
                                            errorMessage = null
                                            statusMessage = null
                                            scope.launch {
                                                BlexsyAccountManager.deleteAvatar()
                                                    .onSuccess { updated ->
                                                        onSessionChanged(updated)
                                                        statusMessage = "Foto avatar dihapus."
                                                    }
                                                    .onFailure { err -> errorMessage = err.message }
                                            }
                                        },
                                        variant = ButtonVariant.Danger,
                                        size = ButtonSize.Sm,
                                        modifier = Modifier.weight(1f)
                                    )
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

                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(10.dp)
                            ) {
                                val profileChanged = editDisplayName.trim() != active.displayName ||
                                    editAvatarSeed.trim() != active.avatarSeed.orEmpty()
                                BlexsyButton(
                                    text = "Simpan Profil",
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
                                                statusMessage = "Profil akun diperbarui."
                                            }.onFailure { err ->
                                                errorMessage = err.message ?: "Gagal memperbarui profil."
                                            }
                                        }
                                    },
                                    isLoading = isSavingProfile,
                                    enabled = !isSavingProfile && profileChanged,
                                    size = ButtonSize.Sm,
                                    leadingIcon = IcCheck,
                                    modifier = Modifier.weight(1f)
                                )
                                BlexsyButton(
                                    text = if (isSyncing) "Sync..." else "Sinkronkan",
                                    onClick = {
                                        errorMessage = null
                                        statusMessage = null
                                        scope.launch {
                                            BlexsyAccountManager.syncLibrary(library)
                                                .onSuccess { summary ->
                                                    statusMessage = "Tersinkron: ${summary.favoritesCount} disukai, ${summary.playlistsCount} playlist, ${summary.albumsCount} album."
                                                }
                                                .onFailure { err ->
                                                    errorMessage = err.message ?: "Gagal menyinkronkan."
                                                }
                                        }
                                    },
                                    variant = ButtonVariant.Secondary,
                                    size = ButtonSize.Sm,
                                    enabled = !isSyncing,
                                    leadingIcon = IcRefresh,
                                    modifier = Modifier.weight(1f)
                                )
                            }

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
                        }
                    }

                    // Active Remote Player + Remote Controls + Handoff
                    val remoteSnap = remotePlayer
                    val remoteState = remoteSnap?.state
                    if (remoteSnap != null && remoteState != null && remoteSnap.deviceId != active.deviceId) {
                        val sourceName = devices.firstOrNull { it.id == remoteSnap.deviceId }?.name ?: "Perangkat lain"
                        item {
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(16.dp))
                                    .background(BlexsyColors.SurfaceContainer)
                                    .border(1.dp, BlexsyColors.Primary.copy(alpha = 0.45f), RoundedCornerShape(16.dp))
                                    .padding(16.dp),
                                verticalArrangement = Arrangement.spacedBy(10.dp)
                            ) {
                                Text(
                                    text = "Sedang aktif di $sourceName",
                                    style = BlexsyTypography.Caption.copy(fontWeight = FontWeight.Bold),
                                    color = BlexsyColors.Primary
                                )
                                Text(
                                    text = "${remoteState.track.displayTitle} — ${remoteState.track.artist}",
                                    style = BlexsyTypography.Body.copy(fontWeight = FontWeight.SemiBold),
                                    color = BlexsyColors.TextPrimary,
                                    maxLines = 2,
                                    overflow = TextOverflow.Ellipsis
                                )
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    FilledTonalIconButton(
                                        onClick = {
                                            scope.launch {
                                                BlexsyAccountManager.sendPlayerCommand("previous")
                                                    .onFailure { errorMessage = it.message }
                                            }
                                        }
                                    ) {
                                        Icon(IcSkipBack, contentDescription = "Sebelumnya", modifier = Modifier.size(18.dp))
                                    }
                                    FilledTonalIconButton(
                                        onClick = {
                                            scope.launch {
                                                val cmd = if (remoteState.playing) "pause" else "play"
                                                BlexsyAccountManager.sendPlayerCommand(cmd)
                                                    .onFailure { errorMessage = it.message }
                                            }
                                        }
                                    ) {
                                        Icon(
                                            if (remoteState.playing) IcPause else IcPlay,
                                            contentDescription = if (remoteState.playing) "Jeda" else "Putar",
                                            modifier = Modifier.size(18.dp)
                                        )
                                    }
                                    FilledTonalIconButton(
                                        onClick = {
                                            scope.launch {
                                                BlexsyAccountManager.sendPlayerCommand("next")
                                                    .onFailure { errorMessage = it.message }
                                            }
                                        }
                                    ) {
                                        Icon(IcSkipForward, contentDescription = "Berikutnya", modifier = Modifier.size(18.dp))
                                    }
                                    Spacer(modifier = Modifier.weight(1f))
                                    BlexsyButton(
                                        text = "Lanjutkan di sini",
                                        onClick = {
                                            onResumeRemotePlayback(remoteSnap)
                                            statusMessage = "Melanjutkan pemutaran di perangkat ini."
                                        },
                                        size = ButtonSize.Sm,
                                        leadingIcon = IcPlay
                                    )
                                }
                            }
                        }
                    }

                    // Global Cross-Device Listening Stats
                    val curStats = stats
                    if (curStats != null && (curStats.topTracks.isNotEmpty() || curStats.topArtists.isNotEmpty())) {
                        item {
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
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
                                    curStats.topTracks.take(5).forEachIndexed { idx, item ->
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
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
                                            modifier = Modifier.fillMaxWidth(),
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
                    }

                    // Connected Devices with Transfer, Rename & Revoke
                    if (devices.isNotEmpty()) {
                        item {
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(16.dp))
                                    .background(BlexsyColors.SurfaceContainer)
                                    .border(1.dp, BlexsyColors.Border, RoundedCornerShape(16.dp))
                                    .padding(16.dp),
                                verticalArrangement = Arrangement.spacedBy(10.dp)
                            ) {
                                Text(
                                    text = "PERANGKAT TERHUBUNG (${devices.size})",
                                    style = BlexsyTypography.Caption.copy(
                                        fontWeight = FontWeight.Bold,
                                        letterSpacing = 0.8.sp
                                    ),
                                    color = BlexsyColors.TextSecondary
                                )
                                devices.forEach { dev ->
                                    val isCurrent = dev.id == active.deviceId
                                    val isActivePlayer = dev.id == remotePlayer?.deviceId
                                    Row(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .clip(RoundedCornerShape(12.dp))
                                            .background(BlexsyColors.SurfaceContainerHigh)
                                            .padding(horizontal = 12.dp, vertical = 10.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                                    ) {
                                        Box(
                                            modifier = Modifier
                                                .size(9.dp)
                                                .clip(CircleShape)
                                                .background(if (dev.online) BlexsyColors.Primary else BlexsyColors.TextTertiary)
                                        )
                                        Column(modifier = Modifier.weight(1f)) {
                                            Text(
                                                text = if (isCurrent) "${dev.name} (Perangkat ini)" else dev.name,
                                                style = BlexsyTypography.Body.copy(fontWeight = FontWeight.Medium),
                                                color = BlexsyColors.TextPrimary,
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis
                                            )
                                            Text(
                                                text = if (dev.online) "Online" else BlexsyAccountRules.formatRelativeUnixTime(dev.lastSeen),
                                                style = BlexsyTypography.Caption,
                                                color = BlexsyColors.TextSecondary
                                            )
                                        }
                                        if (!isActivePlayer && remotePlayer?.state != null) {
                                            BlexsyButton(
                                                text = "Alihkan",
                                                onClick = {
                                                    scope.launch {
                                                        BlexsyAccountManager.transferPlayback(dev.id)
                                                            .onSuccess {
                                                                if (!isCurrent) onTransferredAway()
                                                                statusMessage = "Pemutaran dialihkan ke ${dev.name}."
                                                            }
                                                            .onFailure { err -> errorMessage = err.message }
                                                    }
                                                },
                                                variant = ButtonVariant.Outline,
                                                size = ButtonSize.Sm
                                            )
                                        }
                                        IconButton(
                                            onClick = {
                                                renamingDevice = dev
                                                renameDeviceDraft = dev.name
                                            },
                                            modifier = Modifier.size(34.dp)
                                        ) {
                                            Icon(
                                                imageVector = IcPencilSimple,
                                                contentDescription = "Ubah nama perangkat",
                                                tint = BlexsyColors.TextSecondary,
                                                modifier = Modifier.size(16.dp)
                                            )
                                        }
                                        IconButton(
                                            onClick = {
                                                scope.launch {
                                                    BlexsyAccountManager.revokeDevice(dev.id)
                                                        .onSuccess {
                                                            if (isCurrent) {
                                                                onSessionChanged(null)
                                                            } else {
                                                                statusMessage = "${dev.name} dikeluarkan dari akun."
                                                            }
                                                        }
                                                        .onFailure { err -> errorMessage = err.message }
                                                }
                                            },
                                            modifier = Modifier.size(34.dp)
                                        ) {
                                            Icon(
                                                imageVector = IcTrashOutline,
                                                contentDescription = "Cabut perangkat",
                                                tint = BlexsyColors.Danger,
                                                modifier = Modifier.size(16.dp)
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }

                    // Security: Change Password & Delete Account
                    item {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(16.dp))
                                .background(BlexsyColors.SurfaceContainer)
                                .border(1.dp, BlexsyColors.Border, RoundedCornerShape(16.dp))
                                .padding(16.dp),
                            verticalArrangement = Arrangement.spacedBy(12.dp)
                        ) {
                            BlexsyButton(
                                text = if (showSecurity) "Tutup Keamanan Akun" else "Keamanan Akun (Password / Hapus Akun)",
                                onClick = { showSecurity = !showSecurity },
                                variant = ButtonVariant.Secondary,
                                size = ButtonSize.Sm,
                                modifier = Modifier.fillMaxWidth()
                            )

                            if (showSecurity) {
                                Text(
                                    text = "Ganti Password",
                                    style = BlexsyTypography.Caption.copy(fontWeight = FontWeight.Bold),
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
                                BlexsyButton(
                                    text = "Simpan Password Baru",
                                    onClick = {
                                        errorMessage = null
                                        statusMessage = null
                                        isSubmittingSec = true
                                        scope.launch {
                                            BlexsyAccountManager.changePassword(curPassword, newPassword, revokeOthers)
                                                .onSuccess {
                                                    curPassword = ""
                                                    newPassword = ""
                                                    statusMessage = "Password akun berhasil diperbarui."
                                                }
                                                .onFailure { err -> errorMessage = err.message }
                                            isSubmittingSec = false
                                        }
                                    },
                                    enabled = !isSubmittingSec && curPassword.isNotEmpty() && newPassword.length >= 12,
                                    size = ButtonSize.Sm,
                                    modifier = Modifier.fillMaxWidth()
                                )

                                HorizontalDivider(color = BlexsyColors.Border.copy(alpha = 0.5f))

                                Text(
                                    text = "Hapus Akun Permanen",
                                    style = BlexsyTypography.Caption.copy(fontWeight = FontWeight.Bold),
                                    color = BlexsyColors.Danger
                                )
                                Text(
                                    text = "Semua playlist, lagu disukai, riwayat, avatar, dan sesi perangkat akan dihapus permanen.",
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
                                BlexsyButton(
                                    text = "Hapus Akun Permanen",
                                    onClick = {
                                        errorMessage = null
                                        statusMessage = null
                                        isSubmittingSec = true
                                        scope.launch {
                                            BlexsyAccountManager.deleteAccount(deletePassword)
                                                .onSuccess {
                                                    deletePassword = ""
                                                    onSessionChanged(null)
                                                }
                                                .onFailure { err -> errorMessage = err.message }
                                            isSubmittingSec = false
                                        }
                                    },
                                    variant = ButtonVariant.Danger,
                                    enabled = !isSubmittingSec && deletePassword.isNotEmpty(),
                                    size = ButtonSize.Sm,
                                    modifier = Modifier.fillMaxWidth()
                                )
                            }
                        }
                    }

                    item {
                        BlexsyButton(
                            text = "Keluar dari Akun Blexsy",
                            onClick = {
                                BlexsyAccountManager.logout()
                                onSessionChanged(null)
                                statusMessage = null
                                errorMessage = null
                            },
                            variant = ButtonVariant.Danger,
                            leadingIcon = IcSignOut,
                            modifier = Modifier.fillMaxWidth()
                        )
                    }
                }
            }
        }
    }

    val devToRename = renamingDevice
    if (devToRename != null) {
        AlertDialog(
            onDismissRequest = { renamingDevice = null },
            title = { Text("Ubah Nama Perangkat", style = BlexsyTypography.SectionTitle) },
            text = {
                OutlinedTextField(
                    value = renameDeviceDraft,
                    onValueChange = { if (it.length <= 80) renameDeviceDraft = it },
                    label = { Text("Nama Perangkat") },
                    singleLine = true,
                    colors = fieldColors,
                    modifier = Modifier.fillMaxWidth()
                )
            },
            confirmButton = {
                BlexsyButton(
                    text = "Simpan",
                    onClick = {
                        val next = renameDeviceDraft.trim()
                        if (next.isNotEmpty()) {
                            scope.launch {
                                BlexsyAccountManager.renameDevice(devToRename.id, next)
                                    .onSuccess { clean ->
                                        statusMessage = "Nama perangkat diubah ke \"$clean\"."
                                        onSessionChanged(BlexsyAccountManager.session.value)
                                    }
                                    .onFailure { err -> errorMessage = err.message }
                            }
                        }
                        renamingDevice = null
                    },
                    size = ButtonSize.Sm
                )
            },
            dismissButton = {
                TextButton(onClick = { renamingDevice = null }) {
                    Text("Batal", color = BlexsyColors.TextSecondary)
                }
            },
            containerColor = BlexsyColors.SurfaceContainerHigh,
            shape = RoundedCornerShape(14.dp)
        )
    }
}

val LocalOpenDeviceConnect = staticCompositionLocalOf<(() -> Unit)?> { null }

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DeviceConnectBottomSheet(
    onDismiss: () -> Unit,
    onResumeRemotePlayback: (BlexsyAccountPlayerSnapshot) -> Unit,
    onTransferredAway: () -> Unit,
    onOpenAccount: () -> Unit
) {
    val scope = rememberCoroutineScope()
    val session by BlexsyAccountManager.session.collectAsState()
    val devices by BlexsyAccountManager.devices.collectAsState()
    val remotePlayer by BlexsyAccountManager.remotePlayer.collectAsState()
    var feedback by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(session?.token) {
        if (session != null) {
            BlexsyAccountManager.refreshDevicesAndPlayer()
        }
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = BlexsyColors.SurfaceContainer,
        contentColor = BlexsyColors.TextPrimary
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .padding(horizontal = 20.dp)
                .padding(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Text(
                    text = "Hubungkan ke perangkat",
                    style = BlexsyTypography.Title.copy(fontWeight = FontWeight.Bold),
                    color = BlexsyColors.TextPrimary
                )
                if (session != null) {
                    IconButton(
                        onClick = { scope.launch { BlexsyAccountManager.refreshDevicesAndPlayer() } },
                        modifier = Modifier.size(34.dp)
                    ) {
                        Icon(
                            imageVector = IcRefresh,
                            contentDescription = "Segarkan perangkat",
                            tint = BlexsyColors.TextSecondary,
                            modifier = Modifier.size(18.dp)
                        )
                    }
                }
            }

            val active = session
            if (active == null) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(14.dp))
                        .background(BlexsyColors.SurfaceContainerHigh)
                        .padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    Icon(
                        imageVector = IcMonitorSpeaker,
                        contentDescription = null,
                        tint = BlexsyColors.Primary,
                        modifier = Modifier.size(30.dp)
                    )
                    Text(
                        text = "Masuk ke Akun Blexsy untuk memindahkan pemutaran antar Android & Desktop secara real-time.",
                        style = BlexsyTypography.Caption,
                        color = BlexsyColors.TextSecondary
                    )
                    BlexsyButton(
                        text = "Masuk ke Akun Blexsy",
                        onClick = {
                            onDismiss()
                            onOpenAccount()
                        },
                        size = ButtonSize.Sm,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            } else {
                val activeDeviceId = remotePlayer?.deviceId ?: active.deviceId
                val activeDevice = devices.firstOrNull { it.id == activeDeviceId }
                val isOtherActive = remotePlayer?.state != null &&
                    !remotePlayer?.deviceId.isNullOrBlank() &&
                    remotePlayer?.deviceId != active.deviceId
                val currentLabel = when {
                    activeDevice != null && activeDevice.id == active.deviceId -> "${activeDevice.name} (Perangkat ini)"
                    activeDevice != null -> activeDevice.name
                    else -> "${active.deviceName} (Perangkat ini)"
                }

                // Current active device card
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(14.dp))
                        .background(BlexsyColors.Primary.copy(alpha = 0.12f))
                        .border(1.dp, BlexsyColors.Primary.copy(alpha = 0.35f), RoundedCornerShape(14.dp))
                        .padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Box(
                            modifier = Modifier
                                .size(36.dp)
                                .clip(RoundedCornerShape(10.dp))
                                .background(BlexsyColors.Primary.copy(alpha = 0.18f)),
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(
                                imageVector = IcMonitorSpeaker,
                                contentDescription = null,
                                tint = BlexsyColors.Primary,
                                modifier = Modifier.size(20.dp)
                            )
                        }
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "Perangkat saat ini",
                                style = BlexsyTypography.Caption.copy(fontWeight = FontWeight.Bold),
                                color = BlexsyColors.Primary
                            )
                            Text(
                                text = currentLabel,
                                style = BlexsyTypography.Body.copy(fontWeight = FontWeight.SemiBold),
                                color = BlexsyColors.TextPrimary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }

                    val remoteSnap = remotePlayer
                    val remoteState = remoteSnap?.state
                    if (isOtherActive && remoteSnap != null && remoteState != null) {
                        Text(
                            text = "${remoteState.track.displayTitle} — ${remoteState.track.artist}",
                            style = BlexsyTypography.Caption,
                            color = BlexsyColors.TextSecondary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            FilledTonalIconButton(
                                onClick = {
                                    scope.launch {
                                        BlexsyAccountManager.sendPlayerCommand("previous")
                                            .onFailure { feedback = it.message }
                                    }
                                },
                                modifier = Modifier.size(34.dp)
                            ) {
                                Icon(IcSkipBack, contentDescription = "Sebelumnya", modifier = Modifier.size(16.dp))
                            }
                            FilledTonalIconButton(
                                onClick = {
                                    scope.launch {
                                        val cmd = if (remoteState.playing) "pause" else "play"
                                        BlexsyAccountManager.sendPlayerCommand(cmd)
                                            .onFailure { feedback = it.message }
                                    }
                                },
                                modifier = Modifier.size(34.dp)
                            ) {
                                Icon(
                                    if (remoteState.playing) IcPause else IcPlay,
                                    contentDescription = if (remoteState.playing) "Jeda" else "Putar",
                                    modifier = Modifier.size(16.dp)
                                )
                            }
                            FilledTonalIconButton(
                                onClick = {
                                    scope.launch {
                                        BlexsyAccountManager.sendPlayerCommand("next")
                                            .onFailure { feedback = it.message }
                                    }
                                },
                                modifier = Modifier.size(34.dp)
                            ) {
                                Icon(IcSkipForward, contentDescription = "Berikutnya", modifier = Modifier.size(16.dp))
                            }
                            Spacer(modifier = Modifier.weight(1f))
                            BlexsyButton(
                                text = "Putar di sini",
                                onClick = {
                                    onResumeRemotePlayback(remoteSnap)
                                    onDismiss()
                                },
                                size = ButtonSize.Sm
                            )
                        }
                    }
                }

                Text(
                    text = "PILIH PERANGKAT LAIN",
                    style = BlexsyTypography.Caption.copy(
                        fontWeight = FontWeight.Bold,
                        letterSpacing = 0.6.sp
                    ),
                    color = BlexsyColors.TextTertiary
                )

                val otherDevices = devices.filter { it.id != activeDeviceId }
                if (otherDevices.isEmpty()) {
                    Text(
                        text = "Buka Blexsy di perangkat lain dengan akun yang sama untuk memindahkan pemutaran.",
                        style = BlexsyTypography.Caption,
                        color = BlexsyColors.TextSecondary
                    )
                } else {
                    otherDevices.forEach { dev ->
                        val isSelf = dev.id == active.deviceId
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(12.dp))
                                .background(BlexsyColors.SurfaceContainerHigh)
                                .clickable {
                                    if (isSelf && isOtherActive && remotePlayer != null) {
                                        onResumeRemotePlayback(remotePlayer!!)
                                        onDismiss()
                                    } else {
                                        scope.launch {
                                            BlexsyAccountManager.transferPlayback(dev.id)
                                                .onSuccess {
                                                    if (!isSelf) onTransferredAway()
                                                    onDismiss()
                                                }
                                                .onFailure { feedback = it.message }
                                        }
                                    }
                                }
                                .padding(horizontal = 14.dp, vertical = 12.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(12.dp)
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(9.dp)
                                    .clip(CircleShape)
                                    .background(if (dev.online) BlexsyColors.Primary else BlexsyColors.TextTertiary)
                            )
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = if (isSelf) "${dev.name} (Perangkat ini)" else dev.name,
                                    style = BlexsyTypography.Body.copy(fontWeight = FontWeight.SemiBold),
                                    color = BlexsyColors.TextPrimary,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                                Text(
                                    text = if (dev.online) "Online" else BlexsyAccountRules.formatRelativeUnixTime(dev.lastSeen),
                                    style = BlexsyTypography.Caption,
                                    color = if (dev.online) BlexsyColors.Primary else BlexsyColors.TextSecondary
                                )
                            }
                            Icon(
                                imageVector = IcMonitorSpeaker,
                                contentDescription = null,
                                tint = BlexsyColors.TextSecondary,
                                modifier = Modifier.size(18.dp)
                            )
                        }
                    }
                }

                if (!feedback.isNullOrBlank()) {
                    Text(
                        text = feedback!!,
                        style = BlexsyTypography.Caption,
                        color = BlexsyColors.Danger
                    )
                }
            }
        }
    }
}
