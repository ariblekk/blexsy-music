package com.blek.blexsy

import com.blek.blexsy.model.LyricLine
import com.blek.blexsy.model.LyricsClip
import com.blek.blexsy.model.lyricsClip
import com.blek.blexsy.model.withAudioPadding
import com.blek.blexsy.model.sharedLyricWords
import com.blek.blexsy.model.LyricWord
import com.blek.blexsy.model.LyricsExportRatio
import com.blek.blexsy.model.lyricsFrameFit
import com.blek.blexsy.model.lyricsAudioFadeDurationMs
import com.blek.blexsy.model.lyricsHighlightStrength
import com.blek.blexsy.model.lyricsActiveScale
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class LyricsClipTest {
    private val lines = listOf(
        LyricLine(10_000, "one"),
        LyricLine(15_000, "two"),
        LyricLine(21_000, "three")
    )

    @Test fun audioPaddingAddsOneSecondWithoutMovingLyricTiming() {
        val lyrics = LyricsClip(10_000, 21_000)
        assertEquals(LyricsClip(9_000, 22_000), lyrics.withAudioPadding(30_000))
        assertEquals(LyricsClip(0, 22_000), LyricsClip(1_000, 21_000).withAudioPadding(null))
        assertEquals(LyricsClip(9_000, 21_500), lyrics.withAudioPadding(21_500))
        assertEquals(LyricsClip(0, 2_000), LyricsClip(0, 2_000).withAudioPadding(2_000))
        assertEquals(10_000L, lyrics.startMs)
        assertEquals(21_000L, lyrics.endMs)
        assertEquals(0f, lyricsHighlightStrength(lyrics, 7_000), 0.001f)
        assertEquals(0f, lyricsHighlightStrength(lyrics, 23_000), 0.001f)
    }

    @Test fun wordSyncKeepsTextSpacingAndUsesRealWordEnd() {
        val line = LyricLine(10_000, "Hello,  world!", words = listOf(
            LyricWord(10_000, "Hello, ", 10_800), LyricWord(11_000, "world!", 12_000)
        ))
        val words = sharedLyricWords(line, LyricsClip(10_000, 12_000))
        assertEquals(listOf(0 to 6, 8 to 14), words.map { it.start to it.end })
        assertEquals(0f, words[0].progress(9_000), 0.001f)
        assertEquals(0.5f, words[0].progress(10_400), 0.001f)
        assertEquals(1f, words[0].progress(10_900), 0.001f)
        assertEquals(0f, words[1].progress(10_900), 0.001f)
        assertEquals(listOf(0 to 6, 8 to 14), sharedLyricWords(line.copy(words = emptyList()), LyricsClip(10_000, 12_000)).map { it.start to it.end })
        assertEquals(true, sharedLyricWords(line.copy(text = "Different lyrics"), LyricsClip(10_000, 12_000)).isEmpty())
    }

    @Test fun desktopWordFadeUsesEstimatedTimingAndSmoothBoundaries() {
        val clip = LyricsClip(10_000, 14_000)
        val words = sharedLyricWords(LyricLine(10_000, "One  two"), clip)
        assertEquals(listOf(0 to 3, 5 to 8), words.map { it.start to it.end })
        assertEquals(10_000L, words[0].timeMs)
        assertEquals(11_640L, words[1].timeMs)
        assertEquals(0.5f, words[0].progress(10_500), 0.001f)
        assertEquals(0.65f, words[1].alpha(clip, 11_000), 0.001f)
        assertEquals(0.825f, words[1].alpha(clip, 12_140), 0.001f)
        assertEquals(0.65f, words[1].alpha(clip, 14_000), 0.001f)
        assertEquals(0.825f, words[1].alpha(clip, 13_910), 0.001f)
        assertEquals(0.65f, words[0].alpha(clip, 9_999), 0.001f)
        val short = sharedLyricWords(LyricLine(0, "one two"), LyricsClip(0, 100))
        assertEquals(true, short.all { it.endMs <= 100L })
        assertEquals(true, sharedLyricWords(LyricLine(0, "one"), null).isEmpty())
    }

    @Test fun wordHighlightNeverDimsBelowInactiveAndDoesNotLightNextWord() {
        val clip = LyricsClip(10_000, 14_000)
        val words = sharedLyricWords(LyricLine(10_000, "One two", words = listOf(
            LyricWord(10_000, "One", 11_000), LyricWord(12_000, "two", 13_000)
        )), clip)
        for (position in 9_000L..15_000L step 16L) {
            words.forEach { word ->
                assertEquals(true, word.alpha(clip, position) in 0.65f..1f)
            }
        }
        assertEquals(0.825f, words[0].alpha(clip, 10_500), 0.001f)
        assertEquals(0.65f, words[1].alpha(clip, 10_500), 0.001f)
        assertEquals(1f, words[0].alpha(clip, 11_000), 0.001f)
        assertEquals(0.65f, words[1].alpha(clip, 11_000), 0.001f)
    }

    @Test fun ratiosFitWithoutCroppingOrStretching() {
        val story = lyricsFrameFit(1080, 700, LyricsExportRatio.STORY)
        assertEquals(1920, story.height)
        assertEquals(1f, story.scale, 0.001f)
        assertEquals(610f, story.y, 0.001f)
        val square = lyricsFrameFit(1080, 1500, LyricsExportRatio.POST)
        assertEquals(1080, square.height)
        assertEquals(0.72f, square.scale, 0.001f)
        assertEquals(151.2f, square.x, 0.01f)
        assertEquals(1500, lyricsFrameFit(1080, 1500, LyricsExportRatio.ORIGINAL).height)
        assertEquals(400L, lyricsAudioFadeDurationMs(10_000))
        assertEquals(100L, lyricsAudioFadeDurationMs(200))
    }

    @Test fun nextLineBoundsSelection() {
        assertEquals(LyricsClip(10_000, 21_000), lyricsClip(lines, 0..1, 25_000))
    }

    @Test fun knownEndWinsOverNextLine() {
        val timed = lines.toMutableList().apply { this[1] = this[1].copy(sungUntilMs = 19_500) }
        assertEquals(LyricsClip(10_000, 19_500), lyricsClip(timed, 0..1, null))
    }

    @Test fun finalLineUsesSongDurationOnlyWhenKnown() {
        assertEquals(LyricsClip(21_000, 25_000), lyricsClip(lines, 2..2, 25_000))
        assertNull(lyricsClip(lines, 2..2, null))
    }

    @Test fun clampsToSongEnd() {
        val timed = listOf(LyricLine(10_000, "one", sungUntilMs = 30_000))
        assertEquals(LyricsClip(10_000, 25_000), lyricsClip(timed, 0..0, 25_000))
        assertNull(lyricsClip(timed, 0..0, 10_000))
    }

    @Test fun noGuessingForUntimedLyricsOrInvalidSelections() {
        assertNull(lyricsClip(listOf(LyricLine(0, "one"), LyricLine(0, "two")), 0..1, 25_000))
        assertNull(lyricsClip(lines, -1..1, null))
        assertNull(lyricsClip(lines, 0..3, null))
        assertNull(lyricsClip(lines, IntRange.EMPTY, null))
        assertNull(lyricsClip(lines.reversed(), 0..2, null))
        assertNull(lyricsClip(listOf(LyricLine(-1, "one")), 0..0, 25_000))
    }

    @Test fun gapsAreNotLyricsButTheirTimestampCanBoundAudio() {
        val gap = listOf(lines[0], LyricLine(13_000, "", isGap = true), lines[1])
        assertEquals(LyricsClip(10_000, 13_000), lyricsClip(gap, 0..0, null))
        assertNull(lyricsClip(gap, 1..1, null))
    }

    @Test fun highlightUsesAbsoluteSongTimeAndFadesAtBoundaries() {
        val clip = LyricsClip(10_000, 15_000)
        assertEquals(0f, lyricsHighlightStrength(clip, 9_999), 0.001f)
        assertEquals(0f, lyricsHighlightStrength(clip, 10_000), 0.001f)
        assertEquals(0.5f, lyricsHighlightStrength(clip, 10_090), 0.001f)
        assertEquals(1f, lyricsHighlightStrength(clip, 10_180), 0.001f)
        assertEquals(0.5f, lyricsHighlightStrength(clip, 14_910), 0.001f)
        assertEquals(0f, lyricsHighlightStrength(clip, 15_000), 0.001f)
        assertEquals(1f, lyricsHighlightStrength(LyricsClip(0, 20), 10), 0.001f)
    }

    @Test fun activeScaleUsesGentleOnePercentFourHundredMsEasing() {
        val clip = LyricsClip(10_000, 14_000)
        assertEquals(1f, lyricsActiveScale(null, 11_000), 0.00001f)
        assertEquals(1f, lyricsActiveScale(clip, 10_000), 0.00001f)
        assertEquals(1.005f, lyricsActiveScale(clip, 10_200), 0.00001f)
        assertEquals(1.01f, lyricsActiveScale(clip, 10_400), 0.00001f)
        assertEquals(1.005f, lyricsActiveScale(clip, 13_800), 0.00001f)
        assertEquals(1f, lyricsActiveScale(clip, 14_000), 0.00001f)
        for (position in 9_000L..15_000L step 16L) {
            assertEquals(true, lyricsActiveScale(clip, position) in 1f..1.01f)
            assertEquals(true, kotlin.math.abs(lyricsActiveScale(clip, position + 16) - lyricsActiveScale(clip, position)) < 0.001f)
        }
        assertEquals(1.01f, lyricsActiveScale(LyricsClip(0, 20), 10), 0.00001f)
    }

    @Test fun lyricsCanStartAtZero() {
        val zero = listOf(LyricLine(0, "one"), lines[0])
        assertEquals(LyricsClip(0, 10_000), lyricsClip(zero, 0..0, null))
    }
}
