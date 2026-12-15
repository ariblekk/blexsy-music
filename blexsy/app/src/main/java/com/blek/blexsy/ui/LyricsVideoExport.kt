package com.blek.blexsy.ui

import android.content.ContentValues
import android.content.Context
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import androidx.media3.common.audio.DefaultGainProvider
import androidx.media3.common.audio.GainProcessor
import androidx.media3.transformer.ProgressHolder
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import com.blek.blexsy.model.lyricsAudioFadeDurationMs
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.Clock
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSourceBitmapLoader
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.effect.CanvasOverlay
import androidx.media3.effect.OverlayEffect
import androidx.media3.transformer.Effects
import androidx.media3.transformer.Composition
import androidx.media3.transformer.DefaultAssetLoaderFactory
import androidx.media3.transformer.DefaultDecoderFactory
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.EditedMediaItemSequence
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.Transformer
import com.blek.blexsy.model.LyricsClip
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import java.io.File
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

@androidx.annotation.OptIn(UnstableApi::class)
internal fun lyricsAudioSource(context: Context): DefaultDataSource.Factory = DefaultDataSource.Factory(
    context,
    DefaultHttpDataSource.Factory()
        .setUserAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15")
        .setDefaultRequestProperties(mapOf("Referer" to "https://www.youtube.com/"))
        .setAllowCrossProtocolRedirects(true)
)

@androidx.annotation.OptIn(UnstableApi::class)
internal fun lyricsAudioItem(url: String, clip: LyricsClip): MediaItem = MediaItem.Builder()
    .setUri(url)
    .setClippingConfiguration(
        MediaItem.ClippingConfiguration.Builder()
            .setStartPositionMs(clip.startMs)
            .setEndPositionMs(clip.endMs)
            .build()
    )
    .build()

internal data class LyricsCardRender(
    val bitmap: Bitmap,
    val drawFrame: ((android.graphics.Canvas, Long) -> Unit)? = null
)

/** Animated frames use the same clipped audio timeline, not wall-clock time. */
@androidx.annotation.OptIn(UnstableApi::class)
internal suspend fun exportLyricsVideo(
    context: Context,
    card: LyricsCardRender,
    audioUrl: String,
    clip: LyricsClip,
    onProgress: (Int?) -> Unit
): Uri {
    val bitmap = card.bitmap
    val image = withContext(Dispatchers.IO) { File.createTempFile("lyrics-card-", ".png", context.cacheDir) }
    var transformer: Transformer? = null
    var video: File? = null
    try {
        val outputFile = withContext(Dispatchers.IO) { File.createTempFile("lyrics-video-", ".mp4", context.cacheDir) }
        video = outputFile
        withContext(Dispatchers.IO) {
            // Encoders require aligned dimensions; never stretch or crop the card's text.
            val width = 720
            val height = ((bitmap.height.toLong() * width / bitmap.width).toInt() + 1) / 2 * 2
            val frame = Bitmap.createScaledBitmap(bitmap, width, height, true)
            try {
                image.outputStream().use { check(frame.compress(Bitmap.CompressFormat.PNG, 100, it)) }
            } finally {
                if (frame !== bitmap) frame.recycle()
            }
        }
        val pictureBuilder = EditedMediaItem.Builder(
            MediaItem.Builder().setUri(Uri.fromFile(image)).setMimeType(MimeTypes.IMAGE_PNG)
                .setImageDurationMs(clip.durationMs).build()
        ).setFrameRate(30)
        card.drawFrame?.let { drawFrame ->
            val overlay = object : CanvasOverlay(true) {
                override fun onDraw(canvas: android.graphics.Canvas, presentationTimeUs: Long) {
                    canvas.drawColor(android.graphics.Color.TRANSPARENT, android.graphics.PorterDuff.Mode.CLEAR)
                    canvas.save()
                    canvas.scale(canvas.width.toFloat() / bitmap.width, canvas.height.toFloat() / bitmap.height)
                    drawFrame(canvas, clip.startMs + presentationTimeUs / 1000)
                    canvas.restore()
                }
            }
            pictureBuilder.setEffects(Effects(emptyList(), listOf(OverlayEffect(listOf(overlay)))))
        }
        val picture = pictureBuilder.build()
        val durationUs = clip.durationMs * 1000L
        val fadeUs = lyricsAudioFadeDurationMs(clip.durationMs) * 1000L
        val gain = DefaultGainProvider.Builder(1f)
            .addFadeAt(0L, fadeUs, DefaultGainProvider.FADE_IN_LINEAR)
            .addFadeAt(durationUs - fadeUs, fadeUs, DefaultGainProvider.FADE_OUT_LINEAR)
            .build()
        val audio = EditedMediaItem.Builder(lyricsAudioItem(audioUrl, clip))
            .setRemoveVideo(true)
            .build()
        val composition = Composition.Builder(
            EditedMediaItemSequence.withVideoFrom(listOf(picture)),
            EditedMediaItemSequence.withAudioFrom(listOf(audio))
        ).setEffects(Effects(listOf(GainProcessor(gain)), emptyList())).build()
        withTimeout(180_000L) {
            withContext(Dispatchers.Main.immediate) {
                coroutineScope {
                    val progressJob = launch {
                        val holder = ProgressHolder()
                        while (isActive) {
                            val exporter = transformer
                            if (exporter != null) {
                                onProgress(if (exporter.getProgress(holder) == Transformer.PROGRESS_STATE_AVAILABLE)
                                    holder.progress.coerceIn(0, 99) else null)
                            }
                            delay(250L)
                        }
                    }
                    try {
                suspendCancellableCoroutine<Unit> { continuation ->
                    val loader = DefaultAssetLoaderFactory(
                        context,
                        DefaultDecoderFactory.Builder(context).build(),
                        Clock.DEFAULT,
                        DefaultMediaSourceFactory(lyricsAudioSource(context)),
                        DataSourceBitmapLoader(context)
                    )
                    val exporter = Transformer.Builder(context)
                        .setAssetLoaderFactory(loader)
                        .setVideoMimeType(MimeTypes.VIDEO_H264)
                        .setAudioMimeType(MimeTypes.AUDIO_AAC)
                        .addListener(object : Transformer.Listener {
                            override fun onCompleted(composition: Composition, exportResult: ExportResult) {
                                if (continuation.isActive) {
                                    if (exportResult.channelCount > 0) continuation.resume(Unit)
                                    else continuation.resumeWithException(IllegalStateException("Cuplikan tidak memiliki audio."))
                                }
                            }

                            override fun onError(
                                composition: Composition,
                                exportResult: ExportResult,
                                exportException: ExportException
                            ) {
                                if (continuation.isActive) continuation.resumeWithException(exportException)
                            }
                        }).build()
                    transformer = exporter
                    try {
                        exporter.start(composition, outputFile.absolutePath)
                    } catch (error: Exception) {
                        exporter.cancel()
                        if (continuation.isActive) continuation.resumeWithException(error)
                    }
                }
                    } finally {
                        progressJob.cancel()
                    }
                }
            }
        }
        onProgress(99)
        return withContext(Dispatchers.IO) {
            val job = currentCoroutineContext()
            saveLyricsMedia(context, video = true) { output ->
                outputFile.inputStream().use { input ->
                    val buffer = ByteArray(64 * 1024)
                    while (true) {
                        job.ensureActive()
                        val read = input.read(buffer)
                        if (read < 0) break
                        output.write(buffer, 0, read)
                    }
                }
                job.ensureActive()
            }
        }
    } finally {
        withContext(kotlinx.coroutines.NonCancellable + Dispatchers.Main.immediate) {
            transformer?.cancel()
        }
        withContext(kotlinx.coroutines.NonCancellable + Dispatchers.IO) {
            image.delete()
            video?.delete()
        }
    }
}

/** Publish only complete files; remove pending rows if writing fails. */
internal fun saveLyricsMedia(context: Context, video: Boolean, write: (java.io.OutputStream) -> Unit): Uri {
    val resolver = context.contentResolver
    val collection = if (video) MediaStore.Video.Media.EXTERNAL_CONTENT_URI else MediaStore.Images.Media.EXTERNAL_CONTENT_URI
    val values = ContentValues().apply {
        put(MediaStore.MediaColumns.DISPLAY_NAME, "BLEXSY_LYRICS_${System.currentTimeMillis()}.${if (video) "mp4" else "png"}")
        put(MediaStore.MediaColumns.MIME_TYPE, if (video) "video/mp4" else "image/png")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val directory = if (video) Environment.DIRECTORY_MOVIES else Environment.DIRECTORY_PICTURES
            put(MediaStore.MediaColumns.RELATIVE_PATH, "$directory/Blexsy")
            put(MediaStore.MediaColumns.IS_PENDING, 1)
        }
    }
    val uri = resolver.insert(collection, values) ?: error("Gagal membuat file di galeri.")
    try {
        val output = resolver.openOutputStream(uri) ?: error("Gagal membuka file di galeri.")
        output.use(write)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            check(resolver.update(uri, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null) > 0)
        }
        return uri
    } catch (error: Exception) {
        resolver.delete(uri, null, null)
        throw error
    }
}
