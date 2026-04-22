import { Router } from "express";
import os from "node:os";
import {
  generateAccessCode,
  getActiveCode,
  verifyCodeAndCreateSession,
  getSessions,
  revokeSession,
  revokeAllSessions,
  revokeAccessCode,
  getSessionByToken,
  MAX_SESSIONS,
} from "./remote-auth.js";
import { localhostOnly, getClientIp } from "./auth-middleware.js";
import { disconnectSession, disconnectAllRemoteSessions } from "./ws.js";

export const authRouter = Router();

// ---------- Local-only endpoints ----------

// POST /auth/generate-code — generate a new access code
authRouter.post("/generate-code", localhostOnly, (req, res) => {
  const { tunnelId } = req.body ?? {};
  if (!tunnelId || typeof tunnelId !== "string") {
    res.status(400).json({ error: "tunnelId is required" });
    return;
  }

  const code = generateAccessCode(tunnelId);
  const active = getActiveCode();
  res.json({ code, createdAt: active!.createdAt });
});

// GET /auth/sessions — list active sessions
authRouter.get("/sessions", localhostOnly, (_req, res) => {
  const sessions = getSessions();
  res.json({ sessions, maxSessions: MAX_SESSIONS });
});

// DELETE /auth/sessions/:sessionId — revoke a single session
authRouter.delete("/sessions/:sessionId", localhostOnly, (req, res) => {
  const sessionId = req.params.sessionId;
  if (Array.isArray(sessionId)) {
    res.status(400).json({ error: "invalid sessionId" });
    return;
  }
  const revoked = revokeSession(sessionId);
  if (revoked) disconnectSession(sessionId);
  res.json({ revoked });
});

// DELETE /auth/sessions — revoke all sessions
authRouter.delete("/sessions", localhostOnly, (_req, res) => {
  revokeAllSessions();
  disconnectAllRemoteSessions();
  res.json({ revoked: true });
});

// DELETE /auth/code — revoke code + all sessions
authRouter.delete("/code", localhostOnly, (_req, res) => {
  revokeAccessCode();
  disconnectAllRemoteSessions();
  res.json({ revoked: true });
});

// ---------- Public endpoints ----------

// POST /auth/verify — validate code and create session
authRouter.post("/verify", (req, res) => {
  const { code } = req.body ?? {};
  if (!code || typeof code !== "string") {
    res.status(400).json({ error: "code is required" });
    return;
  }

  const userAgent = req.headers["user-agent"] ?? "";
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
    res.status(statusMap[result.error] ?? 500).json({ error: result.error });
    return;
  }

  // Set httpOnly session cookie
  res.cookie("session-token", result.session.token, {
    httpOnly: true,
    secure: true,
    sameSite: "strict",
    maxAge: 12 * 60 * 60 * 1000, // 12h
  });

  res.json({
    sessionId: result.session.id,
    sessionToken: result.session.token,
    deviceName: result.session.deviceName,
    ownerName: os.hostname(),
  });
});

// ---------- Authenticated endpoints ----------

// POST /auth/logout — revoke current session, clear cookie
authRouter.post("/logout", (req, res) => {
  const token: string | undefined = req.cookies?.["session-token"];

  if (token) {
    const session = getSessionByToken(token);
    if (session) {
      revokeSession(session.id);
    }
  }

  res.clearCookie("session-token", {
    httpOnly: true,
    secure: true,
    sameSite: "strict",
  });
  res.json({ ok: true });
});

// ---------- Status endpoint ----------

// GET /auth/status — check authentication state
authRouter.get("/status", (req, res) => {
  const isLocal = !!req.isLocal;
  const token: string | undefined = req.cookies?.["session-token"];
  const isAuthenticated = isLocal || (!!token && !!getSessionByToken(token));
  const hasActiveCode = !!getActiveCode();

  res.json({ isLocal, isAuthenticated, hasActiveCode });
});
