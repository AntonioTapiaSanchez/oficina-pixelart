import { describe, it, expect } from "vitest";
import { isPrivateIP } from "../src/postman-proxy.js";

describe("postman-proxy", () => {
  describe("isPrivateIP", () => {
    it("blocks localhost", () => {
      expect(isPrivateIP("127.0.0.1")).toBe(true);
      expect(isPrivateIP("::1")).toBe(true);
    });
    it("blocks private ranges", () => {
      expect(isPrivateIP("10.0.0.1")).toBe(true);
      expect(isPrivateIP("192.168.1.1")).toBe(true);
      expect(isPrivateIP("172.16.0.1")).toBe(true);
      expect(isPrivateIP("169.254.1.1")).toBe(true);
    });
    it("allows public IPs", () => {
      expect(isPrivateIP("8.8.8.8")).toBe(false);
      expect(isPrivateIP("1.1.1.1")).toBe(false);
      expect(isPrivateIP("203.0.113.1")).toBe(false);
    });
    it("blocks link-local IPv6", () => {
      expect(isPrivateIP("fc00::1")).toBe(true);
      expect(isPrivateIP("fe80::1")).toBe(true);
    });
  });
});
