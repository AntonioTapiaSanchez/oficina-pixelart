import type { Request, Response, NextFunction } from "express";
import { validateToken } from "./remote-auth.js";

// ---------- Augment Express Request ----------

declare global {
  namespace Express {
    interface Request {
      isLocal?: boolean;
      userRole?: "controller";
      sessionId?: string;
    }
  }
}

// ---------- Localhost addresses ----------

const LOCALHOST_ADDRS = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

// ---------- Public paths (no auth required even for remote) ----------

const PUBLIC_PATHS = new Set(["/auth/login", "/auth/verify", "/api/tunnel/qr"]);

function isPublicPath(path: string): boolean {
  return PUBLIC_PATHS.has(path) || path.startsWith("/auth/");
}

// ---------- Exported helpers ----------

export function isLocalRequest(req: Request): boolean {
  const addr = req.socket.remoteAddress ?? "";
  const hasCfHeader = !!req.headers["cf-connecting-ip"];
  return LOCALHOST_ADDRS.has(addr) && !hasCfHeader;
}

export function getClientIp(req: Request): string {
  const cfIp = req.headers["cf-connecting-ip"];
  if (cfIp) return Array.isArray(cfIp) ? cfIp[0] : cfIp;
  return req.socket.remoteAddress ?? "unknown";
}

// ---------- Middleware ----------

export function remoteAuthMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  // Local requests are always allowed as controller
  if (isLocalRequest(req)) {
    req.isLocal = true;
    req.userRole = "controller";
    next();
    return;
  }

  // Public paths need no auth
  if (isPublicPath(req.path)) {
    req.isLocal = false;
    next();
    return;
  }

  // Remote request — validate session token from cookie
  const token: string | undefined = req.cookies?.["session-token"];

  if (!token) {
    res.status(401).json({ error: "auth_required", redirect: "/auth/login" });
    return;
  }

  const session = validateToken(token);
  if (!session) {
    res.status(401).json({ error: "session_invalid", redirect: "/auth/login" });
    return;
  }

  // Valid session — proceed
  req.isLocal = false;
  req.userRole = "controller";
  req.sessionId = session.id;
  next();
}

export function localhostOnly(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (isLocalRequest(req)) {
    next();
    return;
  }
  res.status(403).json({ error: "localhost_only" });
}
