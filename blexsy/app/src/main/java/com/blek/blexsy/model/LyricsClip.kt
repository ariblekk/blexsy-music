package com.blek.blexsy.model

internal data class LyricsClip(val startMs: Long, val endMs: Long) {
    val durationMs: Long get() = endMs - startMs
}

/** Keep lyric timing untouched; pad only the audio/video window. */
internal fun LyricsClip.withAudioPadding(durationMs: Long?): LyricsClip {
    val start = (startMs - 1_000L).coerceAtLeast(0L)
    val end = if (endMs > Long.MAX_VALUE - 1_000L) Long.MAX_VALUE else endMs + 1_000L
    return LyricsClip(start, durationMs?.takeIf { it > 0L }?.let { minOf(end, it) } ?: end)
}

/** Shared by live preview and video frames; fades at real line boundaries, including gaps. */
internal fun lyricsHighlightStrength(clip: LyricsClip, positionMs: Long): Float {
    if (positionMs < clip.startMs || positionMs >= clip.endMs) return 0f
    val fadeMs = minOf(180L, clip.durationMs / 2).coerceAtLeast(1)
    val progress = minOf(positionMs - clip.startMs, clip.endMs - positionMs).toFloat() / fadeMs
    val t = progress.coerceIn(0f, 1f)
    return t * t * (3f - 2f * t)
}

internal const val SharedLyricsInactiveAlpha = 0.65f
internal const val SharedLyricsActiveScaleBoost = 0.01f

/** Longer size easing is independent of word timing; deterministic for preview and MP4. */
internal fun lyricsActiveScale(clip: LyricsClip?, positionMs: Long): Float {
    if (clip == null || positionMs < clip.startMs || positionMs >= clip.endMs) return 1f
    val fadeMs = minOf(400L, clip.durationMs / 2).coerceAtLeast(1L)
    val t = (minOf(positionMs - clip.startMs, clip.endMs - positionMs).toFloat() / fadeMs).coerceIn(0f, 1f)
    val eased = t * t * t * (t * (t * 6f - 15f) + 10f)
    return 1f + SharedLyricsActiveScaleBoost * eased
}

internal data class SharedLyricWord(val start: Int, val end: Int, val timeMs: Long, val endMs: Long) {
    fun progress(positionMs: Long): Float {
        val duration = (endMs - timeMs).coerceAtLeast(60L)
        val fadeMs = if (duration > 1_500L) 1_000L else duration
        return ((positionMs - timeMs).toFloat() / fadeMs).coerceIn(0f, 1f)
    }

    fun alpha(clip: LyricsClip, positionMs: Long): Float {
        return SharedLyricsInactiveAlpha + (1f - SharedLyricsInactiveAlpha) *
            progress(positionMs) * lyricsHighlightStrength(clip, positionMs)
    }
}

/** Preserve real word timing; line-only lyrics use the desktop's character-weighted estimate. */
internal fun sharedLyricWords(line: LyricLine, clip: LyricsClip?): List<SharedLyricWord> {
    if (clip == null || clip.durationMs <= 0L) return emptyList()
    if (line.words.isEmpty()) {
        // ponytail: line-only timing is approximate; provider word timestamps take precedence.
        val tokens = Regex("\\S+").findAll(line.text).toList()
        val chars = tokens.sumOf { it.value.length }.coerceAtLeast(1)
        val duration = minOf(clip.durationMs, (clip.durationMs.coerceIn(1_000L, 7_000L) * 0.82).toLong())
        var timeMs = clip.startMs
        return tokens.map { token ->
            val startMs = timeMs
            timeMs += token.value.length * duration / chars
            SharedLyricWord(token.range.first, token.range.last + 1, startMs, timeMs)
        }
    }
    val result = ArrayList<SharedLyricWord>()
    var cursor = 0
    for ((index, word) in line.words.withIndex()) {
        val text = word.text.trim()
        if (text.isEmpty()) continue
        val start = line.text.indexOf(text, cursor)
        if (start < 0 || line.text.substring(cursor, start).any { !it.isWhitespace() }) return emptyList()
        val endTime = word.endMs?.takeIf { it > word.timeMs }
            ?: line.words.getOrNull(index + 1)?.timeMs?.takeIf { it > word.timeMs }
            ?: clip.endMs
        if (word.timeMs < clip.startMs || word.timeMs >= clip.endMs || endTime <= word.timeMs ||
            (index > 0 && word.timeMs < line.words[index - 1].timeMs)) return emptyList()
        result += SharedLyricWord(start, start + text.length, word.timeMs, minOf(endTime, clip.endMs))
        cursor = start + text.length
    }
    return if (line.text.substring(cursor).any { !it.isWhitespace() }) emptyList() else result
}

/** No guessed timing: unknown last-line end needs the next timestamp or song duration. */
internal fun lyricsClip(lines: List<LyricLine>, selection: IntRange, durationMs: Long?): LyricsClip? {
    if (selection.isEmpty() || selection.first < 0 || selection.last >= lines.size) return null
    val selected = lines.slice(selection).filter { !it.isGap && it.text.isNotBlank() }
    if (selected.isEmpty() || selected.any { it.timeMs < 0 } ||
        selected.zipWithNext().any { (a, b) -> b.timeMs < a.timeMs }) return null
    // Plain lyrics represented by all-zero timestamps have no usable timing.
    if (lines.none { it.timeMs > 0 || it.endMs > it.timeMs }) return null
    val first = selected.first()
    val last = selected.last()
    val nextStart = lines.drop(selection.last + 1).firstOrNull { it.timeMs > last.timeMs }?.timeMs
    val end = if (last.hasKnownEnd && last.endMs > last.timeMs) last.endMs
        else nextStart ?: durationMs?.takeIf { it > last.timeMs } ?: return null
    val boundedEnd = durationMs?.takeIf { it > 0 }?.let { minOf(end, it) } ?: end
    if (boundedEnd <= last.timeMs || boundedEnd <= first.timeMs) return null
    return LyricsClip(first.timeMs, boundedEnd)
}
