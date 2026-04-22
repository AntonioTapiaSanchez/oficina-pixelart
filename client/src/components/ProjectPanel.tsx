import { useOfficeStore } from "../store";
import { CodeEditor } from "./CodeEditor";
import { FileBrowser } from "./FileBrowser";
import "./rpg-chat.css";

export function ProjectPanel() {
  const openFiles = useOfficeStore((s) => s.openFiles);
  const activeFile = useOfficeStore((s) => s.activeOpenFile);
  const setActiveFile = useOfficeStore((s) => s.setActiveOpenFile);
  const closeFile = useOfficeStore((s) => s.closeFile);

  if (openFiles.length === 0) {
    return <FileBrowser />;
  }

  const fileName = (path: string) => path.split("/").pop() || path;

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      {/* File tabs */}
      <div style={fileTabBarStyle}>
        {/* Back to file browser */}
        <button
          onClick={() => setActiveFile(null)}
          style={{
            ...fileTabStyle,
            background: !activeFile ? "rgba(139,69,19,0.3)" : "transparent",
            borderBottom: !activeFile ? "2px solid var(--color-accent)" : "2px solid transparent",
          }}
          title="Explorador de archivos"
        >
          +
        </button>

        {openFiles.map((path) => {
          const isActive = activeFile === path;
          const draft = localStorage.getItem(`oficina-draft:${useOfficeStore.getState().projectPath}:${path}`);
          const hasUnsaved = !!draft;

          return (
            <div key={path} style={{ display: "flex", alignItems: "stretch", position: "relative" }}>
              <button
                onClick={() => setActiveFile(path)}
                style={{
                  ...fileTabStyle,
                  background: isActive ? "rgba(139,69,19,0.3)" : "transparent",
                  borderBottom: isActive ? "2px solid var(--color-accent)" : "2px solid transparent",
                  maxWidth: 160,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
                title={path}
              >
                {hasUnsaved && <span style={{ color: "var(--color-accent)", marginRight: 3 }}>●</span>}
                {fileName(path)}
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  closeFile(path);
                }}
                style={fileTabCloseStyle}
                title="Cerrar"
              >
                ✕
              </button>
            </div>
          );
        })}
      </div>

      {/* Content */}
      {activeFile ? (
        <CodeEditor filePath={activeFile} />
      ) : (
        <FileBrowser />
      )}
    </div>
  );
}

const fileTabBarStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "stretch",
  gap: 0,
  borderBottom: "1px solid rgba(255,255,255,0.08)",
  background: "rgba(0,0,0,0.15)",
  flexShrink: 0,
  overflowX: "auto",
  scrollbarWidth: "none",
};

const fileTabStyle: React.CSSProperties = {
  padding: "8px 14px",
  border: "none",
  cursor: "pointer",
  fontSize: "var(--font-size-sm)",
  color: "var(--color-text-secondary)",
  background: "transparent",
  flexShrink: 0,
  borderBottom: "2px solid transparent",
};

const fileTabCloseStyle: React.CSSProperties = {
  padding: "4px 8px",
  border: "none",
  cursor: "pointer",
  fontSize: "var(--font-size-sm)",
  color: "var(--color-text-muted)",
  background: "transparent",
  alignSelf: "center",
};
