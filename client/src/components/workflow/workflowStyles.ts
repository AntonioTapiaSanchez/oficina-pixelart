import type { CSSProperties } from "react";

export const NODE_COLORS = {
  bg: "var(--color-bg-base)",
  bgHover: "var(--color-bg-element-hover)",
  border: "var(--color-border-subtle)",
  borderActive: "var(--color-info)",
  text: "var(--color-text-primary)",
  textSecondary: "var(--color-text-secondary)",
  textMuted: "var(--color-text-muted)",
  accent: "var(--color-error)",
  cyan: "var(--color-info)",
  green: "var(--color-success)",
  red: "var(--color-error)",
  gold: "var(--color-warning)",
} as const;

export const STATUS_COLORS: Record<string, string> = {
  pending: "var(--color-text-muted)",
  running: "var(--color-info)",
  completed: "var(--color-success)",
  failed: "var(--color-error)",
  "gate-waiting": "var(--color-warning)",
  skipped: "var(--color-text-muted)",
};

export const NODE_ICONS: Record<string, string> = {
  agent: "\u{1F916}",
  action: "\u26A1",
  gate: "\u{1F6A6}",
  data: "\u{1F4E6}",
  "http-request": "\u26A1",
};

export const baseNodeStyle: CSSProperties = {
  background: NODE_COLORS.bg,
  border: `1px solid ${NODE_COLORS.border}`,
  borderRadius: 4,
  padding: 12,
  fontSize: 10,
  color: NODE_COLORS.text,
  minWidth: 220,
  maxWidth: 300,
};

export const nodeHeaderStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 6,
  marginBottom: 8,
  paddingBottom: 6,
  borderBottom: `1px solid ${NODE_COLORS.border}`,
};

export const nodeTitleStyle: CSSProperties = {
  fontSize: 10,
  color: NODE_COLORS.text,
  fontWeight: "bold",
  flex: 1,
};

export const nodeFieldStyle: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 3,
  marginBottom: 6,
};

export const nodeLabelStyle: CSSProperties = {
  fontSize: 8,
  color: NODE_COLORS.textMuted,
  letterSpacing: 1,
  textTransform: "uppercase",
};

export const nodeInputStyle: CSSProperties = {
  background: "rgba(0,0,0,0.3)",
  border: `1px solid ${NODE_COLORS.border}`,
  borderRadius: 3,
  padding: "4px 8px",
  color: NODE_COLORS.text,
  fontSize: 9,
  outline: "none",
  width: "100%",
  boxSizing: "border-box",
};

export const nodeSelectStyle: CSSProperties = {
  ...nodeInputStyle,
  cursor: "pointer",
};

export const handleStyle = (side: "left" | "right"): CSSProperties => {
  const base: CSSProperties = {
    width: 10,
    height: 10,
    background: NODE_COLORS.cyan,
    border: `2px solid ${NODE_COLORS.bg}`,
    borderRadius: "50%",
  };
  if (side === "left") return { ...base, left: -5 };
  return { ...base, right: -5 };
};

export const portLabelStyle: CSSProperties = {
  fontSize: 7,
  color: NODE_COLORS.textMuted,
  whiteSpace: "nowrap",
};

export const CANVAS_BG_COLOR = "var(--color-bg-base)";
export const CANVAS_DOT_COLOR = "var(--color-bg-subtle)";
