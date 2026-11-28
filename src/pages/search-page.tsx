import { Play, Heart } from "lucide-react";
import { HorizontalCarousel } from "@/components/horizontal-carousel";
import { formatTime } from "@/lib/format-time";
import type { Track, ScreenRoute, TrackContextMenu, SearchResultData, BrowseCategory } from "@/types";

interface SearchPageProps {
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  searchSuggestions: string[];
  searchResults: SearchResultData | null;
  isSearching: boolean;
  browseCategories: BrowseCategory[];
  currentTrack: Track | null;
  playTrack: (track: Track, contextList?: Track[], title?: string | null) => void;
  pushRoute: (route: ScreenRoute) => void;
  setContextMenu: (menu: TrackContextMenu) => void;
  isTrackLiked: (id: string) => boolean;
  toggleFavoriteTrack: (track: Track) => void;
  onArtistClick?: (track: Track) => void;
}

export function SearchPage({ searchQuery, setSearchQuery, searchSuggestions, searchResults, isSearching, browseCategories, currentTrack, playTrack, pushRoute, setContextMenu, isTrackLiked, toggleFavoriteTrack, onArtistClick }: SearchPageProps) {
  return (
    <div>
      {/* Suggestion Chips */}
      {searchSuggestions.length > 0 && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 }}>
          {searchSuggestions.map((s) => (
            <button
              key={s}
              className="section-action"
              onClick={() => setSearchQuery(s)}
            >
              {s}
            </button>
          ))}
        </div>
      )}

      {!searchQuery.trim() ? (
        <div>
          <div className="section-header">
            <div>
              <div className="section-kicker">JELAJAHI</div>
              <div className="section-title">Kategori & Genre</div>
            </div>
          </div>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(185px, 1fr))",
              gap: 12,
            }}
          >
            {browseCategories.map((cat) => (
              <div
                key={cat.id}
                onClick={() =>
                  pushRoute({ kind: "genre", id: cat.id, title: cat.title })
                }
                style={{
                  height: 100,
                  borderRadius: 10,
                  background: cat.color || "var(--surface-high)",
                  padding: 14,
                  position: "relative",
                  overflow: "hidden",
                  cursor: "pointer",
                  fontWeight: 800,
                  fontSize: 16,
                }}
              >
                <span>{cat.title}</span>
                {cat.imageUrl && (
                  <img
                    src={cat.imageUrl}
                    alt=""
                    style={{
                      width: 66,
                      height: 66,
                      borderRadius: 6,
                      objectFit: "cover",
                      position: "absolute",
                      right: -8,
                      bottom: -8,
                      transform: "rotate(22deg)",
                      boxShadow: "0 4px 12px rgba(0,0,0,0.4)",
                    }}
                  />
                )}
              </div>
            ))}
          </div>
        </div>
      ) : isSearching && !searchResults ? (
        <div style={{ padding: 36, color: "var(--text-secondary)" }}>
          Mencari "{searchQuery}"...
        </div>
      ) : (
        searchResults && (
          <div>
            {/* Artists */}
            {searchResults.artists.length > 0 && (
              <HorizontalCarousel kicker="ARTIS" title="Artis">
                {searchResults.artists.map((art) => (
                  <div
                    key={art.id}
                    className="media-card"
                    onClick={() => pushRoute({ kind: "artist", id: art.id })}
                  >
                    <div className="media-card-cover">
                      {art.image && <img src={art.image} alt={art.name} />}
                    </div>
                    <div className="media-card-body">
                      <div className="media-card-title">{art.name}</div>
                      <div className="media-card-subtitle">Artis</div>
                    </div>
                  </div>
                ))}
              </HorizontalCarousel>
            )}

            {/* Songs */}
            {searchResults.tracks.length > 0 && (
              <div style={{ marginBottom: 24 }}>
                <div className="section-header">
                  <div>
                    <div className="section-kicker">HASIL TERATAS</div>
                    <div className="section-title">Lagu</div>
                  </div>
                </div>
                {searchResults.tracks.map((t) => (
                  <div
                    key={t.id}
                    className={`track-tile ${currentTrack?.id === t.id ? "active" : ""}`}
                    onClick={() =>
                      playTrack(t, searchResults.tracks, `Search: ${searchQuery}`)
                    }
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setContextMenu({
                        x: e.clientX,
                        y: e.clientY,
                        track: t,
                        queueContext: searchResults.tracks,
                      });
                    }}
                  >
                    <div className="track-tile-cover">
                      {t.image && <img src={t.image} alt="" />}
                      <div className="track-tile-play-overlay">
                        <Play size={16} color="#fff" />
                      </div>
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          fontSize: 14,
                          fontWeight: 600,
                          color:
                            currentTrack?.id === t.id
                              ? "var(--primary)"
                              : "var(--text-primary)",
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
                        {t.album ? <span>{` • ${t.album}`}</span> : null}
                      </div>
                    </div>
                    <button
                      className={`icon-btn ${isTrackLiked(t.id) ? "active" : ""}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleFavoriteTrack(t);
                      }}
                    >
                      <Heart size={15} />
                    </button>
                    <span className="mono" style={{ fontSize: 12, color: "var(--text-tertiary)" }}>
                      {formatTime(t.durationMs || 0)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {/* Albums */}
            {searchResults.albums.length > 0 && (
              <HorizontalCarousel kicker="RILISAN" title="Album">
                {searchResults.albums.map((alb) => (
                  <div
                    key={alb.id}
                    className="media-card"
                    onClick={() => pushRoute({ kind: "album", id: alb.id })}
                  >
                    <div className="media-card-cover">
                      {alb.image && <img src={alb.image} alt={alb.title} />}
                    </div>
                    <div className="media-card-body">
                      <div className="media-card-title">{alb.title}</div>
                      <div className="media-card-subtitle">{alb.artist}</div>
                    </div>
                  </div>
                ))}
              </HorizontalCarousel>
            )}
          </div>
        )
      )}
    </div>
  );
}
