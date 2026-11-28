import { useMemo, useState } from "react";
import { Download, Heart, Import, Library, Music2, Plus, Search, User, X } from "lucide-react";
import type { DownloadedTrack, LibrarySnapshot, NavTab, ScreenRoute } from "@/types";

interface LibrarySidebarProps {
  library: LibrarySnapshot;
  downloads: DownloadedTrack[];
  activeDownloadCount?: number;
  activeTab: NavTab;
  currentRoute: ScreenRoute;
  libraryFilter: "ALL" | "PLAYLISTS" | "ARTISTS" | "ALBUMS";
  setLibraryFilter: (filter: "ALL" | "PLAYLISTS" | "ARTISTS" | "ALBUMS") => void;
  onSelectTab: (tab: NavTab) => void;
  pushRoute: (route: ScreenRoute) => void;
  onCreatePlaylist: () => void;
  onImportPlaylist: () => void;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
}

export function LibrarySidebar({
  library,
  downloads,
  activeDownloadCount = 0,
  activeTab,
  currentRoute,
  libraryFilter,
  setLibraryFilter,
  onSelectTab,
  pushRoute,
  onCreatePlaylist,
  onImportPlaylist,
  isCollapsed = false,
  onToggleCollapse,
}: LibrarySidebarProps) {
  const [filterText, setFilterText] = useState("");
  const [showFilterInput, setShowFilterInput] = useState(false);

  const query = filterText.trim().toLowerCase();

  const toggleFilter = (next: "PLAYLISTS" | "ARTISTS" | "ALBUMS") => {
    setLibraryFilter(libraryFilter === next ? "ALL" : next);
  };

  const filteredPlaylists = useMemo(
    () => library.playlists.filter((p) => !query || p.name.toLowerCase().includes(query)),
    [library.playlists, query]
  );

  const filteredArtists = useMemo(
    () => library.followed_artists.filter((a) => !query || a.name.toLowerCase().includes(query)),
    [library.followed_artists, query]
  );

  const filteredAlbums = useMemo(
    () =>
      library.saved_albums.filter(
        (al) => !query || al.title.toLowerCase().includes(query) || al.artist.toLowerCase().includes(query)
      ),
    [library.saved_albums, query]
  );

  const showLiked =
    (libraryFilter === "ALL" || libraryFilter === "PLAYLISTS") &&
    (!query || "liked bangers favorit disukai".includes(query));
  const showDownloads =
    (libraryFilter === "ALL" || libraryFilter === "PLAYLISTS") &&
    (!query || "unduhan download offline".includes(query));

  const isLikedActive =
    currentRoute.kind === "playlist" && currentRoute.isLocal && currentRoute.playlist.id === "liked_bangers";
  const isDownloadsActive = currentRoute.kind === "tab" && activeTab === "downloads";

  return (
    <aside className={`library-sidebar ${isCollapsed ? "is-collapsed" : ""}`} aria-label="Koleksi Kamu">
      <div className="library-sidebar-header">
        <button
          className={`library-sidebar-title-btn ${currentRoute.kind === "tab" && activeTab === "library" ? "active" : ""}`}
          onClick={() => (onToggleCollapse ? onToggleCollapse() : onSelectTab("library"))}
          title={onToggleCollapse ? (isCollapsed ? "Perluas Koleksi Kamu" : "Ciutkan Koleksi Kamu") : "Buka halaman Koleksi Kamu"}
          aria-label={onToggleCollapse ? (isCollapsed ? "Perluas Koleksi Kamu" : "Ciutkan Koleksi Kamu") : "Koleksi Kamu"}
          aria-expanded={onToggleCollapse ? !isCollapsed : undefined}
        >
          <Library size={18} />
          <span className="library-sidebar-title-text">Koleksi Kamu</span>
        </button>
        <div className="library-sidebar-actions">
          <button
            className="icon-btn"
            style={{ width: 30, height: 30 }}
            onClick={onCreatePlaylist}
            title="Buat Playlist Baru"
            aria-label="Buat Playlist Baru"
          >
            <Plus size={17} />
          </button>
          <button
            className="icon-btn"
            style={{ width: 30, height: 30 }}
            onClick={onImportPlaylist}
            title="Import Spotify Playlist"
            aria-label="Import Spotify Playlist"
          >
            <Import size={15} />
          </button>
        </div>
      </div>

      {/* Filter Pills */}
      <div className="library-filter-pills">
        {(
          [
            ["PLAYLISTS", "Playlist"],
            ["ARTISTS", "Artis"],
            ["ALBUMS", "Album"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            className={`library-pill ${libraryFilter === key ? "active" : ""}`}
            onClick={() => toggleFilter(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Inline Search in Library */}
      <div className="library-search-row">
        {showFilterInput ? (
          <div className="library-search-box">
            <Search size={13} color="var(--text-tertiary)" />
            <input
              type="text"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Cari di Koleksi Kamu"
              autoFocus
            />
            <button
              className="library-search-clear"
              aria-label="Tutup filter koleksi"
              onClick={() => {
                setFilterText("");
                setShowFilterInput(false);
              }}
            >
              <X size={13} />
            </button>
          </div>
        ) : (
          <button
            className="icon-btn"
            style={{ width: 28, height: 28 }}
            onClick={() => setShowFilterInput(true)}
            title="Cari di Koleksi Kamu"
            aria-label="Cari di Koleksi Kamu"
          >
            <Search size={14} />
          </button>
        )}
      </div>

      {/* Scrollable Collection List */}
      <div className="library-list">
        {showLiked && (
          <button
            className={`library-row ${isLikedActive ? "active" : ""}`}
            title={`Liked Bangers • ${library.favorites.length} lagu`}
            onClick={() =>
              pushRoute({
                kind: "playlist",
                isLocal: true,
                playlist: {
                  id: "liked_bangers",
                  name: "Liked Bangers",
                  tracks: library.favorites,
                },
              })
            }
          >
            <div className="library-row-thumb liked">
              <Heart size={18} color="#fff" fill="#fff" />
            </div>
            <div className="library-row-meta">
              <div className="library-row-title">Liked Bangers</div>
              <div className="library-row-sub">Playlist • {library.favorites.length} lagu</div>
            </div>
          </button>
        )}

        {showDownloads && (
          <button
            className={`library-row ${isDownloadsActive ? "active" : ""}`}
            title={`Unduhan • ${downloads.length} lagu`}
            onClick={() => onSelectTab("downloads")}
          >
            <div className="library-row-thumb downloads">
              <Download size={18} color="#0a0a0c" />
            </div>
            <div className="library-row-meta">
              <div className="library-row-title">Unduhan</div>
              <div className="library-row-sub">
                {activeDownloadCount > 0
                  ? `Mengunduh ${activeDownloadCount} lagu...`
                  : `Lokal • ${downloads.length} lagu`}
              </div>
            </div>
          </button>
        )}

        {(libraryFilter === "ALL" || libraryFilter === "PLAYLISTS") &&
          filteredPlaylists.map((pl) => {
            const active = currentRoute.kind === "playlist" && currentRoute.playlist.id === pl.id;
            const thumb = pl.coverImage || pl.tracks[0]?.image;
            return (
              <button
                key={`sb-pl-${pl.id}`}
                className={`library-row ${active ? "active" : ""}`}
                title={`${pl.name} • ${pl.tracks.length} lagu`}
                onClick={() => pushRoute({ kind: "playlist", isLocal: true, playlist: pl })}
              >
                <div className="library-row-thumb">
                  {thumb ? <img src={thumb} alt="" /> : <Music2 size={18} color="var(--text-tertiary)" />}
                </div>
                <div className="library-row-meta">
                  <div className="library-row-title">{pl.name}</div>
                  <div className="library-row-sub">Playlist • {pl.tracks.length} lagu</div>
                </div>
              </button>
            );
          })}

        {(libraryFilter === "ALL" || libraryFilter === "ARTISTS") &&
          filteredArtists.map((ar) => {
            const active = currentRoute.kind === "artist" && currentRoute.id === ar.id;
            return (
              <button
                key={`sb-ar-${ar.id}`}
                className={`library-row ${active ? "active" : ""}`}
                title={ar.name}
                onClick={() => pushRoute({ kind: "artist", id: ar.id })}
              >
                <div className="library-row-thumb round">
                  {ar.image ? <img src={ar.image} alt="" /> : <User size={18} color="var(--text-tertiary)" />}
                </div>
                <div className="library-row-meta">
                  <div className="library-row-title">{ar.name}</div>
                  <div className="library-row-sub">Artis</div>
                </div>
              </button>
            );
          })}

        {(libraryFilter === "ALL" || libraryFilter === "ALBUMS") &&
          filteredAlbums.map((al) => {
            const active = currentRoute.kind === "album" && currentRoute.id === al.id;
            return (
              <button
                key={`sb-al-${al.id}`}
                className={`library-row ${active ? "active" : ""}`}
                title={`${al.title} • ${al.artist}`}
                onClick={() => pushRoute({ kind: "album", id: al.id })}
              >
                <div className="library-row-thumb">
                  {al.image ? <img src={al.image} alt="" /> : <Music2 size={18} color="var(--text-tertiary)" />}
                </div>
                <div className="library-row-meta">
                  <div className="library-row-title">{al.title}</div>
                  <div className="library-row-sub">Album • {al.artist}</div>
                </div>
              </button>
            );
          })}
      </div>
    </aside>
  );
}
