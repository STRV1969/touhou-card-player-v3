import type { MusicUniqueId } from "../types/Configs";

/**
 * Per-song local sources.
 *
 * Every track normally comes from the selected cloud source (`sources_*.json`). A song can
 * instead name a local address — a file served by the app (`./local/track.mp3`), an absolute
 * URL, or anything else the media element can load — and that address wins for that song only.
 * The map is keyed by the music id, so it follows the track rather than the character.
 */

const MaxAddressLength = 2048;

/** Reads a localStorage payload into a map, dropping anything that is not a usable address. */
export function parseLocalSources(json: unknown): Map<MusicUniqueId, string> {
  const result = new Map<MusicUniqueId, string>();
  if (!json || typeof json !== "object") { return result; }
  for (const [musicId, value] of Object.entries(json as Record<string, unknown>)) {
    if (typeof value !== "string") { continue; }
    const address = normalizeLocalSourceAddress(value);
    if (address === null) { continue; }
    result.set(musicId, address);
  }
  return result;
}

/** Trims an address; an empty string means "no local source" (cloud). */
export function normalizeLocalSourceAddress(value: string): string | null {
  if (typeof value !== "string") { return null; }
  const trimmed = value.trim();
  if (trimmed === "") { return null; }
  return trimmed.slice(0, MaxAddressLength);
}

/** The local address configured for a song, or null when it uses the cloud. */
export function localSourceFor(
  localSources: Map<MusicUniqueId, string>, musicId: MusicUniqueId | null,
): string | null {
  if (musicId === null) { return null; }
  return localSources.get(musicId) ?? null;
}

/** A copy with one song's address replaced (or removed when `address` is empty). */
export function withLocalSource(
  localSources: Map<MusicUniqueId, string>, musicId: MusicUniqueId, address: string | null,
): Map<MusicUniqueId, string> {
  const next = new Map(localSources);
  const normalized = address === null ? null : normalizeLocalSourceAddress(address);
  if (normalized === null) {
    next.delete(musicId);
  } else {
    next.set(musicId, normalized);
  }
  return next;
}

/** The map as a plain object, ready for JSON.stringify. */
export function serializeLocalSources(
  localSources: Map<MusicUniqueId, string>,
): Record<string, string> {
  const result: Record<string, string> = {};
  localSources.forEach((address, musicId) => { result[musicId] = address; });
  return result;
}
