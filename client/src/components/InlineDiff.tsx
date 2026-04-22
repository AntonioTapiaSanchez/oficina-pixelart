import { useState } from "react";
import { useOfficeStore } from "../store";
import "./rpg-chat.css";

interface DiffLine {
  type: "add" | "remove" | "context" | "hunk";
  content: string;
  lineNo?: number;
}

interface DiffFile {
  filename: string;
  addCount: number;
  removeCount: number;
  lines: DiffLine[];
}

function parseUnifiedDiff(diff: string): DiffFile[] {
  const files: DiffFile[] = [];
  let current: DiffFile | null = null;

  const lines = diff.split("\n");
  for (const raw of lines) {
    if (raw.startsWith("--- ") || raw.startsWith("diff --git ")) {
      // Start detection — wait for +++ line
      continue;
    }
    if (raw.startsWith("+++ ")) {
      const filename = raw.slice(4).replace(/^b\//, "").trim();
      current = { filename, addCount: 0, removeCount: 0, lines: [] };
      files.push(current);
      continue;
    }
    if (!current) continue;

    if (raw.startsWith("@@")) {
      current.lines.push({ type: "hunk", content: raw });
    } else if (raw.startsWith("+")) {
      current.addCount++;
      current.lines.push({ type: "add", content: raw.slice(1) });
    } else if (raw.startsWith("-")) {
      current.removeCount++;
      current.lines.push({ type: "remove", content: raw.slice(1) });
    } else {
      current.lines.push({ type: "context", content: raw.slice(1) });
    }
  }

  return files;
}

interface InlineDiffProps {
  diff: string;
  onApprove?: (filename: string) => void;
  onReject?: (filename: string) => void;
  showActions?: boolean;
}

export function InlineDiff({ diff, onApprove, onReject, showActions = false }: InlineDiffProps) {
  const files = parseUnifiedDiff(diff);

  if (files.length === 0) {
    return (
      <div style={{ color: "var(--color-text-muted)", fontSize: "var(--font-size-xs)", padding: 8 }}>
        Sin cambios detectados
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      {files.map((file) => (
        <FileDiff
          key={file.filename}
          file={file}
          onApprove={onApprove ? () => onApprove(file.filename) : undefined}
          onReject={onReject ? () => onReject(file.filename) : undefined}
          showActions={showActions}
        />
      ))}
    </div>
  );
}

function FileDiff({
  file,
  onApprove,
  onReject,
  showActions,
}: {
  file: DiffFile;
  onApprove?: () => void;
  onReject?: () => void;
  showActions: boolean;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const theme = useOfficeStore((s) => s.theme);

  return (
    <div style={fileContainerStyle}>
      {/* File header */}
      <div style={fileHeaderStyle}>
        <button
          onClick={() => setCollapsed(!collapsed)}
          style={collapseToggleStyle}
          title={collapsed ? "Expandir" : "Colapsar"}
        >
          {collapsed ? "▶" : "▼"}
        </button>
        <span style={filenameStyle} title={file.filename}>
          {file.filename.split("/").slice(-2).join("/")}
        </span>
        <div style={{ display: "flex", alignItems: "center", gap: 6, marginLeft: "auto" }}>
          {file.addCount > 0 && (
            <span style={{ color: "#5a9a6a", fontSize: "var(--font-size-xs)" }}>
              +{file.addCount}
            </span>
          )}
          {file.removeCount > 0 && (
            <span style={{ color: "#c17070", fontSize: "var(--font-size-xs)" }}>
              -{file.removeCount}
            </span>
          )}
          {showActions && (
            <>
              {onApprove && (
                <button onClick={onApprove} className={theme === 'pixelart' ? 'rpg-btn-brown' : 'dm-btn-primary'} style={actionBtnStyle}>
                  ✓
                </button>
              )}
              {onReject && (
                <button onClick={onReject} className={theme === 'pixelart' ? 'rpg-btn-grey' : 'dm-btn'} style={actionBtnStyle}>
                  ✗
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Diff lines */}
      {!collapsed && (
        <div style={diffBodyStyle}>
          {file.lines.map((line, i) => (
            <div key={i} style={diffLineStyle(line.type)}>
              <span style={linePrefix(line.type)}>
                {line.type === "add" ? "+" : line.type === "remove" ? "-" : line.type === "hunk" ? "@" : " "}
              </span>
              <span style={{ whiteSpace: "pre", overflow: "hidden", textOverflow: "ellipsis" }}>
                {line.content}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function diffLineStyle(type: DiffLine["type"]): React.CSSProperties {
  const base: React.CSSProperties = {
    display: "flex",
    alignItems: "flex-start",
    fontSize: "var(--font-size-sm)",
    lineHeight: 1.5,
    fontFamily: "monospace",
    overflow: "hidden",
  };
  switch (type) {
    case "add":
      return { ...base, background: "rgba(46, 107, 74, 0.15)", color: "#5a9a6a" };
    case "remove":
      return { ...base, background: "rgba(139, 58, 58, 0.15)", color: "#c17070" };
    case "hunk":
      return { ...base, background: "rgba(198, 123, 92, 0.12)", color: "var(--color-text-muted)" };
    default:
      return { ...base, color: "#a09080" };
  }
}

function linePrefix(type: DiffLine["type"]): React.CSSProperties {
  return {
    width: 14,
    flexShrink: 0,
    textAlign: "center",
    userSelect: "none",
    opacity: 0.7,
  };
}

const fileContainerStyle: React.CSSProperties = {
  border: "1px solid var(--color-border-subtle)",
  borderRadius: 3,
  overflow: "hidden",
  background: "var(--color-bg-base)",
};

const fileHeaderStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 6,
  padding: "5px 8px",
  background: "var(--color-bg-subtle)",
  borderBottom: "1px solid var(--color-border-subtle)",
};

const collapseToggleStyle: React.CSSProperties = {
  background: "none",
  border: "none",
  color: "var(--color-text-muted)",
  cursor: "pointer",
  fontFamily: "monospace",
  fontSize: "var(--font-size-sm)",
  padding: "0 2px",
  lineHeight: 1,
};

const filenameStyle: React.CSSProperties = {
  color: "var(--color-accent)",
  fontSize: "var(--font-size-xs)",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  maxWidth: 200,
};

const diffBodyStyle: React.CSSProperties = {
  maxHeight: 300,
  overflowY: "auto",
  overflowX: "auto",
};

const actionBtnStyle: React.CSSProperties = {
  fontSize: "var(--font-size-xs)",
  padding: "2px 6px",
  cursor: "pointer",
  lineHeight: 1,
};
