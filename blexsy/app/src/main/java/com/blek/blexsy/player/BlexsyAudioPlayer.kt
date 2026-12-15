package com.blek.blexsy.player

import com.blek.blexsy.model.Track
import kotlinx.coroutines.flow.StateFlow

enum class PlaybackRepeatMode {
    OFF, ALL, ONE
}

enum class QueueSource {
    CONTEXT,
    RADIO
}

interface BlexsyAudioPlayer {
    val currentTrack: StateFlow<Track?>
    val isPlaying: StateFlow<Boolean>
    val isBuffering: StateFlow<Boolean>
    val positionMs: StateFlow<Long>
    val durationMs: StateFlow<Long>
    val queue: StateFlow<List<Track>>
    val repeatMode: StateFlow<PlaybackRepeatMode>
    val queueSource: StateFlow<QueueSource> get() = kotlinx.coroutines.flow.MutableStateFlow(QueueSource.CONTEXT)
    val contextTitle: StateFlow<String?> get() = kotlinx.coroutines.flow.MutableStateFlow(null)
    val currentRadioSeed: Track? get() = null
    var onSpinRecorded: ((Track) -> Unit)?
        get() = null
        set(value) {}

    /** Populate an idle player's resume state without preparing media or starting audio. */
    fun restorePaused(track: Track, queue: List<Track>, positionMs: Long)
    fun play(track: Track, newQueue: List<Track> = listOf(track))
    fun play(track: Track, newQueue: List<Track>, contextTitle: String?) {
        play(track, newQueue)
    }
    /** Play starting at a position, used by device handoff so audio does not start from 0:00. */
    fun play(track: Track, newQueue: List<Track>, contextTitle: String?, startPositionMs: Long) {
        play(track, newQueue, contextTitle)
    }
    fun playAtIndex(index: Int) {
        val q = queue.value
        if (index in q.indices) {
            play(q[index], q.drop(index))
        }
    }
    fun startRadio(seed: Track) {}
    /** Continue an existing radio queue after a handoff without restarting the track. */
    fun adoptRadio(seed: Track) {}
    fun appendToQueue(tracks: List<Track>) {}
    fun addToQueue(track: Track, isNext: Boolean = false) {}
    fun clearUserQueue() {}
    fun togglePlayPause()
    fun pause()
    fun resume()
    fun seekTo(positionMs: Long)
    fun next()
    fun previous()
    fun toggleRepeat()
    fun setSkipSilence(enabled: Boolean) {}
    fun setCrossfadeSeconds(seconds: Int) {}
    fun removeFromQueue(index: Int) {}
    fun reorderQueue(fromIndex: Int, toIndex: Int) {}
    fun clearQueue() {}
    fun setVolume(volume: Float) {}
    /** Replace the upcoming queue without touching the current track or position. */
    fun replaceUpcoming(tracks: List<Track>) {}
}
