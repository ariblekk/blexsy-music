import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

export function HorizontalCarousel({
  kicker,
  title,
  actionLabel,
  onAction,
  headerExtra,
  children,
}: {
  kicker?: string;
  title?: string;
  actionLabel?: string;
  onAction?: () => void;
  headerExtra?: ReactNode;
  children: ReactNode;
}) {
  const rowRef = useRef<HTMLDivElement | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(true);

  useEffect(() => {
    const el = rowRef.current;
    if (!el) return;
    const syncBounds = () => {
      setCanScrollLeft(el.scrollLeft > 2);
      setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
    };
    syncBounds();
    el.addEventListener("scroll", syncBounds, { passive: true });
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(syncBounds);
      ro.observe(el);
    }
    return () => {
      el.removeEventListener("scroll", syncBounds);
      ro?.disconnect();
    };
  }, [children]);

  const scrollBy = (dx: number) => {
    rowRef.current?.scrollBy({
      left: dx,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  };

  return (
    <div style={{ marginBottom: 8 }}>
      <div className="section-header">
        <div className="section-header-lead">
          {(kicker || title) && (
            <div>
              {kicker && <div className="section-kicker">{kicker}</div>}
              {title && <div className="section-title">{title}</div>}
            </div>
          )}
          {headerExtra}
        </div>
        <div className="section-header-controls">
          {actionLabel && onAction && (
            <button className="section-action" onClick={onAction}>
              {actionLabel}
            </button>
          )}
          <div className="carousel-nav">
            <button
              type="button"
              className="carousel-arrow"
              disabled={!canScrollLeft}
              onClick={() => scrollBy(-520)}
              title="Geser Kiri"
              aria-label="Geser kiri"
            >
              <ChevronLeft size={16} />
            </button>
            <button
              type="button"
              className="carousel-arrow"
              disabled={!canScrollRight}
              onClick={() => scrollBy(520)}
              title="Geser Kanan"
              aria-label="Geser kanan"
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      </div>
      <div className="carousel-wrapper">
        <div className="carousel-row" ref={rowRef}>
          {children}
        </div>
      </div>
    </div>
  );
}
