import {
  Maximize2,
  Music,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from "lucide-react";
import { Slider } from "@/components/ui/slider";
import { formatTime } from "@/lib/format-time";
import type { LyricsResult, Track } from "@/types";

interface MiniPlayerProps {
  currentTrack: Track | null;
  isPlaying: boolean;
  positionMs: number;
  durationMs: number;
  isMuted: boolean;
  volume: number;
  lyricsData: LyricsResult | null;
  onTogglePlayPause: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onSeek: (ms: number) => void;
  onToggleMute: () => void;
  onExitMiniPlayer: () => void;
}

function getActiveLyricLine(lyricsData: LyricsResult | null, positionMs: number): string | null {
  if (!lyricsData?.lines.length) return null;
  const visible = lyricsData.lines.filter((line) => !line.isGap && line.text.trim().length > 0);
  if (visible.length === 0) return null;
  if (!lyricsData.isSynced) return visible[0].text;
  let active = visible[0].text;
  for (let i = 0; i < visible.length; i++) {
    if (visible[i].timeMs > positionMs + 80) break;
    active = visible[i].text;
  }
  return active;
}

export function MiniPlayer({
  currentTrack,
  isPlaying,
  positionMs,
  durationMs,
  isMuted,
  volume,
  lyricsData,
  onTogglePlayPause,
  onPrevious,
  onNext,
  onSeek,
  onToggleMute,
  onExitMiniPlayer,
}: MiniPlayerProps) {
  const maxSeekMs = Math.max(1000, Math.round(durationMs));
  const clampedPos = Math.min(maxSeekMs, Math.max(0, Math.round(positionMs)));
  const activeLyric = getActiveLyricLine(lyricsData, positionMs);

  return (
    <div className="mini-player-shell" aria-label="Mini Player">
      <div className="mini-player-top" data-tauri-drag-region>
        <div className="mini-player-cover">
          {currentTrack?.image ? (
            <img src={currentTrack.image} alt={currentTrack.title} />
          ) : (
            <Music size={22} color="rgba(255,255,255,0.4)" />
          )}
        </div>
        <div className="mini-player-meta">
          <div className="mini-player-title">{currentTrack?.title || "Blexsy Music"}</div>
          <div className="mini-player-artist">
            {currentTrack?.artist || "Tidak ada lagu diputar"}
          </div>
        </div>
        <button
          type="button"
          className="icon-btn mini-player-expand-btn"
          onClick={onExitMiniPlayer}
          title="Kembali ke jendela penuh"
          aria-label="Kembali ke jendela penuh"
        >
          <Maximize2 size={14} />
        </button>
      </div>

      {activeLyric && (
        <div className="mini-player-lyric" title={activeLyric}>
          {activeLyric}
        </div>
      )}

      <div className="mini-player-progress">
        <span className="mono mini-player-time">{formatTime(clampedPos)}</span>
        <Slider
          className="bottom-bar-slider bottom-progress-slider"
          aria-label="Posisi pemutaran mini player"
          min={0}
          max={maxSeekMs}
          step={500}
          disabled={durationMs <= 0}
          value={[clampedPos]}
          onValueChange={([v]) => onSeek(v)}
        />
        <span className="mono mini-player-time">{formatTime(durationMs)}</span>
      </div>

      <div className="mini-player-controls">
        <button
          type="button"
          className="icon-btn bottom-bar-icon-btn"
          onClick={onToggleMute}
          title={isMuted || volume === 0 ? "Bunyikan (M)" : "Bisukan (M)"}
          aria-label={isMuted || volume === 0 ? "Bunyikan" : "Bisukan"}
        >
          {isMuted || volume === 0 ? <VolumeX size={15} /> : <Volume2 size={15} />}
        </button>
        <div className="mini-player-transport">
          <button
            type="button"
            className="icon-btn bottom-bar-icon-btn"
            onClick={onPrevious}
            title="Sebelumnya"
            aria-label="Sebelumnya"
          >
            <SkipBack size={16} />
          </button>
          <button
            type="button"
            className="bottom-play-btn"
            onClick={onTogglePlayPause}
            title="Putar / Jeda"
            aria-label={isPlaying ? "Jeda" : "Putar"}
          >
            {isPlaying ? (
              <Pause size={15} fill="currentColor" />
            ) : (
              <Play size={15} fill="currentColor" style={{ marginLeft: 2 }} />
            )}
          </button>
          <button
            type="button"
            className="icon-btn bottom-bar-icon-btn"
            onClick={onNext}
            title="Berikutnya"
            aria-label="Berikutnya"
          >
            <SkipForward size={16} />
          </button>
        </div>
        <div style={{ width: 32 }} aria-hidden="true" />
      </div>
    </div>
  );
}
