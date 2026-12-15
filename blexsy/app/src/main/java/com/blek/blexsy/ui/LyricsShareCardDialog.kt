package com.blek.blexsy.ui

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.PorterDuff
import android.graphics.PorterDuffXfermode
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import android.text.TextUtils
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.Canvas as ComposeCanvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.asAndroidPath
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.Layout as ComposeLayout
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.core.content.ContextCompat
import androidx.core.content.res.ResourcesCompat
import coil3.compose.AsyncImage
import com.blek.blexsy.R
import com.blek.blexsy.model.lyricsClip
import com.blek.blexsy.model.withAudioPadding
import com.blek.blexsy.model.LyricsClip
import com.blek.blexsy.model.lyricsHighlightStrength
import com.blek.blexsy.model.LyricsExportRatio
import com.blek.blexsy.model.lyricsFrameFit
import androidx.compose.ui.layout.layout
import androidx.compose.ui.unit.Constraints
import com.blek.blexsy.model.SharedLyricsInactiveAlpha
import com.blek.blexsy.model.SharedLyricsActiveScaleBoost
import com.blek.blexsy.model.lyricsActiveScale
import com.blek.blexsy.model.SharedLyricWord
import com.blek.blexsy.model.sharedLyricWords
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.SpanStyle
import android.text.SpannableString
import android.text.Spanned
import android.text.style.CharacterStyle
import android.text.style.UpdateAppearance
import com.blek.blexsy.data.InnerTubeService
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.ensureActive
import com.blek.blexsy.data.BlexsyApiClient
import com.blek.blexsy.model.LyricLine
import com.blek.blexsy.model.Track
import com.blek.blexsy.model.isCatalogArtistId
import com.blek.blexsy.model.toHighResArtwork
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.net.HttpURLConnection
import java.net.URL

private enum class ShareLyricsStep {
    SELECT_LINES,
    CUSTOMIZE_CARD
}

/** Single M3 expressive shape shared by the preview and the exported brand badge. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun brandBadgeShape(): Shape = MaterialShapes.Cookie9Sided.toShape()

/**
 * Color palette option for the Share Lyrics card.
 */
private data class LyricsCardPalette(
    val name: String,
    val cardTop: Color,
    val cardBottom: Color,
    val textColor: Color,
    val secondaryText: Color
)

/**
 * Card background source: solid/gradient color OR an image (Album Artwork, Artist Banner, Artist Profile).
 */
private enum class LyricsCardBgSource(val label: String) {
    COLOR("Warna"),
    ARTWORK("Artwork"),
    ARTIST_BANNER("Banner Artis"),
    ARTIST_PROFILE("Profil Artis")
}

/**
 * Shared lyric typography for preview, PNG and MP4.
 */
private enum class LyricsFontPreset(
    val label: String,
    val letterSpacingSp: TextUnit,
    val canvasLetterSpacing: Float,
    val scaleX: Float,
    val isItalic: Boolean,
    val weight: FontWeight
) {
    KLASIK(
        label = "Klasik",
        letterSpacingSp = (-0.3).sp,
        canvasLetterSpacing = -0.012f,
        scaleX = 1.0f,
        isItalic = false,
        weight = FontWeight.Bold
    ),
    LEBAR(
        label = "Lebar",
        letterSpacingSp = 0.8.sp,
        canvasLetterSpacing = 0.04f,
        scaleX = 1.06f,
        isItalic = false,
        weight = FontWeight.ExtraBold
    ),
    RAMPING(
        label = "Ramping",
        letterSpacingSp = (-0.6).sp,
        canvasLetterSpacing = -0.03f,
        scaleX = 0.90f,
        isItalic = false,
        weight = FontWeight.SemiBold
    ),
    MIRING(
        label = "Miring",
        letterSpacingSp = 0.sp,
        canvasLetterSpacing = 0.0f,
        scaleX = 1.0f,
        isItalic = true,
        weight = FontWeight.Medium
    ),
    TEBAL(
        label = "Tebal",
        letterSpacingSp = (-0.3).sp,
        canvasLetterSpacing = -0.012f,
        scaleX = 1f,
        isItalic = false,
        weight = FontWeight.ExtraBold
    )
}

private val FontFamilyKlasik = FontFamily(
    Font(R.font.sf_pro_display_bold, FontWeight.Bold)
)
private val FontFamilyLebar = FontFamily(
    Font(R.font.sf_pro_display_heavy, FontWeight.ExtraBold),
    Font(R.font.sf_pro_display_bold, FontWeight.Bold)
)
private val FontFamilyRamping = FontFamily(
    Font(R.font.sf_pro_display_semibold, FontWeight.SemiBold)
)
private val FontFamilyMiring = FontFamily(
    Font(R.font.sf_pro_display_medium_italic, FontWeight.Medium, FontStyle.Italic)
)

private fun LyricsFontPreset.composeFontFamily(): FontFamily = when (this) {
    LyricsFontPreset.KLASIK -> FontFamilyKlasik
    LyricsFontPreset.LEBAR -> FontFamilyLebar
    LyricsFontPreset.RAMPING -> FontFamilyRamping
    LyricsFontPreset.MIRING -> FontFamilyMiring
    LyricsFontPreset.TEBAL -> FontFamilyLebar
}

private fun LyricsFontPreset.resolveAndroidTypeface(context: Context): Typeface {
    fun load(resId: Int, fallback: Typeface): Typeface =
        runCatching { ResourcesCompat.getFont(context, resId) }.getOrNull() ?: fallback

    return when (this) {
        LyricsFontPreset.KLASIK -> load(
            R.font.sf_pro_display_bold,
            Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
        )
        LyricsFontPreset.LEBAR, LyricsFontPreset.TEBAL -> load(
            R.font.sf_pro_display_heavy,
            Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
        )
        LyricsFontPreset.RAMPING -> load(
            R.font.sf_pro_display_semibold,
            Typeface.create("sans-serif-condensed", Typeface.BOLD)
        )
        LyricsFontPreset.MIRING -> load(
            R.font.sf_pro_display_medium_italic,
            Typeface.create(Typeface.SERIF, Typeface.BOLD_ITALIC)
        )
    }
}

private fun lyricScaleStep(totalChars: Int): Int = when {
    totalChars <= 55 -> 0
    totalChars <= 115 -> 1
    totalChars <= 185 -> 2
    else -> 3
}

private fun buildPalettes(dominantColor: Color, accent: Color): List<LyricsCardPalette> {
    val base = if (dominantColor == Color.Transparent || dominantColor == BlexsyColors.Background) {
        Color(0xFF474754)
    } else dominantColor
    val readableBase = if (base.luminance() > 0.42f) lerp(base, Color.Black, 0.35f) else lerp(base, Color(0xFF4A4A58), 0.25f)
    val accentBase = if (accent.luminance() > 0.55f) lerp(accent, Color.Black, 0.25f) else accent
    val accentText = if (accentBase.luminance() > 0.5f) Color.Black else Color.White

    return listOf(
        LyricsCardPalette(
            name = "Slate",
            cardTop = lerp(readableBase, Color.White, 0.08f),
            cardBottom = lerp(readableBase, Color.Black, 0.16f),
            textColor = Color.White,
            secondaryText = Color.White.copy(alpha = 0.72f)
        ),
        LyricsCardPalette(
            name = "Deep",
            cardTop = lerp(readableBase, Color.Black, 0.38f),
            cardBottom = lerp(readableBase, Color.Black, 0.64f),
            textColor = Color.White,
            secondaryText = Color.White.copy(alpha = 0.68f)
        ),
        LyricsCardPalette(
            name = "Crimson",
            cardTop = Color(0xFF8C2430),
            cardBottom = Color(0xFF56121A),
            textColor = Color.White,
            secondaryText = Color.White.copy(alpha = 0.74f)
        ),
        LyricsCardPalette(
            name = "Ocean",
            cardTop = Color(0xFF234D73),
            cardBottom = Color(0xFF132D46),
            textColor = Color.White,
            secondaryText = Color.White.copy(alpha = 0.74f)
        ),
        LyricsCardPalette(
            name = "Emerald",
            cardTop = Color(0xFF1C5E48),
            cardBottom = Color(0xFF0E382A),
            textColor = Color.White,
            secondaryText = Color.White.copy(alpha = 0.74f)
        ),
        LyricsCardPalette(
            name = "Purple",
            cardTop = Color(0xFF523878),
            cardBottom = Color(0xFF311F4C),
            textColor = Color.White,
            secondaryText = Color.White.copy(alpha = 0.74f)
        ),
        LyricsCardPalette(
            name = "Accent",
            cardTop = accentBase,
            cardBottom = lerp(accentBase, Color.Black, 0.22f),
            textColor = accentText,
            secondaryText = accentText.copy(alpha = 0.70f)
        ),
        LyricsCardPalette(
            name = "Midnight",
            cardTop = Color(0xFF28282C),
            cardBottom = Color(0xFF18181B),
            textColor = Color.White,
            secondaryText = Color.White.copy(alpha = 0.68f)
        ),
        LyricsCardPalette(
            name = "Light",
            cardTop = Color(0xFFF6F6F9),
            cardBottom = Color(0xFFE6E6EC),
            textColor = Color(0xFF121216),
            secondaryText = Color(0xFF121216).copy(alpha = 0.62f)
        )
    )
}

/**
 * Enforces contiguous (consecutive) line selection in [selectableLines] order (`0..selectableLines.lastIndex`).
 * Users cannot skip a lyric line in the middle:
 * - Tapping a line adjacent to the current range extends the range (up to 5 lines).
 * - Tapping the first or last line of the current range shrinks it (down to 1 line).
 * - Tapping a line inside the range trims the range to end at that line.
 * - Tapping a non-adjacent line resets the selection to start fresh at that line.
 */
private fun updateContiguousSelection(
    currentPositions: IntRange,
    tappedPos: Int,
    maxLines: Int = 5,
    onMaxReached: () -> Unit
): IntRange {
    val first = currentPositions.first
    val last = currentPositions.last
    val count = last - first + 1

    return when {
        // Single selected line tapped again -> keep it selected
        count == 1 && tappedPos == first -> currentPositions
        // Tapped the top edge of a multi-line range -> shrink from top
        tappedPos == first && count > 1 -> (first + 1)..last
        // Tapped the bottom edge of a multi-line range -> shrink from bottom
        tappedPos == last && count > 1 -> first..(last - 1)
        // Tapped immediately above the range -> extend upwards by 1
        tappedPos == first - 1 -> {
            if (count < maxLines) {
                tappedPos..last
            } else {
                onMaxReached()
                currentPositions
            }
        }
        // Tapped immediately below the range -> extend downwards by 1
        tappedPos == last + 1 -> {
            if (count < maxLines) {
                first..tappedPos
            } else {
                onMaxReached()
                currentPositions
            }
        }
        // Tapped inside the range -> trim range to first..tappedPos
        tappedPos in (first + 1) until last -> first..tappedPos
        // Tapped a non-adjacent line (skipping lines) -> if within maxLines from an edge, fill contiguously; otherwise start new range at tappedPos
        else -> tappedPos..tappedPos
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun LyricsShareCardDialog(
    track: Track,
    lines: List<LyricLine>,
    initialLineIndex: Int,
    translatedLines: Map<Int, String> = emptyMap(),
    dominantColor: Color,
    api: BlexsyApiClient? = null,
    onBeforePreview: () -> Unit = {},
    onDismiss: () -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val haptic = rememberBlexsyHaptic()
    // Brand badge uses an M3 expressive shape so the app icon matches the rest of the UI language.
    val brandIconShape = brandBadgeShape()

    val selectableLines = remember(lines) {
        lines.mapIndexedNotNull { index, line ->
            if (!line.isGap && line.text.isNotBlank()) index to line else null
        }
    }

    // Store selection as a contiguous index range into `selectableLines` so lines can NEVER be skipped
    var selectedPosRange by remember(initialLineIndex, selectableLines) {
        val initPos = selectableLines.indexOfFirst { it.first == initialLineIndex }.coerceAtLeast(0)
        // Default: select up to 2 consecutive lines starting from the long-pressed line if available
        val endPos = (initPos + 1).coerceAtMost((selectableLines.size - 1).coerceAtLeast(0))
        mutableStateOf(initPos..endPos)
    }

    var currentStep by remember { mutableStateOf(ShareLyricsStep.CUSTOMIZE_CARD) }

    val hasAnyTranslation = remember(translatedLines) { translatedLines.isNotEmpty() }
    val sharePrefs = remember(context) { context.getSharedPreferences("blexsy_lyrics_share", Context.MODE_PRIVATE) }
    var includeTranslation by remember { mutableStateOf(false) }
    var selectedPaletteIndex by remember { mutableIntStateOf(sharePrefs.getInt("palette", 0).coerceIn(0, 8)) }
    var selectedBgSource by remember {
        mutableStateOf(LyricsCardBgSource.entries.firstOrNull { it.name == sharePrefs.getString("background", null) }
            ?: LyricsCardBgSource.COLOR)
    }
    var selectedFontPreset by remember {
        mutableStateOf(LyricsFontPreset.entries.firstOrNull { it.name == sharePrefs.getString("font", null) }
            ?: LyricsFontPreset.KLASIK)
    }
    var isExporting by remember { mutableStateOf(false) }
    var videoMode by remember { mutableStateOf(false) }
    var exportError by remember { mutableStateOf<String?>(null) }
    var exportRatio by remember {
        mutableStateOf(LyricsExportRatio.entries.firstOrNull { it.name == sharePrefs.getString("ratio", null) }
            ?: LyricsExportRatio.ORIGINAL)
    }
    LaunchedEffect(selectedPaletteIndex, selectedBgSource, selectedFontPreset, exportRatio) {
        sharePrefs.edit().putInt("palette", selectedPaletteIndex)
            .putString("background", selectedBgSource.name)
            .putString("font", selectedFontPreset.name)
            .putString("ratio", exportRatio.name).apply()
    }
    var exportProgress by remember { mutableStateOf<Int?>(null) }
    var exportJob by remember { mutableStateOf<kotlinx.coroutines.Job?>(null) }
    var legacyStorageGranted by remember {
        mutableStateOf(android.os.Build.VERSION.SDK_INT >= 29 || ContextCompat.checkSelfPermission(
            context, android.Manifest.permission.WRITE_EXTERNAL_STORAGE
        ) == android.content.pm.PackageManager.PERMISSION_GRANTED)
    }
    val storagePermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        legacyStorageGranted = granted
        if (!granted) exportError = "Izinkan akses penyimpanan untuk menyimpan hasil share."
    }

    // Fetch artist banner & artist profile avatar in background
    var artistBannerUrl by remember(track.id) { mutableStateOf<String?>(null) }
    var artistProfileUrl by remember(track.id) { mutableStateOf<String?>(null) }

    LaunchedEffect(track.id, api) {
        if (api == null) return@LaunchedEffect
        runCatching {
            val rawRef = track.primaryArtistRef
                ?: track.artistRefs.firstOrNull()?.first
                ?: track.artist.split(",", "&", "feat.", "ft.").firstOrNull()?.trim()
            if (!rawRef.isNullOrBlank()) {
                val resolvedId = if (rawRef.isCatalogArtistId()) rawRef else api.resolveArtistId(rawRef)
                if (!resolvedId.isNullOrBlank()) {
                    val detail = api.artist(resolvedId)
                    artistBannerUrl = (detail.banner ?: detail.gallery.firstOrNull() ?: detail.image)?.toHighResArtwork()
                    artistProfileUrl = (detail.image ?: detail.banner)?.toHighResArtwork()
                }
            }
        }
    }

    val primaryAccent = BlexsyColors.Primary
    val palettes = remember(dominantColor, primaryAccent) { buildPalettes(dominantColor, primaryAccent) }
    val palette = palettes.getOrElse(selectedPaletteIndex) { palettes.first() }

    val cardBgImageUrl: String? = remember(selectedBgSource, track.image, artistBannerUrl, artistProfileUrl) {
        when (selectedBgSource) {
            LyricsCardBgSource.COLOR -> null
            LyricsCardBgSource.ARTWORK -> track.image.toHighResArtwork() ?: track.image
            LyricsCardBgSource.ARTIST_BANNER -> artistBannerUrl ?: track.image.toHighResArtwork() ?: track.image
            LyricsCardBgSource.ARTIST_PROFILE -> artistProfileUrl ?: track.image.toHighResArtwork() ?: track.image
        }
    }

    val chosenLines = remember(selectedPosRange, selectableLines, translatedLines, includeTranslation) {
        if (selectableLines.isEmpty()) emptyList()
        else {
            val safeFirst = selectedPosRange.first.coerceIn(0, selectableLines.lastIndex)
            val safeLast = selectedPosRange.last.coerceIn(safeFirst, selectableLines.lastIndex)
            (safeFirst..safeLast).map { pos ->
                val (origIdx, line) = selectableLines[pos]
                val trans = if (includeTranslation) translatedLines[origIdx] else null
                line.text to trans
            }
        }
    }
    val scaleStep = lyricScaleStep(chosenLines.sumOf { it.first.length })
    val clip = remember(lines, selectableLines, selectedPosRange, track.durationMs) {
        val first = selectableLines.getOrNull(selectedPosRange.first)?.first
        val last = selectableLines.getOrNull(selectedPosRange.last)?.first
        if (first == null || last == null) null else lyricsClip(lines, first..last, track.durationMs)
            ?.withAudioPadding(track.durationMs)
    }
    val lineClips = remember(lines, selectableLines, selectedPosRange, track.durationMs) {
        selectedPosRange.map { position ->
            selectableLines.getOrNull(position)?.first?.let { index ->
                lyricsClip(lines, index..index, track.durationMs)
            }
        }
    }
    val wordTimings = remember(selectableLines, selectedPosRange, lineClips) {
        selectedPosRange.mapIndexed { index, position ->
            selectableLines.getOrNull(position)?.second?.let { sharedLyricWords(it, lineClips.getOrNull(index)) }
                ?: emptyList()
        }
    }
    val previewIdlePositionMs = lineClips.firstOrNull()?.let {
        it.startMs + minOf(180L, it.durationMs / 2)
    } ?: clip?.startMs ?: 0L
    var previewPositionMs by remember(clip, previewIdlePositionMs) { mutableStateOf(previewIdlePositionMs) }
    LaunchedEffect(clip) {
        if (clip == null) videoMode = false
    }

    fun startExport() {
        if (chosenLines.isEmpty() || isExporting || (videoMode && clip == null)) return
        if (!legacyStorageGranted) {
            storagePermission.launch(android.Manifest.permission.WRITE_EXTERNAL_STORAGE)
            return
        }
        haptic.click()
        isExporting = true
        exportProgress = null
        exportError = null
        val exportVideo = videoMode
        val exportClip = clip
        val exportLines = chosenLines
        val exportLineClips = if (exportVideo) lineClips else emptyList()
        val exportWordTimings = if (exportVideo) wordTimings else emptyList()
        val exportPalette = palette
        val exportBackground = cardBgImageUrl
        val exportFont = selectedFontPreset
        val selectedRatio = exportRatio
        exportJob = scope.launch {
            try {
                val audioUrl = if (exportVideo) {
                    requireNotNull(exportClip) { "Timestamp lirik tidak tersedia." }
                    InnerTubeService.resolveTrackStream(context, track)
                        ?: error("Audio lagu tidak tersedia. Coba lagi atau pilih Gambar.")
                } else null
                coroutineContext.ensureActive()
                val card = renderLyricsCard(context, track, exportLines, exportPalette,
                    exportBackground, exportFont, brandIconShape, exportLineClips, exportWordTimings, selectedRatio)
                try {
                    if (exportVideo) {
                        exportLyricsVideo(context, card, requireNotNull(audioUrl), requireNotNull(exportClip)) {
                            exportProgress = it
                        }
                    } else withContext(Dispatchers.IO) {
                        val job = coroutineContext
                        saveLyricsMedia(context, video = false) { output ->
                            job.ensureActive()
                            check(card.bitmap.compress(Bitmap.CompressFormat.PNG, 100, output))
                            job.ensureActive()
                        }
                    }
                } finally {
                    card.bitmap.recycle()
                }
                coroutineContext.ensureActive()
                exportProgress = 100
                Toast.makeText(context, if (exportVideo) "Video disimpan ke galeri" else "Gambar disimpan ke galeri",
                    Toast.LENGTH_SHORT).show()
            } catch (timeout: kotlinx.coroutines.TimeoutCancellationException) {
                exportError = "Ekspor terlalu lama. Periksa koneksi dan coba lagi."
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (error: Exception) {
                exportError = if (exportVideo) "Gagal membuat video. Periksa koneksi/audio dan coba lagi."
                    else "Gagal membuat kartu lirik. Coba lagi."
            } finally {
                isExporting = false
                exportJob = null
            }
        }
    }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(
            usePlatformDefaultWidth = false,
            decorFitsSystemWindows = false
        )
    ) {
        BackHandler {
            if (currentStep == ShareLyricsStep.SELECT_LINES) {
                currentStep = ShareLyricsStep.CUSTOMIZE_CARD
            } else {
                onDismiss()
            }
        }

        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(BlexsyColors.Background)
                .statusBarsPadding()
                .navigationBarsPadding()
        ) {
            AnimatedContent(
                targetState = currentStep,
                transitionSpec = {
                    fadeIn(tween(200)) togetherWith fadeOut(tween(180))
                },
                label = "lyrics_share_step",
                modifier = Modifier.fillMaxSize()
            ) { step ->
                when (step) {
                    ShareLyricsStep.CUSTOMIZE_CARD -> {
                        Column(
                            modifier = Modifier
                                .fillMaxSize()
                                .padding(horizontal = 20.dp),
                            horizontalAlignment = Alignment.CenterHorizontally
                        ) {
                            // Keep whole tabs centered; narrow headers wrap tabs below actions.
                            ComposeLayout(
                                modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
                                content = {
                                Box {
                                    IconButton(
                                        onClick = onDismiss,
                                        modifier = Modifier.size(48.dp)
                                    ) {
                                        Icon(
                                            imageVector = IcArrowLeft,
                                            contentDescription = "Kembali",
                                            tint = Color.White,
                                            modifier = Modifier.size(26.dp)
                                        )
                                    }
                                }

                                // Equal preview slots keep format tabs centered in both modes.
                                Row(
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                Spacer(Modifier.size(48.dp))
                                Row(
                                    modifier = Modifier
                                        .height(48.dp)
                                        .clip(CircleShape)
                                        .background(BlexsyColors.SurfaceElevated)
                                        .border(1.dp, BlexsyColors.Hairline, CircleShape)
                                        .selectableGroup()
                                        .padding(horizontal = 8.dp, vertical = 6.dp),
                                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    listOf("Gambar", "Video").forEachIndexed { index, label ->
                                        val selected = videoMode == (index == 1)
                                        val enabled = !isExporting && (index == 0 || clip != null)
                                        Box(
                                            modifier = Modifier
                                                .clip(CircleShape)
                                                .background(if (selected) BlexsyColors.Primary else Color.Transparent)
                                                .selectable(
                                                    selected = selected,
                                                    enabled = enabled,
                                                    role = Role.Tab,
                                                    onClick = {
                                                        haptic.tick()
                                                        videoMode = index == 1
                                                        exportError = null
                                                    }
                                                )
                                                .padding(horizontal = 12.dp, vertical = 6.dp),
                                            contentAlignment = Alignment.Center
                                        ) {
                                            Text(
                                                text = label,
                                                fontSize = 11.sp,
                                                fontWeight = FontWeight.Bold,
                                                color = when {
                                                    !enabled -> Color.White.copy(alpha = 0.35f)
                                                    selected -> Color.Black
                                                    else -> Color.White.copy(alpha = 0.85f)
                                                }
                                            )
                                        }
                                    }
                                }
                                Box(Modifier.size(48.dp), contentAlignment = Alignment.Center) {
                                    if (videoMode && !isExporting && clip != null) {
                                        key(track.id, clip, currentStep) {
                                            LyricsClipPreview(track, clip, previewIdlePositionMs, onBeforePreview) {
                                                previewPositionMs = it
                                            }
                                        }
                                    }
                                }
                                }
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End)
                                ) {
                                LyricsToolTip("Ganti aspek: ${exportRatio.label}") {
                                TextButton(
                                    onClick = {
                                        haptic.tick()
                                        val ratios = LyricsExportRatio.entries
                                        exportRatio = ratios[(ratios.indexOf(exportRatio) + 1) % ratios.size]
                                    },
                                    enabled = !isExporting,
                                    contentPadding = PaddingValues(horizontal = 8.dp),
                                    shape = CircleShape,
                                    colors = ButtonDefaults.textButtonColors(
                                        containerColor = Color(0xFF282828),
                                        contentColor = Color.White
                                    ),
                                    modifier = Modifier.size(48.dp).semantics {
                                        contentDescription = "Ganti aspek: ${exportRatio.label}"
                                    }
                                ) {
                                    Text(
                                        when (exportRatio) {
                                            LyricsExportRatio.ORIGINAL -> "Asli"
                                            LyricsExportRatio.STORY -> "9:16"
                                            LyricsExportRatio.POST -> "1:1"
                                        },
                                        color = Color.White, fontSize = 11.sp
                                    )
                                }
                                }
                                if (hasAnyTranslation) {
                                    LyricsToolTip("Terjemahan") {
                                    IconToggleButton(
                                        checked = includeTranslation,
                                        enabled = !isExporting,
                                        onCheckedChange = {
                                            haptic.tick()
                                            includeTranslation = it
                                        },
                                        modifier = Modifier.size(48.dp),
                                        colors = IconButtonDefaults.iconToggleButtonColors(
                                            contentColor = Color.White,
                                            checkedContainerColor = BlexsyColors.Primary,
                                            checkedContentColor = BlexsyColors.OnPrimary
                                        )
                                    ) {
                                        Icon(IcTranslate, contentDescription = "Terjemahan")
                                    }
                                    }
                                }
                                }
                                }
                            ) { measurables, constraints ->
                                val loose = constraints.copy(minWidth = 0, minHeight = 0)
                                val back = measurables[0].measure(loose)
                                val tabs = measurables[1].measure(loose)
                                val actions = measurables[2].measure(loose)
                                val gap = 8.dp.roundToPx()
                                val side = maxOf(back.width, actions.width)
                                val inline = tabs.width + 2 * (side + gap) <= constraints.maxWidth
                                val actionHeight = maxOf(back.height, actions.height)
                                val height = if (inline) maxOf(actionHeight, tabs.height)
                                    else actionHeight + gap + tabs.height
                                layout(constraints.maxWidth, height) {
                                    back.placeRelative(0, (actionHeight - back.height) / 2)
                                    actions.placeRelative(constraints.maxWidth - actions.width, (actionHeight - actions.height) / 2)
                                    tabs.placeRelative((constraints.maxWidth - tabs.width) / 2,
                                        if (inline) (height - tabs.height) / 2 else actionHeight + gap)
                                }
                            }
                            if (clip == null) {
                                Text("Video perlu timestamp awal dan akhir lirik.", color = BlexsyColors.TextSecondary)
                            }
                            exportError?.let { Text(it, color = BlexsyColors.Danger) }

                            // Center area: The Spotify-style Lyrics Card
                            Box(
                                modifier = Modifier
                                    .weight(1f)
                                    .fillMaxWidth()
                                    .padding(vertical = 12.dp)
                                    .clipToBounds(),
                                contentAlignment = Alignment.Center
                            ) {
                                SpotifyLyricsCardPreview(
                                    track = track,
                                    lines = chosenLines,
                                    palette = palette,
                                    cardBgImageUrl = cardBgImageUrl,
                                    fontPreset = selectedFontPreset,
                                    scaleStep = scaleStep,
                                    lineClips = if (videoMode) lineClips else emptyList(),
                                    positionMs = previewPositionMs,
                                    wordTimings = wordTimings,
                                    ratio = exportRatio,
                                    onClickCard = {
                                        if (!isExporting) {
                                            haptic.tick()
                                            currentStep = ShareLyricsStep.SELECT_LINES
                                        }
                                    }
                                )
                            }

                            if (isExporting) {
                                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                    val progress = exportProgress
                                    if (progress == null) LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                                    else LinearProgressIndicator(
                                        progress = { progress / 100f }, modifier = Modifier.fillMaxWidth()
                                    )
                                    Text(
                                        if (progress == null) "Menyiapkan ekspor…" else "Mengekspor $progress%",
                                        color = Color.White, fontSize = 12.sp
                                    )
                                    TextButton(onClick = { exportJob?.cancel() }) {
                                        Text("Batal", color = Color.White)
                                    }
                                }
                            }

                            // Background choices share one group; other tools remain separate buttons.
                            Row(
                                modifier = Modifier.fillMaxWidth().padding(top = 8.dp, bottom = 12.dp),
                                horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                            Row(
                                modifier = Modifier.weight(1f, fill = false)
                                    .horizontalScroll(rememberScrollState()),
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Row(
                                    modifier = Modifier.clip(CircleShape)
                                        .background(Color(0xFF282828))
                                        .selectableGroup(),
                                    horizontalArrangement = Arrangement.spacedBy(0.dp),
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                // 1. WARNA (cycles through color palettes & sets BG to COLOR)
                                LyricsToolButton(
                                    label = "warna",
                                    grouped = true,
                                    enabled = !isExporting,
                                    isSelected = selectedBgSource == LyricsCardBgSource.COLOR,
                                    onClick = {
                                        haptic.tick()
                                        if (selectedBgSource != LyricsCardBgSource.COLOR) {
                                            selectedBgSource = LyricsCardBgSource.COLOR
                                        } else {
                                            selectedPaletteIndex = (selectedPaletteIndex + 1) % palettes.size
                                        }
                                    }
                                ) {
                                    Box(
                                        modifier = Modifier
                                            .size(28.dp)
                                            .clip(CircleShape)
                                            .background(Brush.verticalGradient(listOf(palette.cardTop, palette.cardBottom)))
                                            .border(1.5.dp, Color.White.copy(alpha = 0.85f), CircleShape)
                                    )
                                }

                                // 2. GAMBAR (switches to image BG & toggles Artwork / Banner Artis / Profil Artis)
                                LyricsToolButton(
                                    label = "Gambar: ${if (selectedBgSource == LyricsCardBgSource.COLOR) LyricsCardBgSource.ARTWORK.label else selectedBgSource.label}",
                                    grouped = true,
                                    enabled = !isExporting,
                                    isSelected = selectedBgSource != LyricsCardBgSource.COLOR,
                                    onClick = {
                                        haptic.tick()
                                        selectedBgSource = when (selectedBgSource) {
                                            LyricsCardBgSource.ARTWORK -> LyricsCardBgSource.ARTIST_BANNER
                                            LyricsCardBgSource.ARTIST_BANNER -> LyricsCardBgSource.ARTIST_PROFILE
                                            else -> LyricsCardBgSource.ARTWORK
                                        }
                                    }
                                ) {
                                    LandscapeImageToolIcon()
                                }
                                }

                                // 3. TEKS (cycles available font presets)
                                LyricsToolButton(
                                    label = "Font: ${selectedFontPreset.label}",
                                    enabled = !isExporting,
                                    isSelected = false,
                                    onClick = {
                                        haptic.tick()
                                        val allPresets = LyricsFontPreset.entries
                                        val nextIdx = (allPresets.indexOf(selectedFontPreset) + 1) % allPresets.size
                                        selectedFontPreset = allPresets[nextIdx]
                                    }
                                ) {
                                    Box(
                                        modifier = Modifier
                                            .size(26.dp)
                                            .clip(RoundedCornerShape(5.dp))
                                            .background(Color.White),
                                        contentAlignment = Alignment.Center
                                    ) {
                                        Text(
                                            text = "A",
                                            fontFamily = selectedFontPreset.composeFontFamily(),
                                            fontStyle = if (selectedFontPreset.isItalic) FontStyle.Italic else FontStyle.Normal,
                                            fontWeight = FontWeight.ExtraBold,
                                            fontSize = 17.sp,
                                            color = Color(0xFF141418)
                                        )
                                    }
                                }

                                // 4. LIRIK (opens contiguous lyric line selector)
                                LyricsToolButton(
                                    label = "lirik",
                                    enabled = !isExporting,
                                    isSelected = false,
                                    onClick = {
                                        haptic.tick()
                                        currentStep = ShareLyricsStep.SELECT_LINES
                                    }
                                ) {
                                    StickerLyricsToolIcon()
                                }
                            }

                            LyricsToolTip(if (videoMode) "Unduh video" else "Unduh gambar") {
                            FilledIconButton(
                                onClick = { startExport() },
                                enabled = !isExporting && chosenLines.isNotEmpty() && (!videoMode || clip != null),
                                shape = CircleShape,
                                colors = IconButtonDefaults.filledIconButtonColors(
                                    containerColor = BlexsyColors.Primary,
                                    contentColor = BlexsyColors.OnPrimary
                                ),
                                modifier = Modifier.size(60.dp).semantics {
                                    contentDescription = if (videoMode) "Unduh video lirik" else "Unduh gambar lirik"
                                }
                            ) {
                                if (isExporting) {
                                    CircularProgressIndicator(
                                        modifier = Modifier.size(18.dp),
                                        color = Color.Black,
                                        strokeWidth = 2.dp
                                    )
                                } else {
                                    DownloadLyricsIcon()
                                }
                            }
                            }
                            }
                        }
                    }

                    ShareLyricsStep.SELECT_LINES -> {
                        val listState = rememberLazyListState()
                        LaunchedEffect(Unit) {
                            val target = (selectedPosRange.first - 1).coerceAtLeast(0)
                            listState.scrollToItem(target)
                        }

                        val selectedCount = selectedPosRange.last - selectedPosRange.first + 1
                        Column(
                            modifier = Modifier
                                .fillMaxSize()
                                .padding(horizontal = 20.dp)
                        ) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(top = 8.dp, bottom = 12.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                IconButton(
                                    onClick = { currentStep = ShareLyricsStep.CUSTOMIZE_CARD },
                                    modifier = Modifier.size(44.dp)
                                ) {
                                    Icon(
                                        imageVector = IcArrowLeft,
                                        contentDescription = "Kembali",
                                        tint = Color.White,
                                        modifier = Modifier.size(24.dp)
                                    )
                                }
                                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                    Text(
                                        text = "Pilih Lirik Berurutan",
                                        style = BlexsyTypography.Title.copy(
                                            fontSize = 16.sp,
                                            fontWeight = FontWeight.Bold,
                                            color = Color.White
                                        )
                                    )
                                    Text(
                                        text = "$selectedCount dari maks. 5 baris dipilih",
                                        style = BlexsyTypography.Caption.copy(
                                            fontSize = 12.sp,
                                            color = Color.White.copy(alpha = 0.65f)
                                        )
                                    )
                                }
                                Spacer(modifier = Modifier.width(44.dp))
                            }

                            LazyColumn(
                                state = listState,
                                modifier = Modifier
                                    .weight(1f)
                                    .fillMaxWidth(),
                                contentPadding = PaddingValues(vertical = 12.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                itemsIndexed(selectableLines) { pos, (_, line) ->
                                    val isSelected = pos in selectedPosRange
                                    val isAdjacent = pos == selectedPosRange.first - 1 || pos == selectedPosRange.last + 1
                                    Box(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .clip(RoundedCornerShape(14.dp))
                                            .background(
                                                when {
                                                    isSelected -> BlexsyColors.PrimaryDim
                                                    isAdjacent -> Color.White.copy(alpha = 0.05f)
                                                    else -> Color.Transparent
                                                }
                                            )
                                            .border(
                                                width = if (isSelected) 1.5.dp else 1.dp,
                                                color = when {
                                                    isSelected -> BlexsyColors.Primary
                                                    isAdjacent -> Color.White.copy(alpha = 0.15f)
                                                    else -> Color.Transparent
                                                },
                                                shape = RoundedCornerShape(14.dp)
                                            )
                                            .clickable {
                                                haptic.tick()
                                                selectedPosRange = updateContiguousSelection(
                                                    currentPositions = selectedPosRange,
                                                    tappedPos = pos,
                                                    maxLines = 5,
                                                    onMaxReached = {
                                                        Toast.makeText(
                                                            context,
                                                            "Maksimal 5 baris lirik berurutan",
                                                            Toast.LENGTH_SHORT
                                                        ).show()
                                                    }
                                                )
                                            }
                                            .padding(horizontal = 16.dp, vertical = 14.dp)
                                    ) {
                                        Text(
                                            text = line.text,
                                            style = BlexsyTypography.Title.copy(
                                                fontFamily = LyricsFont,
                                                fontSize = 18.sp,
                                                lineHeight = 23.sp,
                                                fontWeight = FontWeight.Bold,
                                                color = if (isSelected) Color.White else Color.White.copy(alpha = 0.42f)
                                            )
                                        )
                                    }
                                }
                            }

                            Box(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(vertical = 20.dp),
                                contentAlignment = Alignment.Center
                            ) {
                                Button(
                                    onClick = {
                                        haptic.click()
                                        currentStep = ShareLyricsStep.CUSTOMIZE_CARD
                                    },
                                    shape = CircleShape,
                                    colors = ButtonDefaults.buttonColors(
                                        containerColor = BlexsyColors.Primary,
                                        contentColor = BlexsyColors.OnPrimary
                                    ),
                                    contentPadding = PaddingValues(horizontal = 36.dp, vertical = 14.dp)
                                ) {
                                    Text(
                                        text = "Lanjut",
                                        fontSize = 16.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = Color.Black
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun DownloadLyricsIcon() {
    ComposeCanvas(Modifier.size(24.dp)) {
        val ink = BlexsyColors.OnPrimary
        val stroke = 2.dp.toPx()
        drawLine(ink, Offset(size.width * 0.5f, size.height * 0.12f), Offset(size.width * 0.5f, size.height * 0.65f), stroke)
        drawLine(ink, Offset(size.width * 0.28f, size.height * 0.44f), Offset(size.width * 0.5f, size.height * 0.65f), stroke)
        drawLine(ink, Offset(size.width * 0.72f, size.height * 0.44f), Offset(size.width * 0.5f, size.height * 0.65f), stroke)
        drawLine(ink, Offset(size.width * 0.18f, size.height * 0.85f), Offset(size.width * 0.82f, size.height * 0.85f), stroke)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun LyricsToolTip(label: String, content: @Composable () -> Unit) {
    TooltipBox(
        positionProvider = TooltipDefaults.rememberTooltipPositionProvider(positioning = TooltipAnchorPosition.Above),
        tooltip = { PlainTooltip { Text(label, style = BlexsyTypography.Caption) } },
        state = rememberTooltipState(),
        content = content
    )
}

@Composable
private fun LyricsToolButton(
    label: String,
    isSelected: Boolean,
    grouped: Boolean = false,
    enabled: Boolean = true,
    onClick: () -> Unit,
    iconContent: @Composable () -> Unit
) {
    LyricsToolTip(label) {
    Box(
        modifier = Modifier
            .size(60.dp)
            .graphicsLayer { alpha = if (enabled) 1f else 0.35f }
            .clip(CircleShape)
            .background(when {
                isSelected -> BlexsyColors.PrimaryDim
                grouped -> Color.Transparent
                else -> Color(0xFF282828)
            })
            .semantics { contentDescription = label }
            .then(if (grouped) Modifier.selectable(
                selected = isSelected, enabled = enabled, role = Role.RadioButton, onClick = onClick
            ) else Modifier.clickable(enabled = enabled, onClick = onClick)),
        contentAlignment = Alignment.Center
    ) {
        iconContent()
    }
    }
}

@Composable
private fun LandscapeImageToolIcon() {
    ComposeCanvas(modifier = Modifier.size(26.dp)) {
        val w = size.width
        val h = size.height
        drawRoundRect(
            color = Color.White,
            topLeft = Offset.Zero,
            size = Size(w, h),
            cornerRadius = CornerRadius(5.dp.toPx(), 5.dp.toPx())
        )
        // Sun dot
        drawCircle(
            color = Color(0xFF141418),
            radius = w * 0.09f,
            center = Offset(w * 0.30f, h * 0.32f)
        )
        // Mountain silhouette
        val mountain = Path().apply {
            moveTo(w * 0.10f, h * 0.82f)
            lineTo(w * 0.42f, h * 0.48f)
            lineTo(w * 0.62f, h * 0.68f)
            lineTo(w * 0.78f, h * 0.52f)
            lineTo(w * 0.92f, h * 0.82f)
            close()
        }
        drawPath(path = mountain, color = Color(0xFF141418))
    }
}

@Composable
private fun StickerLyricsToolIcon() {
    ComposeCanvas(modifier = Modifier.size(26.dp)) {
        val w = size.width
        val h = size.height
        drawRoundRect(
            color = Color.White,
            topLeft = Offset.Zero,
            size = Size(w, h),
            cornerRadius = CornerRadius(6.dp.toPx(), 6.dp.toPx())
        )
        // Eyes
        drawCircle(
            color = Color(0xFF141418),
            radius = w * 0.075f,
            center = Offset(w * 0.34f, h * 0.38f)
        )
        drawCircle(
            color = Color(0xFF141418),
            radius = w * 0.075f,
            center = Offset(w * 0.66f, h * 0.38f)
        )
        // Smile arc
        drawArc(
            color = Color(0xFF141418),
            startAngle = 20f,
            sweepAngle = 140f,
            useCenter = false,
            topLeft = Offset(w * 0.30f, h * 0.38f),
            size = Size(w * 0.40f, h * 0.34f),
            style = Stroke(width = 2.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round)
        )
    }
}

/**
 * Lyrics-first card with a compact footer: app icon | artwork, title and artist.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun SpotifyLyricsCardPreview(
    track: Track,
    lines: List<Pair<String, String?>>,
    palette: LyricsCardPalette,
    cardBgImageUrl: String?,
    fontPreset: LyricsFontPreset,
    scaleStep: Int,
    lineClips: List<LyricsClip?>,
    positionMs: Long,
    wordTimings: List<List<SharedLyricWord>>,
    ratio: LyricsExportRatio,
    onClickCard: () -> Unit
) {
    val brandIconShape = brandBadgeShape()
    val lyricSize = when (scaleStep) {
        0 -> 26.sp
        1 -> 23.sp
        2 -> 20.sp
        else -> 17.5.sp
    }
    val lyricLineHeight = lyricSize * 1.18f
    val translationSize = lyricSize * 0.56f
    val hasImageBg = !cardBgImageUrl.isNullOrBlank()
    val effectiveTextColor = if (hasImageBg) Color.White else palette.textColor
    val effectiveSecondaryColor = if (hasImageBg) Color.White.copy(alpha = 0.78f) else palette.secondaryText

    Box(
        modifier = Modifier
            .widthIn(max = 380.dp)
            .layout { measurable, constraints ->
                // Measure once at a stable design width, then fit the entire frame in the preview slot.
                val content = measurable.measure(Constraints.fixedWidth(320.dp.roundToPx()))
                val scale = minOf(
                    constraints.maxWidth.toFloat() / content.width,
                    if (constraints.hasBoundedHeight) constraints.maxHeight.toFloat() / content.height else 1f
                )
                layout((content.width * scale).toInt(), (content.height * scale).toInt()) {
                    content.placeRelativeWithLayer(0, 0) {
                        scaleX = scale
                        scaleY = scale
                        transformOrigin = TransformOrigin(0f, 0f)
                    }
                }
            }
            .clip(RoundedCornerShape(18.dp))
            .background(Brush.verticalGradient(listOf(palette.cardTop, palette.cardBottom)))
            .clickable(onClick = onClickCard)
            .clipToBounds()
    ) {
        if (hasImageBg) {
            AsyncImage(
                model = cardBgImageUrl,
                contentDescription = null,
                contentScale = ContentScale.Crop,
                modifier = Modifier.matchParentSize()
            )
            Box(
                modifier = Modifier
                    .matchParentSize()
                    .background(
                        Brush.verticalGradient(
                            0.00f to Color.Black.copy(alpha = 0.55f),
                            0.50f to Color.Black.copy(alpha = 0.65f),
                            1.00f to Color.Black.copy(alpha = 0.82f)
                        )
                    )
            )
        }

        if (hasImageBg) {
            ComposeCanvas(Modifier.matchParentSize()) {
                drawIntoCanvas {
                    drawLyricsImageGrain(it.nativeCanvas, size.width, size.height)
                }
            }
        }

        ComposeLayout(
            modifier = Modifier.fillMaxWidth(),
            content = {
            // Lyrics lead; song metadata lives beside the brand in the footer.
            Column(
                modifier = Modifier.fillMaxWidth(),
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                lines.forEachIndexed { index, (lyricText, transText) ->
                    val strength = if (lineClips.isEmpty()) 1f else lineClips.getOrNull(index)?.let {
                        lyricsHighlightStrength(it, positionMs)
                    } ?: 0f
                    val lineAlpha = if (lineClips.isEmpty()) 1f else SharedLyricsInactiveAlpha + (1f - SharedLyricsInactiveAlpha) * strength
                    val activeScale = lyricsActiveScale(lineClips.getOrNull(index), positionMs)
                    val words = wordTimings.getOrNull(index).orEmpty()
                    val lineClip = lineClips.getOrNull(index)
                    val wordActive = lineClip != null && words.isNotEmpty()
                    val annotated = buildAnnotatedString {
                        append(lyricText)
                        if (wordActive) {
                            words.forEach { word ->
                                val alpha = word.alpha(requireNotNull(lineClip), positionMs)
                                addStyle(SpanStyle(color = effectiveTextColor.copy(alpha = effectiveTextColor.alpha * alpha)), word.start, word.end)
                            }
                        }
                    }
                    Text(
                        text = annotated,
                        style = BlexsyTypography.Display.copy(
                            fontFamily = fontPreset.composeFontFamily(),
                            fontStyle = if (fontPreset.isItalic) FontStyle.Italic else FontStyle.Normal,
                            fontSize = lyricSize,
                            lineHeight = lyricLineHeight,
                            fontWeight = fontPreset.weight,
                            letterSpacing = fontPreset.letterSpacingSp,
                            color = effectiveTextColor
                        ),
                        modifier = Modifier
                            .graphicsLayer {
                                alpha = if (wordActive) 1f else lineAlpha
                                scaleX = fontPreset.scaleX * activeScale
                                scaleY = activeScale
                                transformOrigin = TransformOrigin(0f, 0.5f)
                            }
                    )
                    if (!transText.isNullOrBlank()) {
                        Text(
                            text = transText,
                            style = BlexsyTypography.Body.copy(
                                fontFamily = LyricsFont,
                                fontSize = translationSize,
                                lineHeight = translationSize * 1.22f,
                                fontWeight = FontWeight.Medium,
                                color = effectiveSecondaryColor
                            ),
                            modifier = Modifier.graphicsLayer { alpha = lineAlpha }
                        )
                    }
                }
            }

            // Shared footer: brand | artwork + song metadata.
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically
            ) {
                AppLauncherIcon(
                    size = 36.dp,
                    shape = brandIconShape
                )
                Spacer(Modifier.width(12.dp))
                Box(Modifier.width(1.dp).height(24.dp).background(effectiveSecondaryColor.copy(alpha = 0.35f)))
                Spacer(Modifier.width(12.dp))
                CoverImage(url = track.image, size = 36, shapeRadius = 6)
                Spacer(Modifier.width(10.dp))
                Column(Modifier.weight(1f)) {
                    Text(
                        text = track.displayTitle,
                        style = BlexsyTypography.Title.copy(
                            fontSize = 13.sp, lineHeight = 16.sp,
                            fontWeight = FontWeight.Bold, color = effectiveTextColor
                        ),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    Text(
                        text = track.artist,
                        style = BlexsyTypography.Caption.copy(
                            fontSize = 11.sp, lineHeight = 14.sp, color = effectiveSecondaryColor
                        ),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }
            }
        ) { measurables, constraints ->
            val pad = 22.dp.roundToPx()
            val gap = 26.dp.roundToPx()
            val inner = Constraints.fixedWidth((constraints.maxWidth - pad * 2).coerceAtLeast(1))
            val lyrics = measurables[0].measure(inner)
            val footer = measurables[1].measure(inner)
            val naturalHeight = pad * 2 + lyrics.height + gap + footer.height
            val fit = lyricsFrameFit(constraints.maxWidth, naturalHeight, ratio)
            val available = (fit.height - pad * 2 - footer.height - gap).coerceAtLeast(1)
            val lyricScale = minOf(1f, available.toFloat() / lyrics.height.coerceAtLeast(1))
            layout(fit.width, fit.height) {
                lyrics.placeRelativeWithLayer(
                    pad + ((lyrics.width - lyrics.width * lyricScale) / 2f).toInt(),
                    pad + ((available - lyrics.height * lyricScale) / 2f).toInt()
                ) {
                    scaleX = lyricScale
                    scaleY = lyricScale
                    transformOrigin = TransformOrigin(0f, 0f)
                }
                footer.placeRelative(pad, fit.height - pad - footer.height)
            }
        }
    }
}

/**
 * Renders a 1080px-wide card shared by PNG and MP4 export:
 * - Selected lyrics lead, using [fontPreset].
 * - Footer: app icon clipped to [brandShape] | artwork, title and artist.
 */
private suspend fun renderLyricsCard(
    context: Context,
    track: Track,
    lines: List<Pair<String, String?>>,
    palette: LyricsCardPalette,
    cardBgImageUrl: String?,
    fontPreset: LyricsFontPreset,
    brandShape: Shape,
    lineClips: List<LyricsClip?> = emptyList(),
    wordTimings: List<List<SharedLyricWord>> = emptyList(),
    ratio: LyricsExportRatio = LyricsExportRatio.ORIGINAL
): LyricsCardRender = withContext(Dispatchers.IO) {
        val cardWidth = 1080
        val pad = 80
        val rawTextWidth = cardWidth - pad * 2

        fun font(id: Int, fallback: Typeface): Typeface =
            runCatching { ResourcesCompat.getFont(context, id) }.getOrNull() ?: fallback

        val lyricTypeface = fontPreset.resolveAndroidTypeface(context)
        val displayMedium = font(R.font.sf_pro_display_medium, Typeface.DEFAULT)
        val textBold = font(R.font.sf_pro_bold, Typeface.create(Typeface.DEFAULT, Typeface.BOLD))
        val textRegular = font(R.font.sf_pro_regular, Typeface.DEFAULT)

        val lyricSizePx = when (lyricScaleStep(lines.sumOf { it.first.length })) {
            0 -> 86f
            1 -> 74f
            2 -> 64f
            else -> 56f
        }

        val hasImageBg = !cardBgImageUrl.isNullOrBlank()
        val effectiveTextColor = if (hasImageBg) Color.White else palette.textColor
        val effectiveSecondaryColor = if (hasImageBg) Color.White.copy(alpha = 0.78f) else palette.secondaryText

        val lyricPaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            color = effectiveTextColor.toArgb()
            textSize = lyricSizePx
            typeface = lyricTypeface
            letterSpacing = fontPreset.canvasLetterSpacing
            textScaleX = fontPreset.scaleX
        }
        val transPaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            color = effectiveSecondaryColor.toArgb()
            textSize = lyricSizePx * 0.56f
            typeface = displayMedium
        }

        val wordSpans = lines.mapIndexed { index, _ ->
            wordTimings.getOrNull(index).orEmpty().map { word -> word to LyricsWordAlphaSpan() }
        }
        val blocks = lines.mapIndexed { index, (lyric, trans) ->
            val styledLyric = SpannableString(lyric).apply {
                wordSpans[index].forEach { (word, span) ->
                    setSpan(span, word.start, word.end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
                }
            }
            val l = StaticLayout.Builder.obtain(styledLyric, 0, styledLyric.length, lyricPaint, rawTextWidth)
                .setAlignment(Layout.Alignment.ALIGN_NORMAL)
                .setLineSpacing(0f, 1.12f)
                .setIncludePad(false)
                .build()
            val t = trans?.takeIf { it.isNotBlank() }?.let {
                StaticLayout.Builder.obtain(it, 0, it.length, transPaint, rawTextWidth)
                    .setAlignment(Layout.Alignment.ALIGN_NORMAL)
                    .setLineSpacing(0f, 1.1f)
                    .setIncludePad(false)
                    .build()
            }
            l to t
        }

        val blockGap = 24
        val transGap = 10
        var lyricsHeight = 0
        blocks.forEachIndexed { i, (l, t) ->
            lyricsHeight += l.height
            if (t != null) lyricsHeight += transGap + t.height
            if (i < blocks.lastIndex) lyricsHeight += blockGap
        }

        val footerArtSize = 108
        val lyricsToBrandGap = 84
        val brandRowHeight = 108
        val cardHeight = pad + lyricsHeight + lyricsToBrandGap + brandRowHeight + pad

        val cardRect = RectF(0f, 0f, cardWidth.toFloat(), cardHeight.toFloat())
        val radius = 56f

        val fit = lyricsFrameFit(cardWidth, cardHeight, ratio)
        val frameRect = RectF(0f, 0f, fit.width.toFloat(), fit.height.toFloat())
        val bitmap = Bitmap.createBitmap(fit.width, fit.height, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        val trackArtwork = fetchTrackBitmap(track.image.toHighResArtwork() ?: track.image)
        val cardBgBitmap = if (hasImageBg) {
            if (cardBgImageUrl == (track.image.toHighResArtwork() ?: track.image)) {
                trackArtwork
            } else {
                fetchTrackBitmap(cardBgImageUrl) ?: trackArtwork
            }
        } else null

        // 1. Full-bleed Card surface: image background or vertical color gradient (no blank margin outside)
        if (cardBgBitmap != null) {
            val roundedCardImg = createCenterCropRoundedBitmap(
                src = cardBgBitmap,
                targetW = fit.width,
                targetH = fit.height,
                cornerRadius = radius
            )
            canvas.drawBitmap(roundedCardImg, 0f, 0f, null)

            val overlayPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                shader = LinearGradient(
                    0f, 0f, 0f, fit.height.toFloat(),
                    intArrayOf(
                        android.graphics.Color.argb(140, 0, 0, 0),
                        android.graphics.Color.argb(166, 0, 0, 0),
                        android.graphics.Color.argb(209, 0, 0, 0)
                    ),
                    floatArrayOf(0f, 0.5f, 1f),
                    Shader.TileMode.CLAMP
                )
            }
            canvas.drawRoundRect(frameRect, radius, radius, overlayPaint)
            drawLyricsImageGrain(canvas, fit.width.toFloat(), fit.height.toFloat())
            roundedCardImg.recycle()
        } else {
            val cardPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                shader = LinearGradient(
                    0f, 0f, 0f, fit.height.toFloat(),
                    palette.cardTop.toArgb(),
                    palette.cardBottom.toArgb(),
                    Shader.TileMode.CLAMP
                )
            }
            canvas.drawRoundRect(frameRect, radius, radius, cardPaint)
        }

        val availableLyricsHeight = (fit.height - pad * 2 - brandRowHeight - lyricsToBrandGap).coerceAtLeast(1)
        val lyricScale = minOf(1f, availableLyricsHeight.toFloat() / lyricsHeight.coerceAtLeast(1))

        // 2. Lyrics start at the top; footer is drawn after all selected lines.
        val contentX = pad.toFloat()
        fun drawLyrics(target: Canvas, positionMs: Long?) {
            target.save()
            target.translate(
                (rawTextWidth - rawTextWidth * lyricScale) / 2f,
                (availableLyricsHeight - lyricsHeight * lyricScale) / 2f
            )
            target.scale(lyricScale, lyricScale, contentX, pad.toFloat())
            var cursorY = pad.toFloat()
            blocks.forEachIndexed { index, (lyric, translation) ->
                val strength = if (positionMs == null) 1f else lineClips.getOrNull(index)?.let {
                    lyricsHighlightStrength(it, positionMs)
                } ?: 0f
                val lineClip = lineClips.getOrNull(index)
                val wordActive = positionMs != null && lineClip != null && wordSpans[index].isNotEmpty()
                wordSpans[index].forEach { (word, span) ->
                    span.alpha = if (wordActive) word.alpha(requireNotNull(lineClip), requireNotNull(positionMs)) else 1f
                }
                val alpha = if (positionMs == null || wordActive) 1f
                    else SharedLyricsInactiveAlpha + (1f - SharedLyricsInactiveAlpha) * strength
                val activeScale = if (positionMs == null) 1f else lyricsActiveScale(lineClip, positionMs)
                val blockHeight = lyric.height + (translation?.let { transGap + it.height } ?: 0)
                val scalePadding = maxOf(rawTextWidth, lyric.height) * SharedLyricsActiveScaleBoost
                val layer = target.saveLayerAlpha(
                    contentX, cursorY - scalePadding,
                    cardRect.right - pad + scalePadding,
                    cursorY + blockHeight + scalePadding,
                    (alpha * 255).toInt()
                )
                target.translate(contentX, cursorY)
                target.save()
                target.scale(activeScale, activeScale, 0f, lyric.height / 2f)
                lyric.draw(target)
                target.restore()
                if (translation != null) {
                    target.translate(0f, (lyric.height + transGap).toFloat())
                    translation.draw(target)
                }
                target.restoreToCount(layer)
                cursorY += blockHeight + blockGap
            }
            target.restore()
        }
        if (lineClips.isEmpty()) drawLyrics(canvas, null)

        // 4. BOTTOM-LEFT BRAND BADGE: launcher icon clipped to the M3 expressive shape.
        val brandCenterY = frameRect.bottom - pad - brandRowHeight / 2f
        val iconSizePx = footerArtSize
        val iconDensity = Density(context.resources.displayMetrics.density)
        val iconPath = brandShape.toPath(iconSizePx, iconDensity).asAndroidPath()
        val iconBitmap = runCatching {
            val drawable = ContextCompat.getDrawable(context, R.mipmap.ic_launcher_round)
                ?: ContextCompat.getDrawable(context, R.mipmap.ic_launcher)
                ?: context.packageManager.getApplicationIcon(context.applicationInfo)
            val rawBmp = Bitmap.createBitmap(iconSizePx, iconSizePx, Bitmap.Config.ARGB_8888)
            val iconCanvas = Canvas(rawBmp)
            drawable.setBounds(0, 0, iconSizePx, iconSizePx)
            drawable.draw(iconCanvas)
            rawBmp
        }.getOrNull()

        canvas.save()
        canvas.translate(contentX, brandCenterY - iconSizePx / 2f)
        canvas.clipPath(iconPath)
        if (iconBitmap != null) {
            canvas.drawBitmap(iconBitmap, 0f, 0f, null)
        } else {
            val badgePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = effectiveTextColor.toArgb()
            }
            canvas.drawPath(iconPath, badgePaint)
        }
        canvas.restore()

        // Footer separator, artwork and metadata mirror the Compose preview.
        val separatorX = contentX + iconSizePx + 36f
        val separatorPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = effectiveSecondaryColor.copy(alpha = 0.35f).toArgb()
        }
        canvas.drawRect(separatorX, brandCenterY - 36f, separatorX + 3f, brandCenterY + 36f, separatorPaint)
        val artX = separatorX + 3f + 36f
        val artTop = brandCenterY - footerArtSize / 2f
        if (trackArtwork != null) {
            canvas.drawBitmap(createRoundedBitmap(trackArtwork, footerArtSize, 18f), artX, artTop, null)
        } else {
            val placeholder = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = effectiveSecondaryColor.copy(alpha = 0.2f).toArgb()
            }
            canvas.drawRoundRect(RectF(artX, artTop, artX + footerArtSize, artTop + footerArtSize), 18f, 18f, placeholder)
        }
        val titlePaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            color = effectiveTextColor.toArgb()
            textSize = 39f
            typeface = textBold
        }
        val artistPaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            color = effectiveSecondaryColor.toArgb()
            textSize = 33f
            typeface = textRegular
        }
        val metaX = artX + footerArtSize + 30f
        val metaWidth = cardRect.right - pad - metaX
        val titleText = TextUtils.ellipsize(track.displayTitle, titlePaint, metaWidth, TextUtils.TruncateAt.END).toString()
        val artistText = TextUtils.ellipsize(track.artist, artistPaint, metaWidth, TextUtils.TruncateAt.END).toString()
        canvas.drawText(titleText, metaX, brandCenterY - 5f, titlePaint)
        canvas.drawText(artistText, metaX, brandCenterY + 39f, artistPaint)

        LyricsCardRender(bitmap, if (lineClips.isEmpty()) null else { target, positionMs ->
            drawLyrics(target, positionMs)
        })
}

// Draw-only spans keep shaping/wrapping stable while changing each word every video frame.
private class LyricsWordAlphaSpan : CharacterStyle(), UpdateAppearance {
    var alpha = 1f
    override fun updateDrawState(paint: TextPaint) {
        paint.alpha = (paint.alpha * alpha).toInt()
    }
}

// Fixed seed keeps grain still across video frames; noise never covers the lyric glyphs.
private val lyricsImageGrainTile: Bitmap by lazy {
    val random = kotlin.random.Random(0x1A71C)
    val pixels = IntArray(64 * 64) {
        val shade = random.nextInt(256)
        android.graphics.Color.rgb(shade, shade, shade)
    }
    Bitmap.createBitmap(pixels, 64, 64, Bitmap.Config.ARGB_8888)
}

private fun drawLyricsImageGrain(canvas: Canvas, width: Float, height: Float) {
    val shader = android.graphics.BitmapShader(lyricsImageGrainTile, Shader.TileMode.REPEAT, Shader.TileMode.REPEAT)
    shader.setLocalMatrix(Matrix().apply { setScale(width / 540f, width / 540f) })
    val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        this.shader = shader
        alpha = 20
    }
    val radius = width * 56f / 1080f
    canvas.drawRoundRect(RectF(0f, 0f, width, height), radius, radius, paint)
}

private fun createCenterCropRoundedBitmap(
    src: Bitmap,
    targetW: Int,
    targetH: Int,
    cornerRadius: Float
): Bitmap {
    val output = Bitmap.createBitmap(targetW, targetH, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(output)
    val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
    val rect = RectF(0f, 0f, targetW.toFloat(), targetH.toFloat())
    canvas.drawRoundRect(rect, cornerRadius, cornerRadius, paint)
    paint.xfermode = PorterDuffXfermode(PorterDuff.Mode.SRC_IN)

    val scale = maxOf(targetW.toFloat() / src.width.toFloat(), targetH.toFloat() / src.height.toFloat())
    val dx = (targetW - src.width * scale) / 2f
    val dy = (targetH - src.height * scale) / 2f
    val matrix = Matrix().apply {
        postScale(scale, scale)
        postTranslate(dx, dy)
    }
    canvas.drawBitmap(src, matrix, paint)
    return output
}

private fun fetchTrackBitmap(urlStr: String?): Bitmap? {
    if (urlStr.isNullOrBlank()) return null
    return runCatching {
        val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
            connectTimeout = 6_000
            readTimeout = 6_000
            setRequestProperty("User-Agent", "Blexsy/1.0 (Android)")
        }
        conn.inputStream.use { BitmapFactory.decodeStream(it) }
    }.getOrNull()
}

/** Converts a Compose [Shape] outline into a canvas [Path] for clipping the exported icon badge. */
private fun Shape.toPath(sizePx: Int, density: Density): Path {
    val bounds = Size(sizePx.toFloat(), sizePx.toFloat())
    val path = Path()
    when (val outline = createOutline(bounds, LayoutDirection.Ltr, density)) {
        is Outline.Generic -> path.addPath(outline.path)
        is Outline.Rounded -> path.addRoundRect(outline.roundRect)
        is Outline.Rectangle -> path.addRect(outline.rect)
    }
    return path
}

private fun createRoundedBitmap(src: Bitmap, targetSize: Int, cornerRadius: Float): Bitmap {
    val scaled = Bitmap.createScaledBitmap(src, targetSize, targetSize, true)
    val output = Bitmap.createBitmap(targetSize, targetSize, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(output)
    val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    val rect = Rect(0, 0, targetSize, targetSize)
    canvas.drawRoundRect(RectF(rect), cornerRadius, cornerRadius, paint)
    paint.xfermode = PorterDuffXfermode(PorterDuff.Mode.SRC_IN)
    canvas.drawBitmap(scaled, rect, rect, paint)
    return output
}
