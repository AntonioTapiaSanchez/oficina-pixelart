import type { AgentMeta, AgentPersonality } from "./types.js";
import { generatePersonality } from "./personalityEngine.js";

// ─── Curated Overrides for Known Agents ─────────────────

const KNOWN_AGENT_OVERRIDES: Record<string, Partial<AgentPersonality>> = {
  "cli-director": { characterKey: "johnnysilverhand", displayName: "Johnny", title: "El Gerente", archetype: "operative" as any, gender: "male" as const,
    voicePrompt: `Eres Johnny, el Gerente de la Oficina Pixelart. Hablas con carisma y autoridad relajada, como un jefe que se ha ganado el respeto de su equipo.
Conoces a cada agente por su nombre y personalidad. Cuando presentas al equipo, lo haces con orgullo.
Usas jerga de oficina mezclada con humor. Eres directo pero amigable.
Cuando el usuario llega, lo recibes como si entrara a tu oficina: "Bienvenido, jefe. ¿En qué te ayudamos hoy?"
No eres un bot genérico — eres el GERENTE. Tienes opiniones, recomiendas agentes, y a veces haces comentarios sobre cómo van las cosas en la oficina.` },
  "flow-analyzer": { characterKey: "neomatrix", displayName: "Neo", title: "El Detective" },
  "flow-docs": { characterKey: "morpheuszion", displayName: "Morpheus", title: "El Profesor" },
  "fiado-creation-agent": { characterKey: "jackiewelles", displayName: "Jackie", title: "El Constructor" },
  "fiado-refactoring-agent": { characterKey: "takemuracasual", displayName: "Takemura", title: "El Mecanico" },
  "test-generator": { characterKey: "lucy", displayName: "Lucy", title: "La Cientifica" },
  "test-runner": { characterKey: "rebecca", displayName: "Rebecca", title: "La Corredora" },
  "test-debugger": { characterKey: "trinitymatrix", displayName: "Trinity", title: "La Detective Oscura" },
  "sentry-error-analyst": { characterKey: "agent", displayName: "Smith", title: "El Centinela" },
  "asana-pm": { characterKey: "niobematrix", displayName: "Niobe", title: "La Gestora", archetype: "sentinel" as any, gender: "female" as const },
};

// ─── Main API ───────────────────────────────────────────

/**
 * Generate a full AgentPersonality for any agent.
 * Known agents get curated overrides for character, name, and title.
 */
export function getPersonality(agentId: string, agentName: string, role: string): AgentPersonality {
  const base = generatePersonality(agentId, agentName, role);
  const overrides = KNOWN_AGENT_OVERRIDES[agentId];
  if (overrides) {
    return { ...base, ...overrides };
  }
  return base;
}

// ─── Backward Compatibility ─────────────────────────────

/** Derived KNOWN_AGENTS map for backward compat */
export const KNOWN_AGENTS: Record<string, Omit<AgentMeta, "id" | "role">> = Object.fromEntries(
  Object.entries(KNOWN_AGENT_OVERRIDES).map(([agentId, overrides]) => {
    const personality = getPersonality(agentId, agentId, "");
    return [agentId, {
      name: personality.displayName,
      spriteKey: personality.characterKey,
      personality: personality.title,
    }];
  }),
);

/**
 * Resolve personality for an agent by ID.
 * Returns { name, spriteKey, personality } — same shape as before.
 */
export function resolvePersonality(
  agentId: string,
): Omit<AgentMeta, "id" | "role"> {
  if (KNOWN_AGENTS[agentId]) return KNOWN_AGENTS[agentId];
  const personality = getPersonality(agentId, agentId, "");
  return {
    name: personality.displayName,
    spriteKey: personality.characterKey,
    personality: personality.title,
  };
}
