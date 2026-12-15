package com.blek.blexsy.ui

import android.widget.Toast
import androidx.compose.foundation.layout.size
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.FilledIconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.runtime.*
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import com.blek.blexsy.data.InnerTubeService
import com.blek.blexsy.model.lyricsAudioFadeDurationMs
import com.blek.blexsy.model.LyricsClip
import com.blek.blexsy.model.Track
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import kotlinx.coroutines.ensureActive

@androidx.annotation.OptIn(UnstableApi::class)
@Composable
internal fun LyricsClipPreview(
    track: Track,
    clip: LyricsClip,
    idlePositionMs: Long,
    onBeforePreview: () -> Unit,
    onPositionChanged: (Long) -> Unit
) {
    val context = LocalContext.current
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf(false) }
    var playing by remember { mutableStateOf(false) }
    var hasPreview by remember { mutableStateOf(false) }
    var request by remember { mutableStateOf<kotlinx.coroutines.Job?>(null) }
    val player = remember(context) {
        ExoPlayer.Builder(context)
            .setMediaSourceFactory(DefaultMediaSourceFactory(lyricsAudioSource(context)))
            .build().apply {
                setAudioAttributes(
                    AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build(),
                    true
                )
                setHandleAudioBecomingNoisy(true)
            }
    }
    val reportPosition by rememberUpdatedState(onPositionChanged)
    LaunchedEffect(player, clip, idlePositionMs) {
        reportPosition(idlePositionMs)
        var sampledPosition = -1L
        var sampledAt = 0L
        while (true) {
            withFrameMillis { frameMs ->
                val actualPosition = player.currentPosition.coerceIn(0L, clip.durationMs)
                if (actualPosition != sampledPosition || !player.isPlaying) {
                    sampledPosition = actualPosition
                    sampledAt = frameMs
                }
                val elapsed = if (player.isPlaying) (frameMs - sampledAt).coerceIn(0L, 250L) else 0L
                val position = (actualPosition + elapsed).coerceIn(0L, clip.durationMs)
                val fadeMs = lyricsAudioFadeDurationMs(clip.durationMs)
                player.volume = minOf(position.toFloat() / fadeMs, (clip.durationMs - position).toFloat() / fadeMs).coerceIn(0f, 1f)
                if (hasPreview) reportPosition(clip.startMs + position)
                else reportPosition(idlePositionMs)
            }
        }
    }
    DisposableEffect(player, lifecycle) {
        val listener = object : Player.Listener {
            override fun onIsPlayingChanged(isPlaying: Boolean) { playing = isPlaying }
            override fun onPlaybackStateChanged(state: Int) {
                if (state == Player.STATE_READY || state == Player.STATE_ENDED) busy = false
            }
            override fun onPlayerError(error: PlaybackException) {
                busy = false
                hasPreview = false
                Toast.makeText(context, "Gagal memutar cuplikan. Coba lagi.", Toast.LENGTH_SHORT).show()
            }
        }
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_STOP) {
                request?.cancel()
                busy = false
                player.pause()
            }
        }
        player.addListener(listener)
        lifecycle.addObserver(observer)
        onDispose {
            request?.cancel()
            lifecycle.removeObserver(observer)
            player.removeListener(listener)
            player.release()
        }
    }
    val label = if (busy || playing) "Hentikan cuplikan" else "Preview cuplikan"
    LyricsToolTip(label) {
        FilledIconButton(
            colors = IconButtonDefaults.filledIconButtonColors(
                containerColor = BlexsyColors.Primary,
                contentColor = BlexsyColors.OnPrimary
            ),
            modifier = Modifier.size(48.dp).semantics { contentDescription = label },
            onClick = {
            if (playing || busy) {
                request?.cancel()
                player.stop()
                hasPreview = false
                reportPosition(idlePositionMs)
                busy = false
            } else {
                busy = true
                request = scope.launch {
                    try {
                        val url = InnerTubeService.resolveTrackStream(context, track)
                            ?: error("Audio lagu tidak tersedia.")
                        coroutineContext.ensureActive()
                        onBeforePreview()
                        player.setMediaItem(lyricsAudioItem(url, clip))
                        player.seekTo(0L)
                        hasPreview = true
                        reportPosition(clip.startMs)
                        player.prepare()
                        player.play()
                    } catch (cancelled: CancellationException) {
                        throw cancelled
                    } catch (error: Exception) {
                        busy = false
                        Toast.makeText(context, error.message ?: "Gagal memuat audio.", Toast.LENGTH_SHORT).show()
                    }
                }
            }
        }) {
            if (busy) {
                CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp,
                    color = BlexsyColors.OnPrimary)
            } else {
                Icon(if (playing) IcPause else IcPlay, contentDescription = null,
                    tint = BlexsyColors.OnPrimary)
            }
        }
    }
}
