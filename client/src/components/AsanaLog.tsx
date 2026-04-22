import { useEffect, useState } from "react";
import { useOfficeStore } from "../store";
import { Activity, Loader } from "lucide-react";
import type { DailyLogEntry } from "@oficina/shared";

export function AsanaLog() {
  const activityLog = useOfficeStore((s) => s.activityLog);
  const setActivityLog = useOfficeStore((s) => s.setActivityLog);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);

    fetch("/api/activity")
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((data: any) => {
        if (!cancelled) setActivityLog(Array.isArray(data) ? data : data?.events || []);
      })
      .catch(() => {
        // ignore fetch errors
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => { cancelled = true; };
  }, [setActivityLog]);

  // Filter entries where actor contains "asana" (case insensitive)
  const entries = Array.isArray(activityLog) ? activityLog : [];
  const niobeEntries = entries.filter((e) =>
    e.actor?.toLowerCase().includes("asana")
  );

  if (loading && entries.length === 0) {
    return (
      <div style={emptyStyle}>
        <Loader size={24} style={{ color: "var(--color-text-muted)", animation: "spin 1s linear infinite" }} />
        <p style={{ color: "var(--color-text-muted)", fontSize: "var(--font-size-sm)", margin: "8px 0 0" }}>
          Cargando registros...
        </p>
      </div>
    );
  }

  if (niobeEntries.length === 0) {
    return (
      <div style={emptyStyle}>
        <Activity size={36} strokeWidth={1} style={{ color: "var(--color-text-muted)", marginBottom: 8 }} />
        <p style={{ color: "var(--color-text-secondary)", fontSize: "var(--font-size-sm)", margin: 0 }}>
          Sin registros de actividad de Niobe
        </p>
      </div>
    );
  }

  return (
    <div style={{ padding: "8px 12px", overflow: "auto", height: "100%" }}>
      {niobeEntries.slice().reverse().map((entry, i) => (
        <div key={`${entry.ts}-${i}`} style={entryStyle}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
            <span style={timestampStyle}>{formatTime(entry.ts)}</span>
            {entry.status && <span style={statusBadge(entry.status)}>{entry.status}</span>}
          </div>
          <div style={{ fontSize: "var(--font-size-sm)", color: "var(--color-text-primary)", lineHeight: 1.4 }}>
            {entry.summary}
          </div>
        </div>
      ))}
    </div>
  );
}

function formatTime(ts: string): string {
  try {
    const d = new Date(ts);
    return d.toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit" });
  } catch {
    return ts;
  }
}

const statusColors: Record<string, string> = {
  success: "var(--color-success)",
  partial: "var(--color-warning)",
  error: "var(--color-danger)",
  cancelled: "var(--color-text-muted)",
  interrupted: "var(--color-warning)",
  timeout: "var(--color-danger)",
};

function statusBadge(status: string): React.CSSProperties {
  const color = statusColors[status] ?? "var(--color-text-muted)";
  return {
    fontSize: "var(--font-size-xs)",
    padding: "0 6px",
    borderRadius: 3,
    background: `color-mix(in srgb, ${color} 20%, transparent)`,
    color,
    fontWeight: 600,
    textTransform: "uppercase",
    letterSpacing: "0.3px",
  };
}

// Styles

const emptyStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  height: "100%",
  padding: 24,
};

const entryStyle: React.CSSProperties = {
  padding: "8px 10px",
  marginBottom: 4,
  borderRadius: 4,
  background: "rgba(255,255,255,0.03)",
  border: "1px solid var(--color-border-subtle)",
};

const timestampStyle: React.CSSProperties = {
  fontSize: "var(--font-size-xs)",
  color: "var(--color-text-muted)",
  fontFamily: "var(--font-family)",
  fontVariantNumeric: "tabular-nums",
};
