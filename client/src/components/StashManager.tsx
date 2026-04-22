import { useState, useEffect } from "react";
import { useOfficeStore } from "../store";


interface StashEntry {
  index: number;
  message: string;
  branch: string;
  date: string;
  fileCount: number;
}

interface StashFile {
  status: string;
  path: string;
}

export function StashManager() {
  const projectPath = useOfficeStore((s) => s.projectPath);
  const [stashes, setStashes] = useState<StashEntry[]>([]);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [files, setFiles] = useState<StashFile[]>([]);
  const [saving, setSaving] = useState(false);
  const [saveInput, setSaveInput] = useState("");
  const [showSaveInput, setShowSaveInput] = useState(false);
  const [loading, setLoading] = useState(false);

  const q = `project=${encodeURIComponent(projectPath || "")}`;

  const refresh = async () => {
    try {
      const res = await fetch(`/api/git/stash/list?${q}`);
      const data = await res.json();
      setStashes(data.stashes || []);
    } catch { /* ignore */ }
  };

  useEffect(() => { refresh(); }, [projectPath]);

  const save = async () => {
    if (!saveInput.trim()) return;
    setSaving(true);
    try {
      await fetch(`/api/git/stash/save?${q}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: saveInput.trim() }),
      });
      setSaveInput("");
      setShowSaveInput(false);
      refresh();
    } finally {
      setSaving(false);
    }
  };

  const restore = async (index: number) => {
    try {
      const res = await fetch(`/api/git/stash/apply?${q}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ index }),
      });
      const data = await res.json();
      if (data.conflict) {
        alert("Conflictos detectados — revisa el panel de staging");
      }
      refresh();
    } catch { /* ignore */ }
  };

  const drop = async (index: number) => {
    if (!confirm("Eliminar estos cambios guardados?")) return;
    try {
      await fetch(`/api/git/stash/drop?${q}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ index }),
      });
      if (expanded === index) setExpanded(null);
      refresh();
    } catch { /* ignore */ }
  };

  const toggleExpand = async (index: number) => {
    if (expanded === index) {
      setExpanded(null);
      setFiles([]);
      return;
    }
    setExpanded(index);
    setLoading(true);
    try {
      const res = await fetch(`/api/git/stash/show?index=${index}&${q}`);
      const data = await res.json();
      setFiles(data.files || []);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ marginTop: 16 }}>
      <div style={sectionHeaderStyle}>
        CAMBIOS GUARDADOS ({stashes.length})
      </div>

      {stashes.map((s) => (
        <div key={s.index} style={stashCardStyle}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div>
              <div style={{ color: "var(--color-text-primary)", fontSize: "var(--font-size-xs)" }}>📦 {s.message}</div>
              <div style={{ color: "var(--color-text-muted)", fontSize: "var(--font-size-xs)", marginTop: 4 }}>
                {s.fileCount} archivo{s.fileCount !== 1 ? "s" : ""} · desde {s.branch} · {s.date}
              </div>
            </div>
          </div>
          <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
            <button onClick={() => restore(s.index)} style={actionBtnStyle}>Restaurar</button>
            <button onClick={() => toggleExpand(s.index)} style={actionBtnStyle}>
              {expanded === s.index ? "Ocultar" : "Ver"}
            </button>
            <button onClick={() => drop(s.index)} style={{ ...actionBtnStyle, color: "var(--color-error)" }}>
              Eliminar
            </button>
          </div>

          {expanded === s.index && (
            <div style={{ marginTop: 8, paddingTop: 8, borderTop: "1px solid rgba(255,255,255,0.06)" }}>
              {loading ? (
                <div style={{ color: "var(--color-text-muted)", fontSize: "var(--font-size-xs)" }}>Cargando...</div>
              ) : (
                files.map((f, i) => (
                  <div key={i} style={fileRowStyle}>
                    <span style={{ color: f.status === "D" ? "var(--color-error)" : f.status === "A" ? "var(--color-success)" : "var(--color-accent)" }}>
                      {f.status}
                    </span>
                    <span style={{ color: "var(--color-text-secondary)" }}>{f.path}</span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      ))}

      {showSaveInput ? (
        <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
          <input
            value={saveInput}
            onChange={(e) => setSaveInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && save()}
            placeholder="Describe que estabas haciendo..."
            style={saveInputStyle}
            autoFocus
          />
          <button onClick={save} disabled={saving || !saveInput.trim()} style={actionBtnStyle}>
            {saving ? "..." : "Guardar"}
          </button>
          <button onClick={() => { setShowSaveInput(false); setSaveInput(""); }} style={actionBtnStyle}>
            ✕
          </button>
        </div>
      ) : (
        <button onClick={() => setShowSaveInput(true)} style={addBtnStyle}>
          + Guardar cambios actuales
        </button>
      )}
    </div>
  );
}

const sectionHeaderStyle: React.CSSProperties = {
  color: "var(--color-accent)",
  fontSize: "var(--font-size-xs)",
  letterSpacing: 1,
  marginBottom: 8,
  paddingBottom: 6,
  borderBottom: "1px solid rgba(255,255,255,0.06)",
  
};

const stashCardStyle: React.CSSProperties = {
  background: "rgba(0,0,0,0.2)",
  border: "1px solid rgba(255,255,255,0.06)",
  borderRadius: 4,
  padding: "8px 10px",
  marginBottom: 6,
  
};

const actionBtnStyle: React.CSSProperties = {
  background: "rgba(139,69,19,0.2)",
  border: "1px solid rgba(198,123,92,0.3)",
  color: "var(--color-accent)",
  cursor: "pointer",
  fontSize: "var(--font-size-xs)",
  padding: "4px 8px",
  borderRadius: 3,
};

const fileRowStyle: React.CSSProperties = {
  display: "flex",
  gap: 8,
  fontSize: "var(--font-size-xs)",
  padding: "2px 0",
};

const saveInputStyle: React.CSSProperties = {
  flex: 1,
  background: "rgba(0,0,0,0.3)",
  border: "1px solid rgba(255,255,255,0.1)",
  color: "var(--color-text-primary)",
  fontSize: "var(--font-size-xs)",
  padding: "4px 8px",
  borderRadius: 3,
  outline: "none",
};

const addBtnStyle: React.CSSProperties = {
  width: "100%",
  background: "rgba(139,69,19,0.15)",
  border: "1px dashed rgba(198,123,92,0.3)",
  color: "var(--color-accent)",
  cursor: "pointer",
  fontSize: "var(--font-size-xs)",
  padding: "8px",
  borderRadius: 4,
  marginTop: 8,
};
