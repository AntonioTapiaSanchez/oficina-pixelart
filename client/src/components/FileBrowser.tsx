import { useState, useEffect, useMemo } from "react";
import { useOfficeStore } from "../store";
interface FileNode {
  name: string;
  path: string;
  isDir: boolean;
  children: FileNode[];
}

function buildTree(files: string[], dirs: string[]): FileNode[] {
  const root: FileNode[] = [];

  // Insert directories first so empty dirs appear
  for (const dirPath of dirs) {
    const parts = dirPath.split("/");
    let current = root;
    for (let i = 0; i < parts.length; i++) {
      const name = parts[i];
      const fullPath = parts.slice(0, i + 1).join("/");
      let existing = current.find((n) => n.name === name && n.isDir);
      if (!existing) {
        existing = { name, path: fullPath, isDir: true, children: [] };
        current.push(existing);
      }
      current = existing.children;
    }
  }

  // Insert files
  for (const filePath of files) {
    const parts = filePath.split("/");
    let current = root;

    for (let i = 0; i < parts.length; i++) {
      const name = parts[i];
      const isDir = i < parts.length - 1;
      const fullPath = parts.slice(0, i + 1).join("/");

      let existing = current.find((n) => n.name === name && n.isDir === isDir);
      if (!existing) {
        existing = { name, path: fullPath, isDir, children: [] };
        current.push(existing);
      }
      current = existing.children;
    }
  }

  const sortNodes = (nodes: FileNode[]) => {
    nodes.sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    for (const n of nodes) {
      if (n.children.length) sortNodes(n.children);
    }
  };
  sortNodes(root);
  return root;
}

const EXT_COLORS: Record<string, string> = {
  ".ts": "#3b82f6", ".tsx": "#3b82f6", ".js": "#f59e0b", ".jsx": "#f59e0b",
  ".json": "var(--color-text-muted)", ".md": "var(--color-text-muted)", ".css": "#a855f7", ".html": "#ef4444",
  ".yaml": "var(--color-text-muted)", ".yml": "var(--color-text-muted)", ".py": "#22c55e", ".sh": "var(--color-text-muted)",
};

function getExtColor(name: string): string {
  const ext = "." + (name.split(".").pop()?.toLowerCase() || "");
  return EXT_COLORS[ext] || "var(--color-text-muted)";
}

function FileTreeNode({
  node,
  depth,
  onOpenFile,
}: {
  node: FileNode;
  depth: number;
  onOpenFile: (path: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [hover, setHover] = useState(false);

  if (node.isDir) {
    return (
      <div>
        <button
          onClick={() => setExpanded(!expanded)}
          onMouseEnter={() => setHover(true)}
          onMouseLeave={() => setHover(false)}
          style={{
            ...rowStyle,
            paddingLeft: 8 + depth * 16,
            background: hover ? "rgba(198,123,92,0.1)" : "transparent",
          }}
        >
          <span style={{ fontSize: "var(--font-size-xs)", color: "var(--color-text-muted)", width: 12, textAlign: "center", flexShrink: 0 }}>
            {expanded ? "▼" : "▶"}
          </span>
          <span style={{ color: expanded ? "var(--color-accent)" : "var(--color-text-primary)", fontWeight: "normal" }}>
            {node.name}/
          </span>
          <span style={{ color: "#5a4a3a", fontSize: "var(--font-size-xs)", marginLeft: "auto" }}>
            {node.children.length}
          </span>
        </button>
        {expanded && node.children.map((child) => (
          <FileTreeNode key={child.path} node={child} depth={depth + 1} onOpenFile={onOpenFile} />
        ))}
      </div>
    );
  }

  return (
    <button
      onClick={() => onOpenFile(node.path)}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        ...rowStyle,
        paddingLeft: 8 + depth * 16,
        background: hover ? "rgba(198,123,92,0.15)" : "transparent",
      }}
    >
      <span style={{ width: 12, flexShrink: 0 }} />
      <span style={{ color: getExtColor(node.name) }}>{node.name}</span>
    </button>
  );
}

/** Quick Open results — flat list when user is filtering */
function QuickOpenResults({
  files,
  filter,
  onOpenFile,
}: {
  files: string[];
  filter: string;
  onOpenFile: (path: string) => void;
}) {
  const lowerFilter = filter.toLowerCase();
  const matches = files
    .filter((f) => f.toLowerCase().includes(lowerFilter))
    .slice(0, 50);

  const [hover, setHover] = useState<number | null>(null);

  if (matches.length === 0) {
    return (
      <div style={{ padding: 20, color: "var(--color-text-muted)", fontSize: "var(--font-size-xs)", textAlign: "center" }}>
        Sin resultados para "{filter}"
      </div>
    );
  }

  return (
    <div>
      {matches.map((filePath, i) => {
        const fileName = filePath.split("/").pop() || filePath;
        const dir = filePath.slice(0, filePath.length - fileName.length);
        // Highlight the matching part
        const lowerPath = filePath.toLowerCase();
        const matchIdx = lowerPath.indexOf(lowerFilter);

        return (
          <button
            key={filePath}
            onClick={() => onOpenFile(filePath)}
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
            style={{
              ...rowStyle,
              padding: "5px 12px",
              background: hover === i ? "rgba(198,123,92,0.15)" : "transparent",
              flexDirection: "column",
              alignItems: "flex-start",
              gap: 2,
            }}
          >
            <span style={{ color: getExtColor(fileName), fontSize: "var(--font-size-xs)" }}>{fileName}</span>
            <span style={{ color: "#5a4a3a", fontSize: "var(--font-size-xs)" }}>{dir}</span>
          </button>
        );
      })}
    </div>
  );
}

export function FileBrowser() {
  const projectPath = useOfficeStore((s) => s.projectPath);
  const openFile = useOfficeStore((s) => s.openFile);
  const [files, setFiles] = useState<string[]>([]);
  const [dirs, setDirs] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState("");

  useEffect(() => {
    if (!projectPath) return;
    setLoading(true);
    fetch(`/api/files?project=${encodeURIComponent(projectPath)}`)
      .then((r) => r.json())
      .then((data) => {
        setFiles(data.files || []);
        setDirs(data.dirs || []);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [projectPath]);

  const tree = useMemo(() => buildTree(files, dirs), [files, dirs]);

  const isFiltering = filter.trim().length > 0;

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      {/* Header */}
      <div style={headerStyle}>
        <span style={{ color: "var(--color-accent)", fontSize: "var(--font-size-sm)", letterSpacing: 2 }}>PROYECTO</span>
        <span style={{ color: "#5a4a3a", fontSize: "var(--font-size-xs)" }}>{files.length} archivos</span>
      </div>

      {/* Quick Open search */}
      <div style={{ padding: "6px 8px", borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
        <div style={{ position: "relative" }}>
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="🔍 Buscar archivo... (nombre o ruta)"
            style={searchStyle}
          />
          {filter && (
            <button
              onClick={() => setFilter("")}
              style={{ position: "absolute", right: 6, top: 3, background: "none", border: "none", color: "var(--color-text-muted)", cursor: "pointer", fontSize: "var(--font-size-xs)" }}
            >
              ✕
            </button>
          )}
        </div>
      </div>

      {/* Content */}
      <div style={{ flex: 1, overflowY: "auto", padding: "2px 0" }}>
        {loading ? (
          <div style={{ padding: 20, color: "var(--color-text-muted)", fontSize: "var(--font-size-xs)", textAlign: "center" }}>
            Escaneando proyecto...
          </div>
        ) : isFiltering ? (
          <QuickOpenResults files={files} filter={filter} onOpenFile={openFile} />
        ) : tree.length === 0 ? (
          <div style={{ padding: 20, color: "var(--color-text-muted)", fontSize: "var(--font-size-xs)", textAlign: "center" }}>
            Sin archivos
          </div>
        ) : (
          tree.map((node) => (
            <FileTreeNode key={node.path} node={node} depth={0} onOpenFile={openFile} />
          ))
        )}
      </div>
    </div>
  );
}

const headerStyle: React.CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  padding: "8px 12px",
  borderBottom: "1px solid rgba(255,255,255,0.08)",
  flexShrink: 0,
};

const searchStyle: React.CSSProperties = {
  width: "100%",
  background: "rgba(0,0,0,0.3)",
  border: "1px solid rgba(255,255,255,0.1)",
  color: "var(--color-text-primary)",
  fontSize: "var(--font-size-xs)",
  padding: "5px 24px 5px 8px",
  borderRadius: 4,
  outline: "none",
};

const rowStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 6,
  width: "100%",
  padding: "4px 8px",
  border: "none",
  background: "transparent",
  cursor: "pointer",
  fontSize: "var(--font-size-xs)",
  textAlign: "left",
  transition: "background 0.1s",
};
