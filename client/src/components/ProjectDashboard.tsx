import { useEffect, useState } from "react";


interface ProjectSummary {
  path: string;
  name: string;
  agentCount: number;
  activeAgents: number;
  workingAgents: string[];
  todayCost: number;
  todayRuns: number;
}

export function ProjectDashboard({ onSelectProject }: { onSelectProject: (path: string) => void }) {
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [adding, setAdding] = useState(false);
  const [newPath, setNewPath] = useState("");
  const [addError, setAddError] = useState("");

  const fetchProjects = () => {
    fetch(`/api/projects`)
      .then((r) => r.json())
      .then((data) => setProjects(data.projects || []))
      .catch(() => {});
  };

  useEffect(() => {
    fetchProjects();
    const interval = setInterval(fetchProjects, 5000);
    return () => clearInterval(interval);
  }, []);

  const addProject = async () => {
    setAddError("");
    try {
      const res = await fetch(`/api/connect`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: newPath }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setAddError(data.error || `Error ${res.status}`);
        return;
      }
      setAdding(false);
      setNewPath("");
      fetchProjects();
    } catch {
      setAddError("No se pudo conectar al servidor");
    }
  };

  return (
    <div style={containerStyle}>
      <h1 style={headerStyle}>Oficina — Proyectos</h1>

      <div style={gridStyle}>
        {projects.map((project) => (
          <ProjectCard
            key={project.path}
            project={project}
            onClick={() => onSelectProject(project.path)}
          />
        ))}
        <AddCard
          adding={adding}
          newPath={newPath}
          addError={addError}
          onStartAdding={() => { setAdding(true); setAddError(""); setNewPath(""); }}
          onPathChange={setNewPath}
          onConfirm={addProject}
          onCancel={() => { setAdding(false); setNewPath(""); setAddError(""); }}
        />
      </div>
    </div>
  );
}

function ProjectCard({
  project,
  onClick,
}: {
  project: ProjectSummary;
  onClick: () => void;
}) {
  const [hovered, setHovered] = useState(false);

  return (
    <div
      onClick={onClick}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        ...cardStyle,
        borderColor: hovered ? "var(--color-accent)" : "var(--color-border-subtle)",
        cursor: "pointer",
      }}
    >
      <div style={cardHeaderStyle}>
        <h2 style={cardTitleStyle}>{project.name}</h2>
        <span style={cardPathStyle}>{project.path}</span>
      </div>

      <div style={statsRowStyle}>
        <Stat label="Agentes" value={project.agentCount} />
        <Stat label="Activos" value={project.activeAgents} accent={project.activeAgents > 0} />
        <Stat label="Runs hoy" value={project.todayRuns} />
        <Stat label="Costo hoy" value={`$${project.todayCost.toFixed(4)}`} />
      </div>

      {project.workingAgents.length > 0 && (
        <div style={workingAgentsStyle}>
          <span style={workingLabelStyle}>Trabajando:</span>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
            {project.workingAgents.map((agent) => (
              <span key={agent} style={agentBadgeStyle}>
                {agent}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function AddCard({
  adding,
  newPath,
  addError,
  onStartAdding,
  onPathChange,
  onConfirm,
  onCancel,
}: {
  adding: boolean;
  newPath: string;
  addError: string;
  onStartAdding: () => void;
  onPathChange: (v: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const [hovered, setHovered] = useState(false);

  if (!adding) {
    return (
      <div
        onClick={onStartAdding}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        style={{
          ...addCardBaseStyle,
          borderColor: hovered ? "var(--color-info)" : "var(--color-border-subtle)",
          cursor: "pointer",
        }}
      >
        <span style={addIconStyle}>+</span>
        <span style={addLabelStyle}>Agregar proyecto</span>
      </div>
    );
  }

  return (
    <div style={{ ...cardStyle, border: "1px dashed var(--color-info)" }}>
      <input
        autoFocus
        type="text"
        value={newPath}
        placeholder="/ruta/al/proyecto"
        onChange={(e) => onPathChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") onConfirm();
          if (e.key === "Escape") onCancel();
        }}
        style={addInputStyle}
      />
      {addError && <p style={addErrorStyle}>{addError}</p>}
      <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
        <button onClick={onConfirm} style={connectBtnStyle}>
          Conectar
        </button>
        <button onClick={onCancel} style={cancelBtnStyle}>
          Cancelar
        </button>
      </div>
    </div>
  );
}

function Stat({ label, value, accent }: { label: string; value: string | number; accent?: boolean }) {
  return (
    <div style={statStyle}>
      <span style={statLabelStyle}>{label}</span>
      <span style={{ ...statValueStyle, color: accent ? "var(--color-accent)" : "var(--color-text-primary)" }}>{value}</span>
    </div>
  );
}

// ─── Styles ──────────────────────────────────────────────

const containerStyle: React.CSSProperties = {
  flex: 1,
  background: "var(--color-bg-base)",
  color: "var(--color-text-primary)",
  padding: 32,
  overflowY: "auto",
  fontFamily: "inherit",
};

const headerStyle: React.CSSProperties = {
  color: "var(--color-accent)",
  fontSize: 20,
  marginBottom: 24,
  letterSpacing: 3,
};

const gridStyle: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))",
  gap: 16,
};

const cardStyle: React.CSSProperties = {
  background: "var(--color-bg-subtle)",
  border: "1px solid var(--color-border-subtle)",
  borderRadius: 6,
  padding: 20,
  transition: "border-color 0.15s ease",
};

const cardHeaderStyle: React.CSSProperties = {
  marginBottom: 14,
};

const cardTitleStyle: React.CSSProperties = {
  color: "var(--color-text-primary)",
  fontSize: 16,
  margin: 0,
  marginBottom: 4,
};

const cardPathStyle: React.CSSProperties = {
  color: "var(--color-text-muted)",
  fontSize: "var(--font-size-sm)",
  wordBreak: "break-all" as const,
};

const statsRowStyle: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(4, 1fr)",
  gap: 8,
  marginBottom: 12,
};

const statStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 2,
};

const statLabelStyle: React.CSSProperties = {
  color: "var(--color-text-muted)",
  fontSize: "var(--font-size-sm)",
  textTransform: "uppercase" as const,
  letterSpacing: 1,
};

const statValueStyle: React.CSSProperties = {
  color: "var(--color-text-primary)",
  fontSize: 15,
  fontWeight: "bold",
};

const workingAgentsStyle: React.CSSProperties = {
  borderTop: "1px solid var(--color-border-subtle)",
  paddingTop: 10,
  display: "flex",
  flexDirection: "column",
  gap: 6,
};

const workingLabelStyle: React.CSSProperties = {
  color: "var(--color-text-muted)",
  fontSize: "var(--font-size-sm)",
  textTransform: "uppercase" as const,
  letterSpacing: 1,
};

const agentBadgeStyle: React.CSSProperties = {
  background: "rgba(46,107,74,0.2)",
  border: "1px solid var(--color-info)",
  color: "var(--color-success)",
  fontSize: "var(--font-size-sm)",
  padding: "2px 6px",
  borderRadius: 3,
};

const addCardBaseStyle: React.CSSProperties = {
  background: "var(--color-bg-subtle)",
  border: "1px dashed var(--color-border-subtle)",
  borderRadius: 6,
  padding: 20,
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: 8,
  minHeight: 120,
  transition: "border-color 0.15s ease",
};

const addIconStyle: React.CSSProperties = {
  color: "var(--color-info)",
  fontSize: 32,
  lineHeight: 1,
};

const addLabelStyle: React.CSSProperties = {
  color: "var(--color-text-muted)",
  fontSize: "var(--font-size-base)",
  letterSpacing: 1,
};

const addInputStyle: React.CSSProperties = {
  width: "100%",
  background: "var(--color-bg-base)",
  border: "1px solid var(--color-border-subtle)",
  borderRadius: 4,
  color: "var(--color-text-primary)",
  fontFamily: "monospace",
  fontSize: "var(--font-size-base)",
  padding: "6px 8px",
  outline: "none",
  boxSizing: "border-box",
};

const addErrorStyle: React.CSSProperties = {
  color: "#c17070",
  fontSize: "var(--font-size-sm)",
  margin: "4px 0 0 0",
};

const connectBtnStyle: React.CSSProperties = {
  background: "var(--color-info)",
  color: "#fff",
  border: "none",
  borderRadius: 4,
  padding: "6px 14px",
  fontSize: "var(--font-size-base)",
  cursor: "pointer",
};

const cancelBtnStyle: React.CSSProperties = {
  background: "var(--color-bg-element)",
  color: "var(--color-text-secondary)",
  border: "none",
  borderRadius: 4,
  padding: "6px 14px",
  fontSize: "var(--font-size-base)",
  cursor: "pointer",
};
