import { useState, useEffect } from "react";
import { useOfficeStore } from "../store";
import { RefreshCw, GripVertical, ChevronDown, ChevronUp, ChevronLeft, ChevronRight, Calendar, User, MessageSquare, Check, Send } from "lucide-react";
import type { AsanaTask, AsanaTaskDetail as AsanaTaskDetailType } from "@oficina/shared";
import { panelBeigeStyle, buttonBrownStyle } from "../styles/themeStyles";
import type { ThemeId } from "../styles/themeStyles";

// Section display order and colors (using CSS variables only)
const SECTION_CONFIG: Record<string, { color: string; order: number }> = {
  "backlog":                              { color: "var(--color-text-muted)", order: 0 },
  "tareas (autorizadas)":                 { color: "var(--color-warning)", order: 1 },
  "desarrollo en progreso":               { color: "var(--color-info)", order: 2 },
  "desarrollo completado":                { color: "var(--color-accent)", order: 3 },
  "revisión requerida":                   { color: "var(--color-warning)", order: 4 },
  "pruebas en progreso":                  { color: "var(--color-info)", order: 5 },
  "tareas (completadas y certificadas)":  { color: "var(--color-success)", order: 6 },
  "in progress":                          { color: "var(--color-info)", order: 2 },
  "in-review":                            { color: "var(--color-warning)", order: 4 },
  "done":                                 { color: "var(--color-success)", order: 6 },
};

function getSectionConfig(name: string) {
  const lower = name.toLowerCase();
  for (const [key, config] of Object.entries(SECTION_CONFIG)) {
    if (lower.includes(key) || key.includes(lower)) return config;
  }
  return { color: "var(--color-text-secondary)", order: 99 };
}

function normalizeTasks(raw: any): AsanaTask[] {
  if (!raw || typeof raw !== "object") return [];
  if (Array.isArray(raw.tasks) && raw.tasks.length > 0) return raw.tasks;
  const tasks: AsanaTask[] = [];
  const seen = new Set<string>();
  const today = new Date().toISOString().slice(0, 10);
  function extract(arr: any[], sourceKey: string) {
    for (const t of arr) {
      if (!t?.name) continue;
      const key = t.name + (t.dueOn || t.due || "");
      if (seen.has(key)) continue;
      seen.add(key);
      const dueOn = t.dueOn || t.due || t.due_on || null;
      let urgency: AsanaTask["urgency"] = "no_date";
      if (dueOn) {
        if (dueOn < today) urgency = "overdue";
        else urgency = (new Date(dueOn).getTime() - Date.now()) / 86400000 <= 7 ? "this_week" : "on_time";
      }
      tasks.push({ gid: t.gid || `gen-${seen.size}`, name: t.name, project: t.project || "", section: t.section || sourceKey, assignee: t.assignee || "", assigneeGid: t.assigneeGid || "", dueOn, urgency: t.urgency || urgency });
    }
  }
  for (const [key, value] of Object.entries(raw)) {
    if (Array.isArray(value)) extract(value, key);
    else if (value && typeof value === "object") {
      for (const [subKey, subVal] of Object.entries(value as Record<string, unknown>)) {
        if (Array.isArray(subVal)) extract(subVal, subKey);
      }
    }
  }
  return tasks;
}

export function AsanaDashboard() {
  const asanaData = useOfficeStore((s) => s.asanaData);
  const setSelectedTask = useOfficeStore((s) => s.setAsanaSelectedTask);
  const setActiveView = useOfficeStore((s) => s.setAsanaActiveView);
  const theme = useOfficeStore((s) => s.theme) as ThemeId;
  const [refreshing, setRefreshing] = useState(false);
  const [dragTask, setDragTask] = useState<string | null>(null);
  const [dragOverSection, setDragOverSection] = useState<string | null>(null);
  const [dragColumn, setDragColumn] = useState<string | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<string | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  const [expandedTask, setExpandedTask] = useState<string | null>(null);
  const [taskDetails, setTaskDetails] = useState<Record<string, AsanaTaskDetailType>>({});
  const [comment, setComment] = useState("");
  const [commenting, setCommenting] = useState(false);
  const [collapsedSections, setCollapsedSections] = useState<Set<string>>(() => {
    try { const saved = localStorage.getItem("asana-collapsed"); return saved ? new Set(JSON.parse(saved)) : new Set(); } catch { return new Set(); }
  });
  const [allSections, setAllSections] = useState<Array<{ gid: string; name: string }>>([]);
  const [columnOrder, setColumnOrder] = useState<string[]>(() => {
    try { const saved = localStorage.getItem("asana-column-order"); return saved ? JSON.parse(saved) : []; } catch { return []; }
  });

  // Auto-load sections and tasks on mount
  useEffect(() => {
    (async () => {
      try {
        const pRes = await fetch("/api/asana/projects");
        const { projects } = await pRes.json();
        const mainProj = projects?.find((p: any) => p.name?.includes("Fixes")) || projects?.[0];
        if (!mainProj) return;
        const sRes = await fetch(`/api/asana/project/${mainProj.gid}/sections`);
        const { sections } = await sRes.json();
        if (sections?.length) {
          setAllSections(sections);
          setColumnOrder(prev => prev.length > 0 ? prev : sections.map((s: any) => s.name));
        }
        // Auto-refresh tasks if no data loaded yet
        if (!asanaData) {
          setRefreshing(true);
          await fetch("/api/asana/refresh", { method: "POST" });
          // Refresh broadcasts via WS, but also fetch directly in case WS hasn't connected yet
          const dRes = await fetch("/api/asana/data");
          const { data } = await dRes.json();
          if (data) useOfficeStore.getState().setAsanaData(data);
          setRefreshing(false);
        }
      } catch {}
    })();
  }, []);

  const openTaskDetail = (gid: string) => {
    setSelectedTask(gid);
    setActiveView("detail");
  };

  // Move column left/right by button (reliable in all webviews)
  const moveColumn = (section: string, direction: -1 | 1) => {
    setColumnOrder(prev => {
      // Build full order from current sorted sections if needed
      let order = prev.length > 0 ? [...prev] : allSections.map(s => s.name);
      if (!order.includes(section)) order.push(section);
      const idx = order.indexOf(section);
      const targetIdx = idx + direction;
      if (targetIdx < 0 || targetIdx >= order.length) return prev;
      [order[idx], order[targetIdx]] = [order[targetIdx], order[idx]];
      try { localStorage.setItem("asana-column-order", JSON.stringify(order)); } catch {}
      return order;
    });
  };

  // Column drag reordering
  const handleColumnDragStart = (section: string) => { setDragColumn(section); setDragTask(null); };
  const handleColumnDragEnd = () => { setDragColumn(null); setDragOverColumn(null); setDragOverSection(null); };
  const handleColumnDrop = (targetSection: string) => {
    if (!dragColumn || dragColumn === targetSection) { setDragColumn(null); return; }
    setColumnOrder(prev => {
      // Ensure both sections are in the order array
      let next = [...prev];
      if (!next.includes(dragColumn)) next.push(dragColumn);
      if (!next.includes(targetSection)) next.push(targetSection);
      const fromIdx = next.indexOf(dragColumn);
      const toIdx = next.indexOf(targetSection);
      next.splice(fromIdx, 1);
      next.splice(toIdx, 0, dragColumn);
      try { localStorage.setItem("asana-column-order", JSON.stringify(next)); } catch {}
      return next;
    });
    setDragColumn(null);
    setDragOverColumn(null);
  };

  const toggleSection = (section: string) => {
    setCollapsedSections(prev => {
      const next = new Set(prev);
      if (next.has(section)) next.delete(section); else next.add(section);
      try { localStorage.setItem("asana-collapsed", JSON.stringify([...next])); } catch {}
      return next;
    });
  };

  const [lastUpdated, setLastUpdated] = useState<string | null>(null);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await fetch("/api/asana/refresh", { method: "POST" });
      const dRes = await fetch("/api/asana/data");
      const { data } = await dRes.json();
      if (data) {
        useOfficeStore.getState().setAsanaData(data);
        setLastUpdated(new Date().toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit" }));
      }
    } catch {} finally { setRefreshing(false); }
  };

  if (!asanaData && allSections.length === 0) {
    return (
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", height: "100%", padding: 24 }}>
        <p style={{ color: "var(--color-text-secondary)", fontSize: "var(--font-size-sm)", margin: "0 0 12px" }}>Sin datos de Asana</p>
        <button onClick={handleRefresh} disabled={refreshing} style={buttonBrownStyle(theme)}>
          <RefreshCw size={12} style={{ animation: refreshing ? "spin 1s linear infinite" : "none" }} />
          {refreshing ? "Cargando..." : "Cargar datos"}
        </button>
      </div>
    );
  }

  const tasks = normalizeTasks(asanaData);

  // Start with all known sections from the project (empty columns too)
  const grouped = new Map<string, AsanaTask[]>();
  for (const s of allSections) grouped.set(s.name, []);

  // Assign tasks to their sections
  for (const t of tasks) {
    const section = t.section || "(sin sección)";
    if (!grouped.has(section)) grouped.set(section, []);
    grouped.get(section)!.push(t);
  }

  // Sort by user's column order, then by config order for any extras
  const sortedSections = Array.from(grouped.entries()).sort(([a], [b]) => {
    const aIdx = columnOrder.indexOf(a);
    const bIdx = columnOrder.indexOf(b);
    if (aIdx !== -1 && bIdx !== -1) return aIdx - bIdx;
    if (aIdx !== -1) return -1;
    if (bIdx !== -1) return 1;
    return getSectionConfig(a).order - getSectionConfig(b).order;
  });

  const handleDragStart = (gid: string) => setDragTask(gid);
  const handleDragEnd = () => { setDragTask(null); setDragOverSection(null); };

  const handleDrop = async (targetSection: string, taskGid?: string) => {
    const gid = taskGid || dragTask;
    if (!gid) return;
    setDragOverSection(null);
    const task = tasks.find(t => t.gid === gid);
    if (!task || task.section === targetSection || !/^\d+$/.test(gid)) { setDragTask(null); return; }
    setMoving(gid);
    setDragTask(null);
    try {
      const pRes = await fetch("/api/asana/projects");
      const { projects } = await pRes.json();
      const proj = projects?.find((p: any) => p.name === task.project);
      if (!proj) return;
      const sRes = await fetch(`/api/asana/project/${proj.gid}/sections`);
      const { sections } = await sRes.json();
      const targetSec = sections?.find((s: any) => s.name === targetSection);
      if (!targetSec) return;
      await fetch(`/api/asana/section/${targetSec.gid}/addTask`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ taskGid: gid }) });
      await fetch("/api/asana/refresh", { method: "POST" });
    } catch {} finally { setMoving(null); }
  };

  const handleExpand = async (gid: string) => {
    if (expandedTask === gid) { setExpandedTask(null); return; }
    setExpandedTask(gid);
    if (/^\d+$/.test(gid) && !taskDetails[gid]) {
      try {
        const r = await fetch(`/api/asana/task/${gid}`);
        if (r.ok) { const data = await r.json(); setTaskDetails(prev => ({ ...prev, [gid]: data })); }
      } catch {}
    }
  };

  const handleComplete = async (gid: string) => {
    if (!/^\d+$/.test(gid)) return;
    setMoving(gid);
    try {
      await fetch(`/api/asana/task/${gid}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ completed: true }) });
      await fetch("/api/asana/refresh", { method: "POST" });
      setExpandedTask(null);
    } catch {} finally { setMoving(null); }
  };

  const handleComment = async (gid: string) => {
    if (!/^\d+$/.test(gid) || !comment.trim()) return;
    setCommenting(true);
    try {
      await fetch(`/api/asana/task/${gid}/comment`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: comment }) });
      setComment("");
      const r = await fetch(`/api/asana/task/${gid}`);
      if (r.ok) { const d = await r.json(); setTaskDetails(prev => ({ ...prev, [gid]: d })); }
    } catch {} finally { setCommenting(false); }
  };

  const handleAnalyze = (task: AsanaTask) => {
    const setSection = useOfficeStore.getState().setActiveSidebarSection;
    setSection(null);
    fetch("/api/cli/send", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: `Quiero trabajar en la tarea "${task.name}" (Asana GID: ${task.gid}) del proyecto ${task.project}. Analicemos como abordarla.` }),
    }).catch(() => {});
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      {/* Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 12px", borderBottom: "1px solid var(--color-border-subtle)", flexShrink: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ fontSize: "var(--font-size-xs)", color: "var(--color-text-secondary)", fontWeight: 600, fontFamily: "var(--font-family)" }}>{tasks.length} tareas</span>
          {lastUpdated && <span style={{ fontSize: 10, color: "var(--color-text-muted)", fontFamily: "var(--font-family)" }}>· {lastUpdated}</span>}
        </div>
        <button onClick={handleRefresh} disabled={refreshing} style={{ ...buttonBrownStyle(theme), padding: "4px 10px", fontSize: "var(--font-size-xs)", display: "flex", alignItems: "center", gap: 4 }}>
          <RefreshCw size={12} style={{ animation: refreshing ? "spin 1s linear infinite" : "none" }} /> {refreshing ? "Actualizando..." : "Actualizar"}
        </button>
      </div>

      {/* Kanban board */}
      <div style={{ display: "flex", flex: 1, overflow: "auto", gap: 8, padding: 8 }}>
        {sortedSections.map(([section, sectionTasks]) => {
          const config = getSectionConfig(section);
          const isDropTarget = dragOverSection === section;
          const isCollapsed = collapsedSections.has(section);

          // Collapsed column — narrow vertical strip
          if (isCollapsed) {
            return (
              <div
                key={section}
                onClick={() => toggleSection(section)}
                onDragOver={(e) => { e.preventDefault(); setDragOverSection(section); }}
                onDragLeave={() => setDragOverSection(null)}
                onDrop={(e) => { e.preventDefault(); toggleSection(section); handleDrop(section); }}
                style={{ background: "var(--color-bg-base)", borderTop: "1px solid var(--color-border-subtle)", borderBottom: "1px solid var(--color-border-subtle)", borderLeft: "1px solid var(--color-border-subtle)", borderRight: "1px solid var(--color-border-subtle)", borderRadius: "var(--radius-sm)", display: "flex", flexDirection: "column", alignItems: "center", width: 36, flex: "0 0 auto", padding: "8px 4px", cursor: "pointer", transition: "background 0.15s", ...(isDropTarget ? { background: "var(--color-bg-element-hover)" } : {}) }}
                title={`${section} (${sectionTasks.length}) — clic para expandir`}
              >
                <div style={{ width: 8, height: 8, borderRadius: "var(--radius-sm)", background: config.color, flexShrink: 0, marginBottom: 6 }} />
                <span style={{ fontSize: 10, fontWeight: 600, color: "var(--color-text-muted)", fontFamily: "var(--font-family)", writingMode: "vertical-rl", textOrientation: "mixed", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxHeight: 120 }}>
                  {section}
                </span>
                <span style={{ fontSize: 10, color: "var(--color-text-muted)", fontFamily: "var(--font-family)", marginTop: 6 }}>{sectionTasks.length}</span>
              </div>
            );
          }

          const isColumnDragOver = dragOverColumn === section;
          return (
            <div
              key={section}
              style={{
                background: "var(--color-bg-base)", borderRadius: "var(--radius-sm)",
                borderTop: isColumnDragOver && dragColumn ? "1px solid var(--color-accent)" : "1px solid var(--color-border-subtle)",
                borderBottom: isColumnDragOver && dragColumn ? "1px solid var(--color-accent)" : "1px solid var(--color-border-subtle)",
                borderLeft: isColumnDragOver && dragColumn ? "1px solid var(--color-accent)" : "1px solid var(--color-border-subtle)",
                borderRight: isColumnDragOver && dragColumn ? "1px solid var(--color-accent)" : "1px solid var(--color-border-subtle)",
                display: "flex", flexDirection: "column", minWidth: 220, maxWidth: 300, flex: "0 0 auto", padding: 8, transition: "background 0.15s, opacity 0.15s",
                ...(isDropTarget ? { background: "var(--color-bg-element-hover)" } : {}),
                ...(dragColumn === section ? { opacity: 0.5 } : {}),
              }}
              onDragOver={(e) => {
                e.preventDefault();
                // If dragging a task, highlight as drop target for task
                if (dragTask) setDragOverSection(section);
                // If dragging a column, highlight as drop target for column
                if (dragColumn) setDragOverColumn(section);
              }}
              onDragLeave={() => { setDragOverSection(null); setDragOverColumn(null); }}
              onDrop={(e) => {
                e.preventDefault();
                if (dragTask) handleDrop(section);
                if (dragColumn) handleColumnDrop(section);
              }}
            >
              {/* Column header — arrows to reorder, dbl-click to collapse */}
              <div
                onDoubleClick={() => toggleSection(section)}
                style={{ display: "flex", alignItems: "center", gap: 4, marginBottom: 8, flexShrink: 0 }}
                title="Doble clic para colapsar"
              >
                <button onClick={(e) => { e.stopPropagation(); moveColumn(section, -1); }}
                  style={{ background: "none", border: "none", padding: 0, cursor: "pointer", color: "var(--color-text-muted)", lineHeight: 1, flexShrink: 0 }}
                  title="Mover izquierda">
                  <ChevronLeft size={12} />
                </button>
                <div style={{ width: 8, height: 8, borderRadius: "var(--radius-sm)", background: config.color, flexShrink: 0 }} />
                <span style={{ fontSize: "var(--font-size-xs)", fontWeight: 600, color: "var(--color-text-secondary)", fontFamily: "var(--font-family)", textTransform: "uppercase", letterSpacing: "0.3px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1 }}>
                  {section}
                </span>
                <span style={{ fontSize: "var(--font-size-xs)", color: "var(--color-text-muted)", fontFamily: "var(--font-family)" }}>{sectionTasks.length}</span>
                <button onClick={(e) => { e.stopPropagation(); moveColumn(section, 1); }}
                  style={{ background: "none", border: "none", padding: 0, cursor: "pointer", color: "var(--color-text-muted)", lineHeight: 1, flexShrink: 0 }}
                  title="Mover derecha">
                  <ChevronRight size={12} />
                </button>
              </div>

              {/* Cards */}
              <div style={{ flex: 1, overflow: "auto", display: "flex", flexDirection: "column", gap: 4 }}>
                {sectionTasks.map((task) => {
                  const isReal = /^\d+$/.test(task.gid);
                  const isExpanded = expandedTask === task.gid;
                  const detail = taskDetails[task.gid];
                  return (
                    <div
                      key={task.gid}
                      draggable={isReal}
                      onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", task.gid); handleDragStart(task.gid); }}
                      onDragEnd={handleDragEnd}
                      style={{ ...panelBeigeStyle(theme), padding: "8px 10px", opacity: moving === task.gid ? 0.4 : dragTask === task.gid ? 0.6 : 1, cursor: isReal ? "grab" : "default", transition: "opacity 0.15s" }}
                    >
                      {/* Card header */}
                      <div style={{ display: "flex", alignItems: "flex-start", gap: 6 }} onClick={() => handleExpand(task.gid)}>
                        {isReal && <GripVertical size={10} style={{ color: "var(--color-text-muted)", flexShrink: 0, marginTop: 3 }} />}
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div
                            onClick={(e) => { e.stopPropagation(); if (isReal) openTaskDetail(task.gid); }}
                            style={{ fontSize: "var(--font-size-sm)", color: "var(--color-text-primary)", fontFamily: "var(--font-family)", marginBottom: 4, wordBreak: "break-word", cursor: isReal ? "pointer" : "default", ...(isReal ? { textDecoration: "underline", textDecorationColor: "var(--color-border-subtle)", textUnderlineOffset: 2 } : {}) }}
                            title={isReal ? "Clic para ver detalle completo" : ""}
                          >
                            {task.name}
                          </div>
                          <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                            {task.project && <span style={{ fontSize: 10, background: "var(--color-bg-element)", color: "var(--color-accent)", padding: "1px 6px", borderRadius: "var(--radius-sm)", fontFamily: "var(--font-family)" }}>{task.project}</span>}
                            {task.dueOn && (
                              <span style={{ fontSize: 10, color: task.urgency === "overdue" ? "var(--color-error)" : "var(--color-text-muted)", fontFamily: "var(--font-family)", display: "flex", alignItems: "center", gap: 2 }}>
                                <Calendar size={10} /> {task.dueOn}
                              </span>
                            )}
                            {task.assignee && (
                              <span style={{ fontSize: 10, color: "var(--color-text-muted)", fontFamily: "var(--font-family)", display: "flex", alignItems: "center", gap: 2 }}>
                                <User size={10} /> {task.assignee.split(" ")[0]}
                              </span>
                            )}
                          </div>
                        </div>
                        <button onClick={(e) => { e.stopPropagation(); handleExpand(task.gid); }} style={{ background: "none", border: "none", color: "var(--color-text-muted)", cursor: "pointer", padding: 0 }}>
                          {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                        </button>
                      </div>

                      {/* Expanded detail */}
                      {isExpanded && (
                        <div style={{ marginTop: 8, paddingTop: 8, borderTop: "1px solid var(--color-border-subtle)" }}>
                          {/* Description */}
                          {detail?.notes && (
                            <div style={{ fontSize: "var(--font-size-xs)", color: "var(--color-text-primary)", fontFamily: "var(--font-family)", lineHeight: 1.5, marginBottom: 8, padding: "6px 8px", background: "var(--color-bg-base)", borderRadius: "var(--radius-sm)", maxHeight: 120, overflow: "auto", wordBreak: "break-word" }}>
                              {detail.notes}
                            </div>
                          )}

                          {/* Subtasks */}
                          {detail?.subtasks && detail.subtasks.length > 0 && (
                            <div style={{ marginBottom: 8 }}>
                              <div style={{ fontSize: 10, fontWeight: 600, color: "var(--color-text-muted)", fontFamily: "var(--font-family)", marginBottom: 4, textTransform: "uppercase" }}>Subtareas</div>
                              {detail.subtasks.map(sub => (
                                <div key={sub.gid} style={{ display: "flex", alignItems: "center", gap: 4, fontSize: "var(--font-size-xs)", color: "var(--color-text-primary)", fontFamily: "var(--font-family)", padding: "2px 0" }}>
                                  <Check size={10} style={{ color: "var(--color-text-muted)" }} /> {sub.name}
                                </div>
                              ))}
                            </div>
                          )}

                          {/* Comments */}
                          {detail?.comments && detail.comments.length > 0 && (
                            <div style={{ marginBottom: 8 }}>
                              <div style={{ fontSize: 10, fontWeight: 600, color: "var(--color-text-muted)", fontFamily: "var(--font-family)", marginBottom: 4, textTransform: "uppercase" }}>Comentarios</div>
                              {detail.comments.slice(-3).map(c => (
                                <div key={c.gid} style={{ fontSize: "var(--font-size-xs)", color: "var(--color-text-primary)", fontFamily: "var(--font-family)", padding: "4px 6px", marginBottom: 2, background: "var(--color-bg-base)", borderRadius: "var(--radius-sm)" }}>
                                  <span style={{ fontWeight: 600, color: "var(--color-text-secondary)" }}>{c.createdBy}:</span> {c.text}
                                </div>
                              ))}
                            </div>
                          )}

                          {/* Actions */}
                          {isReal && (
                            <div style={{ display: "flex", gap: 4, flexWrap: "wrap", alignItems: "center" }}>
                              <button onClick={() => handleComplete(task.gid)} style={smallAction("var(--color-success)")}>
                                <Check size={10} /> Completar
                              </button>
                              <button onClick={() => handleAnalyze(task)} style={smallAction("var(--color-accent)")}>
                                <Send size={10} /> Analizar
                              </button>
                              <select
                                value=""
                                onChange={(e) => { if (e.target.value) handleDrop(e.target.value, task.gid); }}
                                onClick={(e) => e.stopPropagation()}
                                style={{ fontSize: 10, fontFamily: "var(--font-family)", padding: "1px 2px", borderRadius: "var(--radius-sm)", border: "1px solid var(--color-border-subtle)", background: "var(--color-bg-base)", color: "var(--color-text-primary)", cursor: "pointer", maxWidth: 90 }}
                              >
                                <option value="">Mover...</option>
                                {allSections.filter(s => s.name !== section).map(s => (
                                  <option key={s.gid} value={s.name}>{s.name}</option>
                                ))}
                              </select>
                            </div>
                          )}

                          {/* Add comment */}
                          {isReal && (
                            <div style={{ display: "flex", gap: 4, marginTop: 6 }}>
                              <input
                                type="text" value={expandedTask === task.gid ? comment : ""} onChange={e => setComment(e.target.value)}
                                onKeyDown={e => e.key === "Enter" && handleComment(task.gid)}
                                placeholder="Comentar..." onClick={e => e.stopPropagation()}
                                style={{ flex: 1, padding: "4px 8px", borderRadius: "var(--radius-sm)", border: "1px solid var(--color-border-subtle)", background: "var(--color-bg-base)", color: "var(--color-text-primary)", fontSize: "var(--font-size-xs)", fontFamily: "var(--font-family)", outline: "none" }}
                              />
                              <button onClick={() => handleComment(task.gid)} disabled={commenting} style={smallAction("var(--color-info)")}>
                                <MessageSquare size={10} />
                              </button>
                            </div>
                          )}

                          {/* Loading indicator for detail */}
                          {isReal && !detail && (
                            <div style={{ fontSize: "var(--font-size-xs)", color: "var(--color-text-muted)", fontFamily: "var(--font-family)" }}>Cargando detalles...</div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function smallAction(color: string): React.CSSProperties {
  return {
    display: "flex", alignItems: "center", gap: 3, padding: "3px 8px", borderRadius: "var(--radius-sm)",
    background: "var(--color-bg-element)", border: "1px solid var(--color-border-subtle)",
    color, cursor: "pointer", fontSize: 10, fontFamily: "var(--font-family)", fontWeight: 600,
  };
}
