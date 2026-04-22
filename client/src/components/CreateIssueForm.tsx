import { useState, useEffect } from "react";

import { useOfficeStore } from "../store";
import "./rpg-chat.css";

interface CreateIssueFormProps {
  onCreated: () => void;
  onCancel: () => void;
}

interface LabelInfo {
  name: string;
  color: string;
}

interface CollaboratorInfo {
  login: string;
}

export function CreateIssueForm({ onCreated, onCancel }: CreateIssueFormProps) {
  const theme = useOfficeStore(s => s.theme);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [labels, setLabels] = useState<LabelInfo[]>([]);
  const [collaborators, setCollaborators] = useState<CollaboratorInfo[]>([]);
  const [selectedLabels, setSelectedLabels] = useState<string[]>([]);
  const [selectedAssignees, setSelectedAssignees] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [labelsRes, collaboratorsRes] = await Promise.all([
          fetch(`/api/github/labels`),
          fetch(`/api/github/collaborators`),
        ]);
        const labelsData = await labelsRes.json();
        const collaboratorsData = await collaboratorsRes.json();

        setLabels(labelsData.labels || []);
        setCollaborators(collaboratorsData.collaborators || []);
      } catch {
        // Non-fatal: dropdowns may be empty
      }
    };
    fetchData();
  }, []);

  const addLabel = (name: string) => {
    if (name && !selectedLabels.includes(name)) {
      setSelectedLabels((prev) => [...prev, name]);
    }
  };

  const removeLabel = (name: string) => {
    setSelectedLabels((prev) => prev.filter((l) => l !== name));
  };

  const addAssignee = (login: string) => {
    if (login && !selectedAssignees.includes(login)) {
      setSelectedAssignees((prev) => [...prev, login]);
    }
  };

  const removeAssignee = (login: string) => {
    setSelectedAssignees((prev) => prev.filter((a) => a !== login));
  };

  const handleSubmit = async () => {
    if (!title.trim()) {
      setError("El titulo es requerido");
      return;
    }

    setLoading(true);
    setError("");

    try {
      const res = await fetch(
        `/api/github/issues`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: title.trim(),
            body: body.trim(),
            labels: selectedLabels,
            assignees: selectedAssignees,
          }),
        }
      );

      if (!res.ok) {
        const d = await res.json();
        setError(d.error || "Error creando el Issue");
      } else {
        onCreated();
      }
    } catch {
      setError("Error de red al crear el Issue");
    }

    setLoading(false);
  };

  const availableLabels = labels.filter((l) => !selectedLabels.includes(l.name));
  const availableCollaborators = collaborators.filter(
    (c) => !selectedAssignees.includes(c.login)
  );

  return (
    <div style={containerStyle}>
      {/* Header */}
      <div style={sectionHeaderStyle}>CREAR ISSUE</div>

      {/* Title input */}
      <div style={fieldStyle}>
        <label style={labelStyle}>Titulo</label>
        <div className={theme === 'pixelart' ? 'rpg-input-wrapper' : 'dm-input-wrapper'} style={{ width: "100%" }}>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleSubmit();
            }}
            placeholder="Titulo..."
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
            placeholder="Descripcion..."
            rows={4}
            style={textareaStyle}
            disabled={loading}
          />
        </div>
      </div>

      {/* Labels */}
      <div style={fieldStyle}>
        <label style={labelStyle}>Labels</label>
        <div style={tagRowStyle}>
          {selectedLabels.map((name) => (
            <span key={name} style={tagStyle}>
              {name}
              <button
                onClick={() => removeLabel(name)}
                disabled={loading}
                style={tagRemoveStyle}
                title="Quitar label"
              >
                ✕
              </button>
            </span>
          ))}
          {availableLabels.length > 0 && (
            <select
              value=""
              onChange={(e) => {
                addLabel(e.target.value);
                e.target.value = "";
              }}
              style={addSelectStyle}
              disabled={loading}
            >
              <option value="">+ label ▾</option>
              {availableLabels.map((l) => (
                <option key={l.name} value={l.name}>
                  {l.name}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Assignees */}
      <div style={fieldStyle}>
        <label style={labelStyle}>Asignar</label>
        <div style={tagRowStyle}>
          {selectedAssignees.map((login) => (
            <span key={login} style={tagStyle}>
              @{login}
              <button
                onClick={() => removeAssignee(login)}
                disabled={loading}
                style={tagRemoveStyle}
                title="Quitar asignado"
              >
                ✕
              </button>
            </span>
          ))}
          {availableCollaborators.length > 0 && (
            <select
              value=""
              onChange={(e) => {
                addAssignee(e.target.value);
                e.target.value = "";
              }}
              style={addSelectStyle}
              disabled={loading}
            >
              <option value="">+ persona ▾</option>
              {availableCollaborators.map((c) => (
                <option key={c.login} value={c.login}>
                  @{c.login}
                </option>
              ))}
            </select>
          )}
        </div>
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
      {error && <div style={errorStyle}>{error}</div>}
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

const tagRowStyle: React.CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  gap: 4,
  alignItems: "center",
};

const tagStyle: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: 4,
  padding: "2px 6px",
  background: "rgba(198, 123, 92, 0.2)",
  border: "1px solid var(--color-accent)",
  borderRadius: 3,
  color: "var(--color-text-primary)",
  fontSize: "var(--font-size-xs)",
};

const tagRemoveStyle: React.CSSProperties = {
  background: "none",
  border: "none",
  color: "var(--color-accent)",
  cursor: "pointer",
  padding: 0,
  fontSize: "var(--font-size-xs)",
  lineHeight: 1,
};

const addSelectStyle: React.CSSProperties = {
  padding: "2px 6px",
  background: "var(--color-bg-subtle)",
  border: "1px solid var(--color-border-subtle)",
  borderRadius: 2,
  color: "var(--color-text-muted)",
  fontSize: "var(--font-size-xs)",
  cursor: "pointer",
  outline: "none",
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
