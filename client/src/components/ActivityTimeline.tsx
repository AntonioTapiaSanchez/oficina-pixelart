import { useEffect, useRef } from "react";
import { useOfficeStore } from "../store";
import type { DailyLogEntry } from "@oficina/shared";

export function ActivityTimeline() {
  const activityLog = useOfficeStore((s) => s.activityLog);
  const setActivityLog = useOfficeStore((s) => s.setActivityLog);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch("/api/activity")
      .then((r) => r.json())
      .then((data) => {
        if (Array.isArray(data.events)) {
          setActivityLog(data.events);
        }
      })
      .catch(() => {});
  }, [setActivityLog]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [activityLog]);

  const entries = Array.isArray(activityLog) ? activityLog : [];

  if (entries.length === 0) {
    return (
      <div style={emptyStyle}>Sin actividad registrada hoy</div>
    );
  }

  return (
    <div style={containerStyle}>
      {entries.map((entry, i) => (
        <TimelineRow key={`${entry.ts}-${i}`} entry={entry} />
      ))}
      <div ref={bottomRef} />
    </div>
  );
}

function TimelineRow({ entry }: { entry: DailyLogEntry }) {
  const time = formatTime(entry.ts);
  const statusColor = getStatusColor(entry.status);

  return (
    <div style={rowStyle}>
      <span style={timeStyle}>{time}</span>
      <span style={actorBadgeStyle}>{entry.actor}</span>
      <span style={summaryStyle}>{entry.summary}</span>
      {entry.status && (
        <span style={{ ...statusBadgeStyle, background: statusColor }}>
          {entry.status}
        </span>
      )}
    </div>
  );
}

function formatTime(ts: string): string {
  try {
    const d = new Date(ts);
    return d.toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit", hour12: false });
  } catch {
    return "--:--";
  }
}

function getStatusColor(status?: string): string {
  switch (status) {
    case "success":
      return "var(--color-success)";
    case "partial":
      return "var(--color-warning)";
    case "cancelled":
    case "error":
    case "interrupted":
    case "timeout":
      return "var(--color-danger)";
    default:
      return "var(--color-text-secondary)";
  }
}

const containerStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 4,
  padding: 12,
  overflowY: "auto",
  height: "100%",
  fontFamily: "var(--font-family)",
};

const emptyStyle: React.CSSProperties = {
  padding: 24,
  textAlign: "center",
  color: "var(--color-text-secondary)",
  fontSize: "var(--font-size-sm)",
  fontFamily: "var(--font-family)",
};

const rowStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  padding: "4px 0",
  fontSize: "var(--font-size-xs)",
  borderBottom: "1px solid rgba(255,255,255,0.04)",
};

const timeStyle: React.CSSProperties = {
  color: "var(--color-text-secondary)",
  flexShrink: 0,
  width: 40,
  fontFamily: "var(--font-family)",
};

const actorBadgeStyle: React.CSSProperties = {
  background: "var(--color-accent)",
  color: "var(--color-bg-primary)",
  borderRadius: 8,
  padding: "1px 6px",
  fontSize: "var(--font-size-xs)",
  flexShrink: 0,
  maxWidth: 100,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};

const summaryStyle: React.CSSProperties = {
  color: "var(--color-text-primary)",
  flex: 1,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};

const statusBadgeStyle: React.CSSProperties = {
  borderRadius: 6,
  padding: "1px 6px",
  fontSize: "var(--font-size-xs)",
  color: "#fff",
  flexShrink: 0,
};
