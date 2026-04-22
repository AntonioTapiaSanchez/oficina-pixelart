import { useState, useEffect, useCallback } from "react";
import type { GitFileStatus, DiffHunk } from "@oficina/shared";
import { useOfficeStore } from "../store";
import { ConflictResolver } from "./ConflictResolver";
import "./rpg-chat.css";

interface StagingPanelProps {
  onResolveWithAI?: (file: string) => void;
}

const STATUS_LABELS: Record<string, string> = {
  M: "~", A: "+", D: "-", "?": "?", "??": "?", R: ">", U: "!",
};

const STATUS_COLORS: Record<string, string> = {
  M: "#facc15", A: "var(--color-success)", D: "#f87171", "?": "#fb923c", "??": "#fb923c",
  R: "#60a5fa", U: "var(--color-accent)",
};

export function StagingPanel({ onResolveWithAI }: StagingPanelProps) {
  const [branch, setBranch] = useState("");
  const [staged, setStaged] = useState<GitFileStatus[]>([]);
  const [unstaged, setUnstaged] = useState<GitFileStatus[]>([]);
  const [untracked, setUntracked] = useState<GitFileStatus[]>([]);
  const [conflicts, setConflicts] = useState<GitFileStatus[]>([]);
  const [clean, setClean] = useState(true);
  const [commitMsg, setCommitMsg] = useState("");
  const [loading, setLoading] = useState(false);
  const [expandedFile, setExpandedFile] = useState<string | null>(null);
  const [hunks, setHunks] = useState<Record<string, DiffHunk[]>>({});
  const [loadingAction, setLoadingAction] = useState<string | null>(null);
  const theme = useOfficeStore(s => s.theme);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch(`/api/git/status`);
      const data = await res.json();
      setBranch(data.branch || "");
      useOfficeStore.getState().setCurrentBranch(data.branch || null);
      setStaged(data.staged || []);
      setUnstaged(data.unstaged || []);
      setUntracked(data.untracked || []);
      setConflicts(data.conflicts || []);
      setClean(data.clean ?? true);
      // Don't clear hunks on refresh — only clear for files that no longer exist
      setHunks((prev) => {
        const allFiles = new Set([
          ...(data.staged || []).map((f: any) => f.path),
          ...(data.unstaged || []).map((f: any) => f.path),
        ]);
        const cleaned: typeof prev = {};
        for (const [key, val] of Object.entries(prev)) {
          const filePath = key.split("::")[1];
          if (allFiles.has(filePath)) cleaned[key] = val;
        }
        return cleaned;
      });
    } catch { /* silent */ }
  }, []);

  useEffect(() => {
    refresh();
    const interval = setInterval(refresh, 5000);
    return () => clearInterval(interval);
  }, [refresh]);

  // --- Actions ---

  const stageFile = async (file: string) => {
    setLoadingAction(`stage:${file}`);
    try {
      await fetch(`/api/git/stage-file`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ file }),
      });
    } catch { /* silent */ }
    setLoadingAction(null);
    refresh();
  };

  const unstageFile = async (file: string) => {
    setLoadingAction(`unstage:${file}`);
    try {
      await fetch(`/api/git/unstage-file`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ file }),
      });
    } catch { /* silent */ }
    setLoadingAction(null);
    refresh();
  };

  const discardFile = async (file: string, isUntracked: boolean) => {
    if (!confirm(`Descartar cambios en ${file}? No se puede deshacer.`)) return;
    setLoadingAction(`discard:${file}`);
    try {
      await fetch(`/api/git/discard-file`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ file, untracked: isUntracked }),
      });
    } catch { /* silent */ }
    setLoadingAction(null);
    refresh();
  };

  const stageAll = async () => {
    setLoadingAction("stage-all");
    for (const f of [...unstaged, ...untracked]) {
      await stageFile(f.path);
    }
    setLoadingAction(null);
  };

  const unstageAll = async () => {
    setLoadingAction("unstage-all");
    for (const f of staged) {
      await unstageFile(f.path);
    }
    setLoadingAction(null);
  };

  const stageHunk = async (file: string, hunkIndex: number) => {
    setLoadingAction(`stage-hunk:${file}:${hunkIndex}`);
    try {
      await fetch(`/api/git/stage-hunk`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ file, hunkIndex }),
      });
    } catch { /* silent */ }
    setLoadingAction(null);
    refresh();
  };

  const unstageHunk = async (file: string, hunkIndex: number) => {
    setLoadingAction(`unstage-hunk:${file}:${hunkIndex}`);
    try {
      await fetch(`/api/git/unstage-hunk`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ file, hunkIndex }),
      });
    } catch { /* silent */ }
    setLoadingAction(null);
    refresh();
  };

  const commit = async () => {
    if (!commitMsg.trim() || staged.length === 0) return;
    setLoading(true);
    try {
      await fetch(`/api/git/commit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: commitMsg.trim() }),
      });
      setCommitMsg("");
    } catch { /* silent */ }
    setLoading(false);
    refresh();
  };

  // --- Expand file to see hunks ---

  const toggleFile = async (section: "staged" | "unstaged", file: string) => {
    const key = `${section}::${file}`;
    if (expandedFile === key) {
      setExpandedFile(null);
      return;
    }
    setExpandedFile(key);
    if (!hunks[key]) {
      const isStaged = section === "staged";
      try {
        const res = await fetch(
          `/api/git/diff-detail?file=${encodeURIComponent(file)}&staged=${isStaged}`
        );
        const data = await res.json();
        setHunks((prev) => ({ ...prev, [key]: data.hunks || [] }));
      } catch {
        setHunks((prev) => ({ ...prev, [key]: [] }));
      }
    }
  };

  // --- Render helpers ---

  const renderFileRow = (
    f: GitFileStatus,
    section: "staged" | "unstaged" | "untracked",
  ) => {
    const isStaged = section === "staged";
    const isUntracked = section === "untracked";
    const key = `${section}::${f.path}`;
    const isExpanded = expandedFile === key;
    const canExpand = section !== "untracked";
    const fileHunks = hunks[key] || [];
    const statusColor = STATUS_COLORS[f.status] || "var(--color-text-primary)";
    const statusLabel = STATUS_LABELS[f.status] || f.status;

    return (
      <div key={key} style={{ borderTop: "1px solid rgba(255,255,255,0.04)" }}>
        {/* File row */}
        <div
          style={fileRowStyle}
          onMouseEnter={(e) => (e.currentTarget.style.background = "rgba(255,255,255,0.06)")}
          onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
        >
          {/* Expand toggle */}
          {canExpand ? (
            <span
              onClick={() => toggleFile(section as "staged" | "unstaged", f.path)}
              style={{ color: "var(--color-text-secondary)", fontSize: "var(--font-size-xs)", cursor: "pointer", width: 12, flexShrink: 0 }}
            >
              {isExpanded ? "\u25BC" : "\u25B6"}
            </span>
          ) : (
            <span style={{ width: 12, flexShrink: 0 }} />
          )}

          {/* Status badge */}
          <span
            style={{
              color: statusColor,
              fontSize: "var(--font-size-sm)",
              fontWeight: "bold",
              width: 14,
              textAlign: "center",
              flexShrink: 0,
            }}
          >
            {statusLabel}
          </span>

          {/* Filename */}
          <span
            onClick={canExpand ? () => toggleFile(section as "staged" | "unstaged", f.path) : undefined}
            style={{
              color: "var(--color-text-primary)",
              fontSize: "var(--font-size-sm)",
              flex: 1,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              cursor: canExpand ? "pointer" : "default",
            }}
            title={f.path}
          >
            {f.path}
          </span>

          {/* Action buttons */}
          <div style={{ display: "flex", gap: 3, flexShrink: 0 }}>
            <button
              onClick={async () => {
                // Fetch diff before opening in editor
                try {
                  const isStaged = section === "staged";
                  const res = await fetch(
                    `/api/git/diff-detail?file=${encodeURIComponent(f.path)}&staged=${isStaged}`
                  );
                  const data = await res.json();
                  // Parse hunks into per-change blocks with correct line numbers
                  const diffHunks: Array<{ oldStart: number; oldLines: string[]; newStart: number; newLines: string[] }> = [];
                  for (const h of (data.hunks || [])) {
                    const headerMatch = (h.header || "").match(/@@ -(\d+),?\d* \+(\d+),?\d* @@/);
                    let oldLine = headerMatch ? parseInt(headerMatch[1]) : 1;
                    let newLine = headerMatch ? parseInt(headerMatch[2]) : 1;

                    // Walk through lines, grouping consecutive del/add into blocks
                    let currentOld: string[] = [];
                    let currentNew: string[] = [];
                    let blockNewStart = newLine;
                    let blockOldStart = oldLine;

                    const flushBlock = () => {
                      if (currentOld.length > 0 || currentNew.length > 0) {
                        diffHunks.push({
                          oldStart: blockOldStart,
                          oldLines: [...currentOld],
                          newStart: blockNewStart,
                          newLines: [...currentNew],
                        });
                        currentOld = [];
                        currentNew = [];
                      }
                    };

                    for (const line of (h.lines || [])) {
                      if (line.type === "context") {
                        flushBlock();
                        oldLine++;
                        newLine++;
                        blockOldStart = oldLine;
                        blockNewStart = newLine;
                      } else if (line.type === "del") {
                        if (currentOld.length === 0 && currentNew.length === 0) {
                          blockOldStart = oldLine;
                          blockNewStart = newLine;
                        }
                        currentOld.push(line.content);
                        oldLine++;
                      } else if (line.type === "add") {
                        if (currentOld.length === 0 && currentNew.length === 0) {
                          blockOldStart = oldLine;
                          blockNewStart = newLine;
                        }
                        currentNew.push(line.content);
                        newLine++;
                      }
                    }
                    flushBlock();
                  }
                  useOfficeStore.getState().openFile(f.path, diffHunks);
                } catch {
                  useOfficeStore.getState().openFile(f.path);
                }
                useOfficeStore.getState().setActiveSidebarSection("proyecto");
              }}
              className={theme === 'pixelart' ? 'rpg-btn-grey' : 'dm-btn'}
              style={actionBtnStyle}
              title="Abrir en editor"
            >
              E
            </button>
            {isStaged ? (
              <button
                onClick={() => unstageFile(f.path)}
                disabled={loadingAction === `unstage:${f.path}`}
                className={theme === 'pixelart' ? 'rpg-btn-beige' : 'dm-btn'}
                style={actionBtnStyle}
                title="Unstage"
              >
                {loadingAction === `unstage:${f.path}` ? ".." : "-"}
              </button>
            ) : (
              <button
                onClick={() => stageFile(f.path)}
                disabled={loadingAction === `stage:${f.path}`}
                className={theme === 'pixelart' ? 'rpg-btn-beige' : 'dm-btn'}
                style={actionBtnStyle}
                title="Stage"
              >
                {loadingAction === `stage:${f.path}` ? ".." : "+"}
              </button>
            )}
            <button
              onClick={() => discardFile(f.path, isUntracked)}
              disabled={loadingAction === `discard:${f.path}`}
              className={theme === 'pixelart' ? 'rpg-btn-grey' : 'dm-btn'}
              style={actionBtnStyle}
              title="Descartar"
            >
              {loadingAction === `discard:${f.path}` ? ".." : "\u2715"}
            </button>
          </div>
        </div>

        {/* Expanded hunks */}
        {isExpanded && canExpand && (
          <div style={diffAreaStyle}>
            {fileHunks.length === 0 ? (
              <span style={{ color: "var(--color-text-secondary)", fontSize: "var(--font-size-xs)", padding: "4px 8px", display: "block" }}>
                Sin diferencias
              </span>
            ) : (
              fileHunks.map((hunk, hi) => (
                <div key={hi} style={{ marginBottom: 4 }}>
                  {/* Hunk header */}
                  <div style={hunkHeaderStyle}>
                    <span style={{ flex: 1 }}>{hunk.header}</span>
                    {isStaged ? (
                      <button
                        onClick={() => unstageHunk(f.path, hunk.index)}
                        disabled={loadingAction === `unstage-hunk:${f.path}:${hunk.index}`}
                        className={theme === 'pixelart' ? 'rpg-btn-beige' : 'dm-btn'}
                        style={hunkBtnStyle}
                        title="Unstage hunk"
                      >
                        {loadingAction === `unstage-hunk:${f.path}:${hunk.index}` ? ".." : "- hunk"}
                      </button>
                    ) : (
                      <button
                        onClick={() => stageHunk(f.path, hunk.index)}
                        disabled={loadingAction === `stage-hunk:${f.path}:${hunk.index}`}
                        className={theme === 'pixelart' ? 'rpg-btn-beige' : 'dm-btn'}
                        style={hunkBtnStyle}
                        title="Stage hunk"
                      >
                        {loadingAction === `stage-hunk:${f.path}:${hunk.index}` ? ".." : "+ hunk"}
                      </button>
                    )}
                  </div>
                  {/* Diff lines with line numbers */}
                  {(() => {
                    const headerMatch = (hunk.header || "").match(/@@ -(\d+),?\d* \+(\d+),?\d* @@/);
                    let oldNum = headerMatch ? parseInt(headerMatch[1]) : 1;
                    let newNum = headerMatch ? parseInt(headerMatch[2]) : 1;
                    return hunk.lines.map((line, li) => {
                      let oldDisplay = "";
                      let newDisplay = "";
                      if (line.type === "context") {
                        oldDisplay = String(oldNum++);
                        newDisplay = String(newNum++);
                      } else if (line.type === "del") {
                        oldDisplay = String(oldNum++);
                      } else if (line.type === "add") {
                        newDisplay = String(newNum++);
                      }
                      return (
                        <div
                          key={li}
                          style={{
                            fontSize: "var(--font-size-base)",
                            fontFamily: "var(--font-family)",
                            padding: "2px 10px",
                            lineHeight: 1.6,
                            whiteSpace: "pre",
                            display: "flex",
                            background:
                              line.type === "add"
                                ? "rgba(74,222,128,0.12)"
                                : line.type === "del"
                                ? "rgba(248,113,113,0.12)"
                                : "transparent",
                          }}
                        >
                          <span style={{ color: "#5a5a4a", width: 32, textAlign: "right", marginRight: 4, userSelect: "none", flexShrink: 0, fontSize: "var(--font-size-sm)" }}>
                            {oldDisplay}
                          </span>
                          <span style={{ color: "#5a5a4a", width: 32, textAlign: "right", marginRight: 8, userSelect: "none", flexShrink: 0, fontSize: "var(--font-size-sm)" }}>
                            {newDisplay}
                          </span>
                          <span style={{
                            color: line.type === "add" ? "var(--color-success)" : line.type === "del" ? "#f87171" : "var(--color-text-secondary)",
                            width: 10, flexShrink: 0,
                          }}>
                            {line.type === "add" ? "+" : line.type === "del" ? "-" : " "}
                          </span>
                          <span style={{
                            color: line.type === "add" ? "var(--color-success)" : line.type === "del" ? "#f87171" : "var(--color-text-secondary)",
                          }}>
                            {line.content}
                          </span>
                        </div>
                      );
                    });
                  })()}
                </div>
              ))
            )}
          </div>
        )}
      </div>
    );
  };

  // --- Main render ---

  return (
    <div style={containerStyle}>
      {/* Branch header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
        <span style={{ color: "var(--color-success)", fontSize: "var(--font-size-sm)" }}>
          {"\uD83C\uDF3F"} {branch}
        </span>
        <button onClick={refresh} className={theme === 'pixelart' ? 'rpg-btn-beige' : 'dm-btn'} style={{ fontSize: "var(--font-size-xs)", padding: "3px 10px" }}>
          REFRESH
        </button>
      </div>

      {clean && staged.length === 0 && conflicts.length === 0 ? (
        <p style={{ color: "var(--color-text-primary)", fontSize: "var(--font-size-sm)", textAlign: "center", padding: 16 }}>
          Sin cambios
        </p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {/* --- STAGED section --- */}
          <div>
            <div style={sectionHeaderStyle}>
              <span>STAGED ({staged.length})</span>
              {staged.length > 0 && (
                <button
                  onClick={unstageAll}
                  disabled={loadingAction === "unstage-all"}
                  className={theme === 'pixelart' ? 'rpg-btn-beige' : 'dm-btn'}
                  style={sectionBtnStyle}
                  title="Unstage all"
                >
                  {loadingAction === "unstage-all" ? "..." : "\u2193 all"}
                </button>
              )}
            </div>
            {staged.length === 0 ? (
              <span style={emptyStyle}>Nada en staging</span>
            ) : (
              staged.map((f) => renderFileRow(f, "staged"))
            )}
          </div>

          {/* --- CHANGES (unstaged) section --- */}
          {unstaged.length > 0 && (
            <div>
              <div style={sectionHeaderStyle}>
                <span>CHANGES ({unstaged.length})</span>
                <button
                  onClick={stageAll}
                  disabled={loadingAction === "stage-all"}
                  className={theme === 'pixelart' ? 'rpg-btn-beige' : 'dm-btn'}
                  style={sectionBtnStyle}
                  title="Stage all"
                >
                  {loadingAction === "stage-all" ? "..." : "\u2191 all"}
                </button>
              </div>
              {unstaged.map((f) => renderFileRow(f, "unstaged"))}
            </div>
          )}

          {/* --- UNTRACKED section --- */}
          {untracked.length > 0 && (
            <div>
              <div style={sectionHeaderStyle}>
                <span>UNTRACKED ({untracked.length})</span>
                <button
                  onClick={stageAll}
                  disabled={loadingAction === "stage-all"}
                  className={theme === 'pixelart' ? 'rpg-btn-beige' : 'dm-btn'}
                  style={sectionBtnStyle}
                  title="Stage all untracked"
                >
                  {loadingAction === "stage-all" ? "..." : "\u2191 all"}
                </button>
              </div>
              {untracked.map((f) => renderFileRow(f, "untracked"))}
            </div>
          )}

          {/* --- COMMIT area --- */}
          <div style={{ marginTop: 4 }}>
            <div className={theme === 'pixelart' ? 'rpg-input-wrapper' : 'dm-input-wrapper'} style={{ marginBottom: 6 }}>
              <input
                value={commitMsg}
                onChange={(e) => setCommitMsg(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commit();
                }}
                placeholder="Mensaje de commit..."
                style={inputStyle}
              />
            </div>
            <button
              onClick={commit}
              disabled={!commitMsg.trim() || staged.length === 0 || loading}
              className={theme === 'pixelart' ? 'rpg-btn-brown' : 'dm-btn-primary'}
              style={{ fontSize: "var(--font-size-sm)", padding: "6px 10px", width: "100%", cursor: "pointer" }}
            >
              {loading ? "..." : `COMMIT (${staged.length})`}
            </button>
          </div>

          {/* --- CONFLICTS section --- */}
          {conflicts.length > 0 && (
            <div>
              <div style={{ ...sectionHeaderStyle, color: "#f87171" }}>
                <span>{"\u26A0"} CONFLICTOS ({conflicts.length})</span>
              </div>
              {conflicts.map((f) => (
                <ConflictResolver
                  key={f.path}
                  file={f.path}
                  status={f.status}
                  onResolved={refresh}
                  onResolveWithAI={onResolveWithAI ?? (() => {})}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// --- Styles ---

const containerStyle: React.CSSProperties = {
  padding: "10px 12px",
  
  flex: 1,
  overflowY: "auto",
};

const sectionHeaderStyle: React.CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  color: "var(--color-text-primary)",
  fontSize: "var(--font-size-sm)",
  letterSpacing: 2,
  padding: "4px 0",
  borderBottom: "1px solid rgba(255,255,255,0.1)",
  marginBottom: 2,
};

const sectionBtnStyle: React.CSSProperties = {
  fontSize: "var(--font-size-xs)",
  padding: "2px 8px",
  cursor: "pointer",
};

const fileRowStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 6,
  padding: "3px 6px",
  background: "transparent",
  transition: "background 0.1s",
};

const actionBtnStyle: React.CSSProperties = {
  fontSize: "var(--font-size-xs)",
  padding: "2px 6px",
  cursor: "pointer",
  lineHeight: 1,
};

const diffAreaStyle: React.CSSProperties = {
  background: "rgba(0,0,0,0.15)",
  borderRadius: 3,
  margin: "2px 8px 6px 20px",
  overflowX: "auto",
};

const hunkHeaderStyle: React.CSSProperties = {
  color: "#22d3ee",
  fontSize: "var(--font-size-sm)",
  fontFamily: "var(--font-family)",
  padding: "4px 10px",
  background: "rgba(34,211,238,0.08)",
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 6,
};

const hunkBtnStyle: React.CSSProperties = {
  fontSize: "var(--font-size-xs)",
  padding: "1px 6px",
  cursor: "pointer",
  flexShrink: 0,
};

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "6px 10px",
  background: "transparent",
  border: "none",
  color: "var(--color-text-primary)",
  fontSize: "var(--font-size-sm)",
  outline: "none",
};

const emptyStyle: React.CSSProperties = {
  color: "var(--color-text-secondary)",
  fontSize: "var(--font-size-xs)",
  padding: "4px 8px",
  display: "block",
};
