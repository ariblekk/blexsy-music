import type { Track } from "@/types";

export interface TrackArtistOption {
  id: string;
  name: string;
}

export function getTrackArtists(track: Pick<Track, "artist" | "artistIds">): TrackArtistOption[] {
  const rawArtist = (track.artist || "").trim();
  const ids = (track.artistIds || []).map((id) => id.trim()).filter(Boolean);

  if (ids.length === 1) {
    return [{ id: ids[0], name: rawArtist || "Artis" }];
  }

  const names = rawArtist
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s.toLowerCase() !== "unknown artist");

  if (ids.length > 1) {
    if (names.length === ids.length) {
      return ids.map((id, i) => ({ id, name: names[i] }));
    }
    // Handle an artist name containing a comma (e.g. "Tyler, The Creator, Kali Uchis")
    if (names.length > ids.length) {
      const overflow = names.length - ids.length;
      const merged = [names.slice(0, overflow + 1).join(", "), ...names.slice(overflow + 1)];
      return ids.map((id, i) => ({ id, name: merged[i] || `Artis ${i + 1}` }));
    }
    return ids.map((id, i) => ({ id, name: names[i] || `Artis ${i + 1}` }));
  }

  return names.map((name) => ({ id: name, name }));
}
