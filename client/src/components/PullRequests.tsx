import { useState, useEffect } from "react";

import { useOfficeStore } from "../store";
import { CreatePRForm } from "./CreatePRForm";
import "./rpg-chat.css";

type PRState = "open" | "closed" | "all";

interface GHAuthor {
  login: string;
  name?: string;
  id?: string;
  is_bot?: boolean;
}

interface PRReview {
  author: GHAuthor | string;
  state: string;
}

interface PRComment {
  author: GHAuthor | string;
  body: string;
}

interface DiffLine {
  type: "add" | "del" | "context";
  content: string;
}

interface DiffHunk {
  header: string;
  lines: DiffLine[];
}

interface PRFile {
  filename: string;
  status: string;
  additions: number;
  deletions: number;
  hunks?: DiffHunk[];
}

interface PullRequest {
  number: number;
  title: string;
  author: GHAuthor | string;
  state: string;
  isDraft: boolean;
  headRefName: string;
  baseRefName: string;
  additions: number;
  deletions: number;
  reviewDecision: string;
  statusCheckRollup: unknown;
  body: string;
  reviews: PRReview[];
  comments: PRComment[];
  assignees?: (GHAuthor | string)[];
  reviewers?: (GHAuthor | string)[];
}

function authorName(author: GHAuthor | string): string {
  if (typeof author === "string") return author;
  return author?.login || author?.name || "unknown";
}

const REVIEW_BADGE: Record<string, { label: string; color: string }> = {
  APPROVED: { label: "APPROVED", color: "var(--color-success)" },
  CHANGES_REQUESTED: { label: "CHANGES", color: "#f87171" },
  REVIEW_REQUIRED: { label: "PENDING", color: "#facc15" },
};

const CI_INDICATOR: Record<string, { icon: string; color: string }> = {
  SUCCESS: { icon: "\u2713", color: "var(--color-success)" },
  FAILURE: { icon: "\u2717", color: "#f87171" },
  PENDING: { icon: "\u25D1", color: "#facc15" },
};

const STATE_LABELS: Record<PRState, string> = {
  open: "Abiertas",
  closed: "Cerradas",
  all: "Todas",
};

interface PullRequestsProps {
  onAnalyze?: (prNumber: number, prTitle: string) => void;
}

export function PullRequests({ onAnalyze }: PullRequestsProps) {
  const [prs, setPrs] = useState<PullRequest[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [stateFilter, setStateFilter] = useState<PRState>("open");
  const [expandedPR, setExpandedPR] = useState<number | null>(null);
  const [prFiles, setPrFiles] = useState<Record<number, PRFile[]>>({});
  const [prDiffs, setPrDiffs] = useState<Record<string, DiffHunk[]>>({});
  const [expandedFile, setExpandedFile] = useState<string | null>(null);
  const [loadingFiles, setLoadingFiles] = useState<number | null>(null);
  const [loadingDiff, setLoadingDiff] = useState<string | null>(null);

  // Pagination
  const [hasNext, setHasNext] = useState(false);
  const [page, setPage] = useState(1);

  // Action states
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [showRequestChanges, setShowRequestChanges] = useState(false);
  const [requestChangesMsg, setRequestChangesMsg] = useState("");
  const [mergeMethod, setMergeMethod] = useState<"merge" | "squash" | "rebase">("squash");
  const [commentText, setCommentText] = useState("");
  const [showCreatePR, setShowCreatePR] = useState(false);

  // Assignee/reviewer management
  const [collaborators, setCollaborators] = useState<{ login: string }[]>([]);
  const [showAssignDropdown, setShowAssignDropdown] = useState(false);
  const [showReviewerDropdown, setShowReviewerDropdown] = useState(false);

  // Store
  const prRefreshTrigger = useOfficeStore(s => s.prRefreshTrigger);
  const setSelectedPR = useOfficeStore(s => s.setSelectedPR);
  const githubUser = useOfficeStore(s => s.githubUser);
  const theme = useOfficeStore(s => s.theme);

  const refresh = async (state: PRState = stateFilter, p: number = page) => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/github/prs?state=${state}&page=${p}&per_page=20`);
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `Error ${res.status}`);
      }
      const data = await res.json();
      // Normalize GitHub API fields
      const normalize = (items: any[]) => items.map(pr => ({
        ...pr,
        reviewers: pr.reviewers || pr.requested_reviewers || [],
      }));
      // Support both paginated and legacy response formats
      if (data.items) {
        if (p === 1) {
          setPrs(normalize(data.items));
        } else {
          setPrs(prev => [...prev, ...normalize(data.items)]);
        }
        setHasNext(data.pagination?.has_next ?? false);
      } else {
        setPrs(normalize(data.prs || []));
        setHasNext(false);
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Error cargando PRs";
      setError(msg);
    }
    setLoading(false);
  };

  useEffect(() => {
    setPage(1);
    refresh(stateFilter, 1);
  }, [prRefreshTrigger]);

  const changeFilter = (state: PRState) => {
    setStateFilter(state);
    setExpandedPR(null);
    setExpandedFile(null);
    setSelectedPR(null);
    setPage(1);
    refresh(state, 1);
  };

  const loadMore = () => {
    const nextPage = page + 1;
    setPage(nextPage);
    refresh(stateFilter, nextPage);
  };

  const togglePR = async (prNumber: number) => {
    if (expandedPR === prNumber) {
      setExpandedPR(null);
      setExpandedFile(null);
      setSelectedPR(null);
      setShowRequestChanges(false);
      setShowAssignDropdown(false);
      setShowReviewerDropdown(false);
      return;
    }
    setExpandedPR(prNumber);
    setSelectedPR(prNumber);
    setExpandedFile(null);
    setShowRequestChanges(false);
    setShowAssignDropdown(false);
    setShowReviewerDropdown(false);
    if (!prFiles[prNumber]) {
      setLoadingFiles(prNumber);
      try {
        const res = await fetch(`/api/github/prs/${prNumber}`);
        if (!res.ok) throw new Error("fetch failed");
        const data = await res.json();
        const pr = data.pr || data;
        const files = (pr.files || []).map((f: any) => ({
          filename: f.path || f.filename,
          status: f.status || "M",
          additions: f.additions || 0,
          deletions: f.deletions || 0,
        }));
        setPrFiles(prev => ({ ...prev, [prNumber]: files }));
        if (pr.body || pr.reviews || pr.comments) {
          setPrs(prev => prev.map(p => p.number === prNumber ? { ...p, ...pr } : p));
        }
      } catch {
        setPrFiles(prev => ({ ...prev, [prNumber]: [] }));
      }
      setLoadingFiles(null);
    }
  };

  const toggleFile = async (prNumber: number, filename: string) => {
    const fileKey = `${prNumber}::${filename}`;
    if (expandedFile === fileKey) {
      setExpandedFile(null);
      return;
    }
    setExpandedFile(fileKey);
    if (!prDiffs[fileKey]) {
      setLoadingDiff(fileKey);
      try {
        const res = await fetch(`/api/github/prs/${prNumber}/diff`);
        if (!res.ok) throw new Error("diff failed");
        const data = await res.json();
        const files: PRFile[] = data.files || [];
        for (const f of files) {
          const key = `${prNumber}::${f.filename}`;
          setPrDiffs(prev => ({ ...prev, [key]: f.hunks || [] }));
        }
        if (!files.find((f: PRFile) => `${prNumber}::${f.filename}` === fileKey)) {
          setPrDiffs(prev => ({ ...prev, [fileKey]: [] }));
        }
      } catch {
        setPrDiffs(prev => ({ ...prev, [fileKey]: [] }));
      }
      setLoadingDiff(null);
    }
  };

  // ─── PR Actions ─────────────────────────────────────────

  const approvePR = async (number: number) => {
    setActionLoading("approve");
    try {
      await fetch(`/api/github/prs/${number}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ event: "APPROVE" }),
      });
      refresh(stateFilter, 1);
    } catch { /* ignore */ }
    setActionLoading(null);
  };

  const requestChanges = async (number: number) => {
    if (!requestChangesMsg.trim()) return;
    setActionLoading("request_changes");
    try {
      await fetch(`/api/github/prs/${number}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ event: "REQUEST_CHANGES", body: requestChangesMsg }),
      });
      setShowRequestChanges(false);
      setRequestChangesMsg("");
      refresh(stateFilter, 1);
    } catch { /* ignore */ }
    setActionLoading(null);
  };

  const mergePR = async (number: number) => {
    if (!confirm(`Merge PR #${number} con ${mergeMethod}?`)) return;
    setActionLoading("merge");
    try {
      await fetch(`/api/github/prs/${number}/merge`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ method: mergeMethod }),
      });
      refresh(stateFilter, 1);
    } catch { /* ignore */ }
    setActionLoading(null);
  };

  const copilotReview = async (number: number) => {
    setActionLoading("copilot");
    try {
      await fetch(`/api/github/prs/${number}/copilot-review`, { method: "POST" });
    } catch { /* ignore */ }
    setActionLoading(null);
  };

  const updateBranch = async (number: number) => {
    setActionLoading("update_branch");
    try {
      await fetch(`/api/github/prs/${number}/update-branch`, { method: "POST" });
      refresh(stateFilter, 1);
    } catch { /* ignore */ }
    setActionLoading(null);
  };

  const togglePRState = async (number: number, currentState: string) => {
    const newState = currentState === "OPEN" || currentState === "open" ? "closed" : "open";
    if (!confirm(`${newState === "closed" ? "Cerrar" : "Reabrir"} PR #${number}?`)) return;
    setActionLoading("toggle_state");
    try {
      await fetch(`/api/github/prs/${number}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ state: newState }),
      });
      refresh(stateFilter, 1);
    } catch { /* ignore */ }
    setActionLoading(null);
  };

  const addComment = async (number: number, body: string) => {
    if (!body.trim()) return;
    setActionLoading("comment");
    try {
      await fetch(`/api/github/prs/${number}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body }),
      });
      setCommentText("");
      refresh(stateFilter, 1);
    } catch { /* ignore */ }
    setActionLoading(null);
  };

  // ─── Assignees & Reviewers ──────────────────────────────

  const fetchCollaborators = async () => {
    try {
      const res = await fetch(`/api/github/collaborators`);
      if (res.ok) {
        const data = await res.json();
        setCollaborators(data.collaborators || data || []);
      }
    } catch { /* ignore */ }
  };

  const assignSelf = async (number: number) => {
    if (!githubUser?.username) return;
    setActionLoading("assign_self");
    try {
      const pr = prs.find(p => p.number === number);
      const current = (pr?.assignees || []).map(a => authorName(a));
      if (!current.includes(githubUser.username)) {
        await fetch(`/api/github/prs/${number}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ assignees: [...current, githubUser.username] }),
        });
        refresh(stateFilter, 1);
      }
    } catch { /* ignore */ }
    setActionLoading(null);
  };

  const addAssignee = async (number: number, login: string) => {
    setActionLoading("add_assignee");
    try {
      const pr = prs.find(p => p.number === number);
      const current = (pr?.assignees || []).map(a => authorName(a));
      if (!current.includes(login)) {
        await fetch(`/api/github/prs/${number}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ assignees: [...current, login] }),
        });
        refresh(stateFilter, 1);
      }
    } catch { /* ignore */ }
    setShowAssignDropdown(false);
    setActionLoading(null);
  };

  const addReviewer = async (number: number, login: string) => {
    setActionLoading("add_reviewer");
    try {
      const pr = prs.find(p => p.number === number);
      const current = (pr?.reviewers || []).map(a => authorName(a));
      if (!current.includes(login)) {
        await fetch(`/api/github/prs/${number}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reviewers: [...current, login] }),
        });
        refresh(stateFilter, 1);
      }
    } catch { /* ignore */ }
    setShowReviewerDropdown(false);
    setActionLoading(null);
  };

  const removeAssignee = async (number: number, login: string) => {
    setActionLoading("remove_assignee");
    try {
      const pr = prs.find(p => p.number === number);
      const updated = (pr?.assignees || []).map(a => authorName(a)).filter(a => a !== login);
      await fetch(`/api/github/prs/${number}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ assignees: updated }),
      });
      refresh(stateFilter, 1);
    } catch { /* ignore */ }
    setActionLoading(null);
  };

  const removeReviewer = async (number: number, login: string) => {
    setActionLoading("remove_reviewer");
    try {
      await fetch(`/api/github/prs/${number}/reviewers`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reviewers: [login] }),
      });
      refresh(stateFilter, 1);
    } catch { /* ignore */ }
    setActionLoading(null);
  };

  // ─── Render helpers ─────────────────────────────────────

  const reviewBadge = (decision: string) => {
    const info = REVIEW_BADGE[decision];
    if (!info) return null;
    return (
      <span style={{
        fontSize: "var(--font-size-xs)",
        padding: "2px 6px",
        borderRadius: 3,
        background: `${info.color}22`,
        color: info.color,
        fontWeight: "bold",
        letterSpacing: 1,
      }}>
        {info.label}
      </span>
    );
  };

  const ciIndicator = (status: unknown) => {
    let resolved = "PENDING";
    if (typeof status === "string") {
      resolved = status;
    } else if (Array.isArray(status) && status.length > 0) {
      const allSuccess = status.every((c: any) => c.conclusion === "SUCCESS" || c.status === "COMPLETED");
      const anyFail = status.some((c: any) => c.conclusion === "FAILURE" || c.conclusion === "ERROR");
      resolved = anyFail ? "FAILURE" : allSuccess ? "SUCCESS" : "PENDING";
    }
    const info = CI_INDICATOR[resolved] || CI_INDICATOR["PENDING"];
    return (
      <span style={{ color: info.color, fontSize: "var(--font-size-base)", fontWeight: "bold" }}>
        {info.icon}
      </span>
    );
  };

  const actionBtn = (label: string, key: string, onClick: () => void, rpgClass = "rpg-btn-beige") => {
    const cls = theme === 'pixelart' ? rpgClass : (rpgClass === 'rpg-btn-brown' ? 'dm-btn-primary' : 'dm-btn');
    return (
      <button
        onClick={(e) => { e.stopPropagation(); onClick(); }}
        disabled={actionLoading !== null}
        className={cls}
        style={actionBtnStyle}
      >
        {actionLoading === key ? "..." : label}
      </button>
    );
  };

  const reviewStateIcon = (state: string) => {
    if (state === "APPROVED") return "\u2713";
    if (state === "CHANGES_REQUESTED") return "\u270B";
    return "?";
  };

  // ─── Render ─────────────────────────────────────────────

  if (showCreatePR) {
    return (
      <div style={containerStyle}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <span style={headerStyle}>CREAR PULL REQUEST</span>
          <button onClick={() => setShowCreatePR(false)} className={theme === 'pixelart' ? 'rpg-btn-beige' : 'dm-btn'} style={btnStyle}>
            Volver
          </button>
        </div>
        <CreatePRForm onCreated={() => { setShowCreatePR(false); setPage(1); refresh(stateFilter, 1); }} onCancel={() => setShowCreatePR(false)} />
      </div>
    );
  }

  return (
    <div style={containerStyle}>
      {/* Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
        <span style={headerStyle}>PULL REQUESTS ({prs.length})</span>
        <div style={{ display: "flex", gap: 6 }}>
          <button onClick={() => setShowCreatePR(true)} className={theme === 'pixelart' ? 'rpg-btn-brown' : 'dm-btn-primary'} style={btnStyle}>
            + Crear
          </button>
          <button onClick={() => { setPage(1); refresh(stateFilter, 1); }} disabled={loading} className={theme === 'pixelart' ? 'rpg-btn-beige' : 'dm-btn'} style={btnStyle}>
            {loading ? "..." : "\u21BB"}
          </button>
        </div>
      </div>

      {/* State filter buttons */}
      <div style={{ display: "flex", gap: 6, marginBottom: 14 }}>
        {(["open", "closed", "all"] as PRState[]).map(s => (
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
      {loading && prs.length === 0 ? (
        <span style={{ color: "var(--color-text-secondary)", fontSize: "var(--font-size-sm)" }}>Cargando...</span>
      ) : !loading && prs.length === 0 && !error ? (
        <span style={{ color: "var(--color-text-secondary)", fontSize: "var(--font-size-sm)" }}>Sin pull requests</span>
      ) : (
        <div style={listStyle}>
          {prs.map(pr => {
            const isExpanded = expandedPR === pr.number;
            const files = prFiles[pr.number];
            const isFilesLoading = loadingFiles === pr.number;

            return (
              <div key={pr.number} style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
                {/* PR row */}
                <div
                  onClick={() => togglePR(pr.number)}
                  style={prRowStyle}
                  onMouseEnter={e => (e.currentTarget.style.background = "rgba(255,255,255,0.06)")}
                  onMouseLeave={e => (e.currentTarget.style.background = "transparent")}
                >
                  {/* Toggle arrow */}
                  <span style={{ color: "var(--color-text-secondary)", fontSize: "var(--font-size-sm)", flexShrink: 0, width: 14 }}>
                    {isExpanded ? "\u25BC" : "\u25B6"}
                  </span>

                  {/* PR number */}
                  <span style={{ color: "var(--color-accent)", fontSize: "var(--font-size-base)", flexShrink: 0, fontWeight: "bold" }}>
                    #{pr.number}
                  </span>

                  {/* Main content */}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    {/* Title + badges */}
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <span style={{ color: "var(--color-text-primary)", fontSize: "var(--font-size-base)" }}>
                        {pr.title}
                      </span>
                      {pr.isDraft && (
                        <span style={{
                          fontSize: "var(--font-size-xs)",
                          padding: "2px 6px",
                          borderRadius: 3,
                          background: "rgba(250,204,21,0.2)",
                          color: "#facc15",
                          fontWeight: "bold",
                          letterSpacing: 1,
                        }}>
                          DRAFT
                        </span>
                      )}
                      {pr.reviewDecision && reviewBadge(pr.reviewDecision)}
                      {pr.statusCheckRollup != null && ciIndicator(pr.statusCheckRollup)}
                    </div>

                    {/* Branch info */}
                    <div style={{ fontSize: "var(--font-size-sm)", color: "var(--color-text-muted)", marginTop: 3 }}>
                      {pr.headRefName} {"\u2192"} {pr.baseRefName}
                    </div>
                  </div>

                  {/* Right side: author + stats */}
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", flexShrink: 0, gap: 4 }}>
                    <span style={{ color: "var(--color-text-muted)", fontSize: "var(--font-size-sm)", whiteSpace: "nowrap" }}>
                      {authorName(pr.author)}
                    </span>
                    <span style={{ fontSize: "var(--font-size-sm)", display: "flex", gap: 8 }}>
                      {pr.additions > 0 && <span style={{ color: "var(--color-success)" }}>+{pr.additions}</span>}
                      {pr.deletions > 0 && <span style={{ color: "#f87171" }}>-{pr.deletions}</span>}
                    </span>
                  </div>
                </div>

                {/* Expanded PR detail */}
                {isExpanded && (
                  <div style={{ background: "rgba(0,0,0,0.2)", paddingLeft: 14, paddingBottom: 10, borderLeft: "3px solid rgba(198,123,92,0.3)" }}>
                    {/* Analyze button */}
                    {onAnalyze && (
                      <div style={{ padding: "8px 10px" }}>
                        <button
                          onClick={(e) => { e.stopPropagation(); onAnalyze(pr.number, pr.title); }}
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
                      </div>
                    )}

                    {/* ACCIONES */}
                    <div style={{ padding: "8px 10px", borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
                      <span style={sectionLabel}>ACCIONES</span>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 6 }}>
                        {actionBtn("Aprobar", "approve", () => approvePR(pr.number))}
                        {actionBtn("Pedir cambios", "request_changes_show", () => setShowRequestChanges(!showRequestChanges))}
                        <div style={{ display: "flex", gap: 2, alignItems: "center" }}>
                          <select
                            value={mergeMethod}
                            onChange={e => setMergeMethod(e.target.value as "merge" | "squash" | "rebase")}
                            style={selectStyle}
                            onClick={e => e.stopPropagation()}
                          >
                            <option value="squash">Squash</option>
                            <option value="merge">Merge</option>
                            <option value="rebase">Rebase</option>
                          </select>
                          {actionBtn("Merge", "merge", () => mergePR(pr.number), "rpg-btn-brown")}
                        </div>
                      </div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                        {actionBtn("Copilot review", "copilot", () => copilotReview(pr.number))}
                        {actionBtn("Actualizar branch", "update_branch", () => updateBranch(pr.number))}
                        {actionBtn(
                          pr.state === "OPEN" || pr.state === "open" ? "Cerrar PR" : "Reabrir PR",
                          "toggle_state",
                          () => togglePRState(pr.number, pr.state),
                        )}
                      </div>

                      {/* Request changes input */}
                      {showRequestChanges && (
                        <div style={{ marginTop: 8 }}>
                          <textarea
                            value={requestChangesMsg}
                            onChange={e => setRequestChangesMsg(e.target.value)}
                            placeholder="Describe los cambios necesarios..."
                            onClick={e => e.stopPropagation()}
                            style={textareaStyle}
                            rows={3}
                          />
                          <div style={{ display: "flex", gap: 6, marginTop: 4 }}>
                            {actionBtn("Enviar", "request_changes", () => requestChanges(pr.number), "rpg-btn-brown")}
                            <button onClick={() => { setShowRequestChanges(false); setRequestChangesMsg(""); }} className={theme === 'pixelart' ? 'rpg-btn-beige' : 'dm-btn'} style={actionBtnStyle}>
                              Cancelar
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* ASIGNADOS */}
                    <div style={{ padding: "8px 10px", borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
                      <span style={sectionLabel}>ASIGNADOS</span>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
                        {(pr.assignees || []).map((a, i) => (
                          <span key={i} style={{ ...tagStyle, display: "inline-flex", alignItems: "center", gap: 3 }}>
                            @{authorName(a)}
                            <span
                              onClick={(e) => { e.stopPropagation(); removeAssignee(pr.number, authorName(a)); }}
                              style={{ cursor: "pointer", opacity: 0.6, fontSize: 10, lineHeight: 1 }}
                              title="Quitar"
                            >✕</span>
                          </span>
                        ))}
                        {(pr.assignees || []).length === 0 && (
                          <span style={{ color: "var(--color-text-muted)", fontSize: "var(--font-size-sm)" }}>Sin asignados</span>
                        )}
                        {githubUser?.username && (
                          <button
                            onClick={(e) => { e.stopPropagation(); assignSelf(pr.number); }}
                            disabled={actionLoading !== null}
                            className={theme === 'pixelart' ? 'rpg-btn-beige' : 'dm-btn'}
                            style={actionBtnStyle}
                          >
                            {actionLoading === "assign_self" ? "..." : "Asignarme"}
                          </button>
                        )}
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            if (!showAssignDropdown) fetchCollaborators();
                            setShowAssignDropdown(!showAssignDropdown);
                            setShowReviewerDropdown(false);
                          }}
                          className={theme === 'pixelart' ? 'rpg-btn-beige' : 'dm-btn'}
                          style={actionBtnStyle}
                        >
                          + Asignar
                        </button>
                      </div>
                      {showAssignDropdown && (
                        <div style={dropdownStyle}>
                          {collaborators.length === 0 ? (
                            <span style={{ color: "var(--color-text-muted)", fontSize: "var(--font-size-sm)" }}>Cargando...</span>
                          ) : (
                            collaborators.map(c => (
                              <div
                                key={c.login}
                                onClick={(e) => { e.stopPropagation(); addAssignee(pr.number, c.login); }}
                                style={dropdownItemStyle}
                                onMouseEnter={e => (e.currentTarget.style.background = "rgba(255,255,255,0.1)")}
                                onMouseLeave={e => (e.currentTarget.style.background = "transparent")}
                              >
                                @{c.login}
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </div>

                    {/* REVIEWERS */}
                    <div style={{ padding: "8px 10px", borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
                      <span style={sectionLabel}>REVIEWERS</span>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
                        {(pr.reviewers || []).length === 0 && pr.reviews && pr.reviews.length > 0 ? (
                          pr.reviews.map((r, i) => (
                            <span key={i} style={tagStyle}>
                              @{authorName(r.author)} {reviewStateIcon(r.state)}
                            </span>
                          ))
                        ) : (pr.reviewers || []).length > 0 ? (
                          (pr.reviewers || []).map((r, i) => {
                            const reviewState = pr.reviews?.find(rev => authorName(rev.author) === authorName(r));
                            return (
                              <span key={i} style={{ ...tagStyle, display: "inline-flex", alignItems: "center", gap: 3 }}>
                                @{authorName(r)} {reviewState ? reviewStateIcon(reviewState.state) : ""}
                                <span
                                  onClick={(e) => { e.stopPropagation(); removeReviewer(pr.number, authorName(r)); }}
                                  style={{ cursor: "pointer", opacity: 0.6, fontSize: 10, lineHeight: 1 }}
                                  title="Quitar reviewer"
                                >✕</span>
                              </span>
                            );
                          })
                        ) : (
                          <span style={{ color: "var(--color-text-muted)", fontSize: "var(--font-size-sm)" }}>Sin reviewers</span>
                        )}
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            if (!showReviewerDropdown) fetchCollaborators();
                            setShowReviewerDropdown(!showReviewerDropdown);
                            setShowAssignDropdown(false);
                          }}
                          className={theme === 'pixelart' ? 'rpg-btn-beige' : 'dm-btn'}
                          style={actionBtnStyle}
                        >
                          + Reviewer
                        </button>
                      </div>
                      {showReviewerDropdown && (
                        <div style={dropdownStyle}>
                          {collaborators.length === 0 ? (
                            <span style={{ color: "var(--color-text-muted)", fontSize: "var(--font-size-sm)" }}>Cargando...</span>
                          ) : (
                            collaborators.map(c => (
                              <div
                                key={c.login}
                                onClick={(e) => { e.stopPropagation(); addReviewer(pr.number, c.login); }}
                                style={dropdownItemStyle}
                                onMouseEnter={e => (e.currentTarget.style.background = "rgba(255,255,255,0.1)")}
                                onMouseLeave={e => (e.currentTarget.style.background = "transparent")}
                              >
                                @{c.login}
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </div>

                    {/* Body / Description */}
                    {pr.body && (
                      <div style={{ padding: "8px 10px", borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
                        <span style={sectionLabel}>DESCRIPCION</span>
                        <div style={{ color: "var(--color-text-primary)", fontSize: "var(--font-size-sm)", lineHeight: 1.8, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                          {pr.body}
                        </div>
                      </div>
                    )}

                    {/* Reviews */}
                    {pr.reviews && pr.reviews.length > 0 && (
                      <div style={{ padding: "8px 10px", borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
                        <span style={sectionLabel}>REVIEWS</span>
                        {pr.reviews.map((r, ri) => {
                          const reviewInfo = REVIEW_BADGE[r.state];
                          return (
                            <div key={ri} style={{ display: "flex", alignItems: "center", gap: 10, padding: "3px 0" }}>
                              <span style={{ color: "var(--color-text-primary)", fontSize: "var(--font-size-sm)" }}>{authorName(r.author)}</span>
                              <span style={{
                                fontSize: "var(--font-size-xs)",
                                padding: "2px 6px",
                                borderRadius: 3,
                                background: reviewInfo ? `${reviewInfo.color}22` : "rgba(255,255,255,0.05)",
                                color: reviewInfo ? reviewInfo.color : "var(--color-text-secondary)",
                                letterSpacing: 1,
                              }}>
                                {r.state}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Comments */}
                    <div style={{ padding: "8px 10px", borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
                      <span style={sectionLabel}>COMENTARIOS ({pr.comments?.length || 0})</span>
                      {pr.comments && pr.comments.length > 0 && (
                        <div style={{ marginBottom: 8 }}>
                          {pr.comments.map((c, ci) => (
                            <div key={ci} style={{ padding: "4px 0", borderTop: ci > 0 ? "1px solid rgba(255,255,255,0.04)" : "none" }}>
                              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                                <span style={{ color: "var(--color-accent)", fontSize: "var(--font-size-sm)" }}>{authorName(c.author)}</span>
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setCommentText(`@${authorName(c.author)} `);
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
                          ))}
                        </div>
                      )}
                      {/* Add comment input */}
                      <div style={{ display: "flex", gap: 6, alignItems: "flex-end" }}>
                        <textarea
                          value={commentText}
                          onChange={e => setCommentText(e.target.value)}
                          placeholder="Agregar comentario..."
                          onClick={e => e.stopPropagation()}
                          style={{ ...textareaStyle, flex: 1 }}
                          rows={2}
                        />
                        <button
                          onClick={(e) => { e.stopPropagation(); addComment(pr.number, commentText); }}
                          disabled={actionLoading !== null || !commentText.trim()}
                          className={theme === 'pixelart' ? 'rpg-btn-brown' : 'dm-btn-primary'}
                          style={{ ...actionBtnStyle, alignSelf: "flex-end" }}
                        >
                          {actionLoading === "comment" ? "..." : "Comentar"}
                        </button>
                      </div>
                    </div>

                    {/* Files changed */}
                    <div style={{ padding: "8px 10px" }}>
                      <span style={sectionLabel}>ARCHIVOS ({files?.length || 0})</span>
                      {isFilesLoading ? (
                        <span style={{ color: "var(--color-text-secondary)", fontSize: "var(--font-size-sm)" }}>Cargando archivos...</span>
                      ) : !files || files.length === 0 ? (
                        <span style={{ color: "var(--color-text-secondary)", fontSize: "var(--font-size-sm)" }}>Sin archivos</span>
                      ) : (
                        files.map((f, fi) => {
                          const fileKey = `${pr.number}::${f.filename}`;
                          const isFileExpanded = expandedFile === fileKey;
                          const hunks = prDiffs[fileKey];
                          const isDiffLoading = loadingDiff === fileKey;

                          return (
                            <div key={fi} style={{ borderTop: fi > 0 ? "1px solid rgba(255,255,255,0.05)" : "none" }}>
                              <div
                                onClick={() => toggleFile(pr.number, f.filename)}
                                style={fileRowStyle}
                                onMouseEnter={e => (e.currentTarget.style.background = "rgba(255,255,255,0.06)")}
                                onMouseLeave={e => (e.currentTarget.style.background = "transparent")}
                              >
                                <span style={{ color: isFileExpanded ? "var(--color-accent)" : "var(--color-text-primary)", fontSize: "var(--font-size-sm)", fontFamily: "var(--font-family)", flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                  {f.filename}
                                </span>
                                {(f.additions > 0 || f.deletions > 0) && (
                                  <span style={{ fontSize: "var(--font-size-sm)", flexShrink: 0, display: "flex", gap: 8 }}>
                                    {f.additions > 0 && <span style={{ color: "var(--color-success)" }}>+{f.additions}</span>}
                                    {f.deletions > 0 && <span style={{ color: "#f87171" }}>-{f.deletions}</span>}
                                  </span>
                                )}
                              </div>

                              {isFileExpanded && (
                                <div style={{ overflowX: "auto", background: "rgba(0,0,0,0.15)", borderRadius: 4, margin: "4px 8px 8px" }}>
                                  {isDiffLoading ? (
                                    <span style={{ color: "var(--color-text-secondary)", fontSize: "var(--font-size-sm)", padding: "8px 10px", display: "block" }}>
                                      Cargando diff...
                                    </span>
                                  ) : !hunks || hunks.length === 0 ? (
                                    <span style={{ color: "var(--color-text-secondary)", fontSize: "var(--font-size-sm)", padding: "8px 10px", display: "block" }}>
                                      Sin diff disponible
                                    </span>
                                  ) : (
                                    hunks.map((hunk, hi) => (
                                      <div key={hi} style={{ marginBottom: 4 }}>
                                        <div style={{
                                          color: "#22d3ee",
                                          fontSize: "var(--font-size-sm)",
                                          fontFamily: "var(--font-family)",
                                          padding: "4px 10px",
                                          background: "rgba(34,211,238,0.08)",
                                        }}>
                                          {hunk.header}
                                        </div>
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
                                    ))
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })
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

const prRowStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "flex-start",
  gap: 10,
  padding: "10px 10px",
  cursor: "pointer",
  background: "transparent",
  transition: "background 0.1s",
};

const fileRowStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 10,
  padding: "5px 10px",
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

const selectStyle: React.CSSProperties = {
  background: "rgba(0,0,0,0.3)",
  border: "1px solid rgba(255,255,255,0.1)",
  borderRadius: 3,
  color: "var(--color-text-primary)",
  fontSize: "var(--font-size-xs)",
  
  padding: "4px 6px",
  cursor: "pointer",
};

const tagStyle: React.CSSProperties = {
  fontSize: "var(--font-size-sm)",
  padding: "2px 8px",
  borderRadius: 3,
  background: "rgba(198,123,92,0.15)",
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
