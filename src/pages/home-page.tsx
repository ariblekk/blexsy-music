import { Play, ArrowUp, ArrowDown, Heart, Download, Music2 } from "lucide-react";
import { HorizontalCarousel } from "@/components/horizontal-carousel";
import type { DownloadedTrack, HomeFeedData, LibrarySnapshot, Track, ScreenRoute, TrackContextMenu } from "@/types";

interface HomePageProps {
  homeFeed: HomeFeedData | null;
  library: Pick<LibrarySnapshot, "recent" | "followed_artists"> & Partial<Pick<LibrarySnapshot, "favorites" | "playlists">>;
  downloads?: DownloadedTrack[];
  currentTrack: Track | null;
  playTrack: (track: Track, contextList?: Track[], title?: string | null) => void;
  pushRoute: (route: ScreenRoute) => void;
  setContextMenu: (menu: TrackContextMenu) => void;
  onOpenDownloads?: () => void;
}

interface QuickTile {
  key: string;
  title: string;
  image?: string | null;
  kind: "liked" | "downloads" | "playlist" | "artist" | "track";
  onOpen: () => void;
  onPlay: () => void;
}

export function HomePage({ homeFeed, library, downloads = [], currentTrack, playTrack, pushRoute, setContextMenu, onOpenDownloads }: HomePageProps) {
  const quickTiles: QuickTile[] = [];
  const favorites = library.favorites ?? [];
  const playlists = library.playlists ?? [];

  if (favorites.length > 0) {
    quickTiles.push({
      key: "quick-liked",
      title: "Liked Bangers",
      kind: "liked",
      onOpen: () => pushRoute({ kind: "playlist", isLocal: true, playlist: { id: "liked_bangers", name: "Liked Bangers", tracks: favorites } }),
      onPlay: () => playTrack(favorites[0], favorites, "Liked Bangers"),
    });
  }
  if (downloads.length > 0 && onOpenDownloads) {
    const dlTracks = downloads.map((d) => d.track);
    quickTiles.push({
      key: "quick-downloads",
      title: "Unduhan",
      kind: "downloads",
      onOpen: onOpenDownloads,
      onPlay: () => playTrack(dlTracks[0], dlTracks, "Unduhan"),
    });
  }
  for (const pl of playlists) {
    if (quickTiles.length >= 8) break;
    quickTiles.push({
      key: `quick-pl-${pl.id}`,
      title: pl.name,
      image: pl.coverImage || pl.tracks[0]?.image,
      kind: "playlist",
      onOpen: () => pushRoute({ kind: "playlist", isLocal: true, playlist: pl }),
      onPlay: () => {
        if (pl.tracks.length > 0) playTrack(pl.tracks[0], pl.tracks, pl.name);
        else pushRoute({ kind: "playlist", isLocal: true, playlist: pl });
      },
    });
  }
  for (const ar of library.followed_artists) {
    if (quickTiles.length >= 8) break;
    quickTiles.push({
      key: `quick-ar-${ar.id}`,
      title: ar.name,
      image: ar.image,
      kind: "artist",
      onOpen: () => pushRoute({ kind: "artist", id: ar.id }),
      onPlay: () => pushRoute({ kind: "artist", id: ar.id }),
    });
  }
  for (const track of library.recent) {
    if (quickTiles.length >= 8) break;
    quickTiles.push({
      key: `quick-tr-${track.id}`,
      title: track.title,
      image: track.image,
      kind: "track",
      onOpen: () => playTrack(track, library.recent, "Baru Saja Didengar"),
      onPlay: () => playTrack(track, library.recent, "Baru Saja Didengar"),
    });
  }

  return (
    <div className="home-page">
      {/* 2x4 Quick-Access Grid (real user items only) */}
      {quickTiles.length > 0 && (
        <div className="quick-access-grid">
          {quickTiles.map((tile) => (
            <div key={tile.key} className="quick-access-tile" onClick={tile.onOpen}>
              <div className={`quick-access-thumb ${tile.kind}`}>
                {tile.kind === "liked" ? (
                  <Heart size={20} color="#fff" fill="#fff" />
                ) : tile.kind === "downloads" ? (
                  <Download size={20} color="#0a0a0c" />
                ) : tile.image ? (
                  <img src={tile.image} alt="" />
                ) : (
                  <Music2 size={20} color="var(--text-tertiary)" />
                )}
              </div>
              <div className="quick-access-title">{tile.title}</div>
              <span
                className="quick-access-play"
                role="button"
                tabIndex={-1}
                aria-label={`Putar ${tile.title}`}
                onClick={(e) => {
                  e.stopPropagation();
                  tile.onPlay();
                }}
              >
                <Play size={15} fill="currentColor" />
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Baru Saja Didengar */}
      {library.recent.length > 0 && (
        <HorizontalCarousel
          kicker="PUTAR ULANG"
          title="Baru Saja Didengar"
          actionLabel="Putar Semua"
          onAction={() =>
            playTrack(library.recent[0], library.recent, "Baru Saja Didengar")
          }
        >
          {library.recent.slice(0, 12).map((track) => (
            <div
              key={`recent-${track.id}`}
              className="media-card"
              onClick={() =>
                playTrack(track, library.recent, "Baru Saja Didengar")
              }
              onContextMenu={(e) => {
                e.preventDefault();
                setContextMenu({
                  x: e.clientX,
                  y: e.clientY,
                  track,
                  queueContext: library.recent,
                });
              }}
            >
              <div className="media-card-cover">
                {track.image && <img src={track.image} alt={track.title} />}
              </div>
              <div className="media-card-body">
                <div
                  className={`media-card-title ${currentTrack?.id === track.id ? "playing" : ""}`}
                >
                  {track.title}
                </div>
                <div className="media-card-subtitle">{track.artist}</div>
              </div>
            </div>
          ))}
        </HorizontalCarousel>
      )}

      {/* Top 50 Chart */}
      {homeFeed && homeFeed.chartFeed.tracks.length > 0 && (
        <HorizontalCarousel
          kicker="TANGGA LAGU"
          title={homeFeed.chartFeed.title || "Top 50 – Indonesia"}
          actionLabel="Lihat Semua"
          onAction={() =>
            pushRoute({
              kind: "playlist",
              playlist: {
                id: "top50",
                name: homeFeed.chartFeed.title || "Top 50 – Indonesia",
                tracks: homeFeed.chartFeed.tracks,
              },
              isLocal: true,
            })
          }
        >
          {homeFeed.chartFeed.tracks.slice(0, 12).map((track, idx) => {
            const rank = track.rank || idx + 1;
            return (
              <div
                key={`chart-${track.id}`}
                className="media-card"
                onClick={() =>
                  playTrack(
                    track,
                    homeFeed.chartFeed.tracks,
                    homeFeed.chartFeed.title
                  )
                }
                onContextMenu={(e) => {
                  e.preventDefault();
                  setContextMenu({
                    x: e.clientX,
                    y: e.clientY,
                    track,
                    queueContext: homeFeed.chartFeed.tracks,
                  });
                }}
              >
                <div className="media-card-cover">
                  {track.image && <img src={track.image} alt={track.title} />}
                  <div className="rank-badge mono">
                    <span style={{ color: rank === 1 ? "var(--primary)" : "#fff" }}>
                      {rank.toString().padStart(2, "0")}
                    </span>
                    {track.rankStatus === "up" && (
                      <ArrowUp size={11} color="var(--success)" />
                    )}
                    {track.rankStatus === "down" && (
                      <ArrowDown size={11} color="var(--danger)" />
                    )}
                    {track.rankStatus === "new" && (
                      <span style={{ color: "var(--primary)", fontSize: 8 }}>NEW</span>
                    )}
                  </div>
                </div>
                <div className="media-card-body">
                  <div
                    className={`media-card-title ${currentTrack?.id === track.id ? "playing" : ""}`}
                  >
                    {track.title}
                  </div>
                  <div className="media-card-subtitle">{track.artist}</div>
                </div>
              </div>
            );
          })}
        </HorizontalCarousel>
      )}

      {/* Lagu Trending */}
      {homeFeed && homeFeed.chartFeed.trending.length > 0 && (
        <HorizontalCarousel kicker="NAIK DAUN" title="Lagu Trending">
          {homeFeed.chartFeed.trending.slice(0, 12).map((track) => (
            <div
              key={`trend-${track.id}`}
              className="media-card"
              onClick={() =>
                playTrack(track, homeFeed.chartFeed.trending, "Lagu Trending")
              }
              onContextMenu={(e) => {
                e.preventDefault();
                setContextMenu({
                  x: e.clientX,
                  y: e.clientY,
                  track,
                  queueContext: homeFeed.chartFeed.trending,
                });
              }}
            >
              <div className="media-card-cover">
                {track.image && <img src={track.image} alt={track.title} />}
              </div>
              <div className="media-card-body">
                <div
                  className={`media-card-title ${currentTrack?.id === track.id ? "playing" : ""}`}
                >
                  {track.title}
                </div>
                <div className="media-card-subtitle">{track.artist}</div>
              </div>
            </div>
          ))}
        </HorizontalCarousel>
      )}

      {/* Artis Trending (Full-Bleed Rounded-Square Card without hover zoom!) */}
      {homeFeed && homeFeed.chartFeed.popularArtists.length > 0 && (
        <HorizontalCarousel kicker="SOROTAN" title="Artis Trending">
          {homeFeed.chartFeed.popularArtists.slice(0, 12).map((artist) => (
            <div
              key={`artist-${artist.id}`}
              className="media-card"
              onClick={() => pushRoute({ kind: "artist", id: artist.id })}
            >
              <div className="media-card-cover">
                {artist.image ? (
                  <img src={artist.image} alt={artist.name} />
                ) : (
                  <span style={{ fontSize: 28, fontWeight: 800, opacity: 0.35 }}>
                    {artist.name.slice(0, 1).toUpperCase()}
                  </span>
                )}
              </div>
              <div className="media-card-body">
                <div className="media-card-title">{artist.name}</div>
                <div className="media-card-subtitle">Artis</div>
              </div>
            </div>
          ))}
        </HorizontalCarousel>
      )}

      {/* Dynamic Sections from YouTube Music */}
      {homeFeed?.dynamicSections.map((sec, idx) => (
        <HorizontalCarousel
          key={`dyn-${idx}`}
          kicker="REKOMENDASI"
          title={sec.title}
        >
          {sec.tracks.slice(0, 10).map((track) => (
            <div
              key={`dyn-${idx}-${track.id}`}
              className="media-card"
              onClick={() => playTrack(track, sec.tracks, sec.title)}
              onContextMenu={(e) => {
                e.preventDefault();
                setContextMenu({
                  x: e.clientX,
                  y: e.clientY,
                  track,
                  queueContext: sec.tracks,
                });
              }}
            >
              <div className="media-card-cover">
                {track.image && <img src={track.image} alt={track.title} />}
              </div>
              <div className="media-card-body">
                <div
                  className={`media-card-title ${currentTrack?.id === track.id ? "playing" : ""}`}
                >
                  {track.title}
                </div>
                <div className="media-card-subtitle">{track.artist}</div>
              </div>
            </div>
          ))}
        </HorizontalCarousel>
      ))}

      {/* Artis Favorit */}
      {library.followed_artists.length > 0 && (
        <HorizontalCarousel kicker="KOLEKSI" title="Artis Favorit">
          {library.followed_artists.map((artist) => (
            <div
              key={`fav-art-${artist.id}`}
              className="media-card"
              onClick={() => pushRoute({ kind: "artist", id: artist.id })}
            >
              <div className="media-card-cover">
                {artist.image && <img src={artist.image} alt={artist.name} />}
              </div>
              <div className="media-card-body">
                <div className="media-card-title">{artist.name}</div>
                <div className="media-card-subtitle">Artis</div>
              </div>
            </div>
          ))}
        </HorizontalCarousel>
      )}
    </div>
  );
}
