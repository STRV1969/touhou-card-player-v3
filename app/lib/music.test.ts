import { describe, expect, it } from "vitest";
import { GlobalData, MusicSelectionMap } from "../types/Configs";
import { musicIdFor, musicInfoFor, musicSourceFor, parseMusicInfo } from "./music";

function fixture() {
  const data = new GlobalData();
  data.applyFetchedCharacters({
    Character: { card: "card.png", music: ["Album/01. ZUN - Song.mp3", "Album/02. ZUN - Other.mp3"] },
    Disabled: { card: "card.png", music: ["Album/03. ZUN - Third.mp3"] },
  });
  data.applyFetchedSources({
    "Album/01. ZUN - Song.mp3": "https://cloud.example/song.mp3",
    "Album/02. ZUN - Other.mp3": "https://cloud.example/other.mp3",
    "Album/03. ZUN - Third.mp3": "https://cloud.example/third.mp3",
  });
  const selection: MusicSelectionMap = new Map([["Character", 0], ["Disabled", -1]]);
  return { data, selection };
}

describe("music lookup", () => {
  it("resolves the chosen track and its cloud url", () => {
    const { data, selection } = fixture();
    expect(musicIdFor(data, selection, "Character")).toBe("Album/01. ZUN - Song.mp3");
    expect(musicSourceFor(data, selection, "Character")).toBe("https://cloud.example/song.mp3");
    expect(musicIdFor(data, selection, "Disabled")).toBeNull();
    expect(musicSourceFor(data, selection, "Disabled")).toBeNull();
    expect(musicIdFor(data, selection, "Unknown")).toBeNull();
  });

  it("plays a local address instead of the cloud one for that song only", () => {
    const { data, selection } = fixture();
    const local = new Map([["Album/01. ZUN - Song.mp3", "./local/song.mp3"]]);
    expect(musicSourceFor(data, selection, "Character", local)).toBe("./local/song.mp3");
    // A different song of the same character is unaffected.
    const other = new Map(selection);
    other.set("Character", 1);
    expect(musicSourceFor(data, other, "Character", local)).toBe("https://cloud.example/other.mp3");
  });

  it("falls back to the cloud when the local map has no entry for the song", () => {
    const { data, selection } = fixture();
    const local = new Map([["Album/99. ZUN - Unused.mp3", "./local/unused.mp3"]]);
    expect(musicSourceFor(data, selection, "Character", local)).toBe("https://cloud.example/song.mp3");
  });

  it("reports title and album for the chosen track", () => {
    const { data, selection } = fixture();
    // The author prefix is only stripped when the track is not numbered, which is how the
    // player has always rendered these labels.
    expect(musicInfoFor(data, selection, "Character")).toEqual({
      characterId: "Character",
      title: "ZUN - Song",
      album: "Album",
    });
    expect(parseMusicInfo("Album/Title.mp3")).toEqual({ album: "Album", title: "Title" });
    expect(parseMusicInfo("Album/上海アリス幻樂団 - 恋色マスタースパーク.mp3")).toEqual({
      album: "Album",
      title: "恋色マスタースパーク",
    });
  });
});
