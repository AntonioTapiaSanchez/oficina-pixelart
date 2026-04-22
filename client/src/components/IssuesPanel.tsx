import { useState, useEffect } from "react";

import { useOfficeStore } from "../store";
import { CreateIssueForm } from "./CreateIssueForm";
import "./rpg-chat.css";

type IssueState = "open" | "closed" | "all";

const STATE_LABELS: Record<IssueState, string> = {
  open: "Abiertas",
  closed: "Cerradas",
  all: "Todas",
};

interface IssuesPanelProps {
  onAnalyze?: (issueNumber: number, issueTitle: string) => void;
}

export function IssuesPanel({ onAnalyze }: IssuesPanelProps) {
  const [issues, setIssues] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [stateFilter, setStateFilter] = useState<IssueState>("open");
  const [expandedIssue, setExpandedIssue] = useState<number | null>(null);
  const [issueDetail, setIssueDetail] = useState<Record<number, any>>({});
  const [comments, setComments] = useState<Record<number, any[]>>({});
  const [page, setPage] = useState(1);
  const [hasNext, setHasNext] = useState(false);
  const [commentText, setCommentText] = useState("");
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [showLabelDropdown, setShowLabelDropdown] = useState(false);

  const issueRefreshTrigger = useOfficeStore(s => s.issueRefreshTrigger);
  const setSelectedIssue = useOfficeStore(s => s.setSelectedIssue);
  const githubUser = useOfficeStore(s => s.githubUser);
  const theme = useOfficeStore(s => s.theme);

  const COMMON_LABELS = ["bug", "enhancement", "documentation", "question", "help wanted", "good first issue", "priority-high", "priority-low"];

  const refresh = async (state = stateFilter, p = 1) => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/github/issues?state=${state}&page=${p}&per_page=20`);
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Error ${res.status}`);
      const data = await res.json();
      if (p === 1) setIssues(data.items || []);
      else setIssues(prev => [...prev, ...(data.items || [])]);
      setHasNext(data.pagination?.has_next ?? false);
      setPage(p);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Error cargando issues");
    }
    setLoading(false);
  };

  useEffect(() => {
    setPage(1);
    refresh(stateFilter, 1);
  }, [issueRefreshTrigger]);

  const changeFilter = (state: IssueState) => {
    setStateFilter(state);
    setExpandedIssue(null);
    setSelectedIssue(null);
    setPage(1);
    refresh(state, 1);
  };

  const loadMore = () => {
    const nextPage = page + 1;
    setPage(nextPage);
    refresh(stateFilter, nextPage);
  };

  const toggleIssue = async (number: number) => {
    if (expandedIssue === number) {
      setExpandedIssue(null);
      setSelectedIssue(null);
      setShowLabelDropdown(false);
      return;
    }
    setExpandedIssue(number);
    setSelectedIssue(number);
    setShowLabelDropdown(false);

    if (!issueDetail[number]) {
      const res = await fetch(`/api/github/issues/${number}`);
      const data = await res.json();
      setIssueDetail(prev => ({ ...prev, [number]: data.issue || data }));
    }
    if (!comments[number]) {
      const res = await fetch(`/api/github/issues/${number}/comments?page=1&per_page=50`);
      const data = await res.json();
      setComments(prev => ({ ...prev, [number]: data.items || [] }));
    }
  };

  // ─── Issue Actions ─────────────────────────────────────

  const addComment = async (number: number) => {
    if (!commentText.trim()) return;
    setActionLoading(`comment:${number}`);
    await fetch(`/api/github/issues/${number}/comments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body: commentText }),
    });
    setCommentText("");
    const res = await fetch(`/api/github/issues/${number}/comments?page=1&per_page=50`);
    const data = await res.json();
    setComments(prev => ({ ...prev, [number]: data.items || [] }));
    setActionLoading(null);
  };

  const toggleIssueState = async (number: number, currentState: string) => {
    const newState = currentState === "open" ? "closed" : "open";
    if (!confirm(`${newState === "closed" ? "Cerrar" : "Reabrir"} issue #${number}?`)) return;
    setActionLoading(`state:${number}`);
    await fetch(`/api/github/issues/${number}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ state: newState }),
    });
    setActionLoading(null);
    refresh();
  };

  const assignMe = async (number: number) => {
    if (!githubUser) return;
    setActionLoading(`assign:${number}`);
    const detail = issueDetail[number];
    const current = (detail?.assignees || []).map((a: any) => a.login || a);
    if (!current.includes(githubUser.username)) {
      await fetch(`/api/github/issues/${number}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ assignees: [...current, githubUser.username] }),
      });
    }
    setActionLoading(null);
    const res = await fetch(`/api/github/issues/${number}`);
    const data = await res.json();
    setIssueDetail(prev => ({ ...prev, [number]: data.issue || data }));
  };

  const toggleLabel = async (number: number, label: string, currentLabels: string[]) => {
    const newLabels = currentLabels.includes(label)
      ? currentLabels.filter(l => l !== label)
      : [...currentLabels, label];
    await fetch(`/api/github/issues/${number}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ labels: newLabels }),
    });
    const res = await fetch(`/api/github/issues/${number}`);
    const data = await res.json();
    setIssueDetail(prev => ({ ...prev, [number]: data.issue || data }));
    // Update list item labels too
    setIssues(prev => prev.map(i => i.number === number ? { ...i, labels: (data.issue || data).labels || [] } : i));
  };

  // ─── Render ─────────────────────────────────────────────

  if (showCreate) {
    return (
      <div style={containerStyle}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <span style={headerStyle}>CREAR ISSUE</span>
          <button onClick={() => setShowCreate(false)} className={theme === 'pixelart' ? 'rpg-btn-beige' : 'dm-btn'} style={btnStyle}>
            Volver
          </button>
        </div>
        <CreateIssueForm
          onCreated={() => { setShowCreate(false); refresh(); }}
          onCancel={() => setShowCreate(false)}
        />
      </div>
    );
  }

  return (
    <div style={containerStyle}>
      {/* Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
        <span style={headerStyle}>ISSUES ({issues.length})</span>
        <div style={{ display: "flex", gap: 6 }}>
          <button onClick={() => setShowCreate(true)} className={theme === 'pixelart' ? 'rpg-btn-brown' : 'dm-btn-primary'} style={btnStyle}>
            + Crear
          </button>
          <button onClick={() => { setPage(1); refresh(stateFilter, 1); }} disabled={loading} className={theme === 'pixelart' ? 'rpg-btn-beige' : 'dm-btn'} style={btnStyle}>
            {loading ? "..." : "\u21BB"}
          </button>
        </div>
      </div>

      {/* State filter buttons */}
      <div style={{ display: "flex", gap: 6, marginBottom: 14 }}>
        {(["open", "closed", "all"] as IssueState[]).map(s => (
          <button
            key={s}
            onClick={() => changeFilter(s)}
            style={{
              background: stateFilter === s ? "rgba(198,123,92,0.3)" : "rgba(255,255,255,0.05)",
              border: stateFilter === s ? "1px solid var(--color-accent)" : "1px solid rgba(255,255,255,0.1)",
              color: stateFilter === s ? "var(--color-text-primary)" : "var(--color-text-muted)",
              fontSize: "var(--font-size-sm)",
              padding: "6px 14px",
              cursor: "pointer",
              borderRadius: 3,
              transition: "all 0.1s",
            }}
          >
            {STATE_LABELS[s]}
          </button>
        ))}
      </div>

      {/* Error */}
      {error && (
        <div style={{ color: "#f87171", fontSize: "var(--font-size-sm)", padding: "8px 12px", background: "rgba(248,113,113,0.1)", borderRadius: 4, marginBottom: 10, lineHeight: 1.8 }}>
          {error}
        </div>
      )}

      {/* Content */}
      {loading && issues.length === 0 ? (
        <span style={{ color: "var(--color-text-secondary)", fontSize: "var(--font-size-sm)" }}>Cargando...</span>
      ) : !loading && issues.length === 0 && !error ? (
        <span style={{ color: "var(--color-text-secondary)", fontSize: "var(--font-size-sm)" }}>Sin issues</span>
      ) : (
        <div style={listStyle}>
          {issues.map(issue => {
            const isExpanded = expandedIssue === issue.number;
            const detail = issueDetail[issue.number];
            const issueComments = comments[issue.number] || [];
            const labels: any[] = detail?.labels || issue.labels || [];
            const labelNames: string[] = labels.map((l: any) => (typeof l === "string" ? l : l.name));
            const assignees: any[] = detail?.assignees || issue.assignees || [];

            return (
              <div key={issue.number} style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
                {/* Issue row */}
                <div
                  onClick={() => toggleIssue(issue.number)}
                  style={issueRowStyle}
                  onMouseEnter={e => (e.currentTarget.style.background = "rgba(255,255,255,0.06)")}
                  onMouseLeave={e => (e.currentTarget.style.background = "transparent")}
                >
                  {/* Toggle arrow */}
                  <span style={{ color: "var(--color-text-secondary)", fontSize: "var(--font-size-sm)", flexShrink: 0, width: 14 }}>
                    {isExpanded ? "\u25BC" : "\u25B6"}
                  </span>

                  {/* Issue number */}
                  <span style={{ color: "var(--color-accent)", fontSize: "var(--font-size-base)", flexShrink: 0, fontWeight: "bold" }}>
                    #{issue.number}
                  </span>

                  {/* Main content */}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <span style={{ color: "var(--color-text-primary)", fontSize: "var(--font-size-base)" }}>
                        {issue.title}
                      </span>
                      {issue.state === "closed" && (
                        <span style={{
                          fontSize: "var(--font-size-xs)",
                          padding: "2px 6px",
                          borderRadius: 3,
                          background: "rgba(248,113,113,0.2)",
                          color: "#f87171",
                          fontWeight: "bold",
                          letterSpacing: 1,
                        }}>
                          CERRADO
                        </span>
                      )}
                    </div>

                    {/* Labels row */}
                    {(issue.labels || []).length > 0 && (
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 4 }}>
                        {(issue.labels || []).map((l: any, li: number) => {
                          const name = typeof l === "string" ? l : l.name;
                          return (
                            <span key={li} style={labelStyle}>
                              {name}
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Right side: author */}
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", flexShrink: 0 }}>
                    <span style={{ color: "var(--color-text-muted)", fontSize: "var(--font-size-sm)", whiteSpace: "nowrap" }}>
                      @{typeof issue.author === "string" ? issue.author : (issue.author?.login || issue.user?.login || "?")}
                    </span>
                    {(issue.comments_count > 0 || issue.comments > 0) && (
                      <span style={{ color: "var(--color-text-muted)", fontSize: "var(--font-size-xs)", marginTop: 3 }}>
                        {"\u{1F4AC}"} {issue.comments_count || issue.comments}
                      </span>
                    )}
                  </div>
                </div>

                {/* Expanded issue detail */}
                {isExpanded && (
                  <div style={{ background: "rgba(0,0,0,0.2)", paddingLeft: 14, paddingBottom: 10, borderLeft: "3px solid rgba(198,123,92,0.3)" }}>

                    {/* ETIQUETAS (Labels) */}
                    <div style={{ padding: "8px 10px", borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
                      <span style={sectionLabel}>ETIQUETAS</span>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
                        {labelNames.map((name, li) => (
                          <span key={li} style={{ ...labelStyle, cursor: "pointer", display: "flex", alignItems: "center", gap: 4 }}>
                            {name}
                            <span
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleLabel(issue.number, name, labelNames);
                              }}
                              style={{ color: "#f87171", fontSize: "var(--font-size-xs)", cursor: "pointer", lineHeight: 1 }}
                            >
                              x
                            </span>
                          </span>
                        ))}
                        {labelNames.length === 0 && (
                          <span style={{ color: "var(--color-text-muted)", fontSize: "var(--font-size-sm)" }}>Sin etiquetas</span>
                        )}
                        <div style={{ position: "relative" }}>
                          <button
                            onClick={(e) => { e.stopPropagation(); setShowLabelDropdown(v => !v); }}
                            className={theme === 'pixelart' ? 'rpg-btn-beige' : 'dm-btn'}
                            style={actionBtnStyle}
                          >
                            + Etiqueta
                          </button>
                          {showLabelDropdown && (
                            <div style={{ ...dropdownStyle, position: "absolute", top: "100%", left: 0, zIndex: 10, minWidth: 160 }}>
                              {COMMON_LABELS.map(lbl => (
                                <div
                                  key={lbl}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleLabel(issue.number, lbl, labelNames);
                                    setShowLabelDropdown(false);
                                  }}
                                  style={{
                                    ...dropdownItemStyle,
                                    color: labelNames.includes(lbl) ? "var(--color-success)" : "var(--color-text-primary)",
                                  }}
                                  onMouseEnter={e => (e.currentTarget.style.background = "rgba(255,255,255,0.1)")}
                                  onMouseLeave={e => (e.currentTarget.style.background = "transparent")}
                                >
                                  {labelNames.includes(lbl) ? "\u2713 " : ""}{lbl}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* ASIGNADOS */}
                    <div style={{ padding: "8px 10px", borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
                      <span style={sectionLabel}>ASIGNADOS</span>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
                        {assignees.length === 0 && (
                          <span style={{ color: "var(--color-text-muted)", fontSize: "var(--font-size-sm)" }}>Sin asignados</span>
                        )}
                        {assignees.map((a: any, ai: number) => (
                          <span key={ai} style={tagStyle}>
                            @{typeof a === "string" ? a : a.login}
                          </span>
                        ))}
                        {githubUser?.username && (
                          <button
                            onClick={(e) => { e.stopPropagation(); assignMe(issue.number); }}
                            disabled={actionLoading !== null}
                            className={theme === 'pixelart' ? 'rpg-btn-beige' : 'dm-btn'}
                            style={actionBtnStyle}
                          >
                            {actionLoading === `assign:${issue.number}` ? "..." : "Asignarme"}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* DESCRIPCION */}
                    {(detail?.body || issue.body) && (
                      <div style={{ padding: "8px 10px", borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
                        <span style={sectionLabel}>DESCRIPCION</span>
                        <div style={{ color: "var(--color-text-primary)", fontSize: "var(--font-size-sm)", lineHeight: 1.8, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                          {detail?.body || issue.body}
                        </div>
                      </div>
                    )}

                    {/* COMENTARIOS */}
                    <div style={{ padding: "8px 10px", borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
                      <span style={sectionLabel}>COMENTARIOS ({issueComments.length})</span>
                      {issueComments.length > 0 && (
                        <div style={{ marginBottom: 8 }}>
                          {issueComments.map((c: any, ci: number) => {
                            const authorLogin = typeof c.author === "string" ? c.author : (c.author?.login || c.user?.login || "?");
                            return (
                              <div key={ci} style={{ padding: "4px 0", borderTop: ci > 0 ? "1px solid rgba(255,255,255,0.04)" : "none" }}>
                                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                                  <span style={{ color: "var(--color-accent)", fontSize: "var(--font-size-sm)" }}>@{authorLogin}</span>
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setCommentText(`@${authorLogin} `);
                                    }}
                                    className={theme === 'pixelart' ? 'rpg-btn-beige' : 'dm-btn'}
                                    style={{ ...actionBtnStyle, fontSize: "var(--font-size-xs)", padding: "2px 6px" }}
                                  >
                                    Responder
                                  </button>
                                </div>
                                <div style={{ color: "var(--color-text-primary)", fontSize: "var(--font-size-sm)", lineHeight: 1.8, marginTop: 3, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                                  {c.body}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                      {/* Add comment input */}
                      <div style={{ display: "flex", gap: 6, alignItems: "flex-end" }}>
                        <textarea
                          value={commentText}
                          onChange={e => setCommentText(e.target.value)}
                          placeholder="Escribir comentario..."
                          onClick={e => e.stopPropagation()}
                          style={{ ...textareaStyle, flex: 1 }}
                          rows={2}
                        />
                        <button
                          onClick={(e) => { e.stopPropagation(); addComment(issue.number); }}
                          disabled={actionLoading !== null || !commentText.trim()}
                          className={theme === 'pixelart' ? 'rpg-btn-brown' : 'dm-btn-primary'}
                          style={{ ...actionBtnStyle, alignSelf: "flex-end" }}
                        >
                          {actionLoading === `comment:${issue.number}` ? "..." : "Comentar"}
                        </button>
                      </div>
                    </div>

                    {/* BOTTOM ACTIONS */}
                    <div style={{ padding: "8px 10px", display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
                      <button
                        onClick={(e) => { e.stopPropagation(); toggleIssueState(issue.number, issue.state); }}
                        disabled={actionLoading !== null}
                        className={theme === 'pixelart' ? 'rpg-btn-beige' : 'dm-btn'}
                        style={actionBtnStyle}
                      >
                        {actionLoading === `state:${issue.number}` ? "..." : (issue.state === "open" ? "Cerrar issue" : "Reabrir issue")}
                      </button>

                      {onAnalyze && (
                        <button
                          onClick={(e) => { e.stopPropagation(); onAnalyze(issue.number, issue.title); }}
                          style={{
                            background: "rgba(99, 102, 241, 0.2)",
                            border: "1px solid rgba(99, 102, 241, 0.4)",
                            borderRadius: 4,
                            cursor: "pointer",
                            fontSize: "var(--font-size-sm)",
                            color: "#818cf8",
                            padding: "6px 14px",
                            display: "flex",
                            alignItems: "center",
                            gap: 8,
                            transition: "all 0.15s",
                          }}
                          onMouseEnter={e => { e.currentTarget.style.background = "rgba(99, 102, 241, 0.3)"; }}
                          onMouseLeave={e => { e.currentTarget.style.background = "rgba(99, 102, 241, 0.2)"; }}
                        >
                          Analizar con IA
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}

          {/* Load more button */}
          {hasNext && (
            <div style={{ padding: "12px 10px", textAlign: "center" }}>
              <button
                onClick={loadMore}
                disabled={loading}
                className={theme === 'pixelart' ? 'rpg-btn-beige' : 'dm-btn'}
                style={{ ...btnStyle, width: "100%" }}
              >
                {loading ? "..." : "Cargar mas"}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Styles ───────────────────────────────────────────────

const containerStyle: React.CSSProperties = {
  padding: "12px 16px",
  
};

const headerStyle: React.CSSProperties = {
  color: "var(--color-text-primary)",
  fontSize: "var(--font-size-base)",
  letterSpacing: 2,
};

const listStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
};

const issueRowStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "flex-start",
  gap: 10,
  padding: "10px 10px",
  cursor: "pointer",
  background: "transparent",
  transition: "background 0.1s",
};

const btnStyle: React.CSSProperties = {
  fontSize: "var(--font-size-sm)",
  padding: "4px 12px",
  cursor: "pointer",
};

const actionBtnStyle: React.CSSProperties = {
  fontSize: "var(--font-size-xs)",
  padding: "4px 10px",
  cursor: "pointer",
  
};

const sectionLabel: React.CSSProperties = {
  color: "var(--color-text-secondary)",
  fontSize: "var(--font-size-sm)",
  letterSpacing: 1,
  display: "block",
  marginBottom: 6,
};

const textareaStyle: React.CSSProperties = {
  width: "100%",
  background: "rgba(0,0,0,0.3)",
  border: "1px solid rgba(255,255,255,0.1)",
  borderRadius: 4,
  color: "var(--color-text-primary)",
  fontSize: "var(--font-size-sm)",
  padding: "6px 8px",
  resize: "vertical",
  lineHeight: 1.8,
};

const tagStyle: React.CSSProperties = {
  fontSize: "var(--font-size-sm)",
  padding: "2px 8px",
  borderRadius: 3,
  background: "rgba(198,123,92,0.15)",
  color: "var(--color-text-primary)",
};

const labelStyle: React.CSSProperties = {
  background: "rgba(198,123,92,0.2)",
  border: "1px solid var(--color-accent)",
  borderRadius: 3,
  padding: "2px 6px",
  fontSize: "var(--font-size-xs)",
  color: "var(--color-text-primary)",
  
};

const dropdownStyle: React.CSSProperties = {
  marginTop: 6,
  background: "rgba(0,0,0,0.4)",
  border: "1px solid rgba(255,255,255,0.1)",
  borderRadius: 4,
  maxHeight: 150,
  overflowY: "auto",
  padding: 4,
};

const dropdownItemStyle: React.CSSProperties = {
  padding: "4px 8px",
  cursor: "pointer",
  color: "var(--color-text-primary)",
  fontSize: "var(--font-size-sm)",
  borderRadius: 3,
  transition: "background 0.1s",
};
