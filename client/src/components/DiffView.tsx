import { useState } from "react";
import { useOfficeStore } from "../store";
import "./rpg-chat.css";

interface DiffViewProps {
  data: {
    summary: string;
    oldString: string;
    newString: string;
    filePath: string;
  };
}

export default function DiffView({ data }: DiffViewProps) {
  const [expanded, setExpanded] = useState(true);
  const storeOpenFile = useOfficeStore((s) => s.openFile);
  const setActiveSidebar = useOfficeStore((s) => s.setActiveSidebarSection);
  const theme = useOfficeStore((s) => s.theme);
  const fileName = data.filePath?.split("/").slice(-2).join("/") || "archivo";
  const oldLines = data.oldString.split("\n");
  const newLines = data.newString.split("\n");

  const openInEditor = () => {
    const projectPath = useOfficeStore.getState().projectPath || "";
    let relativePath = data.filePath;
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
          onClick={() => setExpanded(!expanded)}
          style={{
            background: "none",
            border: "none",
            cursor: "pointer",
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
          <span style={{ color: "var(--color-accent)", fontWeight: "bold" }}>Edit</span>
          <span style={{ color: "var(--color-text-primary)" }}>{fileName}</span>
          <span style={{ color: "var(--color-success)", fontSize: "var(--font-size-xs)" }}>+{newLines.length}</span>
          <span style={{ color: "#f87171", fontSize: "var(--font-size-xs)" }}>-{oldLines.length}</span>
          <span style={{ color: "var(--color-text-muted)", marginLeft: "auto" }}>{expanded ? "\u25BC" : "\u25B6"}</span>
        </button>
        <button onClick={openInEditor} className={theme === 'pixelart' ? 'rpg-btn-grey' : 'dm-btn'} style={editorBtnStyle}>
          EDITOR
        </button>
      </div>
      {expanded && (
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
            fontSize: "var(--font-size-base)",
            lineHeight: 1.8,
            whiteSpace: "pre-wrap",
            wordBreak: "break-word",
          }}>
            {oldLines.map((line, i) => (
              <div key={`old-${i}`} style={{
                color: "#f87171",
                background: "rgba(248, 113, 113, 0.1)",
                padding: "0 4px",
              }}>
                - {line}
              </div>
            ))}
            {newLines.map((line, i) => (
              <div key={`new-${i}`} style={{
                color: "#4ade80",
                background: "rgba(74, 222, 128, 0.1)",
                padding: "0 4px",
              }}>
                + {line}
              </div>
            ))}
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
