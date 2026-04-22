import { describe, it, expect } from "vitest";
import { parseTunnelUrl } from "../src/tunnel-manager.js";

describe("parseTunnelUrl", () => {
  it("parses trycloudflare.com URL from stdout", () => {
    const output = "2026-03-21T10:00:00Z INF |  https://some-random-name.trycloudflare.com";
    expect(parseTunnelUrl(output)).toBe("https://some-random-name.trycloudflare.com");
  });
  it("returns null for non-URL output", () => {
    expect(parseTunnelUrl("Starting tunnel...")).toBeNull();
  });
  it("parses custom domain URL", () => {
    const output = "INF | https://oficina.example.com registered";
    expect(parseTunnelUrl(output)).toBe("https://oficina.example.com");
  });
});
