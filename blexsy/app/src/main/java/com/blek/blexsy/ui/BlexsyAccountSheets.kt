package com.blek.blexsy.ui

import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.blek.blexsy.data.BlexsyAccountManager
import com.blek.blexsy.data.BlexsyAccountSession
import com.blek.blexsy.data.LibraryRepository
import kotlinx.coroutines.launch


@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun BlexsyAuthBottomSheet(
    library: LibraryRepository,
    onDismiss: () -> Unit,
    onSessionChanged: (BlexsyAccountSession) -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var isRegisterMode by remember { mutableStateOf(false) }
    var username by remember { mutableStateOf("") }
    var displayName by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    val deviceName = remember { BlexsyAccountManager.defaultDeviceName() }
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
                text = "Akun Blexsy Cloud",
                style = BlexsyTypography.Title.copy(fontWeight = FontWeight.Bold),
                color = BlexsyColors.TextPrimary
            )
            Text(
                text = "Sinkronkan playlist, lagu disukai, artis favorit, riwayat,.",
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
                label = { Text(if (isRegisterMode) "Password (min 12 byte)" else "Password") },
                placeholder = { Text(if (isRegisterMode) "Minimal 12 byte" else "Masukkan password", color = BlexsyColors.TextTertiary) },
                singleLine = true,
                visualTransformation = PasswordVisualTransformation(),
                colors = fieldColors,
                shape = RoundedCornerShape(12.dp),
                keyboardOptions = KeyboardOptions(
                    keyboardType = KeyboardType.Password,
                    imeAction = ImeAction.Done
                ),
                modifier = Modifier.fillMaxWidth()
            )

            errorMessage?.let { message ->
                BlexsyAlertDialog(
                    onDismissRequest = { errorMessage = null },
                    title = if (isRegisterMode) "Belum bisa membuat akun" else "Belum bisa masuk",
                    message = message,
                    confirmButton = {
                        TextButton(onClick = { errorMessage = null }) { Text("Mengerti") }
                    }
                )
            }

            BlexsyButton(
                text = if (isRegisterMode) "Buat Akun & Masuk" else "Masuk",
                onClick = {
                    errorMessage = null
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
                            Toast.makeText(
                                context,
                                "Tersambung sebagai ${sess.displayName}",
                                Toast.LENGTH_SHORT
                            ).show()
                            onDismiss()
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
}
