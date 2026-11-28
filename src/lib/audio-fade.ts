export interface AudioFadeTarget {
  volume: number;
  paused: boolean;
  pause(): void;
}

export interface AudioFadeController {
  readonly isPausing: boolean;
  fadeTo(
    audio: AudioFadeTarget,
    targetVolume: number,
    durationMs: number,
    options?: { pauseOnComplete?: boolean; onComplete?: () => void }
  ): void;
  cancel(): void;
}

const clampVolume = (v: number) => Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));

// ponytail: interval-based HTMLAudioElement.volume ramp (~16ms steps); upgrade to Web Audio GainNode.exponentialRampToValueAtTime if sample-accurate fades are ever needed without CORS constraints
export function createAudioFadeController(
  now: () => number = () => (typeof performance !== "undefined" ? performance.now() : Date.now())
): AudioFadeController {
  let timer: ReturnType<typeof setInterval> | null = null;
  let pausing = false;

  const clear = () => {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
    pausing = false;
  };

  return {
    get isPausing() {
      return pausing;
    },
    cancel: clear,
    fadeTo(audio, targetVolume, durationMs, options) {
      clear();
      const from = clampVolume(audio.volume);
      const to = clampVolume(targetVolume);
      const pauseOnComplete = Boolean(options?.pauseOnComplete);
      const finish = () => {
        clear();
        audio.volume = to;
        if (pauseOnComplete) audio.pause();
        options?.onComplete?.();
      };

      if (durationMs <= 0 || Math.abs(to - from) < 0.002) {
        finish();
        return;
      }

      pausing = pauseOnComplete;
      const start = now();
      timer = setInterval(() => {
        const t = Math.min(1, Math.max(0, (now() - start) / durationMs));
        const eased = 0.5 - 0.5 * Math.cos(Math.PI * t);
        audio.volume = clampVolume(from + (to - from) * eased);
        if (t >= 1) {
          finish();
        }
      }, 16);
    },
  };
}
