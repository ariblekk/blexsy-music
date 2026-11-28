import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Languages, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useActiveLyricVisible } from "@/hooks/use-active-lyric-visible";
import { useScreenWakeLock } from "@/hooks/use-screen-wake-lock";
import type { LyricLine, LyricWord, LyricsResult } from "@/types";

function getEffectiveWords(line: LyricLine, nextLineTimeMs?: number): LyricWord[] {
  if (line.words?.length) return line.words;
  const tokens = line.text.match(/\S+|\s+/g) ?? [];
  const duration = Math.floor(Math.min(7000, Math.max(1000, (nextLineTimeMs ?? line.timeMs + 3200) - line.timeMs)) * 0.82);
  const chars = Math.max(1, line.text.replace(/\s/g, "").length);
  let timeMs = line.timeMs;
  return tokens.map((text) => {
    const start = timeMs;
    if (text.trim()) timeMs += Math.floor(text.length / chars * duration);
    return { text, timeMs: start, endMs: timeMs };
  });
}

interface LyricsPanelProps {
  trackId: string;
  lyricsData: LyricsResult | null;
  loading: boolean;
  positionMs: number;
  isPlaying: boolean;
  showTranslation: boolean;
  translatedLines: Record<number, string>;
  onToggleTranslation: () => void;
  onSeek: (timeMs: number) => void;
  onError: (message: string) => void;
  active: boolean;
  showControls?: boolean;
}

export const LyricsPanel = memo(function LyricsPanel({
  trackId, lyricsData, loading, positionMs, isPlaying, showTranslation,
  translatedLines, onToggleTranslation, onSeek, onError, active, showControls = true,
}: LyricsPanelProps) {
  const [smoothPositionMs, setSmoothPositionMs] = useState(positionMs);
  const [userScrolled, setUserScrolled] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const keepAwake = useScreenWakeLock(active && showControls, onError);
  const [reducedMotion, setReducedMotion] = useState(() => matchMedia("(prefers-reduced-motion: reduce)").matches);

  useEffect(() => {
    const query = matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    setSmoothPositionMs(positionMs);
    if (!isPlaying) return;
    const started = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      setSmoothPositionMs(positionMs + now - started);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [positionMs, isPlaying]);

  useEffect(() => setUserScrolled(false), [trackId]);

  const activeIndex = useMemo(() => {
    if (!lyricsData?.isSynced) return -1;
    let index = 0;
    for (let i = 0; i < lyricsData.lines.length; i++) {
      if (lyricsData.lines[i].timeMs > smoothPositionMs + 80) break;
      index = i;
    }
    return index;
  }, [lyricsData, smoothPositionMs]);
  const activeVisible = useActiveLyricVisible(containerRef, activeIndex, userScrolled && !!lyricsData?.isSynced);
  const showResume = userScrolled && lyricsData?.isSynced && !activeVisible;

  useEffect(() => {
    if (userScrolled) return;
    const container = containerRef.current;
    const active = container?.querySelector<HTMLElement>(`[data-lyric-idx="${activeIndex}"]`);
    if (!container || !active) return;
    const rect = active.getBoundingClientRect();
    container.scrollTo({
      top: Math.max(0, container.scrollTop + rect.top - container.getBoundingClientRect().top - container.clientHeight * 0.34 + rect.height / 2),
      behavior: reducedMotion ? "instant" : "smooth",
    });
  }, [activeIndex, userScrolled, lyricsData, reducedMotion]);

  const pauseScroll = () => {
    if (lyricsData?.isSynced) setUserScrolled(true);
  };
  const seek = (timeMs: number) => {
    if (!lyricsData?.isSynced) return;
    setUserScrolled(false);
    onSeek(timeMs);
  };

  return (
    <TooltipProvider delayDuration={350}>
        <section className="lyrics-panel np-panel-enter" aria-label="Lirik lagu">
        <div
          ref={containerRef}
          className="lyrics-scroll"
          tabIndex={0}
          role="region"
          aria-label="Lirik, gunakan tombol panah untuk menggulir"
          onWheel={(event) => { event.stopPropagation(); pauseScroll(); }}
          onTouchMove={pauseScroll}
          onPointerDown={(event) => { if (event.target === event.currentTarget) pauseScroll(); }}
          onKeyDown={(event) => {
            if (["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "].includes(event.key)) pauseScroll();
          }}
        >
          {loading ? <p role="status" className="text-muted-foreground">Memuat lirik...</p>
            : !lyricsData?.lines.length ? <p className="text-muted-foreground">Lirik belum tersedia untuk lagu ini.</p>
            : <>
              {lyricsData.lines.map((line, index) => {
                const current = index === activeIndex;
                const nextTime = lyricsData.lines[index + 1]?.timeMs;
                const words = current ? getEffectiveWords(line, nextTime) : [];
                if (line.isGap && !current) return null;
                const through = Math.min(1, Math.max(0, (smoothPositionMs - line.timeMs) / Math.max(1, (line.sungUntilMs ?? nextTime ?? line.timeMs + 4000) - line.timeMs)));
                return (
                  <div
                    key={index}
                    data-lyric-idx={index}
                    className={cn("lyric-line lyrics-font", {
                      "is-current": current,
                      "is-past": index < activeIndex,
                      "is-end": line.alignment === "END",
                    })}
                    role={lyricsData.isSynced ? "button" : undefined}
                    tabIndex={lyricsData.isSynced ? 0 : undefined}
                    aria-label={lyricsData.isSynced ? `Putar dari: ${line.isGap ? "bagian instrumental" : line.text}` : undefined}
                    aria-current={current ? "true" : undefined}
                    onClick={() => seek(line.timeMs)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        event.stopPropagation();
                        seek(line.timeMs);
                      }
                    }}
                  >
                    {line.isGap ? <div className="lyric-gap" aria-hidden="true">
                      {[0, 1, 2].map((dot) => {
                        const lit = Math.min(1, Math.max(0, through * 3 - dot));
                        return <span key={dot} className="lyric-gap-dot" style={{ opacity: 0.25 + 0.75 * lit }} />;
                      })}
                    </div> : <>
                      <div className="lyric-text">
                        {words.length ? words.map((word, wordIndex) => {
                          const gap = Math.max(60, (word.endMs ?? words[wordIndex + 1]?.timeMs ?? word.timeMs + 400) - word.timeMs);
                          const progress = Math.min(1, Math.max(0, (smoothPositionMs - word.timeMs) / (gap > 1500 ? 1000 : gap)));
                          return <span key={wordIndex} style={{ opacity: 0.35 + 0.65 * progress }}>{word.text}</span>;
                        }) : line.text}
                      </div>
                      {line.backgroundText && <div className="lyric-backing">{line.backgroundText}</div>}
                      {showTranslation && translatedLines[index] && <div className="lyric-translation">{translatedLines[index]}</div>}
                    </>}
                  </div>
                );
              })}
              {lyricsData.source && (
                <p className="lyrics-source">Sumber lirik • {lyricsData.source}</p>
              )}
            </>}
        </div>
        {showControls && (
        <div className="lyrics-controls">
          <div role="group" aria-label="Kontrol lirik" className="np-button-group">
            {showResume && <Button className="np-resume" variant="outline" onClick={() => setUserScrolled(false)}>Resume autoscroll</Button>}
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex" tabIndex={keepAwake.supported ? undefined : 0} aria-label={keepAwake.supported ? undefined : "Keep awake tidak didukung WebView ini"}>
                  <Button
                    variant={keepAwake.enabled ? "default" : "outline"}
                    size="icon"
                    aria-label="Keep awake"
                    aria-pressed={keepAwake.enabled}
                    disabled={!keepAwake.supported}
                    onClick={keepAwake.toggle}
                  ><Sun /></Button>
                </span>
              </TooltipTrigger>
              <TooltipContent>{keepAwake.supported ? "Keep awake: cegah layar tidur" : "Keep awake tidak didukung WebView ini"}</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant={showTranslation ? "default" : "outline"} size="icon" aria-label="Terjemahkan lirik ke Bahasa Indonesia" aria-pressed={showTranslation} onClick={onToggleTranslation}><Languages /></Button>
              </TooltipTrigger>
              <TooltipContent>Terjemahkan lirik ke Bahasa Indonesia</TooltipContent>
            </Tooltip>
          </div>
        </div>
        )}
      </section>
    </TooltipProvider>
  );
});
