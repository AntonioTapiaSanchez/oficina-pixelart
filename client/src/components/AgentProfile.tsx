import { useState, useEffect } from "react";
import { useOfficeStore } from "../store";
import { deriveCategory } from "../pixi/buildingAssignment";
import type { Agent } from "@oficina/shared";
import {
  panelBeigeStyle,
  panelStyle,
  insetStyle,
  insetBeigeLightStyle,
  buttonBrownStyle,
  buttonBeigeStyle,
  buttonGreyStyle,
} from "../styles/themeStyles";
import { WorkspaceExplorer } from "./WorkspaceExplorer";
import AgentAvatar from "./AgentAvatar";
import "./rpg-chat.css";

interface RichProfile {
  name: string;
  personality: string;
  mood: string;
  skills: string[];
  triggers: string[];
  interactionStyle: string;
  description: string;
  howItWorks: string[];
  capabilities: string[];
  limitations: string[];
  userFlows: string[];
  dataSourcesUsed: string[];
}

interface AgentProfileProps {
  agent: Agent;
  onClose: () => void;
  onLaunch: (agentType: string, prompt: string) => void;
  onReport: (agentId: string) => void;
}

const MOOD_EMOJI: Record<string, string> = {
  energetico: "⚡",
  concentrado: "~o",
  alerta: "!",
  entusiasta: "♪",
  reflexivo: "...",
  relajado: "c[_]",
  neutral: "*",
};

const STATE_LABELS: Record<string, string> = {
  idle: "En el lobby",
  working: "Trabajando",
  done: "Tarea completada",
  failed: "Error en tarea",
};

const STATE_COLORS: Record<string, string> = {
  idle: "var(--color-text-muted)",
  working: "var(--color-info)",
  done: "var(--color-success)",
  failed: "var(--color-error)",
};

export function AgentProfile({ agent, onClose, onLaunch, onReport }: AgentProfileProps) {
  const [profile, setProfile] = useState<RichProfile | null>(null);
  const [showLaunchInput, setShowLaunchInput] = useState(false);
  const [prompt, setPrompt] = useState("");
  const theme = useOfficeStore((s) => s.theme);
  const personality = useOfficeStore((s) => s.personalities)[agent?.id || ""];
  const category = deriveCategory(agent);
  const categoryNames: Record<string, string> = {
    debugging: "Debugging", testing: "Testing", desarrollo: "Desarrollo",
    analisis: "Analisis", general: "General",
  };
  const categoryColors: Record<string, string> = {
    debugging: "#e94560", testing: "#53d8fb", desarrollo: "#4ade80",
    analisis: "#8b5cf6", general: "#ffaa00",
  };

  useEffect(() => {
    fetch(`/api/office/agent-profile/${agent.id}`)
      .then((r) => r.json())
      .then((data) => { if (!data.error) setProfile(data); })
      .catch(() => {});
  }, [agent.id]);

  const handleLaunch = () => {
    const text = prompt.trim() || "Ejecuta tu funcion principal. Muestra las opciones disponibles.";
    onLaunch(agent.id, text);
    setPrompt("");
    setShowLaunchInput(false);
  };

  const isDark = theme === "dark-minimal";

  return (
    <div style={container}>
      <button onClick={onClose} className={isDark ? "btn-secondary" : "rpg-btn-beige"} style={backBtn}>{"<"} Volver</button>

      {/* Header */}
      <div style={{ ...panelBeigeStyle(theme), padding: 14, marginBottom: 12 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
          <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
            {personality && (
              <AgentAvatar
                characterKey={personality.characterKey}
                size="xl"
                state={agent?.state}
                animation="idle"
              />
            )}
            <div>
              <h2 style={{ color: "var(--color-accent)", fontSize: 16, margin: 0 }}>
                {profile?.name || agent.name}
              </h2>
              <p style={{ color: "var(--color-success)", fontSize: "var(--font-size-sm)", marginTop: 4 }}>{agent.id}</p>
              {personality && (
                <span style={{
                  color: "var(--color-accent)",
                  fontSize: "var(--font-size-xs)",
                  display: "block",
                  marginTop: 4
                }}>
                  "{personality.displayName}" — {personality.title}
                </span>
              )}
            </div>
          </div>
          {profile?.mood && (
            <span style={{ ...insetBeigeLightStyle(theme), padding: "4px 10px", fontSize: "var(--font-size-sm)", color: "var(--color-accent)" }}>
              {MOOD_EMOJI[profile.mood] || "*"} {profile.mood}
            </span>
          )}
        </div>

        <div style={{ display: "flex", gap: 8, marginTop: 10, alignItems: "center" }}>
          <span style={{
            width: 8, height: 8, borderRadius: "50%",
            background: STATE_COLORS[agent.state] || "var(--color-text-muted)",
          }} />
          <span style={{ color: STATE_COLORS[agent.state], fontSize: "var(--font-size-sm)" }}>
            {STATE_LABELS[agent.state] || agent.state}
          </span>
          <span style={{ color: categoryColors[category] || "#ffaa00", fontSize: "var(--font-size-sm)", marginLeft: "auto" }}>
            {categoryNames[category] || "General"}
          </span>
        </div>
      </div>

      {/* Actions */}
      <div style={actionsRow}>
        <button onClick={() => setShowLaunchInput(!showLaunchInput)} className={isDark ? "btn-primary" : "rpg-btn-brown"} style={actionBtnStyle}>
          ▶ Ejecutar
        </button>
        <button onClick={() => onReport(agent.id)} className={isDark ? "btn-secondary" : "rpg-btn-beige"} style={actionBtnStyle}>
          ≡ Informe del dia
        </button>
      </div>

      {showLaunchInput && (
        <div style={{ ...panelStyle(theme), padding: 12, marginBottom: 8 }}>
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleLaunch(); }
              if (e.key === "Escape") setShowLaunchInput(false);
            }}
            placeholder="Instruccion (Enter vacio = default)"
            rows={2}
            style={{
              width: "100%", padding: "8px 10px",
              ...insetStyle(theme),
              background: "transparent",
              color: "var(--color-text-primary)", fontFamily: "inherit", fontSize: "var(--font-size-sm)", outline: "none", resize: "none", lineHeight: 1.6,
            }}
            autoFocus
          />
          <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
            <button onClick={handleLaunch} className={isDark ? "btn-primary" : "rpg-btn-brown"} style={{ fontSize: "var(--font-size-sm)" }}>LANZAR</button>
            <button onClick={() => setShowLaunchInput(false)} className={isDark ? "btn-ghost" : "rpg-btn-grey"} style={{ fontSize: "var(--font-size-sm)" }}>Cancelar</button>
          </div>
        </div>
      )}

      {/* Progress if working */}
      {agent.progress && (
        <>
          <div style={divider} />
          <Section title="PROGRESO ACTUAL">
            <p style={{ ...bodyText, marginBottom: 8 }}>{agent.progress.label}</p>
            <div style={{ height: 12, borderRadius: 4, ...insetStyle(theme) }}>
              <div style={{
                height: "100%", borderRadius: 4, background: "var(--color-accent)",
                width: `${(agent.progress.current / agent.progress.total) * 100}%`,
              }} />
            </div>
            <p style={{ fontSize: "var(--font-size-sm)", color: "var(--color-text-secondary)", marginTop: 4 }}>
              {agent.progress.current} / {agent.progress.total}
            </p>
          </Section>
        </>
      )}

      <div style={divider} />

      {/* Rich profile info */}
      {profile ? (
        <>
          <Section title="QUE HACE">
            <p style={bodyText}>{profile.description}</p>
          </Section>

          {profile.howItWorks.length > 0 && (
            <Section title="COMO FUNCIONA">
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                {profile.howItWorks.map((step, i) => (
                  <div key={i} style={stepRow}>
                    <span style={stepNumber}>{i + 1}</span>
                    <span style={stepText}>{step}</span>
                  </div>
                ))}
              </div>
            </Section>
          )}

          {profile.capabilities.length > 0 && (
            <Section title="CAPACIDADES">
              <div style={skillsGrid}>
                {profile.capabilities.map((cap, i) => (
                  <span key={i} style={{ ...insetBeigeLightStyle(theme), padding: "4px 8px", fontSize: "var(--font-size-sm)", color: "var(--color-success)" }}>✓ {cap}</span>
                ))}
              </div>
            </Section>
          )}

          <Section title="ESTILO DE INTERACCION">
            <p style={bodyText}>{profile.interactionStyle}</p>
          </Section>

          <Section title="PERSONALIDAD">
            <p style={bodyText}>{profile.personality}</p>
            {personality && (
              <div style={{ fontSize: "var(--font-size-xs)", color: "var(--color-text-secondary)", marginTop: 4 }}>
                Tema: {personality.theme === 'cyberpunk' ? 'Cyberpunk' : 'Matrix'} · Arquetipo: {personality.archetype}
              </div>
            )}
          </Section>

          {profile.userFlows.length > 0 && (
            <Section title="CUANDO USARLO (EJEMPLOS)">
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                {profile.userFlows.map((flow, i) => (
                  <p key={i} style={{
                    fontSize: "var(--font-size-sm)", color: "var(--color-text-primary)", lineHeight: 1.6,
                    padding: "4px 8px",
                    ...insetStyle(theme),
                    borderRadius: 4,
                  }}>{flow}</p>
                ))}
              </div>
            </Section>
          )}

          {profile.triggers.length > 0 && (
            <Section title="FRASES QUE LO ACTIVAN">
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                {profile.triggers.map((t, i) => (
                  <p key={i} style={triggerText}>"{t}"</p>
                ))}
              </div>
            </Section>
          )}

          {profile.limitations.length > 0 && (
            <Section title="RESTRICCIONES">
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                {profile.limitations.map((lim, i) => (
                  <span key={i} style={limitBadge}>✗ {lim}</span>
                ))}
              </div>
            </Section>
          )}

          {profile.dataSourcesUsed.length > 0 && (
            <Section title="DATOS QUE USA">
              <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                {profile.dataSourcesUsed.map((src, i) => (
                  <code key={i} style={{
                    fontSize: "var(--font-size-sm)", color: "var(--color-accent)",
                    ...insetStyle(theme),
                    padding: "2px 6px", borderRadius: 3, fontFamily: "monospace",
                  }}>{src}</code>
                ))}
              </div>
            </Section>
          )}
        </>
      ) : (
        <>
          <Section title="PERSONALIDAD">
            <p style={bodyText}>{agent.personality}</p>
          </Section>
          <Section title="ROL">
            <p style={bodyText}>{agent.role.split("\n")[0].slice(0, 200)}</p>
          </Section>
        </>
      )}

      <WorkspaceExplorer agentType={agent.id} />
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={{ marginBottom: 16 }}>
      <h3 style={sectionTitle}>{title}</h3>
      {children}
    </div>
  );
}

// ─── Styles ──────────────────────────────────────────────

const container: React.CSSProperties = { padding: 20, overflowY: "auto", height: "100%" };

const backBtn: React.CSSProperties = {
  fontSize: "var(--font-size-base)", marginBottom: 12, color: "var(--color-text-primary)",
};

const actionsRow: React.CSSProperties = { display: "flex", gap: 8, marginBottom: 8 };

const actionBtnStyle: React.CSSProperties = {
  flex: 1, padding: "12px 0", fontSize: "var(--font-size-sm)", textAlign: "center",
};

const divider: React.CSSProperties = { height: 1, background: "var(--color-border-subtle)", margin: "12px 0" };
const sectionTitle: React.CSSProperties = { color: "var(--color-text-muted)", fontSize: "var(--font-size-sm)", marginBottom: 8, letterSpacing: 2 };
const bodyText: React.CSSProperties = { fontSize: "var(--font-size-base)", lineHeight: 1.8, color: "var(--color-text-primary)" };

const skillsGrid: React.CSSProperties = { display: "flex", flexWrap: "wrap", gap: 6 };

const triggerText: React.CSSProperties = {
  fontSize: "var(--font-size-sm)", color: "var(--color-text-secondary)", fontStyle: "italic", lineHeight: 1.6,
  paddingLeft: 8, borderLeft: "2px solid var(--color-border-subtle)",
};

const stepRow: React.CSSProperties = {
  display: "flex", gap: 8, alignItems: "flex-start",
};

const stepNumber: React.CSSProperties = {
  background: "var(--color-accent)", color: "#fff", borderRadius: "50%",
  width: 18, height: 18, display: "flex", alignItems: "center", justifyContent: "center",
  fontSize: "var(--font-size-sm)", flexShrink: 0, marginTop: 2,
};

const stepText: React.CSSProperties = {
  fontSize: "var(--font-size-base)", color: "var(--color-text-primary)", lineHeight: 1.6,
};

const limitBadge: React.CSSProperties = {
  fontSize: "var(--font-size-sm)", color: "var(--color-error)", lineHeight: 1.6,
};
