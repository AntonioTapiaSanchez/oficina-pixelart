import { useState, useEffect, useCallback } from "react";
import { useOfficeStore } from "../store";
import { Copy, RefreshCw, Trash2, Shield } from "lucide-react";

interface RemoteAccessPanelProps {
  tunnelUrl: string;
}

interface AccessCode {
  code: string;
  createdAt: string;
}

interface Session {
  id: string;
  deviceName: string;
  ip: string;
  authenticatedAt: number;
  lastActivity: number;
}

interface SessionsResponse {
  sessions: Session[];
  maxSessions: number;
}

function timeAgo(ts: number): string {
  const diff = Date.now() - ts;
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "ahora";
  if (mins < 60) return `hace ${mins}min`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `hace ${hours}h`;
  const days = Math.floor(hours / 24);
  return `hace ${days}d`;
}

export function RemoteAccessPanel({ tunnelUrl }: RemoteAccessPanelProps) {
  const theme = useOfficeStore((s) => s.theme);
  const alert = useOfficeStore((s) => s.remoteSessionAlert);
  const btnClass = theme === "pixelart" ? "rpg-btn-beige" : "dm-btn";

  const [accessCode, setAccessCode] = useState<AccessCode | null>(null);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [maxSessions, setMaxSessions] = useState(3);
  const [loading, setLoading] = useState(false);

  const generateCode = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/auth/generate-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tunnelId: tunnelUrl }),
      });
      if (res.ok) {
        const data: AccessCode = await res.json();
        setAccessCode(data);
      }
    } catch {
      /* silent */
    }
    setLoading(false);
  }, [tunnelUrl]);

  const fetchSessions = useCallback(async () => {
    try {
      const res = await fetch("/auth/sessions");
      if (res.ok) {
        const data: SessionsResponse = await res.json();
        setSessions(data.sessions);
        setMaxSessions(data.maxSessions);
      }
    } catch {
      /* silent */
    }
  }, []);

  const revokeSession = async (sessionId: string) => {
    await fetch(`/auth/sessions/${sessionId}`, { method: "DELETE" });
    fetchSessions();
  };

  const revokeAll = async () => {
    await fetch("/auth/sessions", { method: "DELETE" });
    setSessions([]);
  };

  // Poll sessions every 10 seconds
  useEffect(() => {
    fetchSessions();
    const interval = setInterval(fetchSessions, 10000);
    return () => clearInterval(interval);
  }, [fetchSessions]);

  return (
    <div className="remote-access-panel">
      <div className="remote-access-header">
        <Shield size={14} />
        Acceso Remoto
      </div>

      {!accessCode ? (
        <button className={btnClass} onClick={generateCode} disabled={loading}
          style={{ width: "100%", fontSize: "0.8rem" }}>
          {loading ? "Generando..." : "Generar codigo de acceso"}
        </button>
      ) : (
        <div className="remote-code-display">
          <span className="remote-code">{accessCode.code}</span>
          <button className={btnClass} title="Copiar codigo"
            onClick={() => navigator.clipboard.writeText(accessCode.code)}
            style={{ padding: "4px 8px" }}>
            <Copy size={12} />
          </button>
          <button className={btnClass} title="Regenerar codigo"
            onClick={generateCode} disabled={loading}
            style={{ padding: "4px 8px" }}>
            <RefreshCw size={12} />
          </button>
        </div>
      )}

      {alert && (
        <div className="remote-session-alert">
          {alert}
          <button className={btnClass}
            onClick={() => { generateCode(); useOfficeStore.setState({ remoteSessionAlert: null }); }}
            style={{ fontSize: "0.75rem" }}>
            Regenerar ahora
          </button>
          <button className={btnClass}
            onClick={() => useOfficeStore.setState({ remoteSessionAlert: null })}
            style={{ fontSize: "0.75rem" }}>
            Descartar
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
              <div>
                <span className="remote-session-device">{s.deviceName}</span>
                <span className="remote-session-meta">
                  {s.ip} — {timeAgo(s.authenticatedAt)} — activo {timeAgo(s.lastActivity)}
                </span>
              </div>
              <button className={btnClass} title="Revocar sesion"
                onClick={() => revokeSession(s.id)}
                style={{ padding: "4px 8px" }}>
                <Trash2 size={12} />
              </button>
            </div>
          ))}
          <button className={`${btnClass} remote-revoke-all`} onClick={revokeAll}>
            Revocar todas
          </button>
        </div>
      )}
    </div>
  );
}
