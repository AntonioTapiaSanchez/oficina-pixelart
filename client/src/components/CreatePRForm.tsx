import { useState, useEffect } from "react";
import { useOfficeStore } from "../store";
import "./rpg-chat.css";

interface CreatePRFormProps {
  onCreated: () => void;
  onCancel: () => void;
}

interface BranchInfo {
  name: string;
  current: boolean;
}

export function CreatePRForm({ onCreated, onCancel }: CreatePRFormProps) {
  const theme = useOfficeStore(s => s.theme);
  const [currentBranch, setCurrentBranch] = useState("");
  const [branches, setBranches] = useState<BranchInfo[]>([]);
  const [base, setBase] = useState("main");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [draft, setDraft] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [statusRes, branchesRes] = await Promise.all([
          fetch(`/api/git/status`),
          fetch(`/api/git/branches`),
        ]);
        const statusData = await statusRes.json();
        const branchesData = await branchesRes.json();

        if (statusData.branch) {
          setCurrentBranch(statusData.branch);
        }

        const branchList: BranchInfo[] = branchesData.branches || [];
        setBranches(branchList);

        // Default base to "main" or "master" if available
        const names = branchList.map((b) => b.name);
        if (names.includes("main")) {
          setBase("main");
        } else if (names.includes("master")) {
          setBase("master");
        } else if (names.length > 0) {
          setBase(names[0]);
        }
      } catch {
        setError("Error cargando datos del repositorio");
      }
    };
    fetchData();
  }, []);

  const handleSubmit = async () => {
    if (!title.trim()) {
      setError("El titulo es requerido");
      return;
    }
    if (!currentBranch) {
      setError("No se pudo determinar el branch actual");
      return;
    }
    if (currentBranch === base) {
      setError("El branch actual y el base no pueden ser el mismo");
      return;
    }

    setLoading(true);
    setError("");

    try {
      const res = await fetch(`/api/github/prs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          head: currentBranch,
          base,
          body: body.trim(),
          draft,
        }),
      });

      if (!res.ok) {
        const d = await res.json();
        setError(d.error || "Error creando el Pull Request");
      } else {
        onCreated();
      }
    } catch {
      setError("Error de red al crear el Pull Request");
    }

    setLoading(false);
  };

  return (
    <div style={containerStyle}>
      {/* Header */}
      <div style={sectionHeaderStyle}>CREAR PULL REQUEST</div>

      {/* Current branch (readonly) */}
      <div style={fieldStyle}>
        <label style={labelStyle}>Branch</label>
        <div style={readonlyFieldStyle}>
          <span style={{ color: "var(--color-success)", marginRight: 6 }}>⎇</span>
          <span style={{ color: "var(--color-accent)" }}>{currentBranch || "—"}</span>
        </div>
      </div>

      {/* Base dropdown */}
      <div style={fieldStyle}>
        <label style={labelStyle}>Base</label>
        <select
          value={base}
          onChange={(e) => setBase(e.target.value)}
          style={selectStyle}
          disabled={loading}
        >
          {branches.map((b) => (
            <option key={b.name} value={b.name}>
              {b.name}
            </option>
          ))}
          {/* Fallback if branches not loaded yet */}
          {branches.length === 0 && (
            <option value={base}>{base}</option>
          )}
        </select>
      </div>

      {/* Title input */}
      <div style={fieldStyle}>
        <label style={labelStyle}>Titulo</label>
        <div className={theme === 'pixelart' ? 'rpg-input-wrapper' : 'dm-input-wrapper'} style={{ width: "100%" }}>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") handleSubmit(); }}
            placeholder="Titulo del PR..."
            style={inputStyle}
            disabled={loading}
          />
        </div>
      </div>

      {/* Description textarea */}
      <div style={fieldStyle}>
        <label style={labelStyle}>Descripcion</label>
        <div className={theme === 'pixelart' ? 'rpg-input-wrapper' : 'dm-input-wrapper'} style={{ width: "100%" }}>
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Descripcion del PR..."
            rows={4}
            style={textareaStyle}
            disabled={loading}
          />
        </div>
      </div>

      {/* Draft checkbox */}
      <div style={checkboxRowStyle}>
        <input
          type="checkbox"
          id="pr-draft"
          checked={draft}
          onChange={(e) => setDraft(e.target.checked)}
          disabled={loading}
          style={{ cursor: "pointer", accentColor: "var(--color-text-muted)" }}
        />
        <label htmlFor="pr-draft" style={{ ...labelStyle, marginBottom: 0, cursor: "pointer" }}>
          Draft
        </label>
      </div>

      {/* Action buttons */}
      <div style={btnRowStyle}>
        <button
          onClick={handleSubmit}
          disabled={loading || !title.trim()}
          className={theme === 'pixelart' ? 'rpg-btn-brown' : 'dm-btn-primary'}
          style={btnStyle}
        >
          {loading ? "CREANDO..." : "CREAR"}
        </button>
        <button
          onClick={onCancel}
          disabled={loading}
          className={theme === 'pixelart' ? 'rpg-btn-grey' : 'dm-btn'}
          style={btnStyle}
        >
          CANCELAR
        </button>
      </div>

      {/* Error message */}
      {error && (
        <div style={errorStyle}>
          {error}
        </div>
      )}
    </div>
  );
}

const containerStyle: React.CSSProperties = {
  padding: "10px",
  fontSize: "var(--font-size-sm)",
  display: "flex",
  flexDirection: "column",
  gap: 8,
};

const sectionHeaderStyle: React.CSSProperties = {
  color: "var(--color-text-muted)",
  fontSize: "var(--font-size-sm)",
  letterSpacing: 2,
  marginBottom: 4,
  borderBottom: "1px solid var(--color-border-subtle)",
  paddingBottom: 4,
};

const fieldStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 4,
};

const labelStyle: React.CSSProperties = {
  color: "var(--color-text-muted)",
  fontSize: "var(--font-size-xs)",
  letterSpacing: 1,
  marginBottom: 2,
};

const readonlyFieldStyle: React.CSSProperties = {
  padding: "4px 8px",
  background: "rgba(46, 107, 74, 0.08)",
  border: "1px solid var(--color-border-subtle)",
  borderRadius: 2,
  fontSize: "var(--font-size-sm)",
  display: "flex",
  alignItems: "center",
};

const selectStyle: React.CSSProperties = {
  width: "100%",
  padding: "4px 8px",
  background: "var(--color-bg-subtle)",
  border: "1px solid var(--color-border-subtle)",
  borderRadius: 2,
  color: "var(--color-text-primary)",
  fontSize: "var(--font-size-sm)",
  cursor: "pointer",
  outline: "none",
};

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "4px 8px",
  background: "transparent",
  border: "none",
  color: "var(--color-text-primary)",
  fontSize: "var(--font-size-sm)",
  outline: "none",
};

const textareaStyle: React.CSSProperties = {
  width: "100%",
  padding: "4px 8px",
  background: "transparent",
  border: "none",
  color: "var(--color-text-primary)",
  fontSize: "var(--font-size-sm)",
  outline: "none",
  resize: "vertical",
  lineHeight: 1.6,
};

const checkboxRowStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 8,
};

const btnRowStyle: React.CSSProperties = {
  display: "flex",
  gap: 8,
  marginTop: 4,
};

const btnStyle: React.CSSProperties = {
  fontSize: "var(--font-size-sm)",
  padding: "4px 12px",
  cursor: "pointer",
  whiteSpace: "nowrap",
};

const errorStyle: React.CSSProperties = {
  color: "#f87171",
  fontSize: "var(--font-size-xs)",
  padding: "6px 8px",
  background: "rgba(248, 113, 113, 0.1)",
  borderRadius: 2,
  border: "1px solid rgba(248, 113, 113, 0.2)",
  lineHeight: 1.6,
};
