import { Heart, Play, Shuffle } from "lucide-react";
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
  const plDescription = !isLocal ? playlistDetail?.description : null;
  const plOwner = !isLocal ? playlistDetail?.owner : "Playlist Lokal";
  const isLikedPlaylist = isLocal && currentRoute.playlist.id === "liked_bangers";

  if (!isLocal && isLoadingDetail && !playlistDetail) {
    return (
      <div style={{ padding: 48, textAlign: "center", color: "var(--text-secondary)" }}>
        Memuat playlist...
      </div>
    );
  }

  const totalDuration = formatTotalDuration(plTracks);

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

      {plTracks.length > 0 && (
        <div className="artist-action-bar">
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
        </div>
      )}

      <div className="artist-track-list">
        {plTracks.map((t, idx) => {
          const isPlayingThis = currentTrack?.id === t.id;
          return (
            <div
              key={`${t.id}-${idx}`}
              className={`track-tile artist-track-row ${isPlayingThis ? "active" : ""}`}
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
