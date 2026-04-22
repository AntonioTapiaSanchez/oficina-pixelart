import { useState, useEffect, useCallback, useRef } from "react";

import { useOfficeStore } from "../store";
import "./rpg-chat.css";

type AuthView = "not-connected" | "device-flow" | "manual-token" | "connected";

interface DeviceFlowData {
  device_code: string;
  user_code: string;
  verification_uri: string;
  expires_in: number;
  interval: number;
}

export function GitHubAuth() {
  const { githubUser, githubAccounts, setGitHubUser, setGitHubAccounts } = useOfficeStore();
  const theme = useOfficeStore(s => s.theme);

  const [view, setView] = useState<AuthView>(githubUser ? "connected" : "not-connected");
  const [deviceFlow, setDeviceFlow] = useState<DeviceFlowData | null>(null);
  const [deviceError, setDeviceError] = useState("");
  const [manualToken, setManualToken] = useState("");
  const [manualLabel, setManualLabel] = useState("");
  const [manualError, setManualError] = useState("");
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [addAccountMode, setAddAccountMode] = useState<"device" | "manual" | null>(null);

  const pollIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // On mount: check if already authenticated
  useEffect(() => {
    const checkAuth = async () => {
      try {
        const res = await fetch(`/api/github/auth/user`);
        if (res.ok) {
          const data = await res.json();
          if (data.user) {
            setGitHubUser({
              username: data.user.login || data.user.username,
              label: data.user.name || "",
              avatarUrl: data.user.avatar_url || data.user.avatarUrl || "",
            });
            setView("connected");
          }
        }
      } catch {
        // not authenticated
      }

      try {
        const res = await fetch(`/api/github/accounts`);
        if (res.ok) {
          const data = await res.json();
          setGitHubAccounts(data.accounts || []);
        }
      } catch {
        // ignore
      }
    };

    checkAuth();
  }, [setGitHubUser, setGitHubAccounts]);

  // Update view when githubUser changes
  useEffect(() => {
    if (githubUser) {
      setView("connected");
    }
  }, [githubUser]);

  // Close dropdown on outside click
  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  const stopPolling = useCallback(() => {
    if (pollIntervalRef.current) {
      clearInterval(pollIntervalRef.current);
      pollIntervalRef.current = null;
    }
  }, []);

  const startDeviceFlow = useCallback(async () => {
    setLoading(true);
    setDeviceError("");
    try {
      const res = await fetch(`/api/github/auth/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      if (!res.ok) {
        const d = await res.json();
        setDeviceError(d.error || "Error iniciando autenticacion");
        setLoading(false);
        return;
      }
      const data: DeviceFlowData = await res.json();
      setDeviceFlow(data);
      window.open(data.verification_uri, "_blank");

      // Start polling
      const interval = setInterval(async () => {
        try {
          const pollRes = await fetch(`/api/github/auth/poll`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ device_code: data.device_code }),
          });
          if (pollRes.ok) {
            const pollData = await pollRes.json();
            if (pollData.user) {
              stopPolling();
              setGitHubUser(pollData.user);
              if (pollData.accounts) setGitHubAccounts(pollData.accounts);
              setView("connected");
              setAddAccountMode(null);
              setDeviceFlow(null);
            }
          } else {
            const errData = await pollRes.json();
            if (errData.error === "expired_token" || errData.error === "access_denied") {
              stopPolling();
              setDeviceError(errData.error === "access_denied" ? "Acceso denegado" : "Codigo expirado");
            }
            // "authorization_pending" and "slow_down" are normal — keep polling
          }
        } catch {
          // ignore poll errors
        }
      }, (data.interval || 5) * 1000);

      pollIntervalRef.current = interval;
    } catch {
      setDeviceError("Error de red");
    }
    setLoading(false);
  }, [setGitHubUser, setGitHubAccounts, stopPolling]);

  // Cleanup on unmount
  useEffect(() => {
    return () => stopPolling();
  }, [stopPolling]);

  const cancelDeviceFlow = useCallback(() => {
    stopPolling();
    setDeviceFlow(null);
    setDeviceError("");
    setAddAccountMode(null);
    setView(githubUser ? "connected" : "not-connected");
  }, [stopPolling, githubUser]);

  const copyCode = useCallback(async () => {
    if (!deviceFlow?.user_code) return;
    try {
      await navigator.clipboard.writeText(deviceFlow.user_code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  }, [deviceFlow]);

  const submitManualToken = useCallback(async () => {
    if (!manualToken.trim()) return;
    setLoading(true);
    setManualError("");
    try {
      const res = await fetch(`/api/github/auth/token`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: manualToken.trim(), label: manualLabel.trim() }),
      });
      if (!res.ok) {
        const d = await res.json();
        setManualError(d.error || "Token invalido");
      } else {
        const data = await res.json();
        setGitHubUser(data.user);
        if (data.accounts) setGitHubAccounts(data.accounts);
        setManualToken("");
        setManualLabel("");
        setAddAccountMode(null);
        setView("connected");
      }
    } catch {
      setManualError("Error de red");
    }
    setLoading(false);
  }, [manualToken, manualLabel, setGitHubUser, setGitHubAccounts]);

  const cancelManualToken = useCallback(() => {
    setManualToken("");
    setManualLabel("");
    setManualError("");
    setAddAccountMode(null);
    setView(githubUser ? "connected" : "not-connected");
  }, [githubUser]);

  const logout = useCallback(async () => {
    setDropdownOpen(false);
    try {
      await fetch(`/api/github/auth/logout`, { method: "POST" });
    } catch {
      // ignore
    }
    setGitHubUser(null);
    setGitHubAccounts([]);
    setView("not-connected");
  }, [setGitHubUser, setGitHubAccounts]);

  const switchAccount = useCallback(async (username: string) => {
    setDropdownOpen(false);
    try {
      const res = await fetch(`/api/github/accounts/switch`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.user) {
          setGitHubUser({
            username: data.user.login || data.user.username || username,
            label: data.user.name || data.user.label || "",
            avatarUrl: data.user.avatar_url || data.user.avatarUrl || "",
          });
        }
        if (data.accounts) setGitHubAccounts(data.accounts);
      }
    } catch {
      // ignore
    }
  }, [setGitHubUser, setGitHubAccounts]);

  const handleAddAccount = useCallback((mode: "device" | "manual") => {
    setDropdownOpen(false);
    setAddAccountMode(mode);
    if (mode === "device") {
      setView("device-flow");
      setDeviceFlow(null);
      setDeviceError("");
      startDeviceFlow();
    } else {
      setView("manual-token");
      setManualToken("");
      setManualLabel("");
      setManualError("");
    }
  }, [startDeviceFlow]);

  // ─── Render: Not Connected ────────────────────────────────
  if (view === "not-connected") {
    return (
      <div style={containerStyle}>
        <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 8 }}>
          <span style={{ color: "#facc15", fontSize: "var(--font-size-sm)" }}>!</span>
          <span style={{ color: "var(--color-text-muted)", fontSize: "var(--font-size-xs)" }}>No conectado a GitHub</span>
        </div>
        <button
          onClick={() => { setView("manual-token"); setManualToken(""); setManualLabel(""); setManualError(""); }}
          className={theme === 'pixelart' ? 'rpg-btn-brown' : 'dm-btn-primary'}
          style={{ ...btnStyle, width: "100%", marginBottom: 6 }}
        >
          Agregar token de GitHub
        </button>
        <span style={{ color: "var(--color-text-muted)", fontSize: 10, textAlign: "center", display: "block" }}>
          Tambien detecta gh auth y GITHUB_TOKEN
        </span>
      </div>
    );
  }

  // ─── Render: Device Flow ──────────────────────────────────
  if (view === "device-flow") {
    return (
      <div style={containerStyle}>
        <div style={sectionHeaderStyle}>AUTENTICACION GITHUB</div>
        {deviceFlow ? (
          <>
            <div style={{ color: "var(--color-text-secondary)", fontSize: "var(--font-size-xs)", lineHeight: 1.8, marginBottom: 8 }}>
              <div>1. Se abrio tu navegador</div>
              <div>2. Ingresa este codigo:</div>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 8 }}>
              <div style={{
                background: "rgba(0,0,0,0.3)",
                border: "1px solid var(--color-accent)",
                borderRadius: 3,
                padding: "6px 12px",
                color: "var(--color-text-primary)",
                fontSize: "var(--font-size-base)",
                letterSpacing: 3,
                
                flex: 1,
                textAlign: "center",
              }}>
                {deviceFlow.user_code}
              </div>
              <button
                onClick={copyCode}
                className={theme === 'pixelart' ? 'rpg-btn-beige' : 'dm-btn'}
                style={{ fontSize: "var(--font-size-xs)", padding: "4px 8px", whiteSpace: "nowrap" }}
              >
                {copied ? "OK!" : "Copiar"}
              </button>
            </div>
            {deviceError ? (
              <div style={errorStyle}>{deviceError}</div>
            ) : (
              <div style={{ color: "var(--color-text-muted)", fontSize: "var(--font-size-xs)", marginBottom: 8, display: "flex", alignItems: "center", gap: 6 }}>
                <span>Esperando confirmacion...</span>
                <span style={{ animation: "spin 1s linear infinite", display: "inline-block" }}>◌</span>
              </div>
            )}
          </>
        ) : loading ? (
          <div style={{ color: "var(--color-text-muted)", fontSize: "var(--font-size-xs)", marginBottom: 8 }}>Iniciando...</div>
        ) : deviceError ? (
          <div style={errorStyle}>{deviceError}</div>
        ) : null}
        <button
          onClick={cancelDeviceFlow}
          className={theme === 'pixelart' ? 'rpg-btn-grey' : 'dm-btn'}
          style={{ ...btnStyle, width: "100%" }}
        >
          Cancelar
        </button>
      </div>
    );
  }

  // ─── Render: Manual Token ─────────────────────────────────
  if (view === "manual-token") {
    return (
      <div style={containerStyle}>
        <div style={sectionHeaderStyle}>TOKEN PERSONAL</div>
        <div className={theme === 'pixelart' ? 'rpg-input-wrapper' : 'dm-input-wrapper'} style={{ marginBottom: 6 }}>
          <input
            type="password"
            value={manualToken}
            onChange={(e) => setManualToken(e.target.value)}
            placeholder="Pegar token aqui..."
            style={inputStyle}
          />
        </div>
        <div className={theme === 'pixelart' ? 'rpg-input-wrapper' : 'dm-input-wrapper'} style={{ marginBottom: 8 }}>
          <input
            type="text"
            value={manualLabel}
            onChange={(e) => setManualLabel(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") submitManualToken(); }}
            placeholder="Etiqueta (ej: trabajo)"
            style={inputStyle}
          />
        </div>
        <div style={{ color: "var(--color-text-muted)", fontSize: "var(--font-size-xs)", marginBottom: 8, lineHeight: 1.8 }}>
          Scopes necesarios: repo, read:org
        </div>
        {manualError && <div style={errorStyle}>{manualError}</div>}
        <div style={{ display: "flex", gap: 6 }}>
          <button
            onClick={submitManualToken}
            disabled={!manualToken.trim() || loading}
            className={theme === 'pixelart' ? 'rpg-btn-brown' : 'dm-btn-primary'}
            style={{ ...btnStyle, flex: 1 }}
          >
            Conectar
          </button>
          <button
            onClick={cancelManualToken}
            className={theme === 'pixelart' ? 'rpg-btn-grey' : 'dm-btn'}
            style={{ ...btnStyle, flex: 1 }}
          >
            Cancelar
          </button>
        </div>
      </div>
    );
  }

  // ─── Render: Connected ────────────────────────────────────
  if (view === "connected" && githubUser) {
    const otherAccounts = githubAccounts.filter(
      (a) => a.username !== githubUser.username
    );

    return (
      <div style={{ ...containerStyle, padding: "6px 8px", position: "relative" }} ref={dropdownRef}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            cursor: "pointer",
            background: "rgba(0,0,0,0.2)",
            borderRadius: 3,
            padding: "5px 8px",
            border: "1px solid rgba(255,255,255,0.08)",
          }}
          onClick={() => setDropdownOpen((v) => !v)}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{ color: "var(--color-success)", fontSize: "var(--font-size-sm)" }}>*</span>
            <span style={{ color: "var(--color-text-primary)", fontSize: "var(--font-size-xs)" }}>
              @{githubUser.username}
              {githubUser.label && (
                <span style={{ color: "var(--color-text-muted)", marginLeft: 4 }}>({githubUser.label})</span>
              )}
            </span>
          </div>
          <span style={{ color: "var(--color-text-muted)", fontSize: "var(--font-size-xs)" }}>{dropdownOpen ? "▴" : "▾"}</span>
        </div>

        {dropdownOpen && (
          <div style={{
            position: "absolute",
            top: "100%",
            left: 0,
            right: 0,
            background: "var(--color-bg-base)",
            border: "1px solid rgba(255,255,255,0.12)",
            borderRadius: 3,
            zIndex: 100,
            boxShadow: "0 4px 12px rgba(0,0,0,0.5)",
            overflow: "hidden",
          }}>
            {/* Other accounts */}
            {otherAccounts.map((acct) => (
              <button
                key={acct.username}
                onClick={() => switchAccount(acct.username)}
                style={dropdownItemStyle}
                onMouseEnter={(e) => (e.currentTarget.style.background = "rgba(255,255,255,0.06)")}
                onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
              >
                <span style={{ color: "var(--color-text-secondary)" }}>@{acct.username}</span>
                {acct.label && <span style={{ color: "var(--color-text-muted)" }}> ({acct.label})</span>}
                <span style={{ color: "var(--color-success)", marginLeft: "auto", fontSize: "var(--font-size-xs)" }}>cambiar</span>
              </button>
            ))}

            {/* Add account */}
            <button
              onClick={() => handleAddAccount("manual")}
              style={dropdownItemStyle}
              onMouseEnter={(e) => (e.currentTarget.style.background = "rgba(255,255,255,0.06)")}
              onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
            >
              <span style={{ color: "var(--color-accent)" }}>+ Agregar cuenta (token)</span>
            </button>

            {/* Divider */}
            <div style={{ borderTop: "1px solid rgba(255,255,255,0.08)", margin: "2px 0" }} />

            {/* Logout */}
            <button
              onClick={logout}
              style={{ ...dropdownItemStyle, color: "#f87171" }}
              onMouseEnter={(e) => (e.currentTarget.style.background = "rgba(139,58,58,0.2)")}
              onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
            >
              Cerrar sesion
            </button>
          </div>
        )}
      </div>
    );
  }

  // Loading state while checking auth
  return (
    <div style={{ ...containerStyle, padding: "6px 8px" }}>
      <span style={{ color: "var(--color-text-muted)", fontSize: "var(--font-size-xs)" }}>Verificando GitHub...</span>
    </div>
  );
}

// ─── Styles ────────────────────────────────────────────────

const containerStyle: React.CSSProperties = {
  padding: "8px",
  borderBottom: "1px solid rgba(255,255,255,0.08)",
  marginBottom: 4,
};

const sectionHeaderStyle: React.CSSProperties = {
  color: "var(--color-text-muted)",
  fontSize: "var(--font-size-xs)",
  letterSpacing: 2,
  marginBottom: 8,
  borderBottom: "1px solid var(--color-border-subtle)",
  paddingBottom: 3,
};

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "5px 8px",
  background: "transparent",
  border: "none",
  color: "var(--color-text-primary)",
  fontSize: "var(--font-size-sm)",
  outline: "none",
};

const btnStyle: React.CSSProperties = {
  fontSize: "var(--font-size-xs)",
  padding: "4px 10px",
  cursor: "pointer",
  whiteSpace: "nowrap",
};

const errorStyle: React.CSSProperties = {
  color: "#f87171",
  fontSize: "var(--font-size-xs)",
  padding: "4px 6px",
  background: "rgba(139,58,58,0.15)",
  borderRadius: 2,
  marginBottom: 6,
};

const dropdownItemStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  width: "100%",
  padding: "7px 10px",
  background: "transparent",
  border: "none",
  fontSize: "var(--font-size-xs)",
  cursor: "pointer",
  textAlign: "left",
  color: "var(--color-text-primary)",
  gap: 4,
};
