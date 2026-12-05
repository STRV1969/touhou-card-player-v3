import { describe, expect, it } from "vitest";
import { buildJoinUrl, resolveJoinLink } from "./joinLink";

describe("resolveJoinLink", () => {
  it("reads the code and role out of a deep link", () => {
    expect(resolveJoinLink("abc123", "client", null))
      .toEqual({ code: "abc123", role: "client", lan: false });
    expect(resolveJoinLink("abc123", "observer", null))
      .toEqual({ code: "abc123", role: "observer", lan: false });
  });

  it("reads the LAN transport flag", () => {
    expect(resolveJoinLink("abc123", "client", "1"))
      .toEqual({ code: "abc123", role: "client", lan: true });
    expect(resolveJoinLink("abc123", "observer", "true"))
      .toEqual({ code: "abc123", role: "observer", lan: true });
  });

  it("ignores a link without a code", () => {
    expect(resolveJoinLink(null, "client", null)).toBeNull();
    expect(resolveJoinLink(undefined, "observer", null)).toBeNull();
    expect(resolveJoinLink("", "observer", null)).toBeNull();
  });

  it("defaults a missing or unknown role to client", () => {
    expect(resolveJoinLink("abc123", null, null))
      .toEqual({ code: "abc123", role: "client", lan: false });
    expect(resolveJoinLink("abc123", "server", null))
      .toEqual({ code: "abc123", role: "client", lan: false });
  });
});

describe("buildJoinUrl", () => {
  it("adds the code and role to the current page", () => {
    expect(buildJoinUrl("https://example.com/", "abc123", "observer"))
      .toBe("https://example.com/?code=abc123&role=observer");
  });

  it("marks a LAN join link", () => {
    expect(buildJoinUrl("https://example.com/", "abc123", "client", true))
      .toBe("https://example.com/?code=abc123&role=client&lan=1");
  });

  it("preserves unrelated query parameters", () => {
    const url = buildJoinUrl("https://example.com/?locale=ja&r2", "abc123", "client");
    expect(url).toContain("locale=ja");
    expect(url).toContain("code=abc123");
    expect(url).toContain("role=client");
  });

  it("overwrites a stale code, role and transport", () => {
    const url = buildJoinUrl(
      "https://example.com/?code=old&role=observer&lan=1", "new", "client",
    );
    expect(url).not.toContain("code=old");
    expect(url).not.toContain("role=observer");
    expect(url).not.toContain("lan=1");
    expect(url).toContain("code=new");
    expect(url).toContain("role=client");
  });
});
