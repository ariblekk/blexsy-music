import { Check, Download, Heart, Loader2, Music2, X } from "lucide-react";
import { LyricsPanel } from "@/components/lyrics-panel";
import type { LyricsResult, Track } from "@/types";

interface LyricsPageProps {
  track: Track;
  lyricsData: LyricsResult | null;
  loading: boolean;
  positionMs: number;
  isPlaying: boolean;
  showTranslation: boolean;
  translatedLines: Record<number, string>;
  isLiked: boolean;
  isDownloaded: boolean;
  isDownloading: boolean;
  onToggleTranslation: () => void;
  onSeek: (timeMs: number) => void;
  onToast: (message: string) => void;
  onToggleFavorite: () => void;
  onDownload: () => void;
  onArtist: () => void;
  onClose: () => void;
}

export function LyricsPage({
  track,
  lyricsData,
  loading,
  positionMs,
  isPlaying,
  showTranslation,
  translatedLines,
  isLiked,
  isDownloaded,
  isDownloading,
  onToggleTranslation,
  onSeek,
  onToast,
  onToggleFavorite,
  onDownload,
  onArtist,
  onClose,
}: LyricsPageProps) {
  return (
    <div className="full-lyrics-view">
      <div className="full-lyrics-header">
        <div className="full-lyrics-track">
          <div className="full-lyrics-cover">
            {track.image ? (
              <img src={track.image} alt={track.title} />
            ) : (
              <Music2 size={18} color="var(--text-tertiary)" />
            )}
          </div>
          <div style={{ minWidth: 0 }}>
            <div className="full-lyrics-title">{track.title}</div>
            <div
              className="full-lyrics-artist"
              onClick={onArtist}
            >
              {track.artist}
            </div>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
          <button
            className={`icon-btn ${isDownloaded ? "active" : ""}`}
            style={{ width: 34, height: 34 }}
            onClick={onDownload}
            disabled={isDownloading}
            title={isDownloading ? "Mengunduh..." : isDownloaded ? "Sudah diunduh (klik untuk buka)" : "Unduh lagu"}
            aria-label={isDownloaded ? "Lagu sudah diunduh" : "Unduh lagu"}
          >
            {isDownloading ? (
              <Loader2 size={16} className="spin-icon" />
            ) : isDownloaded ? (
              <Check size={16} />
            ) : (
              <Download size={16} />
            )}
          </button>
          <button
            className={`icon-btn ${isLiked ? "active" : ""}`}
            style={{ width: 34, height: 34 }}
            onClick={onToggleFavorite}
            title={isLiked ? "Hapus dari Liked Bangers" : "Simpan ke Liked Bangers"}
            aria-label="Sukai lagu"
          >
            <Heart
              size={17}
              color={isLiked ? "var(--danger)" : "#fff"}
              fill={isLiked ? "var(--danger)" : "none"}
            />
          </button>
          <button
            className="icon-btn"
            style={{ width: 34, height: 34 }}
            onClick={onClose}
            title="Tutup Lirik Penuh"
            aria-label="Tutup Lirik Penuh"
          >
            <X size={18} />
          </button>
        </div>
      </div>

      <div className="full-lyrics-body">
        <LyricsPanel
          trackId={track.id}
          lyricsData={lyricsData}
          loading={loading}
          positionMs={positionMs}
          isPlaying={isPlaying}
          showTranslation={showTranslation}
          translatedLines={translatedLines}
          onToggleTranslation={onToggleTranslation}
          onSeek={onSeek}
          onError={onToast}
          active={true}
        />
      </div>
    </div>
  );
}
