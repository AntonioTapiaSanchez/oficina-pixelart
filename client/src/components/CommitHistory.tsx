import { useState, useEffect } from "react";

import { useOfficeStore } from "../store";
import "./rpg-chat.css";

interface CommitEntry {
  hash: string;
  message: string;
  author: string;
  date: string;
}

interface DiffLine {
  type: "add" | "del" | "context";
  content: string;
}

interface DiffHunk {
  header: string;
  lines: DiffLine[];
}

interface DiffFile {
  filename: string;
  status: string;
  additions: number;
  deletions: number;
  hunks: DiffHunk[];
}

const STATUS_ICON: Record<string, { icon: string; color: string }> = {
  A: { icon: "+", color: "var(--color-success)" },
  D: { icon: "−", color: "#f87171" },
  R: { icon: "→", color: "#60a5fa" },
  M: { icon: "~", color: "#facc15" },
};

export function CommitHistory() {
  const [commits, setCommits] = useState<CommitEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [expandedHash, setExpandedHash] = useState<string | null>(null);
  const [diffData, setDiffData] = useState<Record<string, DiffFile[]>>({});
  const [expandedFile, setExpandedFile] = useState<string | null>(null);
  const [loadingDiff, setLoadingDiff] = useState<string | null>(null);
  const theme = useOfficeStore(s => s.theme);

  const refresh = async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/git/log?limit=30`);
      if (!res.ok) throw new Error("Error fetching log");
      const data = await res.json();
      setCommits(data.commits || []);
    } catch {
      setError("Error cargando historial");
    }
    setLoading(false);
  };

  useEffect(() => {
    refresh();
  }, []);

  const toggleCommit = async (hash: string) => {
    if (expandedHash === hash) {
      setExpandedHash(null);
      setExpandedFile(null);
      return;
    }
    setExpandedHash(hash);
    setExpandedFile(null);
    if (!diffData[hash]) {
      setLoadingDiff(hash);
      try {
        const res = await fetch(`/api/git/diff/${hash}`);
        if (!res.ok) throw new Error("diff failed");
        const data = await res.json();
        setDiffData(prev => ({ ...prev, [hash]: data.files || [] }));
      } catch {
        setDiffData(prev => ({ ...prev, [hash]: [] }));
      }
      setLoadingDiff(null);
    }
  };

  const toggleFile = (fileKey: string) => {
    setExpandedFile(prev => prev === fileKey ? null : fileKey);
  };

  const formatDate = (dateStr: string) => {
    try {
      const d = new Date(dateStr);
      return d.toLocaleDateString("es", { day: "2-digit", month: "short", year: "2-digit" });
    } catch {
      return dateStr;
    }
  };

  return (
    <div style={containerStyle}>
      {/* Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
        <span style={headerStyle}>HISTORIAL ({commits.length})</span>
        <button onClick={refresh} disabled={loading} className={theme === 'pixelart' ? 'rpg-btn-beige' : 'dm-btn'} style={btnStyle}>
          {loading ? "..." : "↻"}
        </button>
      </div>

      {error && (
        <div style={{ color: "#f87171", fontSize: "var(--font-size-sm)", padding: "6px 10px", background: "rgba(248,113,113,0.1)", borderRadius: 3, marginBottom: 8 }}>
          {error}
        </div>
      )}

      {loading && commits.length === 0 ? (
        <span style={{ color: "var(--color-text-secondary)", fontSize: "var(--font-size-sm)" }}>Cargando...</span>
      ) : commits.length === 0 ? (
        <span style={{ color: "var(--color-text-secondary)", fontSize: "var(--font-size-sm)" }}>Sin commits</span>
      ) : (
        <div style={listStyle}>
          {commits.map((c, i) => {
            const isExpanded = expandedHash === c.hash;
            const files = diffData[c.hash];
            const isDiffLoading = loadingDiff === c.hash;

            return (
              <div key={i} style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
                {/* Commit row */}
                <div
                  onClick={() => toggleCommit(c.hash)}
                  style={commitRowStyle}
                  onMouseEnter={e => (e.currentTarget.style.background = "rgba(255,255,255,0.06)")}
                  onMouseLeave={e => (e.currentTarget.style.background = "transparent")}
                >
                  {/* Toggle arrow */}
                  <span style={{ color: "var(--color-text-secondary)", fontSize: "var(--font-size-xs)", flexShrink: 0, width: 12 }}>
                    {isExpanded ? "▼" : "▶"}
                  </span>

                  {/* Hash */}
                  <span style={{ color: "var(--color-accent)", fontSize: "var(--font-size-sm)", fontFamily: "var(--font-family)", flexShrink: 0 }}>
                    {c.hash.slice(0, 7)}
                  </span>

                  {/* Message */}
                  <span style={{ color: "var(--color-text-primary)", fontSize: "var(--font-size-sm)", flex: 1 }}>
                    {c.message}
                  </span>

                  {/* Author + Date */}
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", flexShrink: 0 }}>
                    <span style={{ color: "var(--color-text-secondary)", fontSize: "var(--font-size-xs)", whiteSpace: "nowrap" }}>
                      {c.author.split(" ")[0]}
                    </span>
                    <span style={{ color: "var(--color-text-muted)", fontSize: "var(--font-size-xs)", whiteSpace: "nowrap" }}>
                      {formatDate(c.date)}
                    </span>
                  </div>
                </div>

                {/* Expanded diff section */}
                {isExpanded && (
                  <div style={{ background: "rgba(0,0,0,0.25)", paddingLeft: 12, paddingBottom: 6, borderLeft: "2px solid rgba(198,123,92,0.3)" }}>
                    {isDiffLoading ? (
                      <span style={{ color: "var(--color-text-secondary)", fontSize: "var(--font-size-sm)", padding: "6px 8px", display: "block" }}>
                        Cargando diff...
                      </span>
                    ) : !files || files.length === 0 ? (
                      <span style={{ color: "var(--color-text-secondary)", fontSize: "var(--font-size-sm)", padding: "6px 8px", display: "block" }}>
                        Sin archivos
                      </span>
                    ) : (
                      files.map((f, fi) => {
                        const fileKey = `${c.hash}::${f.filename}`;
                        const isFileExpanded = expandedFile === fileKey;
                        const statusInfo = STATUS_ICON[f.status] || STATUS_ICON["M"];

                        return (
                          <div key={fi} style={{ borderTop: fi > 0 ? "1px solid rgba(255,255,255,0.05)" : "none" }}>
                            {/* File row */}
                            <div
                              onClick={() => toggleFile(fileKey)}
                              style={fileRowStyle}
                              onMouseEnter={e => (e.currentTarget.style.background = "rgba(255,255,255,0.06)")}
                              onMouseLeave={e => (e.currentTarget.style.background = "transparent")}
                            >
                              <span style={{ color: statusInfo.color, fontSize: "var(--font-size-base)", fontFamily: "var(--font-family)", flexShrink: 0, width: 16, fontWeight: "bold" }}>
                                {statusInfo.icon}
                              </span>
                              <span style={{ color: "var(--color-text-primary)", fontSize: "var(--font-size-base)", fontFamily: "var(--font-family)", flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                {f.filename}
                              </span>
                              {(f.additions > 0 || f.deletions > 0) && (
                                <span style={{ fontSize: "var(--font-size-sm)", flexShrink: 0, display: "flex", gap: 6 }}>
                                  {f.additions > 0 && <span style={{ color: "var(--color-success)" }}>+{f.additions}</span>}
                                  {f.deletions > 0 && <span style={{ color: "#f87171" }}>-{f.deletions}</span>}
                                </span>
                              )}
                            </div>

                            {/* Inline diff */}
                            {isFileExpanded && f.hunks.length > 0 && (
                              <div style={{ overflowX: "auto", marginBottom: 6, background: "rgba(0,0,0,0.15)", borderRadius: 3, margin: "2px 8px 6px" }}>
                                {f.hunks.map((hunk, hi) => (
                                  <div key={hi} style={{ marginBottom: 4 }}>
                                    {/* Hunk header */}
                                    <div style={{
                                      color: "#22d3ee",
                                      fontSize: "var(--font-size-sm)",
                                      fontFamily: "var(--font-family)",
                                      padding: "4px 10px",
                                      background: "rgba(34,211,238,0.08)",
                                    }}>
                                      {hunk.header}
                                    </div>
                                    {/* Diff lines */}
                                    {hunk.lines.map((line, li) => (
                                      <div
                                        key={li}
                                        style={{
                                          fontSize: "var(--font-size-base)",
                                          fontFamily: "var(--font-family)",
                                          padding: "2px 10px",
                                          lineHeight: 1.6,
                                          whiteSpace: "pre",
                                          background: line.type === "add"
                                            ? "rgba(74,222,128,0.12)"
                                            : line.type === "del"
                                            ? "rgba(248,113,113,0.12)"
                                            : "transparent",
                                          color: line.type === "add"
                                            ? "var(--color-success)"
                                            : line.type === "del"
                                            ? "#f87171"
                                            : "var(--color-text-secondary)",
                                        }}
                                      >
                                        {line.type === "add" ? "+" : line.type === "del" ? "-" : " "}{line.content}
                                      </div>
                                    ))}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

const containerStyle: React.CSSProperties = {
  padding: "10px 12px",
  flex: 1,
  display: "flex",
  flexDirection: "column",
  overflow: "hidden",
};

const headerStyle: React.CSSProperties = {
  color: "var(--color-text-primary)",
  fontSize: "var(--font-size-sm)",
  letterSpacing: 2,
};

const listStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  flex: 1,
  overflowY: "auto",
};

const commitRowStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "flex-start",
  gap: 8,
  padding: "6px 8px",
  cursor: "pointer",
  background: "transparent",
  transition: "background 0.1s",
  flexWrap: "wrap",
};

const fileRowStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  padding: "4px 8px",
  cursor: "pointer",
  background: "transparent",
  transition: "background 0.1s",
};

const btnStyle: React.CSSProperties = {
  fontSize: "var(--font-size-sm)",
  padding: "3px 10px",
  cursor: "pointer",
};
