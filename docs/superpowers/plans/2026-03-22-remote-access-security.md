# Remote Access Security Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Secure remote access to oficina-pixelart via temporal access codes + session tokens, protecting all endpoints and WebSocket when exposed through Cloudflare Tunnel.

**Architecture:** Server-side RAM-only session management. Owner generates a 6-char access code, remote users authenticate via OTP login screen, receive httpOnly cookie with session token. All remote HTTP requests validated by middleware via cookie. WebSocket validates token from cookie during HTTP upgrade (same-origin, cookies sent automatically). Sessions tracked by device with active revocation push via WebSocket.

**Tech Stack:** Node.js crypto (code/token generation), Express middleware, cookie-parser, ua-parser-js (device detection), httpOnly cookies.

**Spec:** `docs/superpowers/specs/2026-03-22-remote-access-security-design.md`

**CRITICAL CONSTRAINT:** Do NOT break existing local functionality. Local access (localhost/127.0.0.1) must continue to work exactly as before with zero auth friction.

---

## File Structure

### New Files

| File | Responsibility |
|------|---------------|
| `server/src/remote-auth.ts` | Core auth logic: code generation, session CRUD, token validation, rate limiting |
| `server/src/auth-routes.ts` | Express routes for `/auth/*` endpoints |
| `server/src/auth-middleware.ts` | Middleware that gates remote requests, detects localhost properly |
| `server/tests/remote-auth.test.ts` | Unit tests for remote-auth module |
| `server/tests/auth-middleware.test.ts` | Unit tests for middleware |
| `client/src/components/RemoteLoginScreen.tsx` | OTP login screen for remote users |
| `client/src/components/RemoteAccessPanel.tsx` | Session management panel for owner (inside tunnel UI) |

### Modified Files

| File | Change |
|------|--------|
| `server/src/index.ts` | Replace `attachRole`/`requireController` with new auth middleware |
| `server/src/ws.ts` | Add auth handshake for remote WebSocket connections |
| `server/src/tunnel-manager.ts` | Clear sessions on tunnel stop |
| `server/src/voice-routes.ts` | Protect tunnel start/stop with localhost-only, update `/api/auth/role` |
| `server/src/terminal-routes.ts` | Add auth middleware to exec/create routes |
| `client/src/ws-client.ts` | Send auth handshake as first WS message when remote |
| `client/src/store.ts` | Add `sessionToken`, `isRemote`, `isAuthenticated` state |
| `client/src/App.tsx` | Gate app behind auth check when remote |
| `client/src/components/TunnelControl.tsx` | Integrate RemoteAccessPanel, show code generation |

### Removed

| File | Reason |
|------|--------|
| `server/src/role-auth.ts` | Replaced entirely by `auth-middleware.ts` + `remote-auth.ts` |

---

## Task 1: Core Auth Module (server/src/remote-auth.ts)

**Files:**
- Create: `server/src/remote-auth.ts`
- Create: `server/tests/remote-auth.test.ts`

- [ ] **Step 1: Write failing tests for code generation**

```typescript
// server/tests/remote-auth.test.ts
import { describe, it, expect, beforeEach } from "vitest";
import {
  generateAccessCode,
  getActiveCode,
  revokeAccessCode,
} from "../src/remote-auth.js";

describe("remote-auth: access code", () => {
  beforeEach(() => {
    revokeAccessCode();
  });

  it("generates a 6-char code in XXX-XXX format", () => {
    const code = generateAccessCode("tunnel-123");
    expect(code).toMatch(/^[A-Z0-9]{3}-[A-Z0-9]{3}$/);
  });

  it("returns active code", () => {
    generateAccessCode("tunnel-123");
    const active = getActiveCode();
    expect(active).not.toBeNull();
    expect(active!.tunnelId).toBe("tunnel-123");
  });

  it("generating new code invalidates previous", () => {
    const code1 = generateAccessCode("tunnel-123");
    const code2 = generateAccessCode("tunnel-123");
    expect(code1).not.toBe(code2);
    expect(getActiveCode()!.code).toBe(code2);
  });

  it("revokeAccessCode clears everything", () => {
    generateAccessCode("tunnel-123");
    revokeAccessCode();
    expect(getActiveCode()).toBeNull();
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -w server -- --run remote-auth`
Expected: FAIL — module not found

- [ ] **Step 3: Implement code generation**

```typescript
// server/src/remote-auth.ts
import { randomBytes, randomUUID } from "node:crypto";

// --- Types ---

export interface AccessCode {
  code: string;
  createdAt: number;
  tunnelId: string;
}

export interface Session {
  id: string;
  token: string;
  deviceName: string;
  ip: string;
  authenticatedAt: number;
  lastActivity: number;
  expiresAt: number;
  idleExpiresAt: number;
}

interface IpAttempt {
  count: number;
  blockedUntil: number;
}

// --- State (RAM only) ---

let activeCode: AccessCode | null = null;
const sessions = new Map<string, Session>();
const ipAttempts = new Map<string, IpAttempt>();
let globalFailures = { count: 0, since: Date.now() };

const MAX_SESSIONS = 3;
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const IDLE_TIMEOUT_MS = 60 * 60 * 1000; // 1 hour
const IP_MAX_ATTEMPTS = 3;
const IP_BLOCK_MS = 5 * 60 * 1000; // 5 minutes
const GLOBAL_MAX_FAILURES = 10;
const GLOBAL_WINDOW_MS = 15 * 60 * 1000; // 15 minutes

// --- Access Code ---

export function generateAccessCode(tunnelId: string): string {
  // Generating a new code revokes everything
  revokeAccessCode();

  const bytes = randomBytes(3);
  const raw = bytes.toString("hex").toUpperCase().slice(0, 6);
  const code = `${raw.slice(0, 3)}-${raw.slice(3, 6)}`;

  activeCode = { code, createdAt: Date.now(), tunnelId };
  return code;
}

export function getActiveCode(): AccessCode | null {
  return activeCode;
}

export function revokeAccessCode(): void {
  activeCode = null;
  sessions.clear();
  globalFailures = { count: 0, since: Date.now() };
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -w server -- --run remote-auth`
Expected: PASS

- [ ] **Step 5: Write failing tests for session management**

```typescript
// Append to server/tests/remote-auth.test.ts
import {
  verifyCodeAndCreateSession,
  getSession,
  getSessions,
  revokeSession,
  revokeAllSessions,
  validateToken,
  refreshSessionActivity,
} from "../src/remote-auth.js";

describe("remote-auth: sessions", () => {
  beforeEach(() => {
    revokeAccessCode();
  });

  it("verifyCodeAndCreateSession returns session on valid code", () => {
    const code = generateAccessCode("t1");
    const result = verifyCodeAndCreateSession(code, "Chrome/120", "1.2.3.4");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.session.token).toHaveLength(64);
      expect(result.session.deviceName).toContain("Chrome");
      expect(result.session.ip).toBe("1.2.3.4");
    }
  });

  it("rejects invalid code", () => {
    generateAccessCode("t1");
    const result = verifyCodeAndCreateSession("XXX-XXX", "Chrome", "1.2.3.4");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("invalid_code");
  });

  it("rejects when no active code", () => {
    const result = verifyCodeAndCreateSession("ABC-123", "Chrome", "1.2.3.4");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("no_active_code");
  });

  it("rejects when max sessions reached", () => {
    const code = generateAccessCode("t1");
    verifyCodeAndCreateSession(code, "Device1", "1.1.1.1");
    verifyCodeAndCreateSession(code, "Device2", "2.2.2.2");
    verifyCodeAndCreateSession(code, "Device3", "3.3.3.3");
    const result = verifyCodeAndCreateSession(code, "Device4", "4.4.4.4");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("max_sessions");
  });

  it("validates token correctly", () => {
    const code = generateAccessCode("t1");
    const result = verifyCodeAndCreateSession(code, "Chrome", "1.2.3.4");
    if (!result.ok) throw new Error("should be ok");
    const session = validateToken(result.session.token);
    expect(session).not.toBeNull();
    expect(session!.id).toBe(result.session.id);
  });

  it("returns null for invalid token", () => {
    expect(validateToken("nonexistent")).toBeNull();
  });

  it("revokes individual session", () => {
    const code = generateAccessCode("t1");
    const result = verifyCodeAndCreateSession(code, "Chrome", "1.2.3.4");
    if (!result.ok) throw new Error("should be ok");
    revokeSession(result.session.id);
    expect(validateToken(result.session.token)).toBeNull();
  });

  it("lists all sessions without exposing tokens", () => {
    const code = generateAccessCode("t1");
    verifyCodeAndCreateSession(code, "Chrome", "1.1.1.1");
    verifyCodeAndCreateSession(code, "Safari", "2.2.2.2");
    const list = getSessions();
    expect(list).toHaveLength(2);
    expect(list[0]).not.toHaveProperty("token");
  });

  it("refreshSessionActivity updates lastActivity and idleExpiresAt", () => {
    const code = generateAccessCode("t1");
    const result = verifyCodeAndCreateSession(code, "Chrome", "1.2.3.4");
    if (!result.ok) throw new Error("should be ok");
    const before = result.session.lastActivity;
    // Small delay
    refreshSessionActivity(result.session.token);
    const session = validateToken(result.session.token);
    expect(session!.lastActivity).toBeGreaterThanOrEqual(before);
  });
});

describe("remote-auth: rate limiting", () => {
  beforeEach(() => {
    revokeAccessCode();
  });

  it("blocks IP after 3 failed attempts", () => {
    generateAccessCode("t1");
    verifyCodeAndCreateSession("BAD-111", "Chrome", "5.5.5.5");
    verifyCodeAndCreateSession("BAD-222", "Chrome", "5.5.5.5");
    verifyCodeAndCreateSession("BAD-333", "Chrome", "5.5.5.5");
    const result = verifyCodeAndCreateSession("BAD-444", "Chrome", "5.5.5.5");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("ip_blocked");
  });

  it("locks code after 10 global failures", () => {
    generateAccessCode("t1");
    for (let i = 0; i < 10; i++) {
      verifyCodeAndCreateSession(`BAD-${String(i).padStart(3, "0")}`, "Chrome", `${i}.0.0.1`);
    }
    const result = verifyCodeAndCreateSession("BAD-999", "Chrome", "99.0.0.1");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("code_locked");
  });
});
```

- [ ] **Step 6: Run tests to verify they fail**

Run: `npm test -w server -- --run remote-auth`
Expected: FAIL — functions not exported

- [ ] **Step 7: Implement session management and rate limiting**

Append to `server/src/remote-auth.ts`:

```typescript
// --- Verification Result ---

type VerifyResult =
  | { ok: true; session: Session }
  | { ok: false; error: "no_active_code" | "invalid_code" | "max_sessions" | "ip_blocked" | "code_locked" };

// --- Rate Limiting ---

function isIpBlocked(ip: string): boolean {
  const attempt = ipAttempts.get(ip);
  if (!attempt) return false;
  if (Date.now() < attempt.blockedUntil) return true;
  if (Date.now() >= attempt.blockedUntil) {
    ipAttempts.delete(ip);
    return false;
  }
  return false;
}

function recordFailedAttempt(ip: string): void {
  const attempt = ipAttempts.get(ip) || { count: 0, blockedUntil: 0 };
  attempt.count++;
  if (attempt.count >= IP_MAX_ATTEMPTS) {
    attempt.blockedUntil = Date.now() + IP_BLOCK_MS;
  }
  ipAttempts.set(ip, attempt);

  // Global failures
  if (Date.now() - globalFailures.since > GLOBAL_WINDOW_MS) {
    globalFailures = { count: 0, since: Date.now() };
  }
  globalFailures.count++;
}

function isCodeLocked(): boolean {
  if (Date.now() - globalFailures.since > GLOBAL_WINDOW_MS) {
    globalFailures = { count: 0, since: Date.now() };
    return false;
  }
  return globalFailures.count >= GLOBAL_MAX_FAILURES;
}

// --- Session Management ---

export function verifyCodeAndCreateSession(
  code: string,
  userAgent: string,
  ip: string,
): VerifyResult {
  if (isCodeLocked()) return { ok: false, error: "code_locked" };
  if (isIpBlocked(ip)) return { ok: false, error: "ip_blocked" };
  if (!activeCode) return { ok: false, error: "no_active_code" };

  const normalized = code.toUpperCase().trim();
  if (normalized !== activeCode.code) {
    recordFailedAttempt(ip);
    return { ok: false, error: "invalid_code" };
  }

  if (sessions.size >= MAX_SESSIONS) {
    return { ok: false, error: "max_sessions" };
  }

  const now = Date.now();
  const token = randomBytes(32).toString("hex");
  const session: Session = {
    id: randomUUID(),
    token,
    deviceName: parseDeviceName(userAgent),
    ip,
    authenticatedAt: now,
    lastActivity: now,
    expiresAt: now + SESSION_TTL_MS,
    idleExpiresAt: now + IDLE_TIMEOUT_MS,
  };

  sessions.set(token, session);
  return { ok: true, session };
}

export function validateToken(token: string): Session | null {
  const session = sessions.get(token);
  if (!session) return null;

  const now = Date.now();
  if (now > session.expiresAt || now > session.idleExpiresAt) {
    sessions.delete(token);
    return null;
  }

  return session;
}

export function refreshSessionActivity(token: string): void {
  const session = sessions.get(token);
  if (session) {
    session.lastActivity = Date.now();
    session.idleExpiresAt = Date.now() + IDLE_TIMEOUT_MS;
  }
}

export function getSession(sessionId: string): Session | undefined {
  for (const s of sessions.values()) {
    if (s.id === sessionId) return s;
  }
  return undefined;
}

export function getSessions(): Omit<Session, "token">[] {
  return Array.from(sessions.values()).map(({ token: _t, ...rest }) => rest);
}

export function revokeSession(sessionId: string): boolean {
  for (const [token, s] of sessions.entries()) {
    if (s.id === sessionId) {
      sessions.delete(token);
      return true;
    }
  }
  return false;
}

export function revokeAllSessions(): void {
  sessions.clear();
}

export function getSessionByToken(token: string): Session | null {
  return sessions.get(token) ?? null;
}

// --- Helpers ---

import UAParser from "ua-parser-js";

function parseDeviceName(ua: string): string {
  const parser = new UAParser(ua);
  const device = parser.getDevice();
  const os = parser.getOS();
  const browser = parser.getBrowser();

  const deviceName = device.model || os.name || "Unknown";
  const browserName = browser.name || "Unknown";
  return `${deviceName} / ${browserName}`;
}
```

- [ ] **Step 8: Run all tests**

Run: `npm test -w server -- --run remote-auth`
Expected: ALL PASS

- [ ] **Step 9: Commit**

```bash
git add server/src/remote-auth.ts server/tests/remote-auth.test.ts
git commit -m "feat: add remote-auth module with code generation, sessions, and rate limiting"
```

---

## Task 2: Auth Middleware (server/src/auth-middleware.ts)

**Files:**
- Create: `server/src/auth-middleware.ts`
- Create: `server/tests/auth-middleware.test.ts`

- [ ] **Step 1: Write failing tests for localhost detection and token validation**

```typescript
// server/tests/auth-middleware.test.ts
import { describe, it, expect, vi, beforeEach } from "vitest";
import { isLocalRequest } from "../src/auth-middleware.js";

describe("auth-middleware: isLocalRequest", () => {
  it("returns true for 127.0.0.1 without CF header", () => {
    const req = {
      socket: { remoteAddress: "127.0.0.1" },
      headers: {},
    } as any;
    expect(isLocalRequest(req)).toBe(true);
  });

  it("returns true for ::1 without CF header", () => {
    const req = {
      socket: { remoteAddress: "::1" },
      headers: {},
    } as any;
    expect(isLocalRequest(req)).toBe(true);
  });

  it("returns false for 127.0.0.1 WITH CF-Connecting-IP header", () => {
    const req = {
      socket: { remoteAddress: "127.0.0.1" },
      headers: { "cf-connecting-ip": "1.2.3.4" },
    } as any;
    expect(isLocalRequest(req)).toBe(false);
  });

  it("returns false for external IP", () => {
    const req = {
      socket: { remoteAddress: "1.2.3.4" },
      headers: {},
    } as any;
    expect(isLocalRequest(req)).toBe(false);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -w server -- --run auth-middleware`
Expected: FAIL

- [ ] **Step 3: Implement auth middleware**

```typescript
// server/src/auth-middleware.ts
import type { Request, Response, NextFunction } from "express";
import { validateToken, refreshSessionActivity } from "./remote-auth.js";

export function isLocalRequest(req: Request): boolean {
  const remoteAddr = req.socket?.remoteAddress;
  const isLoopback = remoteAddr === "127.0.0.1" || remoteAddr === "::1" || remoteAddr === "::ffff:127.0.0.1";
  const hasCfHeader = !!req.headers["cf-connecting-ip"];
  return isLoopback && !hasCfHeader;
}

export function getClientIp(req: Request): string {
  return (req.headers["cf-connecting-ip"] as string) || req.socket?.remoteAddress || "unknown";
}

// Public routes that don't need auth even when remote
const PUBLIC_PATHS = new Set([
  "/auth/login",
  "/auth/verify",
  "/api/tunnel/qr",
]);

function isPublicPath(path: string): boolean {
  return PUBLIC_PATHS.has(path) || path.startsWith("/auth/");
}

/**
 * Main auth middleware. Local requests pass through.
 * Remote requests must have valid session token in cookie.
 */
export function remoteAuthMiddleware(req: Request, res: Response, next: NextFunction): void {
  // Local access — no auth needed
  if (isLocalRequest(req)) {
    (req as any).isLocal = true;
    (req as any).userRole = "controller";
    next();
    return;
  }

  // Remote access — public routes allowed
  if (isPublicPath(req.path)) {
    (req as any).isLocal = false;
    next();
    return;
  }

  // Remote access — validate session token from cookie
  const token = req.cookies?.["session-token"];
  if (!token) {
    res.status(401).json({ error: "auth_required", redirect: "/auth/login" });
    return;
  }

  const session = validateToken(token);
  if (!session) {
    res.status(401).json({ error: "session_invalid", redirect: "/auth/login" });
    return;
  }

  // Valid session — refresh activity and continue
  refreshSessionActivity(token);
  (req as any).isLocal = false;
  (req as any).userRole = "controller";
  (req as any).sessionId = session.id;
  next();
}

/**
 * Guards endpoints that ONLY the local owner can access.
 * Used for: code generation, session management, tunnel control.
 */
export function localhostOnly(req: Request, res: Response, next: NextFunction): void {
  if (!isLocalRequest(req)) {
    res.status(403).json({ error: "localhost_only" });
    return;
  }
  next();
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -w server -- --run auth-middleware`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add server/src/auth-middleware.ts server/tests/auth-middleware.test.ts
git commit -m "feat: add auth middleware with localhost detection and token validation"
```

---

## Task 3: Auth Routes (server/src/auth-routes.ts)

**Files:**
- Create: `server/src/auth-routes.ts`

- [ ] **Step 1: Implement auth routes**

```typescript
// server/src/auth-routes.ts
import { Router } from "express";
import {
  generateAccessCode,
  getActiveCode,
  verifyCodeAndCreateSession,
  getSessions,
  revokeSession,
  revokeAllSessions,
  revokeAccessCode,
  getSessionByToken,
} from "./remote-auth.js";
import { localhostOnly, getClientIp } from "./auth-middleware.js";

export const authRouter = Router();

// --- Localhost-only: code & session management ---

authRouter.post("/auth/generate-code", localhostOnly, (req, res) => {
  const { tunnelId } = req.body as { tunnelId?: string };
  if (!tunnelId) {
    res.status(400).json({ error: "tunnelId required" });
    return;
  }
  const code = generateAccessCode(tunnelId);
  res.json({ code, createdAt: getActiveCode()!.createdAt });
});

authRouter.get("/auth/sessions", localhostOnly, (_req, res) => {
  res.json({ sessions: getSessions(), maxSessions: 3 });
});

authRouter.delete("/auth/sessions/:sessionId", localhostOnly, (req, res) => {
  const revoked = revokeSession(req.params.sessionId);
  res.json({ revoked });
});

authRouter.delete("/auth/sessions", localhostOnly, (_req, res) => {
  revokeAllSessions();
  res.json({ revoked: true });
});

authRouter.delete("/auth/code", localhostOnly, (_req, res) => {
  revokeAccessCode();
  res.json({ revoked: true });
});

// --- Public: verification ---

authRouter.post("/auth/verify", (req, res) => {
  const { code } = req.body as { code?: string };
  if (!code) {
    res.status(400).json({ error: "code required" });
    return;
  }

  const userAgent = req.headers["user-agent"] || "unknown";
  const ip = getClientIp(req);
  const result = verifyCodeAndCreateSession(code, userAgent, ip);

  if (!result.ok) {
    const statusMap: Record<string, number> = {
      no_active_code: 404,
      invalid_code: 401,
      max_sessions: 429,
      ip_blocked: 429,
      code_locked: 423,
    };
    res.status(statusMap[result.error] || 400).json({ error: result.error });
    return;
  }

  // Set httpOnly cookie
  res.cookie("session-token", result.session.token, {
    httpOnly: true,
    secure: true, // Cloudflare tunnel is always HTTPS
    sameSite: "strict",
    maxAge: 12 * 60 * 60 * 1000, // 12 hours
  });

  // Also return token in body for WebSocket auth (cookie is httpOnly, not JS-readable)
  // Client stores this in memory only (Zustand, not localStorage) for WS handshake
  const hostname = require("os").hostname();
  res.json({
    sessionId: result.session.id,
    sessionToken: result.session.token,
    deviceName: result.session.deviceName,
    ownerName: hostname,
  });
});

// --- Authenticated remote: logout ---

authRouter.post("/auth/logout", (req, res) => {
  const token = req.cookies?.["session-token"];
  if (token) {
    const session = getSessionByToken(token);
    if (session) revokeSession(session.id);
  }
  res.clearCookie("session-token");
  res.json({ ok: true });
});

// --- Auth status (replaces old /api/auth/role) ---

authRouter.get("/auth/status", (req, res) => {
  const { isLocal, sessionId } = req as any;
  res.json({
    isLocal: !!isLocal,
    isAuthenticated: !!isLocal || !!sessionId,
    hasActiveCode: !!getActiveCode(),
  });
});
```

- [ ] **Step 2: Commit**

```bash
git add server/src/auth-routes.ts
git commit -m "feat: add auth routes for code generation, verification, session management"
```

---

## Task 4: Integrate Auth into Server (server/src/index.ts)

**Files:**
- Modify: `server/src/index.ts`
- Modify: `server/src/voice-routes.ts` (tunnel routes protection)
- Modify: `server/src/terminal-routes.ts` (protect exec)
- Delete: `server/src/role-auth.ts`

- [ ] **Step 1: Install dependencies**

Run: `npm install cookie-parser ua-parser-js -w server && npm install -D @types/cookie-parser @types/ua-parser-js -w server`

Also add new WSEvent types to `shared/src/types.ts`:
```typescript
// Add to WSEvent union type:
| { type: "auth:revoked" }
| { type: "auth:expired" }
| { type: "auth:ok"; sessionId: string }
| { type: "auth:session_alert"; message: string }
```

- [ ] **Step 2: Update index.ts — replace old auth with new middleware**

In `server/src/index.ts`:

Replace import line:
```typescript
// OLD (line 12):
import { attachRole, requireController } from "./role-auth.js";

// NEW:
import { remoteAuthMiddleware } from "./auth-middleware.js";
import { authRouter } from "./auth-routes.js";
import cookieParser from "cookie-parser";
```

Replace CORS middleware (lines 25-38) with dynamic CORS:
```typescript
import { getTunnelStatus } from "./tunnel-manager.js";

app.use((_req, res, next) => {
  const origin = _req.headers.origin || "";
  const tunnel = getTunnelStatus();
  const allowedOrigins = new Set([
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    `http://localhost:${SERVER_PORT}`,
    `http://127.0.0.1:${SERVER_PORT}`,
  ]);
  if (tunnel.active && tunnel.url) {
    allowedOrigins.add(tunnel.url);
  }
  if (origin && allowedOrigins.has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
  }
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Access-Control-Allow-Credentials", "true");
  if (_req.method === "OPTIONS") {
    res.sendStatus(204);
    return;
  }
  next();
});
```

Add cookie-parser before auth middleware:
```typescript
app.use(cookieParser());
```

Replace `app.use(attachRole)` (line 43) with:
```typescript
app.use(remoteAuthMiddleware);
```

Register auth routes BEFORE other routes:
```typescript
app.use(authRouter);
```

Remove all `requireController` usages from protected endpoints (lines 69-77) — the `remoteAuthMiddleware` now handles this globally for remote requests. Keep the endpoints as-is:
```typescript
// These no longer need individual requireController — middleware handles it
app.post("/api/cli/send", ...);
app.post("/api/agents/launch", ...);
// etc.
```

- [ ] **Step 3: Update voice-routes.ts — protect tunnel endpoints with localhostOnly**

In `server/src/voice-routes.ts`:

```typescript
// Remove old import:
// import { getRoleFromRequest } from "./role-auth.js";

// Add new import:
import { localhostOnly } from "./auth-middleware.js";

// Protect tunnel control (only owner can start/stop)
router.post("/api/tunnel/start", localhostOnly, async (_req, res) => { ... });
router.post("/api/tunnel/stop", localhostOnly, (_req, res) => { ... });

// Replace /api/auth/role — old endpoint, redirect to new
router.get("/api/auth/role", (_req, res) => {
  res.redirect("/auth/status");
});
```

**IMPORTANT:** Remove ALL references to `getRoleFromRequest` and `role-auth.js` from this file. The old auth module is being deleted.

- [ ] **Step 4: Update terminal-routes.ts — already protected by global middleware**

No change needed — `remoteAuthMiddleware` already blocks unauthenticated remote requests from reaching any endpoint. The `/api/terminal/exec` route is not a public path, so it's automatically protected.

- [ ] **Step 5: Update tunnel-manager.ts — clear sessions on tunnel stop**

In `server/src/tunnel-manager.ts`, add to `stopTunnel()`:
```typescript
import { revokeAccessCode } from "./remote-auth.js";

export function stopTunnel(): void {
  // ... existing kill logic ...
  revokeAccessCode(); // Clear all codes + sessions
  // ... existing broadcast ...
}
```

- [ ] **Step 6: Remove old role-auth.ts**

Run: `git rm server/src/role-auth.ts`

- [ ] **Step 7: Verify server starts without errors**

Run: `npm run dev` — check server starts on port 4800, no import errors.

- [ ] **Step 8: Run all existing tests to verify nothing is broken**

Run: `npm test -w server`
Expected: All existing tests pass. Fix any imports referencing `role-auth.ts`.

- [ ] **Step 9: Commit**

```bash
git add server/src/index.ts server/src/voice-routes.ts server/src/tunnel-manager.ts server/src/terminal-routes.ts
git rm server/src/role-auth.ts
git commit -m "feat: integrate auth middleware, protect all remote endpoints, remove old role-auth"
```

---

## Task 5: WebSocket Auth (server/src/ws.ts + client/src/ws-client.ts)

**Files:**
- Modify: `server/src/ws.ts`
- Modify: `client/src/ws-client.ts`

**Strategy:** Two auth mechanisms for WebSocket:
1. **Cookie-based (primary):** Browser sends cookies on same-origin WebSocket upgrade. Parse cookie from `req.headers.cookie` during upgrade.
2. **Token message (fallback):** If cookie is not present (e.g., cross-origin), client sends `{"type":"auth","token":"..."}` as first message. Token is stored in Zustand memory from `/auth/verify` response.

- [ ] **Step 1: Update server WebSocket — validate on upgrade + message fallback**

In `server/src/ws.ts`, modify the connection handler:

```typescript
import { validateToken, refreshSessionActivity } from "./remote-auth.js";
import { parse as parseCookie } from "cookie"; // built-in with cookie-parser

// Track auth state and session per connection
const clientAuth = new Map<WebSocket, { authenticated: boolean; sessionId?: string }>();

// Export for session revocation push
export function getClientAuth(): Map<WebSocket, { authenticated: boolean; sessionId?: string }> {
  return clientAuth;
}

wss.on("connection", (ws, req) => {
  // Detect if local
  const remoteAddr = req.socket?.remoteAddress;
  const isLoopback = remoteAddr === "127.0.0.1" || remoteAddr === "::1" || remoteAddr === "::ffff:127.0.0.1";
  const hasCfHeader = !!req.headers["cf-connecting-ip"];
  const isLocal = isLoopback && !hasCfHeader;

  if (isLocal) {
    // Local — auto-authenticated
    clientAuth.set(ws, { authenticated: true });
    // ... existing project subscription logic (unchanged) ...
  } else {
    // Remote — try cookie first
    const cookies = parseCookie(req.headers.cookie || "");
    const token = cookies["session-token"];

    if (token) {
      const session = validateToken(token);
      if (session) {
        clientAuth.set(ws, { authenticated: true, sessionId: session.id });
        // ... existing project subscription logic ...
        return;
      }
    }

    // No valid cookie — wait for token message (5s timeout)
    clientAuth.set(ws, { authenticated: false });
    const authTimeout = setTimeout(() => {
      if (!clientAuth.get(ws)?.authenticated) {
        ws.close(4001, "Auth timeout");
        clientAuth.delete(ws);
      }
    }, 5000);
    (ws as any).__authTimeout = authTimeout;
  }

  ws.on("close", () => {
    clientAuth.delete(ws);
  });
});
```

In the message handler, add auth check:

```typescript
ws.on("message", (data: Buffer | string, isBinary: boolean) => {
  const auth = clientAuth.get(ws);

  // Handle token message auth for unauthenticated remote connections
  if (auth && !auth.authenticated) {
    try {
      const msg = JSON.parse(data.toString());
      if (msg.type === "auth" && msg.token) {
        const session = validateToken(msg.token);
        if (session) {
          auth.authenticated = true;
          auth.sessionId = session.id;
          clearTimeout((ws as any).__authTimeout);
          ws.send(JSON.stringify({ type: "auth:ok", sessionId: session.id }));
          return;
        }
      }
    } catch {}
    ws.close(4001, "Auth failed");
    return;
  }

  // Reject messages from unauthenticated connections
  if (!auth?.authenticated) {
    return;
  }

  // ... existing message handling logic (unchanged) ...
});
```

- [ ] **Step 2: Add session revocation push**

In `server/src/ws.ts`, add a function to disconnect revoked sessions:

```typescript
/**
 * Close all WebSocket connections for a given sessionId.
 * Called when owner revokes a session.
 */
export function disconnectSession(sessionId: string): void {
  for (const [ws, auth] of clientAuth.entries()) {
    if (auth.sessionId === sessionId) {
      ws.send(JSON.stringify({ type: "auth:revoked" }));
      ws.close(4001, "Session revoked");
      clientAuth.delete(ws);
    }
  }
}

/**
 * Close all remote WebSocket connections.
 * Called when owner revokes all sessions or code.
 */
export function disconnectAllRemoteSessions(): void {
  for (const [ws, auth] of clientAuth.entries()) {
    if (auth.sessionId) {
      ws.send(JSON.stringify({ type: "auth:revoked" }));
      ws.close(4001, "Session revoked");
      clientAuth.delete(ws);
    }
  }
}
```

- [ ] **Step 3: Add periodic expired session cleanup**

In `server/src/ws.ts`:

```typescript
// Sweep expired sessions every 60 seconds
setInterval(() => {
  for (const [ws, auth] of clientAuth.entries()) {
    if (auth.sessionId) {
      // Check if session is still valid in remote-auth
      const session = getSessionByToken
      // We don't have the token here, so check by sessionId
      const valid = isSessionValid(auth.sessionId);
      if (!valid) {
        ws.send(JSON.stringify({ type: "auth:expired" }));
        ws.close(4001, "Session expired");
        clientAuth.delete(ws);
      }
    }
  }
}, 60_000);
```

Add `isSessionValid(sessionId)` to `remote-auth.ts`:
```typescript
export function isSessionValid(sessionId: string): boolean {
  for (const session of sessions.values()) {
    if (session.id === sessionId) {
      const now = Date.now();
      return now <= session.expiresAt && now <= session.idleExpiresAt;
    }
  }
  return false;
}
```

- [ ] **Step 4: Wire revocation into auth-routes**

In `server/src/auth-routes.ts`, update session revocation to push via WebSocket:

```typescript
import { disconnectSession, disconnectAllRemoteSessions } from "./ws.js";

authRouter.delete("/auth/sessions/:sessionId", localhostOnly, (req, res) => {
  const revoked = revokeSession(req.params.sessionId);
  if (revoked) disconnectSession(req.params.sessionId);
  res.json({ revoked });
});

authRouter.delete("/auth/sessions", localhostOnly, (_req, res) => {
  revokeAllSessions();
  disconnectAllRemoteSessions();
  res.json({ revoked: true });
});

authRouter.delete("/auth/code", localhostOnly, (_req, res) => {
  revokeAccessCode();
  disconnectAllRemoteSessions();
  res.json({ revoked: true });
});
```

- [ ] **Step 5: Update client WebSocket — handle revocation and auth**

In `client/src/ws-client.ts`, modify `connectWS()`:

```typescript
export function connectWS(projectPath?: string): void {
  // ... existing URL construction (unchanged) ...
  ws = new WebSocket(url);

  ws.onopen = () => {
    const isLocal = window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";
    if (!isLocal) {
      // Cookie should be sent automatically on same-origin WS.
      // As fallback, send token from memory (received from /auth/verify)
      const token = useOfficeStore.getState().sessionToken;
      if (token) {
        ws!.send(JSON.stringify({ type: "auth", token }));
      }
    }
    // ... existing onopen logic (unchanged) ...
  };

  ws.onclose = (event) => {
    const isLocal = window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";
    if (event.code === 4001 && !isLocal) {
      // Auth failed or revoked — clear session, redirect to login
      useOfficeStore.getState().clearSession();
      fetch("/auth/logout", { method: "POST", credentials: "include" }).catch(() => {});
      return; // Don't reconnect
    }
    // ... existing reconnect logic (unchanged) ...
  };
}
```

Add handler for auth events in the WS message handler:

```typescript
case "auth:revoked":
case "auth:expired":
  useOfficeStore.getState().clearSession();
  break;
```

- [ ] **Step 6: Verify local WebSocket still works unchanged**

Run: `npm run dev` — open `localhost:5173`, confirm WebSocket connects, agents appear.

- [ ] **Step 7: Commit**

```bash
git add server/src/ws.ts server/src/auth-routes.ts server/src/remote-auth.ts client/src/ws-client.ts
git commit -m "feat: add WebSocket auth with cookie + token fallback, session revocation push"
```

---

## Task 6: Client Store Updates (client/src/store.ts)

**Files:**
- Modify: `client/src/store.ts`

- [ ] **Step 1: Add auth state to Zustand store**

In the `OfficeStore` interface, add:
```typescript
// Auth state
sessionToken: string | null;  // In-memory only (NOT persisted) — for WS fallback auth
sessionId: string | null;     // Persisted — to detect stale sessions on reload
isAuthenticated: boolean;
isRemote: boolean;
ownerName: string | null;     // Machine name shown in remote banner
setSession: (token: string, sessionId: string, ownerName: string) => void;
clearSession: () => void;
```

In the store initializer:
```typescript
sessionToken: null,
sessionId: null,
isAuthenticated: false,
ownerName: null,
isRemote: (() => {
  // Computed once at store load — hostname doesn't change during session
  const h = typeof window !== "undefined" ? window.location.hostname : "localhost";
  return h !== "localhost" && h !== "127.0.0.1" && h !== "0.0.0.0";
})(),
setSession: (token, sessionId, ownerName) => set({ sessionToken: token, sessionId, isAuthenticated: true, ownerName }),
clearSession: () => {
  set({ sessionToken: null, sessionId: null, isAuthenticated: false, ownerName: null });
},
```

In the `partialize` config, add `sessionId` only (NOT `sessionToken` — that stays in memory):
```typescript
partialize: (state) => ({
  // ... existing fields ...
  sessionId: state.sessionId,
  ownerName: state.ownerName,
}),
```

**Note:** `isRemote` is NOT persisted — it's recomputed from hostname on each page load. `sessionToken` is NOT persisted — cookie handles HTTP auth, token in memory is only for WS fallback. Bump Zustand store `version` from 5 to 6 for the new fields.

- [ ] **Step 2: Commit**

```bash
git add client/src/store.ts
git commit -m "feat: add auth state to Zustand store with persistence"
```

---

## Task 7: Remote Login Screen (client/src/components/RemoteLoginScreen.tsx)

**Files:**
- Create: `client/src/components/RemoteLoginScreen.tsx`

- [ ] **Step 1: Implement OTP login screen**

```typescript
// client/src/components/RemoteLoginScreen.tsx
import { useState, useRef, useCallback } from "react";
import { useOfficeStore } from "../store";

const API_BASE = "";

type LoginError = "invalid_code" | "no_active_code" | "max_sessions" | "ip_blocked" | "code_locked" | null;

const ERROR_MESSAGES: Record<string, string> = {
  invalid_code: "Codigo incorrecto. Verifica con el dueno.",
  no_active_code: "No hay codigo activo. Pide uno al dueno.",
  max_sessions: "Limite de dispositivos alcanzado. Pide al dueno que libere una sesion.",
  ip_blocked: "Demasiados intentos. Espera 5 minutos.",
  code_locked: "Codigo bloqueado por seguridad. El dueno debe regenerar uno nuevo.",
};

export function RemoteLoginScreen() {
  const [chars, setChars] = useState<string[]>(["", "", "", "", "", ""]);
  const [error, setError] = useState<LoginError>(null);
  const [loading, setLoading] = useState(false);
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const theme = useOfficeStore((s) => s.theme);

  const handleChange = useCallback((index: number, value: string) => {
    const char = value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(-1);
    const next = [...chars];
    next[index] = char;
    setChars(next);
    setError(null);

    // Auto-advance
    if (char && index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  }, [chars]);

  const handleKeyDown = useCallback((index: number, e: React.KeyboardEvent) => {
    if (e.key === "Backspace" && !chars[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
  }, [chars]);

  const handleSubmit = useCallback(async () => {
    const code = `${chars.slice(0, 3).join("")}-${chars.slice(3).join("")}`;
    if (code.replace("-", "").length !== 6) return;

    setLoading(true);
    setError(null);

    try {
      const res = await fetch(`${API_BASE}/auth/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ code }),
      });

      const data = await res.json();
      if (res.ok) {
        // Session cookie set by server (httpOnly) — handles HTTP auth
        // Store token in Zustand memory (NOT localStorage) — for WS fallback auth
        useOfficeStore.getState().setSession(data.sessionToken, data.sessionId, data.ownerName);
      } else {
        setError(data.error as LoginError);
        setChars(["", "", "", "", "", ""]);
        inputRefs.current[0]?.focus();
      }
    } catch {
      setError("invalid_code");
    } finally {
      setLoading(false);
    }
  }, [chars]);

  const canSubmit = chars.every((c) => c.length === 1);

  return (
    <div className="remote-login-screen">
      <div className="remote-login-card">
        <h2>Oficina Pixelart</h2>
        <p>Ingresa el codigo de acceso</p>

        <div className="otp-input-group">
          {chars.map((char, i) => (
            <span key={i}>
              {i === 3 && <span className="otp-separator">-</span>}
              <input
                ref={(el) => { inputRefs.current[i] = el; }}
                type="text"
                maxLength={1}
                value={char}
                onChange={(e) => handleChange(i, e.target.value)}
                onKeyDown={(e) => handleKeyDown(i, e)}
                className="otp-input"
                autoFocus={i === 0}
                disabled={loading}
              />
            </span>
          ))}
        </div>

        {error && <p className="login-error">{ERROR_MESSAGES[error] || error}</p>}

        <button
          onClick={handleSubmit}
          disabled={!canSubmit || loading}
          className={theme === "pixelart" ? "rpg-btn-beige" : "dm-btn"}
        >
          {loading ? "Verificando..." : "Acceder"}
        </button>

        <p className="login-hint">Pide el codigo al dueno del equipo</p>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Add CSS for login screen**

In `client/src/styles/global.css`, add:

```css
.remote-login-screen {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100vh;
  background: var(--bg-primary);
  color: var(--text-primary);
}

.remote-login-card {
  text-align: center;
  padding: 2rem;
  border-radius: 8px;
  background: var(--bg-secondary);
  border: 1px solid var(--border-primary);
  max-width: 400px;
  width: 90%;
}

.otp-input-group {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  margin: 1.5rem 0;
}

.otp-separator {
  font-size: 1.5rem;
  margin: 0 4px;
  color: var(--text-secondary);
}

.otp-input {
  width: 40px;
  height: 48px;
  text-align: center;
  font-size: 1.25rem;
  font-family: var(--font-mono);
  border: 1px solid var(--border-primary);
  border-radius: 6px;
  background: var(--bg-primary);
  color: var(--text-primary);
  text-transform: uppercase;
}

.otp-input:focus {
  border-color: var(--accent-primary);
  outline: none;
}

.login-error {
  color: var(--status-failed);
  font-size: 0.85rem;
  margin: 0.5rem 0;
}

.login-hint {
  color: var(--text-secondary);
  font-size: 0.8rem;
  margin-top: 1rem;
}
```

- [ ] **Step 3: Commit**

```bash
git add client/src/components/RemoteLoginScreen.tsx client/src/styles/global.css
git commit -m "feat: add remote login screen with OTP input"
```

---

## Task 8: App.tsx — Gate Behind Auth (client/src/App.tsx)

**Files:**
- Modify: `client/src/App.tsx`

- [ ] **Step 1: Gate the app behind auth when remote**

In `client/src/App.tsx`, wrap the main app render:

```typescript
import { RemoteLoginScreen } from "./components/RemoteLoginScreen";

// Inside the component, add auth check:
const isRemote = useOfficeStore((s) => s.isRemote);
const isAuthenticated = useOfficeStore((s) => s.isAuthenticated);
const ownerName = useOfficeStore((s) => s.ownerName);

// If remote and not authenticated, show login screen
if (isRemote && !isAuthenticated) {
  return <RemoteLoginScreen />;
}

// Add remote session banner when authenticated remotely
// At the top of the main layout:
{isRemote && isAuthenticated && (
  <div className="remote-session-banner">
    Sesion remota — conectado al equipo de {ownerName || "desconocido"}
    <button onClick={handleLogout} className="remote-logout-btn">
      Cerrar sesion
    </button>
  </div>
)}
```

Add logout handler:
```typescript
const handleLogout = async () => {
  await fetch("/auth/logout", { method: "POST", credentials: "include" });
  useOfficeStore.getState().clearSession();
};
```

- [ ] **Step 2: Add auth status check on app load**

```typescript
// On mount, check auth status with server
useEffect(() => {
  if (isRemote) {
    fetch("/auth/status", { credentials: "include" })
      .then((r) => r.json())
      .then((data) => {
        if (data.isAuthenticated) {
          useOfficeStore.setState({ isAuthenticated: true });
        }
      })
      .catch(() => {});
  } else {
    useOfficeStore.setState({ isAuthenticated: true });
  }
}, []);
```

- [ ] **Step 3: Add CSS for remote banner**

```css
.remote-session-banner {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 1rem;
  padding: 4px 12px;
  background: var(--accent-primary);
  color: var(--bg-primary);
  font-size: 0.8rem;
  font-family: var(--font-mono);
}

.remote-logout-btn {
  background: none;
  border: 1px solid currentColor;
  color: inherit;
  font-size: 0.75rem;
  padding: 2px 8px;
  border-radius: 4px;
  cursor: pointer;
}
```

- [ ] **Step 4: Verify local access still works unchanged**

Run: `npm run dev` — open `localhost:5173`, confirm app loads normally without login screen.

- [ ] **Step 5: Commit**

```bash
git add client/src/App.tsx client/src/styles/global.css
git commit -m "feat: gate app behind auth for remote access, add session banner"
```

---

## Task 9: Remote Access Panel for Owner (client/src/components/RemoteAccessPanel.tsx)

**Files:**
- Create: `client/src/components/RemoteAccessPanel.tsx`
- Modify: `client/src/components/TunnelControl.tsx`

- [ ] **Step 1: Implement RemoteAccessPanel**

```typescript
// client/src/components/RemoteAccessPanel.tsx
import { useState, useEffect, useCallback } from "react";
import { useOfficeStore } from "../store";
import { Copy, RefreshCw, Trash2, Shield } from "lucide-react";

interface SessionInfo {
  id: string;
  deviceName: string;
  ip: string;
  authenticatedAt: number;
  lastActivity: number;
}

export function RemoteAccessPanel() {
  const [code, setCode] = useState<string | null>(null);
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [maxSessions, setMaxSessions] = useState(3);
  const [loading, setLoading] = useState(false);
  const theme = useOfficeStore((s) => s.theme);
  const tunnelUrl = useOfficeStore((s) => s.tunnelUrl);

  const fetchSessions = useCallback(async () => {
    try {
      const res = await fetch("/auth/sessions");
      const data = await res.json();
      setSessions(data.sessions || []);
      setMaxSessions(data.maxSessions || 3);
    } catch {}
  }, []);

  useEffect(() => {
    fetchSessions();
    const interval = setInterval(fetchSessions, 10000); // Poll every 10s
    return () => clearInterval(interval);
  }, [fetchSessions]);

  const generateCode = async () => {
    setLoading(true);
    try {
      const res = await fetch("/auth/generate-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tunnelId: tunnelUrl }),
      });
      const data = await res.json();
      setCode(data.code);
      fetchSessions();
    } catch {}
    setLoading(false);
  };

  const revokeOne = async (sessionId: string) => {
    await fetch(`/auth/sessions/${sessionId}`, { method: "DELETE" });
    fetchSessions();
  };

  const revokeAll = async () => {
    await fetch("/auth/sessions", { method: "DELETE" });
    fetchSessions();
  };

  const copyCode = () => {
    if (code) navigator.clipboard.writeText(code);
  };

  const timeAgo = (ts: number) => {
    const diff = Math.floor((Date.now() - ts) / 1000);
    if (diff < 60) return `hace ${diff}s`;
    if (diff < 3600) return `hace ${Math.floor(diff / 60)}min`;
    return `hace ${Math.floor(diff / 3600)}h`;
  };

  const btnClass = theme === "pixelart" ? "rpg-btn-beige" : "dm-btn";

  return (
    <div className="remote-access-panel">
      <div className="remote-access-header">
        <Shield size={14} />
        <span>Acceso Remoto</span>
      </div>

      {!code ? (
        <button onClick={generateCode} disabled={loading} className={btnClass}>
          {loading ? "Generando..." : "Generar codigo de acceso"}
        </button>
      ) : (
        <div className="remote-code-display">
          <span className="remote-code">{code}</span>
          <button onClick={copyCode} className="icon-btn" title="Copiar">
            <Copy size={14} />
          </button>
          <button onClick={generateCode} className="icon-btn" title="Regenerar">
            <RefreshCw size={14} />
          </button>
        </div>
      )}

      {sessions.length > 0 && (
        <div className="remote-sessions">
          <div className="remote-sessions-header">
            Sesiones activas ({sessions.length}/{maxSessions})
          </div>
          {sessions.map((s) => (
            <div key={s.id} className="remote-session-item">
              <div className="remote-session-info">
                <span className="remote-session-device">{s.deviceName}</span>
                <span className="remote-session-meta">
                  {s.ip} — {timeAgo(s.authenticatedAt)} — activo {timeAgo(s.lastActivity)}
                </span>
              </div>
              <button onClick={() => revokeOne(s.id)} className="icon-btn" title="Revocar">
                <Trash2 size={12} />
              </button>
            </div>
          ))}
          <button onClick={revokeAll} className={`${btnClass} remote-revoke-all`}>
            Revocar todas
          </button>
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Integrate into TunnelControl.tsx**

In `client/src/components/TunnelControl.tsx`, add the panel when tunnel is active:

```typescript
import { RemoteAccessPanel } from "./RemoteAccessPanel";

// Inside the tunnel control, after the QR section:
{active && <RemoteAccessPanel />}
```

- [ ] **Step 3: Add CSS for the panel**

```css
.remote-access-panel {
  padding: 8px 0;
  border-top: 1px solid var(--border-primary);
  margin-top: 8px;
}

.remote-access-header {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 0.8rem;
  font-weight: 600;
  margin-bottom: 8px;
  color: var(--text-primary);
}

.remote-code-display {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 8px 0;
}

.remote-code {
  font-family: var(--font-mono);
  font-size: 1.25rem;
  font-weight: 700;
  letter-spacing: 2px;
  color: var(--accent-primary);
}

.remote-sessions {
  margin-top: 12px;
}

.remote-sessions-header {
  font-size: 0.75rem;
  color: var(--text-secondary);
  margin-bottom: 6px;
}

.remote-session-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 4px 0;
  border-bottom: 1px solid var(--border-subtle);
}

.remote-session-device {
  font-size: 0.8rem;
  font-weight: 500;
}

.remote-session-meta {
  font-size: 0.7rem;
  color: var(--text-secondary);
  display: block;
}

.remote-revoke-all {
  width: 100%;
  margin-top: 8px;
  font-size: 0.75rem;
}
```

- [ ] **Step 4: Commit**

```bash
git add client/src/components/RemoteAccessPanel.tsx client/src/components/TunnelControl.tsx client/src/styles/global.css
git commit -m "feat: add remote access panel with code generation and session management"
```

---

## Task 10: Session Alert Timer

**Files:**
- Modify: `server/src/remote-auth.ts`
- Modify: `server/src/ws.ts` (broadcast alert)

- [ ] **Step 1: Add alert timer to remote-auth**

In `server/src/remote-auth.ts`, add:

```typescript
const ALERT_INTERVAL_MS = 4 * 60 * 60 * 1000; // 4 hours
let alertTimer: ReturnType<typeof setInterval> | null = null;
let alertCallback: (() => void) | null = null;

export function setAlertCallback(cb: () => void): void {
  alertCallback = cb;
}

function startAlertTimer(): void {
  stopAlertTimer();
  alertTimer = setInterval(() => {
    if (sessions.size > 0 && alertCallback) {
      alertCallback();
    }
  }, ALERT_INTERVAL_MS);
}

function stopAlertTimer(): void {
  if (alertTimer) {
    clearInterval(alertTimer);
    alertTimer = null;
  }
}
```

Call `startAlertTimer()` inside `verifyCodeAndCreateSession` when first session is created.
Call `stopAlertTimer()` inside `revokeAccessCode`.

- [ ] **Step 2: Wire up broadcast in index.ts or ws.ts**

```typescript
import { setAlertCallback } from "./remote-auth.js";
import { broadcast } from "./ws.js";

setAlertCallback(() => {
  broadcast({
    type: "auth:session_alert",
    message: "Llevas varias horas con sesiones remotas activas. Considera regenerar el codigo.",
  });
});
```

- [ ] **Step 3: Handle alert in client**

In `client/src/ws-client.ts`, add handler for `auth:session_alert`. Use the existing toast/notification pattern in the codebase. If no notification system exists yet, store the alert in Zustand:

```typescript
// Add to store interface:
remoteSessionAlert: string | null;

// In ws-client message handler:
case "auth:session_alert":
  useOfficeStore.setState({ remoteSessionAlert: event.message });
  break;
```

In `RemoteAccessPanel.tsx`, show the alert when present:

```typescript
const alert = useOfficeStore((s) => s.remoteSessionAlert);

{alert && (
  <div className="remote-session-alert">
    {alert}
    <button onClick={async () => {
      await generateCode();
      useOfficeStore.setState({ remoteSessionAlert: null });
    }}>Regenerar ahora</button>
    <button onClick={() => useOfficeStore.setState({ remoteSessionAlert: null })}>
      Descartar
    </button>
  </div>
)}
```

- [ ] **Step 4: Commit**

```bash
git add server/src/remote-auth.ts server/src/ws.ts client/src/ws-client.ts
git commit -m "feat: add 4-hour session alert timer for remote access"
```

---

## Task 11: Integration Testing & Final Verification

**Files:**
- All modified files

- [ ] **Step 1: Run all server tests**

Run: `npm test -w server`
Expected: ALL PASS

- [ ] **Step 2: Run all client tests (if any)**

Run: `npm test -w client` (if applicable)

- [ ] **Step 3: Manual verification — local access**

1. Start: `npm run dev`
2. Open `http://localhost:5173`
3. Verify: app loads directly, no login screen, all features work
4. Verify: WebSocket connects, agents appear, terminal works
5. Verify: toolbar, panels, settings all functional

- [ ] **Step 4: Manual verification — tunnel + remote**

1. Start tunnel from UI
2. Generate access code
3. Open tunnel URL in incognito/different browser
4. Verify: login screen appears
5. Enter code → verify: app loads with remote banner
6. Test: agents, terminal, permissions all work
7. Revoke session from owner UI → verify: remote user gets kicked to login
8. Generate new code → verify: old sessions invalidated

- [ ] **Step 5: Verify brute force protection**

1. Open tunnel URL
2. Enter wrong code 3 times from same browser
3. Verify: "Demasiados intentos" error appears
4. Wait 5 minutes or use different IP
5. Verify: can try again

- [ ] **Step 6: Final commit with version bump**

```bash
# Update version in package.json or tauri.conf.json as needed
git add -A
git commit -m "feat: complete remote access security implementation"
```
