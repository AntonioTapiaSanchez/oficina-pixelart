import { useEffect, useState } from "react";
import { useOfficeStore } from "../store";
import {
  ArrowLeft, FileText, CheckCircle, Circle, Loader, User, Calendar,
  Send, MessageSquare, Play, Check, X, Paperclip, Image as ImageIcon,
} from "lucide-react";
import type { AsanaTaskDetail as AsanaTaskDetailType } from "@oficina/shared";
import { SimpleMarkdown } from "./SimpleMarkdown";

const STALE_MS = 10 * 60 * 1000;

export function AsanaTaskDetail() {
  const selectedGid = useOfficeStore((s) => s.asanaSelectedTask);
  const asanaData = useOfficeStore((s) => s.asanaData);
  const taskDetailCache = useOfficeStore((s) => s.asanaTaskDetail);
  const setTaskDetail = useOfficeStore((s) => s.setAsanaTaskDetail);
  const setActiveView = useOfficeStore((s) => s.setAsanaActiveView);
  const setSelectedTask = useOfficeStore((s) => s.setAsanaSelectedTask);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [comment, setComment] = useState("");
  const [commenting, setCommenting] = useState(false);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [sections, setSections] = useState<Array<{ gid: string; name: string }>>([]);
  const [showSections, setShowSections] = useState(false);

  const task = (asanaData?.tasks || []).find((t) => t.gid === selectedGid) ?? null;
  const cached = selectedGid ? taskDetailCache[selectedGid] : undefined;
  const isFresh = cached && (Date.now() - cached.loadedAt) < STALE_MS;
  const isRealGid = selectedGid ? /^\d+$/.test(selectedGid) : false;

  // Fetch detail from Asana API
  useEffect(() => {
    if (!selectedGid || isFresh || !isRealGid) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetch(`/api/asana/task/${selectedGid}`)
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((data: AsanaTaskDetailType) => { if (!cancelled) setTaskDetail(selectedGid, data); })
      .catch((err) => { if (!cancelled) setError(err.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [selectedGid, isFresh, isRealGid, setTaskDetail]);

  const goBack = () => { setSelectedTask(null); setActiveView("dashboard"); };

  if (!selectedGid) {
    return (
      <div style={emptyStyle}>
        <FileText size={36} strokeWidth={1} style={{ color: "var(--color-text-muted)", marginBottom: 8 }} />
        <p style={{ color: "var(--color-text-secondary)", fontSize: "var(--font-size-sm)" }}>
          Selecciona una tarea del dashboard
        </p>
      </div>
    );
  }

  if (loading && !cached) {
    return (
      <div style={emptyStyle}>
        <Loader size={24} style={{ color: "var(--color-text-muted)", animation: "spin 1s linear infinite" }} />
        <p style={{ color: "var(--color-text-muted)", fontSize: "var(--font-size-sm)", margin: "8px 0 0" }}>Cargando...</p>
      </div>
    );
  }

  const detail = cached;
  const taskName = task?.name ?? detail?.notes?.slice(0, 50) ?? selectedGid;
  const projectName = task?.project ?? "";

  const urgencyColor: Record<string, string> = {
    overdue: "var(--color-danger)", this_week: "var(--color-warning)",
    on_time: "var(--color-success)", no_date: "var(--color-text-muted)",
  };

  // ─── Actions ───────────────────────────────

  const handleComplete = async () => {
    if (!isRealGid) return;
    setActionLoading("complete");
    try {
      const r = await fetch(`/api/asana/task/${selectedGid}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ completed: true }),
      });
      if (r.ok) {
        // Refresh dashboard
        await fetch("/api/asana/refresh", { method: "POST" });
        goBack();
      }
    } catch {} finally { setActionLoading(null); }
  };

  const handleComment = async () => {
    if (!isRealGid || !comment.trim()) return;
    setCommenting(true);
    try {
      const r = await fetch(`/api/asana/task/${selectedGid}/comment`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: comment }),
      });
      if (r.ok) {
        setComment("");
        // Refresh detail cache
        if (isRealGid) {
          const detailRes = await fetch(`/api/asana/task/${selectedGid}`);
          if (detailRes.ok) setTaskDetail(selectedGid, await detailRes.json());
        }
      }
    } catch {} finally { setCommenting(false); }
  };

  const handleMoveToSection = async (sectionGid: string) => {
    if (!isRealGid) return;
    setActionLoading("move");
    setShowSections(false);
    try {
      await fetch(`/api/asana/section/${sectionGid}/addTask`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ taskGid: selectedGid }),
      });
      await fetch("/api/asana/refresh", { method: "POST" });
    } catch {} finally { setActionLoading(null); }
  };

  const handleLoadSections = async () => {
    if (sections.length > 0) { setShowSections(!showSections); return; }
    try {
      // Get project GID via our server endpoint (not direct Asana call from browser)
      const pRes = await fetch("/api/asana/projects");
      const { projects } = await pRes.json();
      const proj = projects?.find((p: any) => p.name === projectName);
      if (proj) {
        const sRes = await fetch(`/api/asana/project/${proj.gid}/sections`);
        const { sections: s } = await sRes.json();
        setSections(s || []);
        setShowSections(true);
      }
    } catch {}
  };

  const handleAnalyze = async () => {
    const setSection = useOfficeStore.getState().setActiveSidebarSection;
    setSection(null); // Navigate to chat
    try {
      await fetch("/api/cli/send", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: `Quiero trabajar en la tarea "${taskName}" (Asana GID: ${selectedGid}) del proyecto ${projectName}. Analicemos como abordarla.` }),
      });
    } catch {}
  };

  // ─── Render ────────────────────────────────

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      {/* Breadcrumb */}
      <div style={breadcrumbStyle}>
        <button onClick={goBack} style={backBtnStyle}>
          <ArrowLeft size={14} /> Volver
        </button>
        <span style={{ color: "var(--color-text-muted)", fontSize: "var(--font-size-xs)" }}>
          <span onClick={goBack} style={{ cursor: "pointer", textDecoration: "underline" }}>Dashboard</span>
          {" > "}<span style={{ color: "var(--color-text-primary)" }}>{taskName}</span>
        </span>
      </div>

      {/* Scrollable content */}
      <div style={{ flex: 1, overflow: "auto", padding: "12px 16px" }}>
        {error && <div style={{ color: "var(--color-danger)", fontSize: "var(--font-size-xs)", marginBottom: 8 }}>Error: {error}</div>}

        {/* Task header */}
        <h3 style={titleStyle}>{taskName}</h3>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 12 }}>
          {projectName && <span style={badgeStyle}>{projectName}</span>}
          {task?.section && <span style={{ fontSize: "var(--font-size-xs)", color: "var(--color-text-muted)" }}>{task.section}</span>}
        </div>

        <div style={{ display: "flex", gap: 16, marginBottom: 16, fontSize: "var(--font-size-xs)", color: "var(--color-text-secondary)" }}>
          {task?.assignee && <span style={{ display: "flex", alignItems: "center", gap: 4 }}><User size={12} /> {task.assignee}</span>}
          {task?.dueOn && (
            <span style={{ display: "flex", alignItems: "center", gap: 4, color: urgencyColor[task.urgency] ?? "var(--color-text-muted)" }}>
              <Calendar size={12} /> {task.dueOn}
            </span>
          )}
        </div>

        {/* Quick Actions */}
        {isRealGid && (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 16 }}>
            <button onClick={handleComplete} disabled={actionLoading === "complete"} style={actionBtn("var(--color-success)")}>
              <Check size={12} /> {actionLoading === "complete" ? "..." : "Completar"}
            </button>
            <button onClick={handleLoadSections} disabled={actionLoading === "move"} style={actionBtn("var(--color-warning)")}>
              <Play size={12} /> {actionLoading === "move" ? "..." : "Mover sección"}
            </button>
            <button onClick={handleAnalyze} style={actionBtn("var(--color-accent)")}>
              <Send size={12} /> Analizar con equipo
            </button>
          </div>
        )}

        {/* Section picker */}
        {showSections && sections.length > 0 && (
          <div style={{ marginBottom: 16, padding: "8px 10px", background: "rgba(255,255,255,0.03)", border: "1px solid var(--color-border-subtle)", borderRadius: 4 }}>
            <div style={{ fontSize: "var(--font-size-xs)", fontWeight: 600, color: "var(--color-text-secondary)", marginBottom: 6 }}>Mover a:</div>
            {sections.map((s) => (
              <button key={s.gid} onClick={() => handleMoveToSection(s.gid)} style={sectionPickerBtn}>
                {s.name}
              </button>
            ))}
            <button onClick={() => setShowSections(false)} style={{ ...sectionPickerBtn, color: "var(--color-text-muted)" }}>
              <X size={12} /> Cancelar
            </button>
          </div>
        )}

        {/* Description */}
        {detail?.notes && (
          <div style={sectionStyle}>
            <div style={sectionTitleStyle}>Descripcion</div>
            <SimpleMarkdown text={detail.notes} style={notesStyle} />
          </div>
        )}

        {/* Attachments */}
        {detail?.attachments && detail.attachments.length > 0 && (
          <div style={sectionStyle}>
            <div style={sectionTitleStyle}>
              <Paperclip size={12} style={{ marginRight: 4, verticalAlign: "middle" }} />
              Adjuntos ({detail.attachments.length})
            </div>
            <div style={attachmentsGridStyle}>
              {detail.attachments.map((att) => (
                <a
                  key={att.gid}
                  href={att.viewUrl || att.downloadUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={attachmentCardStyle}
                  title={att.name}
                >
                  {att.isImage && att.downloadUrl ? (
                    <img
                      src={att.downloadUrl}
                      alt={att.name}
                      style={attachmentImgStyle}
                      onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }}
                    />
                  ) : (
                    <div style={attachmentPlaceholderStyle}>
                      <FileText size={24} style={{ color: "var(--color-text-muted)" }} />
                    </div>
                  )}
                  <div style={attachmentNameStyle}>{att.name}</div>
                </a>
              ))}
            </div>
          </div>
        )}

        {/* Subtasks */}
        {detail?.subtasks && detail.subtasks.length > 0 && (
          <div style={sectionStyle}>
            <div style={sectionTitleStyle}>Subtareas ({detail.subtasks.length})</div>
            {detail.subtasks.map((sub) => (
              <div key={sub.gid} style={subtaskRowStyle}>
                {sub.section === "done" ? (
                  <CheckCircle size={14} style={{ color: "var(--color-success)", flexShrink: 0 }} />
                ) : (
                  <Circle size={14} style={{ color: "var(--color-text-muted)", flexShrink: 0 }} />
                )}
                <span style={{ fontSize: "var(--font-size-sm)", color: "var(--color-text-primary)" }}>{sub.name}</span>
              </div>
            ))}
          </div>
        )}

        {/* Comments */}
        {detail?.comments && detail.comments.length > 0 && (
          <div style={sectionStyle}>
            <div style={sectionTitleStyle}>Comentarios ({detail.comments.length})</div>
            {detail.comments.slice(-5).map((c) => (
              <div key={c.gid} style={commentBoxStyle}>
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                  <span style={{ fontSize: "var(--font-size-xs)", fontWeight: 600, color: "var(--color-text-secondary)" }}>{c.createdBy}</span>
                  <span style={{ fontSize: "var(--font-size-xs)", color: "var(--color-text-muted)" }}>{formatTimeAgo(c.createdAt)}</span>
                </div>
                <SimpleMarkdown text={c.text} style={{ fontSize: "var(--font-size-sm)", color: "var(--color-text-primary)" }} />
              </div>
            ))}
          </div>
        )}

        {/* Add Comment */}
        {isRealGid && (
          <div style={sectionStyle}>
            <div style={sectionTitleStyle}>Agregar Comentario</div>
            <div style={{ display: "flex", gap: 6 }}>
              <input
                type="text" value={comment} onChange={(e) => setComment(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleComment()}
                placeholder="Escribe un comentario..."
                style={inputStyle}
              />
              <button onClick={handleComment} disabled={commenting || !comment.trim()} style={actionBtn("var(--color-accent)")}>
                <MessageSquare size={12} /> {commenting ? "..." : "Enviar"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function formatTimeAgo(isoDate: string): string {
  const diff = Date.now() - new Date(isoDate).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 60) return `hace ${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `hace ${hours}h`;
  return `hace ${Math.floor(hours / 24)}d`;
}

// ─── Styles ──────────────────────────────────

const emptyStyle: React.CSSProperties = { display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", height: "100%", padding: 24 };
const breadcrumbStyle: React.CSSProperties = { display: "flex", alignItems: "center", gap: 12, padding: "8px 12px", borderBottom: "1px solid var(--color-border-subtle)", flexShrink: 0 };
const backBtnStyle: React.CSSProperties = { display: "flex", alignItems: "center", gap: 4, background: "none", border: "none", color: "var(--color-text-secondary)", cursor: "pointer", padding: "4px 8px", borderRadius: 4, fontSize: "var(--font-size-xs)", fontFamily: "var(--font-family)" };
const titleStyle: React.CSSProperties = { fontSize: "var(--font-size-base)", fontWeight: 600, color: "var(--color-text-primary)", margin: "0 0 8px", fontFamily: "var(--font-family)" };
const badgeStyle: React.CSSProperties = { fontSize: "var(--font-size-xs)", background: "rgba(139,69,19,0.25)", color: "var(--color-accent)", padding: "1px 6px", borderRadius: 3 };
const sectionStyle: React.CSSProperties = { marginBottom: 16 };
const sectionTitleStyle: React.CSSProperties = { fontSize: "var(--font-size-xs)", fontWeight: 600, color: "var(--color-text-secondary)", textTransform: "uppercase", letterSpacing: "0.5px", marginBottom: 6 };
const notesStyle: React.CSSProperties = { fontSize: "var(--font-size-sm)", color: "var(--color-text-primary)", lineHeight: 1.5, background: "rgba(255,255,255,0.02)", padding: "8px 10px", borderRadius: 4, border: "1px solid var(--color-border-subtle)" };
const subtaskRowStyle: React.CSSProperties = { display: "flex", alignItems: "center", gap: 8, padding: "4px 0" };
const commentBoxStyle: React.CSSProperties = { padding: "8px 10px", marginBottom: 4, borderRadius: 4, background: "rgba(255,255,255,0.03)", border: "1px solid var(--color-border-subtle)" };

const inputStyle: React.CSSProperties = {
  flex: 1, padding: "6px 10px", borderRadius: 4,
  border: "1px solid var(--color-border-subtle)", background: "rgba(255,255,255,0.05)",
  color: "var(--color-text-primary)", fontSize: "var(--font-size-xs)", fontFamily: "var(--font-family)",
  outline: "none",
};

function actionBtn(color: string): React.CSSProperties {
  return {
    display: "flex", alignItems: "center", gap: 4,
    background: `color-mix(in srgb, ${color} 15%, transparent)`,
    border: `1px solid color-mix(in srgb, ${color} 40%, transparent)`,
    color, cursor: "pointer", padding: "4px 10px", borderRadius: 4,
    fontSize: "var(--font-size-xs)", fontFamily: "var(--font-family)", fontWeight: 600,
  };
}

const sectionPickerBtn: React.CSSProperties = {
  display: "block", width: "100%", textAlign: "left", padding: "6px 10px", marginBottom: 2,
  background: "none", border: "none", color: "var(--color-text-primary)", cursor: "pointer",
  fontSize: "var(--font-size-xs)", fontFamily: "var(--font-family)", borderRadius: 3,
};

const attachmentsGridStyle: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))",
  gap: 8,
};

const attachmentCardStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  background: "rgba(255,255,255,0.03)",
  border: "1px solid var(--color-border-subtle)",
  borderRadius: 6,
  overflow: "hidden",
  textDecoration: "none",
  cursor: "pointer",
  transition: "border-color 0.15s",
};

const attachmentImgStyle: React.CSSProperties = {
  width: "100%",
  height: 90,
  objectFit: "cover",
  display: "block",
};

const attachmentPlaceholderStyle: React.CSSProperties = {
  width: "100%",
  height: 90,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  background: "rgba(255,255,255,0.02)",
};

const attachmentNameStyle: React.CSSProperties = {
  padding: "6px 8px",
  fontSize: 10,
  color: "var(--color-text-secondary)",
  fontFamily: "var(--font-family)",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};
