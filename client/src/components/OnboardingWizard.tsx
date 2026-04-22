import "./rpg-chat.css";
import { useState, useEffect } from "react";
import { useOfficeStore } from "../store";
import { panelStyle, insetBeigeLightStyle, insetStyle } from "../styles/themeStyles";
import type { ThemeId } from "../styles/themeStyles";

interface ProjectAnalysis {
  name: string;
  path: string;
  hasClaudeDir: boolean;
  hasAgents: boolean;
  hasOfficeConfig: boolean;
  agentCount: number;
  techStack: {
    languages: string[];
    frameworks: string[];
    testing: string[];
    tools: string[];
  };
  structure: {
    hasTests: boolean;
    hasSrc: boolean;
    hasE2E: boolean;
    hasCI: boolean;
    hasDocs: boolean;
    screenCount: number;
    componentCount: number;
  };
  recommendations: Array<{
    id: string;
    name: string;
    reason: string;
    priority: "essential" | "recommended" | "optional";
    category: string;
  }>;
}

interface OnboardingWizardProps {
  projectPath: string;
  onComplete: () => void;
  onSkip: () => void;
}

const PRIORITY_COLORS: Record<string, string> = {
  essential: "var(--color-text-primary)",
  recommended: "var(--color-accent)",
  optional: "var(--color-text-muted)",
};

const PRIORITY_LABELS: Record<string, string> = {
  essential: "Esencial",
  recommended: "Recomendado",
  optional: "Opcional",
};

export function OnboardingWizard({ projectPath, onComplete, onSkip }: OnboardingWizardProps) {
  const [analysis, setAnalysis] = useState<ProjectAnalysis | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedAgents, setSelectedAgents] = useState<Set<string>>(new Set());
  const [creating, setCreating] = useState(false);
  const [step, setStep] = useState<"analyzing" | "review" | "creating" | "done">("analyzing");
  const theme = useOfficeStore((s) => s.theme);

  useEffect(() => {
    fetch(`/api/analyze-project`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: projectPath }),
    })
      .then((r) => r.json())
      .then((data) => {
        setAnalysis(data);
        setLoading(false);
        setStep("review");
        // Pre-select essential and recommended
        const preSelected = new Set<string>(
          data.recommendations
            .filter((r: any) => r.priority !== "optional")
            .map((r: any) => r.id as string)
        );
        setSelectedAgents(preSelected);
      })
      .catch(() => setLoading(false));
  }, [projectPath]);

  const toggleAgent = (id: string) => {
    setSelectedAgents((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const createAgents = async () => {
    if (!analysis) return;
    setCreating(true);
    setStep("creating");

    const selected = analysis.recommendations.filter((r) => selectedAgents.has(r.id));

    // Use the main chat CLI to create agents via Claude
    const prompt = buildCreationPrompt(analysis, selected);

    await fetch(`/api/cli/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: prompt }),
    });

    // Wait a bit then mark as done
    // The CLI will create the files and we'll detect them on reconnect
    setTimeout(() => {
      setStep("done");
      setCreating(false);
    }, 3000);
  };

  if (loading || step === "analyzing") {
    return (
      <div style={containerStyle(theme)}>
        <div style={cardStyle(theme)}>
          <h2 style={title}>ANALIZANDO PROYECTO</h2>
          <p style={subtitle}>{projectPath.split("/").pop()}</p>
          <div style={spinner}>
            <span style={{ animation: "pulse 1.5s infinite", fontSize: 20 }}>●</span>
          </div>
          <p style={hint}>Detectando tech stack, estructura, y recomendaciones...</p>
        </div>
      </div>
    );
  }

  if (!analysis) {
    return (
      <div style={containerStyle(theme)}>
        <div style={cardStyle(theme)}>
          <h2 style={title}>ERROR</h2>
          <p style={hint}>No se pudo analizar el proyecto.</p>
          <button onClick={onSkip} className={theme === 'pixelart' ? 'rpg-btn-grey' : 'dm-btn'} style={{ fontSize: "var(--font-size-sm)", padding: "10px 20px" }}>Continuar sin configurar</button>
        </div>
      </div>
    );
  }

  if (step === "done") {
    return (
      <div style={containerStyle(theme)}>
        <div style={cardStyle(theme)}>
          <h2 style={{ ...title, color: "var(--color-accent)" }}>OFICINA LISTA</h2>
          <p style={subtitle}>Claude esta creando los agentes para {analysis.name}</p>
          <p style={hint}>Los agentes se estan creando en el Chat. Puedes ver el progreso ahi.</p>
          <button onClick={onComplete} className={theme === 'pixelart' ? 'rpg-btn-brown' : 'dm-btn'} style={{ fontSize: "var(--font-size-sm)", padding: "10px 24px" }}>Entrar a la oficina</button>
        </div>
      </div>
    );
  }

  if (step === "creating") {
    return (
      <div style={containerStyle(theme)}>
        <div style={cardStyle(theme)}>
          <h2 style={title}>CREANDO AGENTES</h2>
          <div style={spinner}>
            <span style={{ animation: "pulse 1.5s infinite", fontSize: 20 }}>●</span>
          </div>
          <p style={hint}>Claude esta creando {selectedAgents.size} agentes...</p>
        </div>
      </div>
    );
  }

  // Review step
  return (
    <div style={containerStyle(theme)}>
      <div style={wideCardStyle(theme)}>
        <h2 style={title}>CONFIGURAR OFICINA</h2>
        <p style={subtitle}>{analysis.name}</p>

        {/* Tech stack detected */}
        <div style={section}>
          <h3 style={sectionTitle}>TECH STACK DETECTADO</h3>
          <div style={badgeRow}>
            {analysis.techStack.languages.map((l) => (
              <span key={l} style={techBadge("#6b4c8a")}>{l}</span>
            ))}
            {analysis.techStack.frameworks.map((f) => (
              <span key={f} style={techBadge("var(--color-info)")}>{f}</span>
            ))}
            {analysis.techStack.testing.map((t) => (
              <span key={t} style={techBadge("var(--color-success)")}>{t}</span>
            ))}
            {analysis.techStack.tools.map((t) => (
              <span key={t} style={techBadge("#b8860b")}>{t}</span>
            ))}
          </div>
        </div>

        {/* Structure */}
        <div style={section}>
          <h3 style={sectionTitle}>ESTRUCTURA</h3>
          <div style={badgeRow}>
            {analysis.structure.screenCount > 0 && (
              <span style={statBadge}>{analysis.structure.screenCount} screens</span>
            )}
            {analysis.structure.componentCount > 0 && (
              <span style={statBadge}>{analysis.structure.componentCount} componentes</span>
            )}
            {analysis.structure.hasTests && <span style={statBadge}>Tests ✓</span>}
            {analysis.structure.hasE2E && <span style={statBadge}>E2E ✓</span>}
            {analysis.structure.hasCI && <span style={statBadge}>CI/CD ✓</span>}
            {analysis.structure.hasDocs && <span style={statBadge}>Docs ✓</span>}
          </div>
        </div>

        <div style={divider} />

        {/* Agent recommendations */}
        <div style={section}>
          <h3 style={sectionTitle}>AGENTES RECOMENDADOS</h3>
          <p style={hint}>Selecciona los agentes que quieres crear:</p>

          {/* Group by category */}
          {groupByCategory(analysis.recommendations).map(([category, agents]) => (
            <div key={category} style={{ marginBottom: 12 }}>
              <p style={categoryLabel}>{category}</p>
              {agents.map((rec) => (
                <label key={rec.id} style={agentCheckbox(selectedAgents.has(rec.id), theme)}>
                  <input
                    type="checkbox"
                    checked={selectedAgents.has(rec.id)}
                    onChange={() => toggleAgent(rec.id)}
                    style={{ display: "none" }}
                  />
                  <span style={checkbox(selectedAgents.has(rec.id))}>
                    {selectedAgents.has(rec.id) ? "✓" : " "}
                  </span>
                  <div style={{ flex: 1 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span style={{ color: "var(--color-text-primary)", fontSize: "var(--font-size-base)" }}>{rec.name}</span>
                      <span style={{ color: PRIORITY_COLORS[rec.priority], fontSize: "var(--font-size-sm)" }}>
                        {PRIORITY_LABELS[rec.priority]}
                      </span>
                    </div>
                    <p style={{ color: "var(--color-text-muted)", fontSize: "var(--font-size-sm)", marginTop: 2 }}>{rec.reason}</p>
                  </div>
                </label>
              ))}
            </div>
          ))}
        </div>

        {/* Actions */}
        <div style={actionsRow}>
          <button onClick={onSkip} className={theme === 'pixelart' ? 'rpg-btn-grey' : 'dm-btn'} style={{ fontSize: "var(--font-size-sm)", padding: "10px 20px" }}>Omitir</button>
          <button
            onClick={createAgents}
            disabled={selectedAgents.size === 0 || creating}
            className={theme === 'pixelart' ? 'rpg-btn-brown' : 'dm-btn'}
            style={{ fontSize: "var(--font-size-sm)", padding: "10px 24px" }}
          >
            Crear {selectedAgents.size} agentes
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Helpers ─────────────────────────────────────────────

function groupByCategory(recs: ProjectAnalysis["recommendations"]): [string, ProjectAnalysis["recommendations"]][] {
  const groups = new Map<string, ProjectAnalysis["recommendations"]>();
  for (const rec of recs) {
    const existing = groups.get(rec.category) || [];
    existing.push(rec);
    groups.set(rec.category, existing);
  }
  return Array.from(groups.entries());
}

function buildCreationPrompt(analysis: ProjectAnalysis, selected: ProjectAnalysis["recommendations"]): string {
  const agentList = selected.map((r) => `- ${r.id}: ${r.name} — ${r.reason}`).join("\n");

  return `Necesito que crees agentes de Claude Code para el proyecto "${analysis.name}".

Tech stack: ${[...analysis.techStack.languages, ...analysis.techStack.frameworks, ...analysis.techStack.testing].join(", ")}

Crea estos agentes en .claude/agents/ (un archivo .md por agente con YAML frontmatter):

${agentList}

Para cada agente:
1. Crea el archivo .claude/agents/{agent-id}.md
2. Incluye YAML frontmatter con: name, description (con ejemplos de uso), model (sonnet)
3. En el body: rol, proceso paso a paso, reglas de interaccion, formato de output
4. Los agentes interactivos deben tener puntos STOP donde esperan confirmacion del usuario
5. Usa el contexto del tech stack para hacer los agentes especificos a este proyecto

Tambien crea la carpeta .claude/oficina/ si no existe.

NO expliques, solo crea los archivos.`;
}

// ─── Styles ──────────────────────────────────────────────

function containerStyle(theme: ThemeId): React.CSSProperties {
  return {
    display: "flex", alignItems: "center", justifyContent: "center",
    height: "100vh",
    background: "var(--color-bg-base)",
    backgroundImage:
      theme === "pixelart"
        ? "radial-gradient(circle at 20% 30%, rgba(0,0,0,0.1) 0%, transparent 50%), radial-gradient(circle at 80% 70%, rgba(0,0,0,0.08) 0%, transparent 40%)"
        : "none",
  };
}

function cardStyle(theme: ThemeId): React.CSSProperties {
  return {
    padding: 32, width: 420, textAlign: "center",
    display: "flex", flexDirection: "column", alignItems: "center",
    ...panelStyle(theme),
  };
}

function wideCardStyle(theme: ThemeId): React.CSSProperties {
  return {
    padding: 28, width: 560, maxWidth: "95vw", maxHeight: "90vh", overflowY: "auto",
    ...panelStyle(theme),
  };
}

const title: React.CSSProperties = { color: "var(--color-text-primary)", fontSize: 16, marginBottom: 4, letterSpacing: 2 };
const subtitle: React.CSSProperties = { color: "var(--color-accent)", fontSize: "var(--font-size-base)", marginBottom: 16 };
const hint: React.CSSProperties = { color: "var(--color-text-muted)", fontSize: "var(--font-size-sm)", marginBottom: 12 };
const spinner: React.CSSProperties = { margin: "20px 0", color: "var(--color-accent)" };

const section: React.CSSProperties = { marginBottom: 12 };
const sectionTitle: React.CSSProperties = { color: "var(--color-text-secondary)", fontSize: "var(--font-size-sm)", letterSpacing: 2, marginBottom: 8 };
const categoryLabel: React.CSSProperties = { color: "var(--color-text-muted)", fontSize: "var(--font-size-sm)", marginBottom: 4, letterSpacing: 1 };
const divider: React.CSSProperties = { height: 1, background: "var(--color-border-subtle)", margin: "12px 0" };

const badgeRow: React.CSSProperties = { display: "flex", flexWrap: "wrap", gap: 6 };

function techBadge(color: string): React.CSSProperties {
  return {
    background: `${color}20`, border: `1px solid ${color}55`, borderRadius: 4,
    padding: "3px 8px", fontSize: "var(--font-size-sm)", color,
  };
}

const statBadge: React.CSSProperties = {
  background: "var(--color-bg-element)", borderRadius: 4, padding: "3px 8px", fontSize: "var(--font-size-sm)", color: "var(--color-text-secondary)",
};

function agentCheckbox(selected: boolean, theme: ThemeId): React.CSSProperties {
  return {
    display: "flex", gap: 10, alignItems: "flex-start",
    padding: "8px 10px", cursor: "pointer", marginBottom: 4,
    background: "none",
    ...(selected ? insetBeigeLightStyle(theme) : insetStyle(theme)),
  };
}

function checkbox(checked: boolean): React.CSSProperties {
  return {
    width: 18, height: 18, borderRadius: 3,
    background: checked ? "var(--color-accent)" : "var(--color-border-subtle)",
    color: checked ? "#fff" : "transparent",
    display: "flex", alignItems: "center", justifyContent: "center",
    fontSize: "var(--font-size-sm)", flexShrink: 0, marginTop: 2,
  };
}

const actionsRow: React.CSSProperties = { display: "flex", gap: 12, justifyContent: "flex-end", marginTop: 16 };
