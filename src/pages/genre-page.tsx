import { HorizontalCarousel } from "@/components/horizontal-carousel";
import type { ScreenRoute, GenrePage as GenreDetail } from "@/types";

interface GenrePageProps {
  currentRoute: Extract<ScreenRoute, { kind: "genre" }>;
  genreDetail: GenreDetail | null;
  isLoadingDetail: boolean;
  pushRoute: (route: ScreenRoute) => void;
}

export function GenrePage({ currentRoute, genreDetail, isLoadingDetail, pushRoute }: GenrePageProps) {
  return (
    <div>
      <h1 style={{ fontSize: 30, fontWeight: 900, marginBottom: 18 }}>
        {genreDetail?.title || currentRoute.title}
      </h1>
      {isLoadingDetail || !genreDetail ? (
        <div style={{ padding: 48, textAlign: "center", color: "var(--text-secondary)" }}>
          Memuat kategori...
        </div>
      ) : (
        genreDetail.sections.map((sec, sIdx) => (
          <HorizontalCarousel
            key={sIdx}
            kicker="KATEGORI"
            title={sec.title}
          >
            {sec.items.map((item) => (
              <div
                key={item.id}
                className="media-card"
                onClick={() =>
                  pushRoute({
                    kind: "playlist",
                    playlist: {
                      id: item.id,
                      name: item.title,
                      coverImage: item.imageUrl,
                      tracks: [],
                    },
                    isLocal: false,
                  })
                }
              >
                <div className="media-card-cover">
                  {item.imageUrl && <img src={item.imageUrl} alt={item.title} />}
                </div>
                <div className="media-card-body">
                  <div className="media-card-title">{item.title}</div>
                  <div className="media-card-subtitle">
                    {item.description || "Playlist"}
                  </div>
                </div>
              </div>
            ))}
          </HorizontalCarousel>
        ))
      )}
    </div>
  );
}
