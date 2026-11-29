import { useState } from "react";
import { ArrowDown, ArrowUp, Check, Heart, Pencil, Play, Shuffle, X } from "lucide-react";
import { formatTime } from "@/lib/format-time";
import type { Track, ScreenRoute, TrackContextMenu, PlaylistDetail } from "@/types";

interface PlaylistPageProps {
  currentRoute: Extract<ScreenRoute, { kind: "playlist" }>;
  playlistDetail: PlaylistDetail | null;
  isLoadingDetail: boolean;
  currentTrack: Track | null;
  playTrack: (track: Track, contextList?: Track[], title?: string | null) => void;
  setContextMenu: (menu: TrackContextMenu) => void;
  onArtistClick?: (track: Track) => void;
  onUpdatePlaylist?: (
    playlistId: string,
    patch: { name?: string; description?: string; image?: string | null }
  ) => Promise<void> | void;
  onReorderPlaylistTracks?: (
    playlistId: string,
    fromIndex: number,
    toIndex: number
  ) => Promise<void> | void;
}

function shuffleTracks(tracks: Track[]): Track[] {
  const copy = [...tracks];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function formatTotalDuration(tracks: Track[]): string {
  const totalSec = Math.floor(tracks.reduce((sum, t) => sum + (t.durationMs || 0), 0) / 1000);
  if (totalSec <= 0) return "";
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  return hrs > 0 ? `${hrs} jam ${mins} mnt` : `${Math.max(1, mins)} mnt`;
}

export function PlaylistPage({
  currentRoute,
  playlistDetail,
  isLoadingDetail,
  currentTrack,
  playTrack,
  setContextMenu,
  onArtistClick,
  onUpdatePlaylist,
  onReorderPlaylistTracks,
}: PlaylistPageProps) {
  const isLocal = currentRoute.isLocal;
  const plTitle = isLocal
    ? currentRoute.playlist.name
    : playlistDetail?.name || currentRoute.playlist.name;
  const plTracks = isLocal
    ? currentRoute.playlist.tracks
    : playlistDetail?.tracks || currentRoute.playlist.tracks;
  const plCover = isLocal
    ? currentRoute.playlist.coverImage || plTracks[0]?.image
    : playlistDetail?.image || currentRoute.playlist.coverImage;
  const plDescription = isLocal
    ? currentRoute.playlist.description || null
    : playlistDetail?.description || null;
  const plOwner = !isLocal ? playlistDetail?.owner : currentRoute.playlist.author || "Playlist Lokal";
  const isLikedPlaylist = isLocal && currentRoute.playlist.id === "liked_bangers";
  const canEditPlaylist = isLocal && !isLikedPlaylist;

  const [isEditingMeta, setIsEditingMeta] = useState(false);
  const [editName, setEditName] = useState(plTitle);
  const [editDesc, setEditDesc] = useState(plDescription || "");
  const [editImage, setEditImage] = useState(currentRoute.playlist.coverImage || "");
  const [isSavingMeta, setIsSavingMeta] = useState(false);
  const [dragFromIdx, setDragFromIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

  if (!isLocal && isLoadingDetail && !playlistDetail) {
    return (
      <div style={{ padding: 48, textAlign: "center", color: "var(--text-secondary)" }}>
        Memuat playlist...
      </div>
    );
  }

  const totalDuration = formatTotalDuration(plTracks);

  const openEditMeta = () => {
    setEditName(plTitle);
    setEditDesc(plDescription || "");
    setEditImage(currentRoute.playlist.coverImage || "");
    setIsEditingMeta(true);
  };

  const saveEditMeta = async () => {
    const cleanName = editName.trim();
    if (!cleanName || !onUpdatePlaylist) return;
    setIsSavingMeta(true);
    try {
      await onUpdatePlaylist(currentRoute.playlist.id, {
        name: cleanName,
        description: editDesc.trim(),
        image: editImage.trim() ? editImage.trim() : null,
      });
      setIsEditingMeta(false);
    } finally {
      setIsSavingMeta(false);
    }
  };

  return (
    <div className="collection-page">
      <section className={`collection-hero ${isLikedPlaylist ? "is-liked" : ""}`}>
        {plCover && (
          <img src={plCover} alt="" aria-hidden="true" className="collection-hero-bg" />
        )}
        <div className="collection-hero-scrim" />

        <div className="collection-hero-content">
          <div className={`collection-hero-cover ${isLikedPlaylist && !plCover ? "is-liked" : ""}`}>
            {plCover ? (
              <img src={plCover} alt={plTitle} />
            ) : (
              <Heart size={48} color={isLikedPlaylist ? "#ffffff" : "var(--primary)"} fill={isLikedPlaylist ? "#ffffff" : "none"} />
            )}
          </div>
          <div className="collection-hero-meta">
            <div className="collection-hero-kicker">Playlist</div>
            <h1 className="collection-hero-title">{plTitle}</h1>
            {plDescription && <p className="collection-hero-desc">{plDescription}</p>}
            <div className="collection-hero-stats">
              {plOwner && <span style={{ color: "#ffffff", fontWeight: 600 }}>{plOwner}</span>}
              {plOwner && <span className="artist-stat-dot">•</span>}
              <span>{plTracks.length} lagu</span>
              {totalDuration && (
                <>
                  <span className="artist-stat-dot">•</span>
                  <span>{totalDuration}</span>
                </>
              )}
            </div>
          </div>
        </div>
      </section>

      {isEditingMeta && canEditPlaylist && (
        <div className="playlist-edit-bar">
          <input
            type="text"
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
            placeholder="Nama playlist"
            maxLength={200}
            className="playlist-edit-input"
          />
          <input
            type="text"
            value={editDesc}
            onChange={(e) => setEditDesc(e.target.value)}
            placeholder="Deskripsi (opsional)"
            maxLength={400}
            className="playlist-edit-input"
          />
          <input
            type="url"
            value={editImage}
            onChange={(e) => setEditImage(e.target.value)}
            placeholder="URL gambar sampul HTTPS (kosongkan untuk hapus)"
            className="playlist-edit-input"
          />
          <div className="playlist-edit-actions">
            <button
              type="button"
              className="profile-account-btn primary"
              onClick={saveEditMeta}
              disabled={isSavingMeta || !editName.trim()}
            >
              <Check size={14} />
              <span>{isSavingMeta ? "Menyimpan..." : "Simpan"}</span>
            </button>
            <button
              type="button"
              className="profile-account-btn"
              onClick={() => setIsEditingMeta(false)}
            >
              <X size={14} />
              <span>Batal</span>
            </button>
          </div>
        </div>
      )}

      {(plTracks.length > 0 || (canEditPlaylist && onUpdatePlaylist)) && (
        <div className="artist-action-bar">
          {plTracks.length > 0 && (
            <>
              <button
                className="artist-play-btn"
                title={`Putar ${plTitle}`}
                aria-label={`Putar ${plTitle}`}
                onClick={() => playTrack(plTracks[0], plTracks, plTitle)}
              >
                <Play size={22} fill="currentColor" style={{ marginLeft: 2 }} />
              </button>
              <button
                className="artist-shuffle-btn"
                title="Putar Acak"
                aria-label="Putar Acak"
                onClick={() => {
                  const shuffled = shuffleTracks(plTracks);
                  if (shuffled.length > 0) playTrack(shuffled[0], shuffled, `${plTitle} • Acak`);
                }}
              >
                <Shuffle size={18} />
              </button>
            </>
          )}
          {canEditPlaylist && onUpdatePlaylist && (
            <button
              type="button"
              className="artist-shuffle-btn"
              title="Edit metadata playlist"
              aria-label="Edit metadata playlist"
              onClick={openEditMeta}
            >
              <Pencil size={16} />
            </button>
          )}
        </div>
      )}

      <div className="artist-track-list">
        {plTracks.map((t, idx) => {
          const isPlayingThis = currentTrack?.id === t.id;
          const canDrag = Boolean(canEditPlaylist && onReorderPlaylistTracks && plTracks.length > 1);
          return (
            <div
              key={`${t.id}-${idx}`}
              className={`track-tile artist-track-row ${isPlayingThis ? "active" : ""} ${dragOverIdx === idx && dragFromIdx !== idx ? "is-drag-over" : ""}`}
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
                  onReorderPlaylistTracks?.(currentRoute.playlist.id, from, idx);
                }
              }}
              onDragEnd={() => {
                setDragFromIdx(null);
                setDragOverIdx(null);
              }}
              onClick={() => playTrack(t, plTracks, plTitle)}
              onContextMenu={(e) => {
                e.preventDefault();
                setContextMenu({
                  x: e.clientX,
                  y: e.clientY,
                  track: t,
                  queueContext: plTracks,
                });
              }}
            >
              <span className="track-idx-cell">
                <span className="mono track-idx-num">{idx + 1}</span>
                <Play size={13} fill="currentColor" className="track-idx-play" aria-hidden="true" />
              </span>
              <div className="track-tile-cover" style={{ width: 42, height: 42, minWidth: 42 }}>
                {t.image && <img src={t.image} alt="" />}
                <div className="track-tile-play-overlay">
                  <Play size={15} color="#fff" fill="#fff" />
                </div>
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div
                  style={{
                    fontSize: 14,
                    fontWeight: 600,
                    color: isPlayingThis ? "var(--primary)" : "var(--text-primary)",
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {t.title}
                </div>
                <div className="track-row-sub">
                  {onArtistClick ? (
                    <button
                      type="button"
                      className="track-artist-link"
                      onClick={(e) => {
                        e.stopPropagation();
                        onArtistClick(t);
                      }}
                    >
                      {t.artist}
                    </button>
                  ) : (
                    <span>{t.artist}</span>
                  )}
                </div>
              </div>
              {canEditPlaylist && onReorderPlaylistTracks && plTracks.length > 1 && (
                <div className="playlist-reorder-btns" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    className="icon-btn"
                    title="Pindah ke atas"
                    aria-label="Pindah ke atas"
                    disabled={idx === 0}
                    onClick={() => onReorderPlaylistTracks(currentRoute.playlist.id, idx, idx - 1)}
                  >
                    <ArrowUp size={13} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    title="Pindah ke bawah"
                    aria-label="Pindah ke bawah"
                    disabled={idx === plTracks.length - 1}
                    onClick={() => onReorderPlaylistTracks(currentRoute.playlist.id, idx, idx + 1)}
                  >
                    <ArrowDown size={13} />
                  </button>
                </div>
              )}
              <span className="mono" style={{ fontSize: 12, color: "var(--text-tertiary)" }}>
                {formatTime(t.durationMs || 0)}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
