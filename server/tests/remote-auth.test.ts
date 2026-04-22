import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  generateAccessCode,
  getActiveCode,
  revokeAccessCode,
  verifyCodeAndCreateSession,
  validateToken,
  refreshSessionActivity,
  getSession,
  getSessions,
  revokeSession,
  revokeAllSessions,
  getSessionByToken,
  isSessionValid,
  setAlertCallback,
  ALERT_INTERVAL_MS,
  SESSION_TTL_MS,
  IDLE_TIMEOUT_MS,
  MAX_SESSIONS,
} from "../src/remote-auth.js";

const CHROME_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

beforeEach(() => {
  revokeAccessCode();
  setAlertCallback(null as any);
});

// ---------- Access Code ----------

describe("Access Code", () => {
  it("generates a code in XXX-XXX format", () => {
    const code = generateAccessCode("tunnel-1");
    expect(code).toMatch(/^[A-Z0-9]{3}-[A-Z0-9]{3}$/);
  });

  it("returns the active code via getActiveCode", () => {
    generateAccessCode("tunnel-1");
    const ac = getActiveCode();
    expect(ac).not.toBeNull();
    expect(ac!.tunnelId).toBe("tunnel-1");
    expect(ac!.createdAt).toBeGreaterThan(0);
  });

  it("generating a new code invalidates the previous code and all sessions", () => {
    const code1 = generateAccessCode("t1");
    // Create a session with the first code
    verifyCodeAndCreateSession(code1, CHROME_UA, "1.1.1.1");
    expect(getSessions()).toHaveLength(1);

    // Generate new code — old sessions should be cleared
    const code2 = generateAccessCode("t2");
    expect(getSessions()).toHaveLength(0);
    expect(getActiveCode()!.code).toBe(code2);

    // Old code should no longer work
    const result = verifyCodeAndCreateSession(code1, CHROME_UA, "2.2.2.2");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("invalid_code");
  });

  it("revokeAccessCode clears code, sessions, and failures", () => {
    const code = generateAccessCode("t1");
    verifyCodeAndCreateSession(code, CHROME_UA, "1.1.1.1");
    revokeAccessCode();
    expect(getActiveCode()).toBeNull();
    expect(getSessions()).toHaveLength(0);
  });
});

// ---------- Sessions ----------

describe("Sessions", () => {
  it("creates a session on valid code", () => {
    const code = generateAccessCode("t1");
    const result = verifyCodeAndCreateSession(code, CHROME_UA, "1.1.1.1");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.session.id).toBeTruthy();
      expect(result.session.token).toHaveLength(64);
      expect(result.session.ip).toBe("1.1.1.1");
      expect(result.session.deviceName).toContain("Chrome");
    }
  });

  it("rejects invalid code", () => {
    generateAccessCode("t1");
    const result = verifyCodeAndCreateSession("AAA-BBB", CHROME_UA, "1.1.1.1");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("invalid_code");
  });

  it("rejects when no active code", () => {
    const result = verifyCodeAndCreateSession("AAA-BBB", CHROME_UA, "1.1.1.1");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("no_active_code");
  });

  it("rejects when max sessions reached", () => {
    const code = generateAccessCode("t1");
    for (let i = 0; i < MAX_SESSIONS; i++) {
      const r = verifyCodeAndCreateSession(code, CHROME_UA, `10.0.0.${i + 1}`);
      expect(r.ok).toBe(true);
    }
    const result = verifyCodeAndCreateSession(code, CHROME_UA, "10.0.0.99");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("max_sessions");
  });

  it("validateToken returns session for valid token", () => {
    const code = generateAccessCode("t1");
    const result = verifyCodeAndCreateSession(code, CHROME_UA, "1.1.1.1");
    if (!result.ok) throw new Error("should be ok");
    const session = validateToken(result.session.token);
    expect(session).not.toBeNull();
    expect(session!.id).toBe(result.session.id);
  });

  it("validateToken returns null for invalid token", () => {
    expect(validateToken("nonexistent")).toBeNull();
  });

  it("revokeSession removes individual session", () => {
    const code = generateAccessCode("t1");
    const r = verifyCodeAndCreateSession(code, CHROME_UA, "1.1.1.1");
    if (!r.ok) throw new Error("should be ok");
    expect(revokeSession(r.session.id)).toBe(true);
    expect(getSessions()).toHaveLength(0);
    expect(revokeSession(r.session.id)).toBe(false);
  });

  it("getSessions lists sessions without tokens", () => {
    const code = generateAccessCode("t1");
    verifyCodeAndCreateSession(code, CHROME_UA, "1.1.1.1");
    const sessions = getSessions();
    expect(sessions).toHaveLength(1);
    expect((sessions[0] as any).token).toBeUndefined();
    expect(sessions[0].id).toBeTruthy();
  });

  it("refreshSessionActivity updates lastActivity and idleExpiresAt", () => {
    vi.useFakeTimers();
    const code = generateAccessCode("t1");
    const r = verifyCodeAndCreateSession(code, CHROME_UA, "1.1.1.1");
    if (!r.ok) throw new Error("should be ok");
    const before = r.session.lastActivity;
    const idleBefore = r.session.idleExpiresAt;
    vi.advanceTimersByTime(5000);
    refreshSessionActivity(r.session.token);
    const session = getSessionByToken(r.session.token);
    expect(session!.lastActivity).toBeGreaterThan(before);
    expect(session!.idleExpiresAt).toBeGreaterThan(idleBefore);
    vi.useRealTimers();
  });

  it("getSession returns session by id", () => {
    const code = generateAccessCode("t1");
    const r = verifyCodeAndCreateSession(code, CHROME_UA, "1.1.1.1");
    if (!r.ok) throw new Error("should be ok");
    const s = getSession(r.session.id);
    expect(s).toBeDefined();
    expect(s!.id).toBe(r.session.id);
  });

  it("isSessionValid returns true for valid session", () => {
    const code = generateAccessCode("t1");
    const r = verifyCodeAndCreateSession(code, CHROME_UA, "1.1.1.1");
    if (!r.ok) throw new Error("should be ok");
    expect(isSessionValid(r.session.id)).toBe(true);
  });

  it("isSessionValid returns false for nonexistent session", () => {
    expect(isSessionValid("no-such-id")).toBe(false);
  });

  it("revokeAllSessions clears all sessions", () => {
    const code = generateAccessCode("t1");
    verifyCodeAndCreateSession(code, CHROME_UA, "1.1.1.1");
    verifyCodeAndCreateSession(code, CHROME_UA, "2.2.2.2");
    expect(getSessions()).toHaveLength(2);
    revokeAllSessions();
    expect(getSessions()).toHaveLength(0);
  });
});

// ---------- Rate Limiting ----------

describe("Rate Limiting", () => {
  it("blocks IP after 3 failed attempts", () => {
    const code = generateAccessCode("t1");
    for (let i = 0; i < 3; i++) {
      const r = verifyCodeAndCreateSession("BAD-COD", CHROME_UA, "5.5.5.5");
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toBe("invalid_code");
    }
    // 4th attempt should be ip_blocked
    const r = verifyCodeAndCreateSession("BAD-COD", CHROME_UA, "5.5.5.5");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe("ip_blocked");
  });

  it("locks code after 10 global failures", () => {
    const code = generateAccessCode("t1");
    for (let i = 0; i < 10; i++) {
      verifyCodeAndCreateSession("BAD-COD", CHROME_UA, `100.0.0.${i + 1}`);
    }
    // 11th attempt from a new IP should get code_locked
    const r = verifyCodeAndCreateSession("BAD-COD", CHROME_UA, "200.0.0.1");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe("code_locked");
  });
});

// ---------- Expiration ----------

describe("Expiration", () => {
  it("validateToken returns null for expired TTL", () => {
    const code = generateAccessCode("t1");
    const r = verifyCodeAndCreateSession(code, CHROME_UA, "1.1.1.1");
    if (!r.ok) throw new Error("should be ok");

    vi.useFakeTimers();
    vi.advanceTimersByTime(SESSION_TTL_MS + 1000);
    expect(validateToken(r.session.token)).toBeNull();
    vi.useRealTimers();
  });

  it("validateToken returns null for expired idle timeout", () => {
    const code = generateAccessCode("t1");
    const r = verifyCodeAndCreateSession(code, CHROME_UA, "1.1.1.1");
    if (!r.ok) throw new Error("should be ok");

    vi.useFakeTimers();
    vi.advanceTimersByTime(IDLE_TIMEOUT_MS + 1000);
    expect(validateToken(r.session.token)).toBeNull();
    vi.useRealTimers();
  });

  it("isSessionValid returns false for expired session", () => {
    const code = generateAccessCode("t1");
    const r = verifyCodeAndCreateSession(code, CHROME_UA, "1.1.1.1");
    if (!r.ok) throw new Error("should be ok");

    vi.useFakeTimers();
    vi.advanceTimersByTime(SESSION_TTL_MS + 1000);
    expect(isSessionValid(r.session.id)).toBe(false);
    vi.useRealTimers();
  });
});

// ---------- Alert Timer ----------

describe("Alert Timer", () => {
  it("fires alert callback at the configured interval", () => {
    vi.useFakeTimers();
    const cb = vi.fn();
    setAlertCallback(cb);

    const code = generateAccessCode("t1");
    verifyCodeAndCreateSession(code, CHROME_UA, "1.1.1.1");

    vi.advanceTimersByTime(ALERT_INTERVAL_MS);
    expect(cb).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(ALERT_INTERVAL_MS);
    expect(cb).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it("stops alert timer on revokeAccessCode", () => {
    vi.useFakeTimers();
    const cb = vi.fn();
    setAlertCallback(cb);

    const code = generateAccessCode("t1");
    verifyCodeAndCreateSession(code, CHROME_UA, "1.1.1.1");

    revokeAccessCode();
    vi.advanceTimersByTime(ALERT_INTERVAL_MS * 3);
    expect(cb).not.toHaveBeenCalled();
    vi.useRealTimers();
  });
});
