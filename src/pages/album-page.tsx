import { Disc3, Play, Shuffle } from "lucide-react";
import { formatTime } from "@/lib/format-time";
import type { LibrarySnapshot, Track, ScreenRoute, TrackContextMenu, AlbumDetail, AlbumSummary } from "@/types";

interface AlbumPageProps {
  albumDetail: AlbumDetail | null;
  isLoadingDetail: boolean;
  library: Pick<LibrarySnapshot, "saved_albums">;
  currentTrack: Track | null;
  playTrack: (track: Track, contextList?: Track[], title?: string | null) => void;
  pushRoute: (route: ScreenRoute) => void;
  setContextMenu: (menu: TrackContextMenu) => void;
  toggleSaveAlbum: (album: AlbumSummary) => void;
  onArtistClick?: (track: Track) => void;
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

export function AlbumPage({
  albumDetail,
  isLoadingDetail,
  library,
  currentTrack,
  playTrack,
  pushRoute,
  setContextMenu,
  toggleSaveAlbum,
  onArtistClick,
}: AlbumPageProps) {
  if (isLoadingDetail || !albumDetail) {
    return (
      <div style={{ padding: 48, textAlign: "center", color: "var(--text-secondary)" }}>
        Memuat album...
      </div>
    );
  }

  const isSaved = library.saved_albums.some((a) => a.id === albumDetail.id);
  const totalDuration = formatTotalDuration(albumDetail.tracks);

  return (
    <div className="collection-page">
      <section className="collection-hero">
        {albumDetail.image && (
          <img src={albumDetail.image} alt="" aria-hidden="true" className="collection-hero-bg" />
        )}
        <div className="collection-hero-scrim" />

        <div className="collection-hero-content">
          <div className="collection-hero-cover">
            {albumDetail.image ? (
              <img src={albumDetail.image} alt={albumDetail.title} />
            ) : (
              <Disc3 size={48} color="var(--text-tertiary)" />
            )}
          </div>
          <div className="collection-hero-meta">
            <div className="collection-hero-kicker">Album</div>
            <h1 className="collection-hero-title">{albumDetail.title}</h1>
            <div className="collection-hero-stats">
              <button
                type="button"
                className="collection-hero-artist-btn"
                onClick={() => {
                  if (albumDetail.artistId) {
                    pushRoute({ kind: "artist", id: albumDetail.artistId });
                  }
                }}
              >
                {albumDetail.artist}
              </button>
              {albumDetail.year && (
                <>
                  <span className="artist-stat-dot">•</span>
                  <span>{albumDetail.year}</span>
                </>
              )}
              <span className="artist-stat-dot">•</span>
              <span>{albumDetail.tracks.length} lagu</span>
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

      <div className="artist-action-bar">
        {albumDetail.tracks.length > 0 && (
          <>
            <button
              className="artist-play-btn"
              title={`Putar ${albumDetail.title}`}
              aria-label={`Putar ${albumDetail.title}`}
              onClick={() => playTrack(albumDetail.tracks[0], albumDetail.tracks, albumDetail.title)}
            >
              <Play size={22} fill="currentColor" style={{ marginLeft: 2 }} />
            </button>
            <button
              className="artist-shuffle-btn"
              title="Putar Acak"
              aria-label="Putar Acak"
              onClick={() => {
                const shuffled = shuffleTracks(albumDetail.tracks);
                if (shuffled.length > 0) playTrack(shuffled[0], shuffled, `${albumDetail.title} • Acak`);
              }}
            >
              <Shuffle size={18} />
            </button>
          </>
        )}
        <button
          className={`artist-follow-pill ${isSaved ? "following" : ""}`}
          onClick={() =>
            toggleSaveAlbum({
              id: albumDetail.id,
              title: albumDetail.title,
              artist: albumDetail.artist,
              year: albumDetail.year,
              image: albumDetail.image,
              type: "Album",
            })
          }
        >
          {isSaved ? "Tersimpan" : "Simpan Album"}
        </button>
      </div>

      <div className="artist-track-list">
        {albumDetail.tracks.map((t, idx) => {
          const isPlayingThis = currentTrack?.id === t.id;
          return (
            <div
              key={t.id}
              className={`track-tile artist-track-row ${isPlayingThis ? "active" : ""}`}
              onClick={() => playTrack(t, albumDetail.tracks, albumDetail.title)}
              onContextMenu={(e) => {
                e.preventDefault();
                setContextMenu({
                  x: e.clientX,
                  y: e.clientY,
                  track: t,
                  queueContext: albumDetail.tracks,
                });
              }}
            >
              <span className="track-idx-cell">
                <span className="mono track-idx-num">{idx + 1}</span>
                <Play size={13} fill="currentColor" className="track-idx-play" aria-hidden="true" />
              </span>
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
                  <button
                    type="button"
                    className="track-artist-link"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (onArtistClick) onArtistClick(t);
                      else if (t.artistIds?.[0]) pushRoute({ kind: "artist", id: t.artistIds[0] });
                    }}
                  >
                    {t.artist}
                  </button>
                </div>
              </div>
              <span className="mono" style={{ fontSize: 12, color: "var(--text-tertiary)" }}>
                {formatTime(t.durationMs || 0)}
              </span>
            </div>
          );
        })}
      </div>

      {albumDetail.label && (
        <div className="collection-footer-note">{albumDetail.label}</div>
      )}
    </div>
  );
}
