package com.blek.blexsy.ui

import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.DialogProperties

/** Input and rich-content dialog. Callers own actions, validation and dismissal state. */
@Composable
fun BlexsyDialog(
    onDismissRequest: () -> Unit,
    title: String,
    confirmButton: @Composable () -> Unit,
    modifier: Modifier = Modifier,
    dismissButton: (@Composable () -> Unit)? = null,
    icon: (@Composable () -> Unit)? = null,
    properties: DialogProperties = DialogProperties(),
    titleColor: Color = MaterialTheme.colorScheme.onSurface,
    content: (@Composable () -> Unit)? = null
) {
    AlertDialog(
        onDismissRequest = onDismissRequest,
        modifier = modifier,
        title = { Text(title, style = BlexsyTypography.SectionTitle.copy(fontSize = 19.sp), color = titleColor) },
        text = content,
        confirmButton = confirmButton,
        dismissButton = dismissButton,
        icon = icon,
        properties = properties,
        containerColor = MaterialTheme.colorScheme.surfaceContainerHigh,
        shape = RoundedCornerShape(12.dp)
    )
}

/** Message/confirmation alert. Back/outside cancel by default; never confirm an action.
 * Set [dismissible] to false only when explicit acknowledgement is required.
 * Button callbacks must close caller-owned visibility state themselves.
 */
@Composable
fun BlexsyAlertDialog(
    onDismissRequest: () -> Unit,
    title: String,
    message: String,
    confirmButton: @Composable () -> Unit,
    modifier: Modifier = Modifier,
    dismissButton: (@Composable () -> Unit)? = null,
    icon: (@Composable () -> Unit)? = null,
    dismissible: Boolean = true,
    titleColor: Color = MaterialTheme.colorScheme.onSurface
) {
    BlexsyDialog(
        onDismissRequest = { if (dismissible) onDismissRequest() },
        title = title,
        confirmButton = confirmButton,
        modifier = modifier,
        dismissButton = dismissButton,
        icon = icon,
        properties = DialogProperties(
            dismissOnBackPress = dismissible,
            dismissOnClickOutside = dismissible
        ),
        titleColor = titleColor,
        content = {
            Text(
                text = message,
                style = BlexsyTypography.Body,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.verticalScroll(rememberScrollState())
            )
        }
    )
}
