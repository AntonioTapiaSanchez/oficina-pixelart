import { useState } from "react";
import { useOfficeStore } from "../store";

interface WorkspaceLiveFeedProps {
  agentId: string;
}

function relativeTime(timestamp: number): string {
  const diffMs = Date.now() - timestamp;
  const diffSeconds = Math.floor(diffMs / 1000);
  if (diffSeconds < 60) return "ahora";
  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) return `hace ${diffMinutes}m`;
  const diffHours = Math.floor(diffMinutes / 60);
  return `hace ${diffHours}h`;
}

export function WorkspaceLiveFeed({ agentId }: WorkspaceLiveFeedProps) {
  const [collapsed, setCollapsed] = useState(true);

  const workspaceFeed = useOfficeStore((s) => s.workspaceFeed);
  const workspaceAnalyzing = useOfficeStore((s) => s.workspaceAnalyzing);

  const items = workspaceFeed.filter((item) => item.agentId === agentId);
  const isAnalyzing = workspaceAnalyzing === agentId;

  if (items.length === 0 && !isAnalyzing) return null;

  return (
    <div style={{
      flexShrink: 0,
      borderTop: "1px solid var(--color-border-subtle)",
      fontFamily: "inherit",
    }}>
      {/* Header */}
      <button
        onClick={() => setCollapsed(!collapsed)}
        style={{
          background: "none",
          border: "none",
          cursor: "pointer",
          width: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "4px 8px",
          fontSize: "var(--font-size-xs)",
          color: "var(--color-text-secondary)",
          fontFamily: "inherit",
        }}
      >
        <span>
          💾 Guardado reciente
          {items.length > 0 && (
            <span style={{
              marginLeft: 4,
              color: "var(--color-text-muted)",
            }}>
              ({items.length})
            </span>
          )}
        </span>
        <span style={{ color: "var(--color-text-muted)" }}>
          {collapsed ? "▶" : "▼"}
        </span>
      </button>

      {/* Body */}
      {!collapsed && (
        <div style={{
          borderTop: "1px solid var(--color-border-subtle)",
          padding: "4px 8px 6px",
        }}>
          {items.map((item, i) => (
            <div
              key={i}
              style={{
                display: "flex",
                alignItems: "baseline",
                justifyContent: "space-between",
                gap: 6,
                padding: "2px 0",
                fontSize: "var(--font-size-xs)",
                lineHeight: "1.6",
              }}
            >
              <span style={{ color: "var(--color-success)", flexShrink: 0 }}>✓</span>
              <span style={{
                flex: 1,
                color: "var(--color-text-primary)",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}>
                {item.section}/{item.fileName}
              </span>
              <span style={{
                color: "var(--color-text-muted)",
                flexShrink: 0,
                fontSize: "var(--font-size-xs)",
              }}>
                {relativeTime(item.timestamp)}
              </span>
            </div>
          ))}

          {isAnalyzing && (
            <div style={{
              display: "flex",
              alignItems: "center",
              gap: 4,
              padding: "2px 0",
              fontSize: "var(--font-size-xs)",
              color: "var(--color-accent)",
            }}>
              <span>◑</span>
              <span>analizando output...</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
