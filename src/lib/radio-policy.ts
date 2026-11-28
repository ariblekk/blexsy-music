import type { Track } from "@/types";

export const RADIO_TARGET = 20;
export const RADIO_REFILL_THRESHOLD = 5;
export const RADIO_HISTORY = 10;

export function sameTrack(a: Track, b: Track): boolean {
  if (a.id && a.id === b.id) return true;
  const aVideo = a.youtubeId || (/^[\w-]{11}$/.test(a.id) ? a.id : null);
  const bVideo = b.youtubeId || (/^[\w-]{11}$/.test(b.id) ? b.id : null);
  if (aVideo && bVideo) return aVideo === bVideo;
  return !!a.title.trim() && !!a.artist.trim() &&
    a.title.trim().toLowerCase() === b.title.trim().toLowerCase() &&
    a.artist.trim().toLowerCase() === b.artist.trim().toLowerCase();
}

export function uniqueRadioTracks(existing: Track[], incoming: Track[], recent: Track[], slots: number): Track[] {
  const added: Track[] = [];
  for (const track of incoming) {
    if (added.length >= slots) break;
    if (!track.id.trim() || track.isPlayable === false) continue;
    if ([...existing, ...recent, ...added].some((other) => sameTrack(track, other))) continue;
    added.push(track);
  }
  return added;
}

export function radioRetryDelay(attempt: number): number {
  return Math.min(60_000, 5_000 * 2 ** Math.max(0, Math.min(10, attempt - 1)));
}
