import { useEffect, useState, type RefObject } from "react";

export function useActiveLyricVisible(
  containerRef: RefObject<HTMLDivElement>,
  activeIndex: number,
  watching: boolean
) {
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    setVisible(true);
    const container = containerRef.current;
    if (!watching || !container) return;
    const activeLine = container.querySelector(`[data-lyric-idx="${activeIndex}"]`);
    if (!activeLine) return;

    const observer = new IntersectionObserver(
      ([entry]) => setVisible(entry.isIntersecting),
      { root: container, rootMargin: "-28px 0px -36px 0px" }
    );
    observer.observe(activeLine);
    return () => observer.disconnect();
  }, [containerRef, activeIndex, watching]);

  return visible;
}
