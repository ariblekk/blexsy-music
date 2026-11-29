import { useState } from "react";
import { Check, Download, GripVertical, Heart, Loader2, Play, Radio, X } from "lucide-react";
import { CoverArt } from "@/components/cover-art";
import { BioHtml } from "@/lib/bio-html";
import type { ArtistDetail, ArtistSummary, LyricsResult, Track, TrackCredits } from "@/types";

interface RightDockProps {
  currentTrack: Track;
  queueSource: string;
  radioSeed: Track | null;
  contextTitle: string | null;
  mode: "NOW_PLAYING" | "QUEUE";
  isFullLyrics: boolean;
  onToggleFullLyrics: () => void;
  onClose: () => void;
  isLiked: boolean;
  onToggleFavorite: () => void;
  isDownloaded: boolean;
  isDownloading: boolean;
  onDownload: () => void;
  onArtist: (id: string) => void;
  onAlbum?: (id: string) => void;
  onTrackArtist?: () => void;
  lyricsData: LyricsResult | null;
  isLoadingLyrics: boolean;
  positionMs: number;
  onSeek: (timeMs: number) => void;
  artistProfile?: ArtistDetail | null;
  isLoadingArtist?: boolean;
  isArtistFollowed?: boolean;
  onToggleFollowArtist?: (artist: ArtistSummary) => void;
  trackCredits?: TrackCredits | null;
  isLoadingCredits?: boolean;
  onOpenCredits?: () => void;
  queue: Track[];
  queueIndex: number;
  isRadioLoading: boolean;
  radioError?: string | null;
  onRefreshRadio: () => void;
  onPlayQueueIndex: (index: number) => void;
  onRemoveQueueIndex: (index: number) => void;
  onReorderQueue?: (fromIndex: number, toIndex: number) => void;
}

const PREVIEW_LINE_COUNT = 5;

function getPreviewLines(lyricsData: LyricsResult | null, positionMs: number) {
  if (!lyricsData?.lines.length) return { items: [], activeIdx: -1 };
  const visible = lyricsData.lines
    .map((line, index) => ({ line, index }))
    .filter(({ line }) => !line.isGap && line.text.trim().length > 0);
  if (visible.length === 0) return { items: [], activeIdx: -1 };

  let activePos = 0;
  if (lyricsData.isSynced) {
    for (let i = 0; i < visible.length; i++) {
      if (visible[i].line.timeMs > positionMs + 80) break;
      activePos = i;
    }
  }
  const start = Math.max(0, Math.min(activePos - 1, visible.length - PREVIEW_LINE_COUNT));
  return {
    items: visible.slice(start, start + PREVIEW_LINE_COUNT),
    activeIdx: lyricsData.isSynced ? visible[activePos].index : -1,
  };
}

export function RightDock({
  currentTrack,
  queueSource,
  radioSeed,
  contextTitle,
  mode,
  isFullLyrics,
  onToggleFullLyrics,
  onClose,
  isLiked,
  onToggleFavorite,
  isDownloaded,
  isDownloading,
  onDownload,
  onArtist,
  onAlbum,
  onTrackArtist,
  lyricsData,
  isLoadingLyrics,
  positionMs,
  onSeek,
  artistProfile = null,
  isLoadingArtist = false,
  isArtistFollowed = false,
  onToggleFollowArtist,
  trackCredits = null,
  isLoadingCredits = false,
  onOpenCredits,
  queue,
  queueIndex,
  isRadioLoading,
  radioError,
  onRefreshRadio,
  onPlayQueueIndex,
  onRemoveQueueIndex,
  onReorderQueue,
}: RightDockProps) {
  const [dragFromIdx, setDragFromIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

  if (mode === "QUEUE") {
    return (
      <aside className="right-dock" aria-label="Panel Antrean">
        <div className="right-dock-header">
          <div className="right-dock-heading">Antrean ({queue.length})</div>
          <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <button
              className="icon-btn"
              style={{ width: 28, height: 28 }}
              onClick={onRefreshRadio}
              title="Start Song Radio"
              aria-label="Start Song Radio"
            >
              <Radio size={14} />
            </button>
            <button
              className="icon-btn"
              style={{ width: 28, height: 28 }}
              onClick={onClose}
              title="Tutup panel antrean"
              aria-label="Tutup panel antrean"
            >
              <X size={15} />
            </button>
          </div>
        </div>

        <div className="right-dock-body">
          <div className="right-dock-queue">
            <div className="right-dock-queue-list">
              {queue.map((qt, idx) => {
                const isCur = idx === queueIndex;
                const canDrag = Boolean(onReorderQueue && queue.length > 1);
                return (
                  <div
                    key={qt.queueEntryId || `${qt.id}-${idx}`}
                    className={`track-tile ${isCur ? "active" : ""} ${dragOverIdx === idx && dragFromIdx !== idx ? "is-drag-over" : ""}`}
                    style={{ padding: "6px 8px", gap: 8 }}
                    draggable={canDrag}
                    onDragStart={(e) => {
                      if (!canDrag) return;
                      setDragFromIdx(idx);
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("text/plain", String(idx));
                    }}
                    onDragOver={(e) => {
                      if (dragFromIdx === null || !canDrag) return;
                      e.preventDefault();
                      e.dataTransfer.dropEffect = "move";
                      if (dragOverIdx !== idx) setDragOverIdx(idx);
                    }}
                    onDrop={(e) => {
                      if (!canDrag) return;
                      e.preventDefault();
                      const from = dragFromIdx ?? Number(e.dataTransfer.getData("text/plain"));
                      setDragFromIdx(null);
                      setDragOverIdx(null);
                      if (Number.isInteger(from) && from !== idx) {
                        onReorderQueue?.(from, idx);
                      }
                    }}
                    onDragEnd={() => {
                      setDragFromIdx(null);
                      setDragOverIdx(null);
                    }}
                    onClick={() => onPlayQueueIndex(idx)}
                  >
                    {canDrag && (
                      <span className="drag-grip-icon" aria-hidden="true" title="Seret untuk urutkan">
                        <GripVertical size={13} />
                      </span>
                    )}
                    <div className="track-tile-cover" style={{ width: 38, height: 38, minWidth: 38 }}>
                      {qt.image && <img src={qt.image} alt="" />}
                      <div className="track-tile-play-overlay">
                        <Play size={14} color="#fff" fill="#fff" />
                      </div>
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          fontSize: 12.5,
                          fontWeight: 600,
                          color: isCur ? "var(--primary)" : "#fff",
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                        }}
                      >
                        {qt.title}
                      </div>
                      <div
                        style={{
                          fontSize: 11.5,
                          color: "var(--text-secondary)",
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                        }}
                      >
                        {qt.artist}
                      </div>
                    </div>
                    {!isCur && (
                      <button
                        className="icon-btn"
                        style={{ width: 24, height: 24 }}
                        aria-label={`Hapus ${qt.title} dari antrean`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onRemoveQueueIndex(idx);
                        }}
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>
                );
              })}
              {isRadioLoading && (
                <div style={{ padding: 10, textAlign: "center", fontSize: 12, color: "var(--text-secondary)" }}>
                  Memuat rekomendasi radio...
                </div>
              )}
              {!isRadioLoading && radioError && (
                <div style={{ padding: 10, textAlign: "center", fontSize: 12, color: "var(--text-secondary)" }}>
                  {radioError}
                </div>
              )}
            </div>
          </div>
        </div>
      </aside>
    );
  }

  const headerLabel =
    queueSource === "RADIO"
      ? `Radio • ${radioSeed?.title || currentTrack.title}`
      : contextTitle || currentTrack.artist;

  const firstArtistId = artistProfile?.id || currentTrack.artistIds?.[0];
  const preview = getPreviewLines(lyricsData, positionMs);
  const artistBanner = artistProfile?.banner || artistProfile?.image || null;
  const artistName = artistProfile?.name || currentTrack.artist;
  const creditRoles = trackCredits?.roles?.slice(0, 3) ?? [];

  return (
    <aside className="right-dock" aria-label="Panel Sedang Diputar">
      <div className="right-dock-header">
        <div className="right-dock-heading" title={headerLabel}>
          {headerLabel}
        </div>
        <button
          className="icon-btn"
          style={{ width: 28, height: 28 }}
          onClick={onClose}
          title="Tutup panel samping"
          aria-label="Tutup panel samping"
        >
          <X size={15} />
        </button>
      </div>

      {/* Track Artwork + Metadata */}
      <div className="right-dock-track">
        <div
          className="right-dock-cover"
          onClick={onToggleFullLyrics}
          title={isFullLyrics ? "Tutup Lirik Penuh" : "Buka Lirik Penuh"}
        >
          <CoverArt src={currentTrack.image} alt={currentTrack.title} />
        </div>
        <div className="right-dock-meta">
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="right-dock-title" onClick={onToggleFullLyrics}>
              {currentTrack.title}
            </div>
            <div
              className="right-dock-artist"
              onClick={() => {
                if (onTrackArtist) onTrackArtist();
                else if (firstArtistId) onArtist(firstArtistId);
              }}
            >
              {currentTrack.artist}
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 2 }}>
            <button
              className={`icon-btn ${isDownloaded ? "active" : ""}`}
              style={{ width: 30, height: 30 }}
              onClick={onDownload}
              disabled={isDownloading}
              title={isDownloading ? "Mengunduh..." : isDownloaded ? "Sudah diunduh (klik untuk buka)" : "Unduh lagu"}
              aria-label={isDownloaded ? "Lagu sudah diunduh" : "Unduh lagu"}
            >
              {isDownloading ? (
                <Loader2 size={15} className="spin-icon" />
              ) : isDownloaded ? (
                <Check size={15} />
              ) : (
                <Download size={15} />
              )}
            </button>
            <button
              className="icon-btn"
              style={{ width: 30, height: 30 }}
              onClick={onToggleFavorite}
              title={isLiked ? "Hapus dari Liked Bangers" : "Simpan ke Liked Bangers"}
              aria-label="Sukai lagu"
            >
              <Heart
                size={16}
                color={isLiked ? "var(--danger)" : "#fff"}
                fill={isLiked ? "var(--danger)" : "none"}
              />
            </button>
          </div>
        </div>
      </div>

      {/* Scrollable Info Cards */}
      <div className="right-dock-body">
        <div className="right-dock-cards">
          {/* 1. Compact Lyrics Preview Card */}
          <section className="right-dock-card right-dock-lyrics-preview" aria-label="Pratinjau lirik">
            <div className="right-dock-card-head">
              <span>Pratinjau Lirik</span>
            </div>
            {isLoadingLyrics ? (
              <div className="right-dock-muted">Memuat lirik...</div>
            ) : preview.items.length === 0 ? (
              <div className="right-dock-muted">Lirik belum tersedia untuk lagu ini.</div>
            ) : (
              <div className="right-dock-preview-lines">
                {preview.items.map(({ line, index }) => {
                  const isCurrent = index === preview.activeIdx;
                  return (
                    <button
                      key={index}
                      type="button"
                      className={`right-dock-preview-line ${isCurrent ? "is-current" : ""}`}
                      onClick={() => {
                        if (lyricsData?.isSynced) onSeek(line.timeMs);
                      }}
                    >
                      {line.text}
                    </button>
                  );
                })}
              </div>
            )}
            <div className="right-dock-lyrics-footer">
              <button
                type="button"
                className="right-dock-more-btn right-dock-lyrics-more"
                onClick={onToggleFullLyrics}
              >
                {isFullLyrics ? "Tutup penuh" : "Tampilkan lebih banyak"}
              </button>
            </div>
          </section>

          {/* 2. Artist Profile Card */}
          <section className="right-dock-card right-dock-artist-card" aria-label="Profil artis">
            {artistBanner ? (
              <div
                className="right-dock-artist-banner"
                style={{ backgroundImage: `url(${artistBanner})` }}
                onClick={() => firstArtistId && onArtist(firstArtistId)}
              >
                <span className="right-dock-banner-tag">Tentang artis</span>
              </div>
            ) : (
              <div className="right-dock-card-head" style={{ padding: "12px 14px 0 14px" }}>
                <span>Tentang artis</span>
              </div>
            )}
            <div className="right-dock-artist-body">
              <div className="right-dock-artist-row">
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div
                    className="right-dock-artist-name"
                    onClick={() => firstArtistId && onArtist(firstArtistId)}
                  >
                    {artistName}
                  </div>
                  {artistProfile?.monthlyListeners ? (
                    <div className="right-dock-muted">
                      {artistProfile.monthlyListeners.toLocaleString("id-ID")} pendengar bulanan
                    </div>
                  ) : isLoadingArtist ? (
                    <div className="right-dock-muted">Memuat profil artis...</div>
                  ) : null}
                </div>
                {firstArtistId && onToggleFollowArtist && (
                  <button
                    className={`right-dock-follow-btn ${isArtistFollowed ? "following" : ""}`}
                    onClick={() =>
                      onToggleFollowArtist({
                        id: firstArtistId,
                        name: artistName,
                        image: artistProfile?.image || currentTrack.image || null,
                      })
                    }
                  >
                    {isArtistFollowed ? "Mengikuti" : "Ikuti"}
                  </button>
                )}
              </div>
              {artistProfile?.biography && (
                <div className="right-dock-artist-bio">
                  <BioHtml
                    html={artistProfile.biography}
                    compact
                    onArtist={onArtist}
                    onAlbum={onAlbum}
                  />
                </div>
              )}
            </div>
          </section>

          {/* 3. Song Credits Card */}
          <section className="right-dock-card" aria-label="Kredit lagu">
            <div className="right-dock-card-head">
              <span>Kredit</span>
              {onOpenCredits && (
                <button className="right-dock-more-btn" onClick={onOpenCredits}>
                  Tampilkan semua
                </button>
              )}
            </div>
            {isLoadingCredits ? (
              <div className="right-dock-muted">Memuat kredit lagu...</div>
            ) : creditRoles.length > 0 ? (
              <div className="right-dock-credits-list">
                {creditRoles.map((role, idx) => (
                  <div key={`${role.title}-${idx}`} className="right-dock-credit-row">
                    <div className="right-dock-credit-people">
                      {role.people.map((p) => p.name).join(", ")}
                    </div>
                    <div className="right-dock-credit-role">{role.title}</div>
                  </div>
                ))}
                {trackCredits?.sources && trackCredits.sources.length > 0 && (
                  <div className="right-dock-credit-source">
                    Sumber: {trackCredits.sources.join(" • ")}
                  </div>
                )}
              </div>
            ) : (
              <div className="right-dock-credits-list">
                <div className="right-dock-credit-row">
                  <div className="right-dock-credit-people">{currentTrack.artist}</div>
                  <div className="right-dock-credit-role">Artis Utama</div>
                </div>
                {currentTrack.album && (
                  <div className="right-dock-credit-row">
                    <div className="right-dock-credit-people">{currentTrack.album}</div>
                    <div className="right-dock-credit-role">Album</div>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      </div>
    </aside>
  );
}
