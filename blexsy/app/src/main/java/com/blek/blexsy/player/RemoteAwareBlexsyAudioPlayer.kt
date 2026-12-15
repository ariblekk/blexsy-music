package com.blek.blexsy.player

import com.blek.blexsy.data.BlexsyAccountManager
import com.blek.blexsy.data.BlexsyAccountPlayerSnapshot
import com.blek.blexsy.data.BlexsyAccountRules
import com.blek.blexsy.model.Track
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

/**
 * Routes player actions to the active account device when another device owns
 * playback, so queue, seek, volume, and radio stay shared like Spotify Connect.
 * Falls back to the local player when this device is the owner.
 */
class RemoteAwareBlexsyAudioPlayer(
    private val base: BlexsyAudioPlayer
) : BlexsyAudioPlayer by base {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    private val remote = combine(BlexsyAccountManager.session, BlexsyAccountManager.remotePlayer) { session, snap ->
        snap?.takeIf {
            session != null && it.state != null && it.deviceId != null && it.deviceId != session.deviceId
        }
    }.stateIn(scope, SharingStarted.Eagerly, null)

    private fun snapshot(): BlexsyAccountPlayerSnapshot? = remote.value

    /** True when this device is actually producing audio, ignoring remote mirror state. */
    fun localIsPlaying(): Boolean = base.isPlaying.value

    /** The device-local player that never forwards actions to another device. */
    fun localPlayer(): BlexsyAudioPlayer = base
    private fun fullQueue(snap: BlexsyAccountPlayerSnapshot): List<Track> =
        listOfNotNull(snap.state?.track) + (snap.state?.queue ?: emptyList())

    private fun sendUpcoming(snap: BlexsyAccountPlayerSnapshot, full: List<Track>) {
        val currentId = snap.state?.track?.id
        scope.launch {
            runCatching {
                BlexsyAccountManager.remoteEdit(queue = full.filter { it.id != currentId })
            }
        }
    }

    override val currentTrack: StateFlow<Track?> = combine(base.currentTrack, remote) { local, snap ->
        snap?.state?.track ?: local
    }.stateIn(scope, SharingStarted.Eagerly, base.currentTrack.value)

    override val isPlaying: StateFlow<Boolean> = combine(base.isPlaying, remote) { local, snap ->
        snap?.state?.playing ?: local
    }.stateIn(scope, SharingStarted.Eagerly, base.isPlaying.value)

    override val durationMs: StateFlow<Long> = combine(base.durationMs, remote) { local, snap ->
        snap?.state?.track?.durationMs ?: local
    }.stateIn(scope, SharingStarted.Eagerly, base.durationMs.value)

    override val positionMs: StateFlow<Long> = combine(
        base.positionMs,
        remote,
        flow { while (true) { emit(Unit); delay(500) } }
    ) { local, snap, _ ->
        if (snap != null) BlexsyAccountRules.computeSyncedPositionMs(snap) else local
    }.stateIn(scope, SharingStarted.Eagerly, base.positionMs.value)

    override val queue: StateFlow<List<Track>> = combine(base.queue, remote) { local, snap ->
        snap?.let { fullQueue(it) } ?: local
    }.stateIn(scope, SharingStarted.Eagerly, base.queue.value)

    override val queueSource: StateFlow<QueueSource> = combine(base.queueSource, remote) { local, snap ->
        if (snap?.state?.radioEnabled == true) QueueSource.RADIO else local
    }.stateIn(scope, SharingStarted.Eagerly, base.queueSource.value)

    init {
        // Apply remote edits on this device, then let normal state pushes mirror them back.
        scope.launch {
            var lastRevision = -1L
            BlexsyAccountManager.remotePlayer.collect { snap ->
                val session = BlexsyAccountManager.session.value ?: return@collect
                val state = snap?.state ?: return@collect
                if (snap.deviceId != session.deviceId || snap.revision <= lastRevision) return@collect
                lastRevision = snap.revision
                if (state.remoteRadio && state.radioSeed != null) {
                    base.startRadio(state.radioSeed)
                    if (!base.isPlaying.value) base.resume()
                    return@collect
                }
                if (state.remoteQueue) base.replaceUpcoming(state.queue)
            }
        }
    }

    override fun playAtIndex(index: Int) {
        val snap = snapshot()
        if (snap == null) return base.playAtIndex(index)
        val full = fullQueue(snap)
        val picked = full.getOrNull(index) ?: return
        scope.launch {
            val handled = runCatching {
                BlexsyAccountManager.sendSelectionIfRemote(picked, full.drop(index + 1), upcomingOnly = true)
            }.getOrDefault(false)
            // The owning device went offline: play the picked track locally instead of no-op.
            if (!handled) base.play(picked, full.drop(index + 1))
        }
    }

    override fun togglePlayPause() {
        val snap = snapshot()
        if (snap == null) return base.togglePlayPause()
        scope.launch {
            runCatching { BlexsyAccountManager.setRemotePlaying(snap, snap.state?.playing != true) }
                .onFailure { BlexsyAccountManager.refreshPlayerOnly() }
        }
    }

    override fun pause() {
        val snap = snapshot()
        if (snap == null) return base.pause()
        scope.launch {
            runCatching { BlexsyAccountManager.setRemotePlaying(snap, false) }
                .onFailure { BlexsyAccountManager.refreshPlayerOnly() }
        }
    }

    override fun resume() {
        val snap = snapshot()
        if (snap == null) return base.resume()
        scope.launch {
            runCatching { BlexsyAccountManager.setRemotePlaying(snap, true) }
                .onFailure { BlexsyAccountManager.refreshPlayerOnly() }
        }
    }

    override fun seekTo(positionMs: Long) {
        if (snapshot() != null) return
        base.seekTo(positionMs)
    }

    override fun setVolume(volume: Float) {
        base.setVolume(volume)
    }

    override fun startRadio(seed: Track) {
        val snap = snapshot()
        if (snap == null) return base.startRadio(seed)
        scope.launch {
            val handled = runCatching { BlexsyAccountManager.remoteEdit(radioSeed = seed) }.isSuccess
            if (!handled) base.startRadio(seed)
        }
    }

    override fun next() {
        val snap = snapshot() ?: return base.next()
        val full = fullQueue(snap)
        val upcoming = full.drop(1)
        val picked = upcoming.firstOrNull() ?: return
        scope.launch {
            val handled = runCatching {
                BlexsyAccountManager.sendSelectionIfRemote(picked, upcoming.drop(1), upcomingOnly = true)
            }.getOrDefault(false)
            if (!handled) base.next()
        }
    }

    override fun previous() {
        if (snapshot() != null) return
        base.previous()
    }

    override fun addToQueue(track: Track, isNext: Boolean) {
        val snap = snapshot() ?: return base.addToQueue(track, isNext)
        val full = fullQueue(snap).toMutableList()
        if (isNext) full.add(1, track) else full.add(track)
        sendUpcoming(snap, full)
    }

    override fun appendToQueue(tracks: List<Track>) {
        val snap = snapshot() ?: return base.appendToQueue(tracks)
        sendUpcoming(snap, fullQueue(snap) + tracks)
    }

    override fun replaceUpcoming(tracks: List<Track>) {
        val snap = snapshot() ?: return base.replaceUpcoming(tracks)
        val current = snap.state?.track
        sendUpcoming(snap, listOfNotNull(current) + tracks)
    }

    override fun removeFromQueue(index: Int) {
        val snap = snapshot() ?: return base.removeFromQueue(index)
        val full = fullQueue(snap).toMutableList()
        if (index in 1 until full.size) {
            full.removeAt(index)
            sendUpcoming(snap, full)
        }
    }

    override fun reorderQueue(fromIndex: Int, toIndex: Int) {
        val snap = snapshot() ?: return base.reorderQueue(fromIndex, toIndex)
        val full = fullQueue(snap).toMutableList()
        if (fromIndex <= 0 || toIndex <= 0 || fromIndex >= full.size || toIndex >= full.size) return
        full.add(toIndex, full.removeAt(fromIndex))
        sendUpcoming(snap, full)
    }

    override fun clearUserQueue() {
        if (snapshot() != null) return
        base.clearUserQueue()
    }

    override fun clearQueue() {
        if (snapshot() != null) return
        base.clearQueue()
    }
}
