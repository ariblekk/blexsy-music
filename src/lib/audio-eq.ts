export interface EqBandSpec {
  freq: number;
  label: string;
  type: BiquadFilterType;
}

export const EQ_BANDS: readonly EqBandSpec[] = [
  { freq: 31, label: "31", type: "lowshelf" },
  { freq: 62, label: "62", type: "peaking" },
  { freq: 125, label: "125", type: "peaking" },
  { freq: 250, label: "250", type: "peaking" },
  { freq: 500, label: "500", type: "peaking" },
  { freq: 1000, label: "1K", type: "peaking" },
  { freq: 2000, label: "2K", type: "peaking" },
  { freq: 4000, label: "4K", type: "peaking" },
  { freq: 8000, label: "8K", type: "peaking" },
  { freq: 16000, label: "16K", type: "highshelf" },
] as const;

export const EQ_PRESETS: Record<string, readonly number[]> = {
  Flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  "Bass Boost": [6, 5, 4, 2, 0, 0, 0, 1, 2, 2],
  Vocal: [-2, -2, -1, 1, 3, 4, 3, 2, 0, -1],
  Pop: [-1, 1, 3, 4, 2, 0, 1, 2, 3, 2],
  Rock: [4, 3, 1, -1, -1, 1, 3, 4, 4, 3],
  Acoustic: [2, 2, 1, 0, 1, 1, 2, 3, 2, 1],
};

export const EQ_MIN_DB = -12;
export const EQ_MAX_DB = 12;

export function clampEqDb(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(EQ_MIN_DB, Math.min(EQ_MAX_DB, Math.round(value * 2) / 2));
}

export function normalizeEqBands(bands?: readonly number[] | null): number[] {
  return EQ_BANDS.map((_, i) => clampEqDb(bands?.[i] ?? 0));
}
