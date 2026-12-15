package com.blek.blexsy.model

internal enum class LyricsExportRatio(val label: String, val width: Int, val height: Int) {
    ORIGINAL("Original", 0, 0), STORY("Story 9:16", 9, 16), POST("Post 1:1", 1, 1)
}

internal data class LyricsFrameFit(val width: Int, val height: Int, val scale: Float, val x: Float, val y: Float)

internal fun lyricsFrameFit(width: Int, height: Int, ratio: LyricsExportRatio): LyricsFrameFit {
    require(width > 0 && height > 0)
    val outputHeight = if (ratio == LyricsExportRatio.ORIGINAL) height else width * ratio.height / ratio.width
    val scale = minOf(1f, outputHeight.toFloat() / height)
    return LyricsFrameFit(width, outputHeight, scale, (width - width * scale) / 2f, (outputHeight - height * scale) / 2f)
}

internal fun lyricsAudioFadeDurationMs(durationMs: Long): Long = minOf(400L, durationMs / 2).coerceAtLeast(1L)
