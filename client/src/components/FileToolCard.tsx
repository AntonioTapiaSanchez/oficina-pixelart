import { useState } from "react";
import { useOfficeStore } from "../store";
import "./rpg-chat.css";

interface FileToolCardProps {
  toolName: string;
  filePath: string;
  content?: string; // file content for preview (from Write tool or Read result)
}

export function FileToolCard({ toolName, filePath, content }: FileToolCardProps) {
  const [expanded, setExpanded] = useState(false);
  const storeOpenFile = useOfficeStore((s) => s.openFile);
  const setActiveSidebar = useOfficeStore((s) => s.setActiveSidebarSection);
  const theme = useOfficeStore((s) => s.theme);

  const fileName = filePath?.split("/").slice(-2).join("/") || filePath;
  const previewLines = content ? content.split("\n").slice(0, 15) : [];
  const totalLines = content ? content.split("\n").length : 0;
  const isWrite = toolName === "Write";
  const isRead = toolName === "Read";
  const label = isWrite ? "Write" : isRead ? "Read" : toolName;
  const labelColor = isWrite ? "var(--color-success)" : isRead ? "#6bb5d4" : "var(--color-accent)";

  const openInEditor = () => {
    // Normalize: if absolute path, make relative to project
    const projectPath = useOfficeStore.getState().projectPath || "";
    let relativePath = filePath;
    if (relativePath.startsWith("/") && projectPath) {
      relativePath = relativePath.replace(projectPath + "/", "").replace(projectPath, "");
    }
    storeOpenFile(relativePath);
    setActiveSidebar("proyecto");
  };

  return (
    <div style={{ margin: "4px 0" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
        <button
          onClick={() => content && setExpanded(!expanded)}
          style={{
            background: "none",
            border: "none",
            cursor: content ? "pointer" : "default",
            fontSize: "var(--font-size-sm)",
            color: "var(--color-text-primary)",
            padding: "4px 12px",
            textAlign: "left",
            display: "flex",
            alignItems: "center",
            gap: "8px",
            flex: 1,
          }}
        >
          <span style={{ color: labelColor, fontWeight: "bold" }}>{label}</span>
          <span style={{ color: "var(--color-text-primary)" }}>{fileName}</span>
          {totalLines > 0 && (
            <span style={{ color: "var(--color-text-muted)", fontSize: "var(--font-size-xs)" }}>{totalLines} lineas</span>
          )}
          {content && (
            <span style={{ color: "var(--color-text-muted)", marginLeft: "auto" }}>{expanded ? "\u25BC" : "\u25B6"}</span>
          )}
        </button>
        <button onClick={openInEditor} className={theme === 'pixelart' ? 'rpg-btn-grey' : 'dm-btn'} style={editorBtnStyle}>
          EDITOR
        </button>
      </div>

      {expanded && previewLines.length > 0 && (
        <div style={{
          margin: "2px 12px 6px",
          background: "rgba(0,0,0,0.3)",
          borderRadius: 4,
          border: "1px solid rgba(255,255,255,0.06)",
          overflow: "hidden",
        }}>
          <pre style={{
            margin: 0,
            padding: "8px 10px",
            fontSize: "var(--font-size-xs)",
            lineHeight: 1.6,
            whiteSpace: "pre-wrap",
            wordBreak: "break-word",
            color: "var(--color-text-secondary)",
            maxHeight: 200,
            overflowY: "auto",
          }}>
            {previewLines.map((line, i) => (
              <div key={i} style={{ padding: "0 4px" }}>
                <span style={{ color: "#5a6a4a", marginRight: 8, userSelect: "none" }}>
                  {String(i + 1).padStart(3)}
                </span>
                {line}
              </div>
            ))}
            {totalLines > 15 && (
              <div style={{ color: "var(--color-text-muted)", padding: "4px", fontStyle: "italic" }}>
                ... {totalLines - 15} lineas mas
              </div>
            )}
          </pre>
        </div>
      )}
    </div>
  );
}

const editorBtnStyle: React.CSSProperties = {
  fontSize: "var(--font-size-xs)",
  padding: "3px 8px",
  cursor: "pointer",
  flexShrink: 0,
};
