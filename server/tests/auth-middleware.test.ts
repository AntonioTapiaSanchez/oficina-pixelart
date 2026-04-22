import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock remote-auth before importing the module under test
vi.mock("../src/remote-auth.js", () => ({
  validateToken: vi.fn(),
  refreshSessionActivity: vi.fn(),
}));

import {
  isLocalRequest,
  getClientIp,
  remoteAuthMiddleware,
  localhostOnly,
} from "../src/auth-middleware.js";
import { validateToken, refreshSessionActivity } from "../src/remote-auth.js";

// ---------- Helpers ----------

function mockReq(overrides: Record<string, any> = {}): any {
  return {
    socket: { remoteAddress: "127.0.0.1" },
    headers: {},
    cookies: {},
    path: "/api/agents",
    ...overrides,
  };
}

function mockRes(): any {
  const res: any = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  return res;
}

beforeEach(() => {
  vi.clearAllMocks();
});

// ---------- isLocalRequest ----------

describe("auth-middleware: isLocalRequest", () => {
  it("returns true for 127.0.0.1 without CF header", () => {
    const req = mockReq({ socket: { remoteAddress: "127.0.0.1" } });
    expect(isLocalRequest(req)).toBe(true);
  });

  it("returns true for ::1 without CF header", () => {
    const req = mockReq({ socket: { remoteAddress: "::1" } });
    expect(isLocalRequest(req)).toBe(true);
  });

  it("returns true for ::ffff:127.0.0.1 without CF header", () => {
    const req = mockReq({ socket: { remoteAddress: "::ffff:127.0.0.1" } });
    expect(isLocalRequest(req)).toBe(true);
  });

  it("returns false for 127.0.0.1 WITH CF-Connecting-IP header", () => {
    const req = mockReq({
      socket: { remoteAddress: "127.0.0.1" },
      headers: { "cf-connecting-ip": "203.0.113.50" },
    });
    expect(isLocalRequest(req)).toBe(false);
  });

  it("returns false for external IP", () => {
    const req = mockReq({ socket: { remoteAddress: "203.0.113.50" } });
    expect(isLocalRequest(req)).toBe(false);
  });
});

// ---------- getClientIp ----------

describe("auth-middleware: getClientIp", () => {
  it("returns CF-Connecting-IP when present", () => {
    const req = mockReq({
      socket: { remoteAddress: "127.0.0.1" },
      headers: { "cf-connecting-ip": "203.0.113.50" },
    });
    expect(getClientIp(req)).toBe("203.0.113.50");
  });

  it("returns remoteAddress when no CF header", () => {
    const req = mockReq({ socket: { remoteAddress: "10.0.0.5" } });
    expect(getClientIp(req)).toBe("10.0.0.5");
  });
});

// ---------- remoteAuthMiddleware ----------

describe("auth-middleware: remoteAuthMiddleware", () => {
  it("sets isLocal=true and userRole=controller for local requests", () => {
    const req = mockReq();
    const res = mockRes();
    const next = vi.fn();

    remoteAuthMiddleware(req, res, next);

    expect(req.isLocal).toBe(true);
    expect(req.userRole).toBe("controller");
    expect(next).toHaveBeenCalled();
  });

  it("allows public path /auth/login without auth", () => {
    const req = mockReq({
      socket: { remoteAddress: "203.0.113.50" },
      path: "/auth/login",
    });
    const res = mockRes();
    const next = vi.fn();

    remoteAuthMiddleware(req, res, next);

    expect(req.isLocal).toBe(false);
    expect(next).toHaveBeenCalled();
  });

  it("allows public path /auth/verify without auth", () => {
    const req = mockReq({
      socket: { remoteAddress: "203.0.113.50" },
      path: "/auth/verify",
    });
    const res = mockRes();
    const next = vi.fn();

    remoteAuthMiddleware(req, res, next);

    expect(req.isLocal).toBe(false);
    expect(next).toHaveBeenCalled();
  });

  it("allows public path /api/tunnel/qr without auth", () => {
    const req = mockReq({
      socket: { remoteAddress: "203.0.113.50" },
      path: "/api/tunnel/qr",
    });
    const res = mockRes();
    const next = vi.fn();

    remoteAuthMiddleware(req, res, next);

    expect(req.isLocal).toBe(false);
    expect(next).toHaveBeenCalled();
  });

  it("allows any /auth/* path without auth", () => {
    const req = mockReq({
      socket: { remoteAddress: "203.0.113.50" },
      path: "/auth/something-else",
    });
    const res = mockRes();
    const next = vi.fn();

    remoteAuthMiddleware(req, res, next);

    expect(req.isLocal).toBe(false);
    expect(next).toHaveBeenCalled();
  });

  it("returns 401 auth_required when no session token cookie", () => {
    const req = mockReq({
      socket: { remoteAddress: "203.0.113.50" },
      cookies: {},
    });
    const res = mockRes();
    const next = vi.fn();

    remoteAuthMiddleware(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({
      error: "auth_required",
      redirect: "/auth/login",
    });
  });

  it("returns 401 session_invalid for invalid token", () => {
    vi.mocked(validateToken).mockReturnValue(null);

    const req = mockReq({
      socket: { remoteAddress: "203.0.113.50" },
      cookies: { "session-token": "bad-token" },
    });
    const res = mockRes();
    const next = vi.fn();

    remoteAuthMiddleware(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({
      error: "session_invalid",
      redirect: "/auth/login",
    });
  });

  it("allows valid session token and sets req fields", () => {
    const fakeSession = {
      id: "sess-123",
      token: "valid-token",
      deviceName: "Mac / Chrome",
      ip: "203.0.113.50",
      authenticatedAt: Date.now(),
      lastActivity: Date.now(),
      expiresAt: Date.now() + 3600000,
      idleExpiresAt: Date.now() + 3600000,
    };
    vi.mocked(validateToken).mockReturnValue(fakeSession);

    const req = mockReq({
      socket: { remoteAddress: "203.0.113.50" },
      cookies: { "session-token": "valid-token" },
    });
    const res = mockRes();
    const next = vi.fn();

    remoteAuthMiddleware(req, res, next);

    expect(refreshSessionActivity).toHaveBeenCalledWith("valid-token");
    expect(req.isLocal).toBe(false);
    expect(req.userRole).toBe("controller");
    expect(req.sessionId).toBe("sess-123");
    expect(next).toHaveBeenCalled();
  });
});

// ---------- localhostOnly ----------

describe("auth-middleware: localhostOnly", () => {
  it("calls next() for local requests", () => {
    const req = mockReq();
    (req as any).isLocal = true;
    const res = mockRes();
    const next = vi.fn();

    localhostOnly(req, res, next);

    expect(next).toHaveBeenCalled();
  });

  it("returns 403 for non-local requests", () => {
    const req = mockReq({ socket: { remoteAddress: "203.0.113.50" } });
    (req as any).isLocal = false;
    const res = mockRes();
    const next = vi.fn();

    localhostOnly(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({ error: "localhost_only" });
  });
});
