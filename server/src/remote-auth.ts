import { randomBytes, randomUUID } from "node:crypto";
import { UAParser } from "ua-parser-js";

// ---------- Constants ----------

export const MAX_SESSIONS = 3;
// Sessions never auto-expire — the 4-hour alert reminds the user to regenerate manually.
export const IP_MAX_ATTEMPTS = 3;
export const IP_BLOCK_MS = 5 * 60 * 1000; // 5 minutes
export const GLOBAL_MAX_FAILURES = 10;
export const GLOBAL_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
export const ALERT_INTERVAL_MS = 4 * 60 * 60 * 1000; // 4 hours

// ---------- Types ----------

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
}

export type VerifyResult =
  | { ok: true; session: Session }
  | { ok: false; error: "no_active_code" | "invalid_code" | "max_sessions" | "ip_blocked" | "code_locked" };

// ---------- State ----------

let activeCode: AccessCode | null = null;
const sessions = new Map<string, Session>(); // id -> Session
const tokenIndex = new Map<string, string>(); // token -> session id

// Rate limiting
interface IpRecord {
  failures: number;
  blockedUntil: number;
}
const ipRecords = new Map<string, IpRecord>();
let globalFailures: number[] = []; // timestamps of failures
let codeLocked = false;

// Alert timer
let alertCallback: (() => void) | null = null;
let alertTimerId: ReturnType<typeof setInterval> | null = null;

// ---------- Helpers ----------

function parseDeviceName(ua: string): string {
  const parser = new UAParser(ua);
  const device = parser.getDevice();
  const os = parser.getOS();
  const browser = parser.getBrowser();
  const deviceName = device.model || os.name || "Unknown";
  const browserName = browser.name || "Unknown";
  return `${deviceName} / ${browserName}`;
}

function clearAlertTimer(): void {
  if (alertTimerId !== null) {
    clearInterval(alertTimerId);
    alertTimerId = null;
  }
}

function startAlertTimer(): void {
  clearAlertTimer();
  if (alertCallback) {
    alertTimerId = setInterval(() => {
      alertCallback?.();
    }, ALERT_INTERVAL_MS);
  }
}

// ---------- Access Code API ----------

export function generateAccessCode(tunnelId: string): string {
  // Revoke previous code + all sessions + rate limit state
  clearState();

  const bytes = randomBytes(3);
  const raw = bytes.toString("hex").toUpperCase().slice(0, 6);
  const code = `${raw.slice(0, 3)}-${raw.slice(3, 6)}`;

  activeCode = {
    code,
    createdAt: Date.now(),
    tunnelId,
  };

  return code;
}

export function getActiveCode(): AccessCode | null {
  return activeCode;
}

export function revokeAccessCode(): void {
  clearState();
}

function clearState(): void {
  activeCode = null;
  sessions.clear();
  tokenIndex.clear();
  ipRecords.clear();
  globalFailures = [];
  codeLocked = false;
  clearAlertTimer();
}

// ---------- Session API ----------

export function verifyCodeAndCreateSession(
  code: string,
  userAgent: string,
  ip: string,
): VerifyResult {
  // Check no active code
  if (!activeCode) {
    return { ok: false, error: "no_active_code" };
  }

  // Check code locked (global rate limit) — re-evaluate by pruning expired failures
  const now = Date.now();
  globalFailures = globalFailures.filter(t => now - t < GLOBAL_WINDOW_MS);
  codeLocked = globalFailures.length >= GLOBAL_MAX_FAILURES;
  if (codeLocked) {
    return { ok: false, error: "code_locked" };
  }

  // Check IP blocked
  const ipRec = ipRecords.get(ip);
  if (ipRec && ipRec.blockedUntil > Date.now()) {
    return { ok: false, error: "ip_blocked" };
  }

  // Validate code
  const normalized = code.toUpperCase().trim();
  if (normalized !== activeCode.code) {
    recordFailure(ip);
    return { ok: false, error: "invalid_code" };
  }

  // Check max sessions
  if (sessions.size >= MAX_SESSIONS) {
    return { ok: false, error: "max_sessions" };
  }

  // Create session
  const token = randomBytes(32).toString("hex"); // 64-char hex
  const session: Session = {
    id: randomUUID(),
    token,
    deviceName: parseDeviceName(userAgent),
    ip,
    authenticatedAt: now,
    lastActivity: now,
  };

  sessions.set(session.id, session);
  tokenIndex.set(token, session.id);

  // Start alert timer on first session
  if (sessions.size === 1) {
    startAlertTimer();
  }

  return { ok: true, session };
}

function recordFailure(ip: string): void {
  // Per-IP tracking
  let rec = ipRecords.get(ip);
  if (!rec) {
    rec = { failures: 0, blockedUntil: 0 };
    ipRecords.set(ip, rec);
  }
  rec.failures += 1;
  if (rec.failures >= IP_MAX_ATTEMPTS) {
    rec.blockedUntil = Date.now() + IP_BLOCK_MS;
  }

  // Global tracking
  const now = Date.now();
  globalFailures.push(now);
  // Prune old entries outside window
  globalFailures = globalFailures.filter((t) => now - t < GLOBAL_WINDOW_MS);
  if (globalFailures.length >= GLOBAL_MAX_FAILURES) {
    codeLocked = true;
  }
}

export function validateToken(token: string): Session | null {
  const sessionId = tokenIndex.get(token);
  if (!sessionId) return null;
  return sessions.get(sessionId) ?? null;
}

export function getSession(sessionId: string): Session | undefined {
  return sessions.get(sessionId);
}

export function getSessions(): Omit<Session, "token">[] {
  return [...sessions.values()].map(({ token: _token, ...rest }) => rest);
}

export function revokeSession(sessionId: string): boolean {
  const session = sessions.get(sessionId);
  if (!session) return false;
  tokenIndex.delete(session.token);
  sessions.delete(sessionId);
  return true;
}

export function revokeAllSessions(): void {
  sessions.clear();
  tokenIndex.clear();
}

export function getSessionByToken(token: string): Session | null {
  const sessionId = tokenIndex.get(token);
  if (!sessionId) return null;
  return sessions.get(sessionId) ?? null;
}

export function isSessionValid(sessionId: string): boolean {
  return sessions.has(sessionId);
}

// ---------- Alert Timer API ----------

export function setAlertCallback(cb: (() => void) | null): void {
  alertCallback = cb;
  // If no callback, clear existing timer
  if (!cb) {
    clearAlertTimer();
  }
}
