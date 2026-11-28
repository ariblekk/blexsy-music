import { useState } from "react";
import { CheckCircle2, Disc3, Globe2, Play, Shuffle } from "lucide-react";
import { HorizontalCarousel } from "@/components/horizontal-carousel";
import { BioHtml } from "@/lib/bio-html";
import { formatTime } from "@/lib/format-time";
import type {
  AlbumSummary,
  ArtistDetail,
  ArtistSummary,
  LibrarySnapshot,
  ScreenRoute,
  Track,
  TrackContextMenu,
} from "@/types";

interface ArtistPageProps {
  artistDetail: ArtistDetail | null;
  isLoadingDetail: boolean;
  library: Pick<LibrarySnapshot, "followed_artists">;
  currentTrack: Track | null;
  playTrack: (track: Track, contextList?: Track[], title?: string | null) => void;
  pushRoute: (route: ScreenRoute) => void;
  setContextMenu: (menu: TrackContextMenu) => void;
  toggleFollowArtist: (artist: ArtistSummary) => void;
  onBiography: () => void;
}

type DiscogFilter = "ALL" | "ALBUMS" | "SINGLES";

function formatCompactCount(value: number): string {
  return value.toLocaleString("id-ID");
}

function formatPickType(raw?: string | null): string | null {
  switch (raw?.toLowerCase()) {
    case "track":
      return "Lagu";
    case "album":
      return "Album";
    case "playlist":
      return "Playlist";
    case "single":
      return "Single";
    case "concert":
      return "Konser";
    default:
      return raw || null;
  }
}

function shuffleTracks(tracks: Track[]): Track[] {
  const copy = [...tracks];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function ArtistPage({
  artistDetail,
  isLoadingDetail,
  library,
  currentTrack,
  playTrack,
  pushRoute,
  setContextMenu,
  toggleFollowArtist,
  onBiography,
}: ArtistPageProps) {
  const [showAllTracks, setShowAllTracks] = useState(false);
  const [discogFilter, setDiscogFilter] = useState<DiscogFilter>("ALL");

  if (isLoadingDetail || !artistDetail) {
    return (
      <div style={{ padding: 64, textAlign: "center", color: "var(--text-secondary)" }}>
        Memuat halaman artis...
      </div>
    );
  }

  const isFollowed = library.followed_artists.some((a) => a.id === artistDetail.id);
  const hasBanner = Boolean(artistDetail.banner);
  const heroPhoto = artistDetail.banner || artistDetail.image || artistDetail.gallery?.[0] || null;
  const aboutPhoto = artistDetail.gallery?.[0] || artistDetail.image || artistDetail.banner || null;

  const visibleTracks = showAllTracks
    ? artistDetail.topTracks.slice(0, 10)
    : artistDetail.topTracks.slice(0, 5);

  const albumItems: Array<AlbumSummary & { kindLabel: string }> = artistDetail.albums.map((a) => ({
    ...a,
    kindLabel: "Album",
  }));
  const singleItems: Array<AlbumSummary & { kindLabel: string }> = artistDetail.singlesAndEps.map((s) => ({
    ...s,
    kindLabel: "Single",
  }));
  const discogItems =
    discogFilter === "ALBUMS"
      ? albumItems
      : discogFilter === "SINGLES"
      ? singleItems
      : [...albumItems, ...singleItems];

  const pick = artistDetail.pinnedPick || null;
  const pickKind = pick?.type?.toLowerCase();
  const pickClickable = Boolean(
    pick?.id && (pickKind === "album" || pickKind === "playlist" || pickKind === "track")
  );
  const pickBg =
    pick?.backgroundImage ||
    artistDetail.gallery?.[0] ||
    artistDetail.banner ||
    artistDetail.image ||
    pick?.image ||
    null;
  const pickSubtitle = pick?.subtitle || formatPickType(pick?.type);
  const hasAboutSection = Boolean(
    artistDetail.biography ||
      artistDetail.monthlyListeners ||
      artistDetail.followers ||
      (artistDetail.topCities && artistDetail.topCities.length > 0)
  );

  return (
    <div className="artist-page">
      {/* Immersive Full-Bleed Hero */}
      <section className={`artist-hero ${hasBanner ? "has-banner" : "is-portrait"}`}>
        {heroPhoto && (
          <img
            src={heroPhoto}
            alt=""
            aria-hidden="true"
            className={`artist-hero-bg ${hasBanner ? "" : "is-blurred"}`}
          />
        )}
        <div className="artist-hero-scrim" />

        <div className="artist-hero-content">
          {!hasBanner && artistDetail.image && (
            <div className="artist-hero-avatar">
              <img src={artistDetail.image} alt={artistDetail.name} />
            </div>
          )}

          <div className="artist-hero-copy">
            <div className="artist-hero-badges">
              {artistDetail.verified && (
                <span className="artist-verified-pill">
                  <CheckCircle2 size={14} />
                  <span>Artis Terverifikasi</span>
                </span>
              )}
              {artistDetail.worldRank ? (
                <span className="artist-rank-pill">
                  <Globe2 size={13} />
                  <span>#{artistDetail.worldRank} di Dunia</span>
                </span>
              ) : null}
            </div>

            <h1 className="artist-hero-name">{artistDetail.name}</h1>

            <div className="artist-hero-stats">
              {artistDetail.monthlyListeners ? (
                <span>
                  <strong>{formatCompactCount(artistDetail.monthlyListeners)}</strong> pendengar bulanan
                </span>
              ) : (
                <span>Artis Blexsy</span>
              )}
              {artistDetail.followers ? (
                <>
                  <span className="artist-stat-dot">•</span>
                  <span>{formatCompactCount(artistDetail.followers)} pengikut</span>
                </>
              ) : null}
            </div>
          </div>
        </div>
      </section>

      {/* Action Bar */}
      <div className="artist-action-bar">
        {artistDetail.topTracks.length > 0 && (
          <>
            <button
              className="artist-play-btn"
              aria-label={`Putar ${artistDetail.name}`}
              onClick={() =>
                playTrack(artistDetail.topTracks[0], artistDetail.topTracks, artistDetail.name)
              }
            >
              <Play size={22} fill="currentColor" style={{ marginLeft: 2 }} />
            </button>
            <button
              className="artist-shuffle-btn"
              title="Putar Acak"
              aria-label="Putar acak lagu populer"
              onClick={() => {
                const shuffled = shuffleTracks(artistDetail.topTracks);
                if (shuffled.length > 0) playTrack(shuffled[0], shuffled, `${artistDetail.name} • Acak`);
              }}
            >
              <Shuffle size={18} />
            </button>
          </>
        )}

        <button
          className={`artist-follow-pill ${isFollowed ? "following" : ""}`}
          onClick={() =>
            toggleFollowArtist({
              id: artistDetail.id,
              name: artistDetail.name,
              image: artistDetail.image,
              channelId: artistDetail.id,
            })
          }
        >
          {isFollowed ? "Mengikuti" : "Ikuti"}
        </button>
      </div>

      {/* Popular Tracks + Artist Pick */}
      {(artistDetail.topTracks.length > 0 || pick) && (
        <section className={`artist-overview-grid ${pick ? "has-pick" : ""}`}>
          {artistDetail.topTracks.length > 0 && (
            <div className="artist-popular-col">
              <div className="artist-block-title">Populer</div>
              <div className="artist-track-list">
                {visibleTracks.map((t, idx) => {
                  const isPlayingThis = currentTrack?.id === t.id;
                  return (
                    <div
                      key={t.id}
                      className={`track-tile artist-track-row ${isPlayingThis ? "active" : ""}`}
                      onClick={() => playTrack(t, artistDetail.topTracks, artistDetail.name)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setContextMenu({
                          x: e.clientX,
                          y: e.clientY,
                          track: t,
                          queueContext: artistDetail.topTracks,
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
                            color: isPlayingThis ? "var(--primary)" : "#ffffff",
                            whiteSpace: "nowrap",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                          }}
                        >
                          {t.title}
                        </div>
                        <div
                          style={{
                            fontSize: 12,
                            color: "var(--text-secondary)",
                            whiteSpace: "nowrap",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                          }}
                        >
                          {t.album || t.artist}
                        </div>
                      </div>
                      <span className="mono" style={{ fontSize: 12, color: "var(--text-tertiary)" }}>
                        {formatTime(t.durationMs || 0)}
                      </span>
                    </div>
                  );
                })}
              </div>

              {artistDetail.topTracks.length > 5 && (
                <button
                  className="artist-expand-btn"
                  onClick={() => setShowAllTracks((v) => !v)}
                >
                  {showAllTracks ? "Tampilkan lebih sedikit" : "Lihat selengkapnya"}
                </button>
              )}
            </div>
          )}

          {pick && (
            <div className="artist-pick-col">
              <div className="artist-block-title">Pilihan artis</div>
              <div
                className={`artist-pick-card ${pickClickable ? "is-clickable" : ""}`}
                onClick={() => {
                  if (!pick.id) return;
                  if (pickKind === "album") {
                    pushRoute({ kind: "album", id: pick.id });
                  } else if (pickKind === "playlist") {
                    pushRoute({
                      kind: "playlist",
                      playlist: { id: pick.id, name: pick.title, coverImage: pick.image, tracks: [] },
                      isLocal: false,
                    });
                  } else if (pickKind === "track") {
                    const matched = artistDetail.topTracks.find((t) => t.id === pick.id);
                    if (matched) {
                      playTrack(matched, artistDetail.topTracks, artistDetail.name);
                    } else {
                      const trackItem: Track = {
                        id: pick.id,
                        title: pick.title,
                        artist: artistDetail.name,
                        artistIds: [artistDetail.id],
                        album: "",
                        durationMs: 0,
                        image: pick.image || artistDetail.image,
                      };
                      playTrack(trackItem, [trackItem], artistDetail.name);
                    }
                  }
                }}
              >
                {pickBg && (
                  <img src={pickBg} alt="" aria-hidden="true" className="artist-pick-bg" />
                )}
                <div className="artist-pick-scrim" />

                <div className="artist-pick-pill">
                  {artistDetail.image && (
                    <img
                      src={artistDetail.image}
                      alt={artistDetail.name}
                      className="artist-pick-pill-avatar"
                    />
                  )}
                  <span className="artist-pick-pill-text">
                    {pick.comment?.trim() || `Diposting Oleh ${artistDetail.name}`}
                  </span>
                </div>

                <div className="artist-pick-footer">
                  <div className="artist-pick-cover">
                    {pick.image ? (
                      <img src={pick.image} alt={pick.title} />
                    ) : (
                      <Disc3 size={24} color="var(--text-tertiary)" />
                    )}
                  </div>
                  <div className="artist-pick-meta">
                    <div className="artist-pick-title">{pick.title}</div>
                    {pickSubtitle && <div className="artist-pick-sub">{pickSubtitle}</div>}
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Discography with Filter Pills */}
      {discogItems.length > 0 && (
        <section className="artist-section">
          <HorizontalCarousel
            title="Diskografi"
            headerExtra={
              albumItems.length > 0 && singleItems.length > 0 ? (
                <div className="artist-discog-pills" role="tablist" aria-label="Filter diskografi">
                  {(
                    [
                      ["ALL", "Semua"],
                      ["ALBUMS", `Album (${albumItems.length})`],
                      ["SINGLES", `Single & EP (${singleItems.length})`],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      role="tab"
                      aria-selected={discogFilter === key}
                      className={`artist-filter-pill ${discogFilter === key ? "active" : ""}`}
                      onClick={() => setDiscogFilter(key)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              ) : undefined
            }
          >
            {discogItems.map((rel) => (
              <div
                key={`${rel.kindLabel}-${rel.id}`}
                className="media-card"
                onClick={() => pushRoute({ kind: "album", id: rel.id })}
              >
                <div className="media-card-cover">
                  {rel.image && <img src={rel.image} alt={rel.title} />}
                </div>
                <div className="media-card-body">
                  <div className="media-card-title">{rel.title}</div>
                  <div className="media-card-subtitle">
                    {rel.year ? `${rel.year} • ${rel.kindLabel}` : rel.kindLabel}
                  </div>
                </div>
              </div>
            ))}
          </HorizontalCarousel>
        </section>
      )}

      {/* Fans Also Like (Circular Artist Avatars) */}
      {artistDetail.similarArtists.length > 0 && (
        <HorizontalCarousel title="Fans juga suka">
          {artistDetail.similarArtists.map((sim) => (
            <div
              key={sim.id}
              className="media-card artist-sim-card"
              onClick={() => pushRoute({ kind: "artist", id: sim.id })}
            >
              <div className="media-card-cover artist-sim-cover">
                {sim.image ? (
                  <img src={sim.image} alt={sim.name} />
                ) : (
                  <span style={{ fontSize: 28, fontWeight: 800, opacity: 0.35 }}>
                    {sim.name.slice(0, 1).toUpperCase()}
                  </span>
                )}
              </div>
              <div className="media-card-body">
                <div className="media-card-title">{sim.name}</div>
                <div className="media-card-subtitle">Artis</div>
              </div>
            </div>
          ))}
        </HorizontalCarousel>
      )}

      {/* Editorial About Card (click opens full About modal) */}
      {hasAboutSection && (
        <section className="artist-section">
          <div className="artist-block-title">Tentang</div>
          <div
            className="artist-about-card is-clickable"
            role="button"
            tabIndex={0}
            aria-label={`Tentang ${artistDetail.name}`}
            onClick={onBiography}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onBiography();
              }
            }}
          >
            {aboutPhoto && (
              <img src={aboutPhoto} alt="" aria-hidden="true" className="artist-about-bg" />
            )}
            <div className="artist-about-scrim" />

            {artistDetail.worldRank ? (
              <div className="artist-about-rank">
                <div className="artist-about-rank-num">#{artistDetail.worldRank}</div>
                <div className="artist-about-rank-label">di dunia</div>
              </div>
            ) : null}

            <div className="artist-about-body">
              {artistDetail.monthlyListeners ? (
                <div className="artist-about-listeners">
                  {formatCompactCount(artistDetail.monthlyListeners)} pendengar bulanan
                </div>
              ) : null}
              {artistDetail.biography ? (
                <div className="artist-about-bio">
                  <BioHtml
                    html={artistDetail.biography}
                    compact
                    onArtist={(id) => pushRoute({ kind: "artist", id })}
                    onAlbum={(id) => pushRoute({ kind: "album", id })}
                  />
                </div>
              ) : (
                <p className="artist-about-bio">
                  Lihat statistik pendengar, kota teratas, dan info lengkap {artistDetail.name}.
                </p>
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
