import { describe, expect, it } from "vitest";
import {
  localSourceFor,
  normalizeLocalSourceAddress,
  parseLocalSources,
  serializeLocalSources,
  withLocalSource,
} from "./localSources";

describe("local sources", () => {
  it("trims an address and treats a blank one as absent", () => {
    expect(normalizeLocalSourceAddress("  ./local/a.mp3 ")).toBe("./local/a.mp3");
    expect(normalizeLocalSourceAddress("https://example.com/a.mp3")).toBe("https://example.com/a.mp3");
    expect(normalizeLocalSourceAddress("")).toBeNull();
    expect(normalizeLocalSourceAddress("   ")).toBeNull();
  });

  it("parses a stored payload, skipping junk", () => {
    const map = parseLocalSources({
      "album/a.mp3": " ./local/a.mp3 ",
      "album/b.mp3": "",
      "album/c.mp3": 42,
      "album/d.mp3": "https://example.com/d.mp3",
    });
    expect(map.size).toBe(2);
    expect(map.get("album/a.mp3")).toBe("./local/a.mp3");
    expect(map.get("album/d.mp3")).toBe("https://example.com/d.mp3");
  });

  it("ignores a payload that is not an object", () => {
    expect(parseLocalSources(null).size).toBe(0);
    expect(parseLocalSources("nope").size).toBe(0);
    expect(parseLocalSources([1, 2]).size).toBe(0);
  });

  it("resolves a song's address only when it has one", () => {
    const map = new Map([["album/a.mp3", "./local/a.mp3"]]);
    expect(localSourceFor(map, "album/a.mp3")).toBe("./local/a.mp3");
    expect(localSourceFor(map, "album/b.mp3")).toBeNull();
    expect(localSourceFor(map, null)).toBeNull();
  });

  it("adds and removes an address without mutating the original", () => {
    const original = new Map([["album/a.mp3", "./local/a.mp3"]]);
    const added = withLocalSource(original, "album/b.mp3", " ./local/b.mp3 ");
    expect(added.get("album/b.mp3")).toBe("./local/b.mp3");
    expect(original.has("album/b.mp3")).toBe(false);

    const removed = withLocalSource(added, "album/a.mp3", null);
    expect(removed.has("album/a.mp3")).toBe(false);
    expect(added.has("album/a.mp3")).toBe(true);

    const cleared = withLocalSource(added, "album/b.mp3", "   ");
    expect(cleared.has("album/b.mp3")).toBe(false);
  });

  it("round-trips through its stored form", () => {
    const map = new Map([
      ["album/a.mp3", "./local/a.mp3"],
      ["album/b.mp3", "https://example.com/b.mp3"],
    ]);
    const stored = serializeLocalSources(map);
    expect(stored).toEqual({
      "album/a.mp3": "./local/a.mp3",
      "album/b.mp3": "https://example.com/b.mp3",
    });
    expect(parseLocalSources(JSON.parse(JSON.stringify(stored)))).toEqual(map);
  });
});
