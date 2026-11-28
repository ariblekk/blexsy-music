import { Download, Heart, Music2 } from "lucide-react";
import type { LibrarySnapshot, ScreenRoute } from "@/types";

interface LibraryPageProps {
  library: LibrarySnapshot;
  downloadsCount?: number;
  libraryFilter: "ALL" | "PLAYLISTS" | "ARTISTS" | "ALBUMS";
  setLibraryFilter: (filter: "ALL" | "PLAYLISTS" | "ARTISTS" | "ALBUMS") => void;
  pushRoute: (route: ScreenRoute) => void;
  onImportPlaylist: () => void;
  onCreatePlaylist: () => void;
  onOpenDownloads?: () => void;
}

export function LibraryPage({ library, downloadsCount = 0, libraryFilter, setLibraryFilter, pushRoute, onImportPlaylist, onCreatePlaylist, onOpenDownloads }: LibraryPageProps) {
  return (
    <div>
      {/* Filter Chips & Actions */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          flexWrap: "wrap",
          marginBottom: 20,
        }}
      >
        <div style={{ display: "flex", gap: 8 }}>
          {(["ALL", "PLAYLISTS", "ARTISTS", "ALBUMS"] as const).map((tab) => (
            <button
              key={tab}
              className="section-action"
              style={
                libraryFilter === tab
                  ? { background: "#fff", color: "#0a0a0c", fontWeight: 700 }
                  : {}
              }
              onClick={() => setLibraryFilter(tab)}
            >
              {tab === "ALL"
                ? "Semua"
                : tab === "PLAYLISTS"
                ? "Playlist"
                : tab === "ARTISTS"
                ? "Artis"
                : "Album"}
            </button>
          ))}
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button
            className="section-action"
            onClick={onImportPlaylist}
          >
            Import Spotify Playlist
          </button>
          <button
            className="section-action"
            style={{
              background: "var(--primary)",
              color: "#0a0a0c",
              fontWeight: 700,
            }}
            onClick={onCreatePlaylist}
          >
            + Buat Playlist
          </button>
        </div>
      </div>

      {/* Playlists Grid */}
      {(libraryFilter === "ALL" || libraryFilter === "PLAYLISTS") && (
        <div style={{ marginBottom: 28 }}>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(156px, 1fr))",
              gap: 12,
            }}
          >
            {/* Liked Bangers Card */}
            <div
              className="media-card"
              style={{ width: "100%" }}
              onClick={() =>
                pushRoute({
                  kind: "playlist",
                  playlist: {
                    id: "liked",
                    name: "Liked Bangers",
                    tracks: library.favorites,
                  },
                  isLocal: true,
                })
              }
            >
              <div
                className="media-card-cover"
                style={{
                  background: "linear-gradient(135deg, #6a4ba8, #2b1d4a)",
                }}
              >
                <Heart size={42} color="#fff" fill="#fff" />
              </div>
              <div className="media-card-body">
                <div className="media-card-title">Liked Bangers</div>
                <div className="media-card-subtitle">
                  {library.favorites.length} lagu disukai
                </div>
              </div>
            </div>

            {/* Unduhan Card */}
            {onOpenDownloads && (
              <div
                className="media-card"
                style={{ width: "100%" }}
                onClick={onOpenDownloads}
              >
                <div
                  className="media-card-cover"
                  style={{
                    background: "linear-gradient(135deg, #8bc34a, #558b2f)",
                  }}
                >
                  <Download size={40} color="#0a0a0c" />
                </div>
                <div className="media-card-body">
                  <div className="media-card-title">Unduhan</div>
                  <div className="media-card-subtitle">
                    {downloadsCount} lagu tersimpan
                  </div>
                </div>
              </div>
            )}

            {library.playlists.map((pl) => (
              <div
                key={pl.id}
                className="media-card"
                style={{ width: "100%" }}
                onClick={() =>
                  pushRoute({ kind: "playlist", playlist: pl, isLocal: true })
                }
              >
                <div className="media-card-cover">
                  {pl.coverImage || pl.tracks[0]?.image ? (
                    <img
                      src={pl.coverImage || pl.tracks[0]?.image || ""}
                      alt={pl.name}
                    />
                  ) : (
                    <Music2 size={36} color="var(--text-tertiary)" />
                  )}
                </div>
                <div className="media-card-body">
                  <div className="media-card-title">{pl.name}</div>
                  <div className="media-card-subtitle">
                    {pl.tracks.length} lagu
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Followed Artists */}
      {(libraryFilter === "ALL" || libraryFilter === "ARTISTS") &&
        library.followed_artists.length > 0 && (
          <div style={{ marginBottom: 28 }}>
            <div className="section-header">
              <div>
                <div className="section-kicker">MENGIKUTI</div>
                <div className="section-title">Artis yang Diikuti</div>
              </div>
            </div>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(152px, 1fr))",
                gap: 12,
              }}
            >
              {library.followed_artists.map((art) => (
                <div
                  key={art.id}
                  className="media-card"
                  style={{ width: "100%" }}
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
            </div>
          </div>
        )}

      {/* Saved Albums */}
      {(libraryFilter === "ALL" || libraryFilter === "ALBUMS") &&
        library.saved_albums.length > 0 && (
          <div>
            <div className="section-header">
              <div>
                <div className="section-kicker">TERSIMPAN</div>
                <div className="section-title">Album Tersimpan</div>
              </div>
            </div>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(152px, 1fr))",
                gap: 12,
              }}
            >
              {library.saved_albums.map((alb) => (
                <div
                  key={alb.id}
                  className="media-card"
                  style={{ width: "100%" }}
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
            </div>
          </div>
        )}
    </div>
  );
}
