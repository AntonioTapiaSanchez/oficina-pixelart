import { readFile } from "fs/promises";
import { join } from "path";
import matter from "gray-matter";

export interface AgentProfile {
  name: string;
  personality: string;
  mood: string;
  skills: string[];
  triggers: string[];
  interactionStyle: string;
  idleThoughts: string[];
  workingThoughts: string[];
  description: string;
  // Rich info extracted from body
  howItWorks: string[];       // step-by-step workflow
  capabilities: string[];     // what it CAN do
  limitations: string[];      // what it should NOT do
  userFlows: string[];        // example user interactions
  dataSourcesUsed: string[];  // files/APIs it reads
}

export async function analyzeAgent(
  projectPath: string,
  agentId: string,
): Promise<AgentProfile> {
  const filePath = join(projectPath, ".claude", "agents", `${agentId}.md`);

  try {
    const raw = await readFile(filePath, "utf-8");
    const { data, content } = matter(raw);
    const description = (data.description || "") as string;
    const body = content || "";

    return {
      name: extractName(agentId, description),
      personality: extractPersonality(body),
      mood: extractMood(body),
      skills: extractSkills(body),
      triggers: extractTriggers(description),
      interactionStyle: extractInteractionStyle(body),
      idleThoughts: generateIdleThoughts(body),
      workingThoughts: generateWorkingThoughts(body),
      description: extractDescription(description, body),
      howItWorks: extractHowItWorks(body),
      capabilities: extractCapabilities(body),
      limitations: extractLimitations(body),
      userFlows: extractUserFlows(body),
      dataSourcesUsed: extractDataSources(body),
    };
  } catch {
    return defaultProfile(agentId);
  }
}

// ─── Extract structured sections from markdown body ──────

function extractName(agentId: string, desc: string): string {
  // Try known patterns
  const patterns = /alias[:\s]*["']?([^"'\n]+)/i;
  const m = desc.match(patterns);
  if (m) return m[1].trim();
  return agentId.split("-").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}

function extractDescription(desc: string, body: string): string {
  // Get the first real sentence from description or body title
  const firstDescLine = desc.split("\n")[0].replace(/^Use this agent (to|when)\s*/i, "").trim();
  if (firstDescLine.length > 20) return firstDescLine;

  // Try from body — first heading or paragraph
  const firstHeading = body.match(/^#\s+(.+)/m);
  if (firstHeading) return firstHeading[1];

  const firstParagraph = body.match(/^(?!#)(.{20,})/m);
  if (firstParagraph) return firstParagraph[1].slice(0, 150);

  return `Agente ${desc.split("\n")[0].slice(0, 100)}`;
}

function extractHowItWorks(body: string): string[] {
  const steps: string[] = [];

  // Look for "FASE" or "MODO" sections
  const faseMatches = body.matchAll(/###?\s*(FASE\s*\d+[^#\n]*)/gi);
  for (const m of faseMatches) {
    steps.push(m[1].trim());
  }

  // Look for "PANTALLA" sections
  const pantallaMatches = body.matchAll(/###?\s*(PANTALLA\s*\d+[^#\n]*)/gi);
  for (const m of pantallaMatches) {
    steps.push(m[1].trim());
  }

  // Look for numbered steps (1. xxx, 2. xxx)
  if (steps.length === 0) {
    const numberedSteps = body.matchAll(/^\s*(\d+)\.\s+(.{10,80})/gm);
    for (const m of numberedSteps) {
      if (steps.length < 8) steps.push(m[2].trim());
    }
  }

  // Look for bullet points under "Process" or "Proceso"
  if (steps.length === 0) {
    const processSection = body.match(/(?:process|proceso|workflow|flujo)[:\s]*\n((?:\s*[-*].+\n?)+)/i);
    if (processSection) {
      const bullets = processSection[1].matchAll(/[-*]\s+(.+)/g);
      for (const b of bullets) {
        if (steps.length < 8) steps.push(b[1].trim());
      }
    }
  }

  return steps;
}

function extractCapabilities(body: string): string[] {
  const caps: string[] = [];
  const lower = body.toLowerCase();

  // Extract from STOP points — these indicate interactive capabilities
  const stopCount = (body.match(/⛔\s*STOP/g) || []).length;
  if (stopCount > 0) caps.push(`${stopCount} puntos de interaccion (te pregunta antes de actuar)`);

  // Extract from mode sections
  if (lower.includes("rntl") && lower.includes("e2e")) caps.push("Maneja tests RNTL y E2E");
  else if (lower.includes("rntl") || lower.includes("jest")) caps.push("Ejecuta tests RNTL (Jest)");
  else if (lower.includes("e2e") || lower.includes("detox")) caps.push("Ejecuta tests E2E (Detox)");

  if (lower.includes("mock")) caps.push("Trabaja con mocks");
  if (lower.includes("capture") || lower.includes("api real")) caps.push("Captura datos de API real");
  if (lower.includes("background") || lower.includes("sub-agent")) caps.push("Ejecuta en background");
  if (lower.includes("flow") && lower.includes("analy")) caps.push("Analiza flujos de usuario");
  if (lower.includes("bifurc") || lower.includes("variation")) caps.push("Detecta bifurcaciones y variaciones");
  if (lower.includes("testid")) caps.push("Agrega testIDs a pantallas");
  if (lower.includes("registry") || lower.includes("registro")) caps.push("Actualiza registros del proyecto");
  if (lower.includes("screen") && lower.includes("creat")) caps.push("Crea pantallas nuevas");
  if (lower.includes("component")) caps.push("Crea componentes");
  if (lower.includes("hook") && lower.includes("creat")) caps.push("Crea hooks");
  if (lower.includes("refactor")) caps.push("Refactoriza codigo existente");
  if (lower.includes("sentry")) caps.push("Consulta errores en Sentry");
  if (lower.includes("worktree")) caps.push("Trabaja en worktree aislado");
  if (lower.includes("history") || lower.includes("historial")) caps.push("Lee y actualiza historial");
  if (lower.includes("paralelo") || lower.includes("parallel")) caps.push("Puede correr en paralelo");

  return caps;
}

function extractLimitations(body: string): string[] {
  const lims: string[] = [];
  const lower = body.toLowerCase();

  // Look for "NEVER" or "NUNCA" patterns
  const neverPatterns = body.matchAll(/(?:NEVER|NUNCA|NO debe|MUST NOT)[:\s]+([^\n.]+)/gi);
  for (const m of neverPatterns) {
    if (lims.length < 5) lims.push(m[1].trim().slice(0, 100));
  }

  // Look for "IMPORTANTE" or "CRITICAL" notes
  if (lims.length === 0) {
    const critPatterns = body.matchAll(/(?:IMPORTANTE|CRITICAL|CRITICO)[:\s]+([^\n]+)/gi);
    for (const m of critPatterns) {
      if (lims.length < 3) lims.push(m[1].trim().slice(0, 100));
    }
  }

  return lims;
}

function extractUserFlows(body: string): string[] {
  const flows: string[] = [];

  // Extract from detection tables (like "Lo que dice el usuario | Nivel | Qué hacer")
  const tableRows = body.matchAll(/\|\s*["']?([^|"']+?)["']?\s*\|\s*([^|]+)\|\s*([^|\n]+)/g);
  for (const row of tableRows) {
    const userSays = row[1].trim();
    const action = row[3].trim();
    if (userSays.length > 5 && userSays.length < 80 && !userSays.includes("---") && !userSays.includes("usuario")) {
      flows.push(`"${userSays}" → ${action}`);
      if (flows.length >= 6) break;
    }
  }

  return flows;
}

function extractDataSources(body: string): string[] {
  const sources: string[] = [];

  // Extract file paths mentioned
  const pathPatterns = body.matchAll(/[`"']([a-zA-Z0-9/_.-]+\.(json|md|ts|tsx))[`"']/g);
  const seen = new Set<string>();
  for (const m of pathPatterns) {
    const path = m[1];
    if (!seen.has(path) && path.length > 5) {
      seen.add(path);
      sources.push(path);
      if (sources.length >= 6) break;
    }
  }

  // Extract Glob patterns
  const globPatterns = body.matchAll(/Glob\s+([^\n]+)/g);
  for (const m of globPatterns) {
    const pattern = m[1].trim();
    if (!seen.has(pattern)) {
      seen.add(pattern);
      sources.push(pattern);
    }
  }

  return sources;
}

function extractSkills(body: string): string[] {
  return extractCapabilities(body);
}

function extractTriggers(description: string): string[] {
  const triggers: string[] = [];
  const userPatterns = /user:\s*['"]([^'"]+)['"]/gi;
  let match;
  while ((match = userPatterns.exec(description)) !== null) {
    triggers.push(match[1].trim());
  }
  return [...new Set(triggers)].slice(0, 6);
}

function extractPersonality(body: string): string {
  const lower = body.toLowerCase();
  const traits: string[] = [];
  if (lower.includes("interactiv") || lower.includes("seleccion")) traits.push("Interactivo");
  if (lower.includes("stop") && lower.includes("esperar")) traits.push("Paciente (espera confirmacion)");
  if (lower.includes("background")) traits.push("Autonomo en background");
  if (lower.includes("parallel") || lower.includes("paralelo")) traits.push("Puede trabajar en paralelo");
  if (lower.includes("fase 1") && lower.includes("fase 2")) traits.push("Metodico (2 fases)");
  if (lower.includes("never") || lower.includes("nunca")) traits.push("Disciplinado (sigue reglas estrictas)");
  return traits.length > 0 ? traits.join(", ") : "Profesional";
}

function extractMood(body: string): string {
  const lower = body.toLowerCase();
  if (lower.includes("run") || lower.includes("ejecut")) return "energetico";
  if (lower.includes("analy") || lower.includes("investig")) return "concentrado";
  if (lower.includes("debug")) return "alerta";
  if (lower.includes("creat") || lower.includes("build")) return "entusiasta";
  if (lower.includes("refactor")) return "reflexivo";
  if (lower.includes("doc")) return "relajado";
  return "neutral";
}

function extractInteractionStyle(body: string): string {
  const lower = body.toLowerCase();
  const stops = (body.match(/⛔\s*STOP/g) || []).length;

  if (stops >= 3) return `Altamente interactivo — ${stops} puntos donde te pregunta antes de continuar`;
  if (stops >= 1) return `Interactivo — ${stops} punto(s) de confirmacion`;
  if (lower.includes("fase 1") && lower.includes("fase 2")) return "Dos fases: primero planifica, luego ejecuta con tu aprobacion";
  if (lower.includes("background")) return "Autonomo — trabaja en background y reporta al terminar";
  return "Estandar — ejecuta y muestra resultados";
}

function generateIdleThoughts(body: string): string[] {
  const lower = body.toLowerCase();
  const thoughts = ["...", "c[_]"];
  if (lower.includes("test") && lower.includes("run")) thoughts.push("VAMOS!", "dame tests!");
  if (lower.includes("test") && lower.includes("generat")) thoughts.push("Eureka!", "cobertura?");
  if (lower.includes("analy")) thoughts.push("hmm...", "sospechoso");
  if (lower.includes("debug")) thoughts.push("algo huele mal", "logs...");
  if (lower.includes("creat")) thoughts.push("algo nuevo?", "♪");
  if (lower.includes("refactor")) thoughts.push("SOLID...", "limpiando");
  if (lower.includes("sentry")) thoughts.push("*beep*", "escaneando");
  if (lower.includes("doc")) thoughts.push("Sabias que?", "organizando");
  return [...new Set(thoughts)];
}

function generateWorkingThoughts(body: string): string[] {
  const thoughts = ["trabajando..."];
  const lower = body.toLowerCase();
  if (lower.includes("test") && lower.includes("run")) thoughts.push("corriendo...", "validando...");
  if (lower.includes("test") && lower.includes("generat")) thoughts.push("generando...", "mock...");
  if (lower.includes("analy")) thoughts.push("analizando...", "mapeando...");
  if (lower.includes("debug")) thoughts.push("investigando...", "reproduciendo...");
  if (lower.includes("creat")) thoughts.push("construyendo...", "creando...");
  if (lower.includes("refactor")) thoughts.push("refactorizando...", "limpiando...");
  return thoughts;
}

function defaultProfile(agentId: string): AgentProfile {
  return {
    name: agentId.split("-").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" "),
    personality: "Profesional", mood: "neutral",
    skills: [], triggers: [], interactionStyle: "Estandar",
    idleThoughts: ["..."], workingThoughts: ["trabajando..."],
    description: `Agente ${agentId}`,
    howItWorks: [], capabilities: [], limitations: [],
    userFlows: [], dataSourcesUsed: [],
  };
}
