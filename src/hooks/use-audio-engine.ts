import { useCallback, useRef, type RefObject } from "react";
import { invoke } from "@tauri-apps/api/core";
import { EQ_BANDS, normalizeEqBands } from "@/lib/audio-eq";
import type { Track } from "@/types";

export interface ResolvedTrackStream {
  streamUrl: string;
  youtubeId: string;
}

interface PrefetchEntry {
  result: ResolvedTrackStream;
  cachedAt: number;
}

const PREFETCH_TTL_MS = 5 * 60 * 1000;
const PREFETCH_MAX_ENTRIES = 6;

// ponytail: in-memory prefetch map holds up to 6 resolved URLs for 5 min; swap to LRU if queue preloading widens.
export function useAudioEngine(audioRef: RefObject<HTMLAudioElement | null>) {
  const audioCtxRef = useRef<AudioContext | null>(null);
  const eqFiltersRef = useRef<BiquadFilterNode[]>([]);
  const compressorRef = useRef<DynamicsCompressorNode | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);

  const prefetchCacheRef = useRef<Map<string, PrefetchEntry>>(new Map());
  const prefetchInflightRef = useRef<Map<string, Promise<ResolvedTrackStream>>>(new Map());

  const applyAudioNodes = useCallback(
    (normEnabled: boolean, eqEnabled: boolean, eqBands?: readonly number[]) => {
      const normalized = normalizeEqBands(eqBands);
      const filters = eqFiltersRef.current;
      for (let i = 0; i < filters.length; i++) {
        filters[i].gain.value = eqEnabled ? normalized[i] : 0;
      }
      if (compressorRef.current && gainNodeRef.current) {
        compressorRef.current.ratio.value = normEnabled ? 3.5 : 1.0;
        compressorRef.current.threshold.value = normEnabled ? -22 : 0;
        gainNodeRef.current.gain.value = normEnabled ? 1.22 : 1.0;
      }
    },
    []
  );

  const ensureWebAudioChain = useCallback(
    (normEnabled: boolean, eqEnabled = false, eqBands?: readonly number[]) => {
      const audioEl = audioRef.current;
      if (!audioEl) return;
      try {
        if (!audioCtxRef.current) {
          const Ctx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
          const ctx = new Ctx();
          const source = ctx.createMediaElementSource(audioEl);

          const filters = EQ_BANDS.map((band) => {
            const node = ctx.createBiquadFilter();
            node.type = band.type;
            node.frequency.value = band.freq;
            node.Q.value = 1.2;
            node.gain.value = 0;
            return node;
          });

          const comp = ctx.createDynamicsCompressor();
          comp.threshold.value = -22;
          comp.knee.value = 18;
          comp.ratio.value = 3.5;
          comp.attack.value = 0.005;
          comp.release.value = 0.22;

          const gain = ctx.createGain();
          gain.gain.value = normEnabled ? 1.22 : 1.0;

          let prev: AudioNode = source;
          for (const f of filters) {
            prev.connect(f);
            prev = f;
          }
          prev.connect(comp);
          comp.connect(gain);
          gain.connect(ctx.destination);

          audioCtxRef.current = ctx;
          eqFiltersRef.current = filters;
          compressorRef.current = comp;
          gainNodeRef.current = gain;
        }
        if (audioCtxRef.current.state === "suspended") {
          audioCtxRef.current.resume().catch(() => {});
        }
        applyAudioNodes(normEnabled, eqEnabled, eqBands);
      } catch {
        // Fallback to direct HTML5 audio if AudioContext is already bound or unavailable
      }
    },
    [applyAudioNodes, audioRef]
  );

  const fetchAndCache = useCallback((track: Track): Promise<ResolvedTrackStream> => {
    const existing = prefetchInflightRef.current.get(track.id);
    if (existing) return existing;

    const p = invoke<ResolvedTrackStream>("resolve_track_stream", { track })
      .then((res) => {
        const cache = prefetchCacheRef.current;
        cache.set(track.id, { result: res, cachedAt: Date.now() });
        if (cache.size > PREFETCH_MAX_ENTRIES) {
          const oldestKey = cache.keys().next().value;
          if (oldestKey) cache.delete(oldestKey);
        }
        return res;
      })
      .finally(() => {
        prefetchInflightRef.current.delete(track.id);
      });

    prefetchInflightRef.current.set(track.id, p);
    return p;
  }, []);

  const prefetchTrackStream = useCallback(
    (track: Track | null | undefined) => {
      if (!track?.id) return;
      const hit = prefetchCacheRef.current.get(track.id);
      if (hit && Date.now() - hit.cachedAt < PREFETCH_TTL_MS) return;
      fetchAndCache(track).catch(() => {});
    },
    [fetchAndCache]
  );

  const invalidatePrefetchCache = useCallback((trackId?: string) => {
    if (trackId) {
      prefetchCacheRef.current.delete(trackId);
      prefetchInflightRef.current.delete(trackId);
    } else {
      prefetchCacheRef.current.clear();
      prefetchInflightRef.current.clear();
    }
  }, []);

  const resolveOrPrefetchStream = useCallback(
    async (track: Track, forceRefresh = false): Promise<ResolvedTrackStream> => {
      if (forceRefresh) {
        prefetchCacheRef.current.delete(track.id);
        prefetchInflightRef.current.delete(track.id);
      } else {
        const hit = prefetchCacheRef.current.get(track.id);
        if (hit && Date.now() - hit.cachedAt < PREFETCH_TTL_MS) {
          return hit.result;
        }
      }
      return fetchAndCache(track);
    },
    [fetchAndCache]
  );

  return {
    ensureWebAudioChain,
    applyAudioNodes,
    prefetchTrackStream,
    resolveOrPrefetchStream,
    invalidatePrefetchCache,
  };
}
