import { readFile, writeFile, mkdir, readdir, unlink, access } from "node:fs/promises";
import { join } from "node:path";
import matter from "gray-matter";

// ─── Types ───────────────────────────────────────────────

export interface WorkspaceSection {
  id: string;
  label: string;
  auto: boolean;
  trigger?: string;  // When to save to this section (injected into agent prompt)
}

export interface WorkspaceMeta {
  agentType: string;
  createdAt: string;
  lastUpdated: string;
  sections: WorkspaceSection[];
}

export interface WorkspaceArtifact {
  fileName: string;
  title: string;
  type: string;
  date: string;
  agent: string;
  session?: string;
  trigger?: string;
  content: string;
}

export type AgentCategory = "Debugging" | "Testing" | "Desarrollo" | "Analisis" | "General";

// ─── Constants ───────────────────────────────────────────

const WORKSPACE_BASE = ".claude/oficina/workspaces";

// ─── Cache (TTL-based, invalidated on writes) ───────────
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

interface CacheEntry<T> {
  data: T;
  timestamp: number;
}

const wsContextCache = new Map<string, CacheEntry<string>>();
const wsMetaCache = new Map<string, CacheEntry<WorkspaceMeta | null>>();
const wsStatsCache = new Map<string, CacheEntry<Record<string, number>>>();

function getCached<T>(cache: Map<string, CacheEntry<T>>, key: string): T | undefined {
  const entry = cache.get(key);
  if (entry && Date.now() - entry.timestamp < CACHE_TTL_MS) return entry.data;
  if (entry) cache.delete(key);
  return undefined;
}

function setCache<T>(cache: Map<string, CacheEntry<T>>, key: string, data: T): void {
  cache.set(key, { data, timestamp: Date.now() });
}

/** Invalidate all caches for an agent (call after workspace writes) */
export function invalidateWorkspaceCache(agentType?: string): void {
  if (agentType) {
    for (const key of [...wsContextCache.keys(), ...wsMetaCache.keys(), ...wsStatsCache.keys()]) {
      if (key.includes(agentType)) {
        wsContextCache.delete(key);
        wsMetaCache.delete(key);
        wsStatsCache.delete(key);
      }
    }
  } else {
    wsContextCache.clear();
    wsMetaCache.clear();
    wsStatsCache.clear();
  }
}

const DEFAULT_SECTIONS: Record<AgentCategory, WorkspaceSection[]> = {
  Analisis: [
    { id: "reports", label: "Reportes", auto: true, trigger: "SIEMPRE al finalizar una tarea — guarda el reporte completo con resultados y recomendaciones" },
    { id: "flows", label: "Flujos", auto: true, trigger: "Cuando analices o documentes un flujo — guarda el diagrama, pasos, y variaciones descubiertas" },
    { id: "references", label: "Referencias", auto: true, trigger: "Cuando descubras archivos clave, endpoints, o recursos externos relevantes para consultas futuras" },
    { id: "notes", label: "Notas", auto: true, trigger: "Cuando descubras patrones, anomalias, o informacion util que no encaje en las otras secciones" },
    { id: "sessions", label: "Sesiones", auto: true, trigger: "AUTOMÁTICO — el sistema guarda un digest estructurado al finalizar cada sesión de trabajo" },
  ],
  Testing: [
    { id: "reports", label: "Reportes", auto: true, trigger: "SIEMPRE al finalizar una ejecucion de tests — guarda resultados con pass/fail counts y detalles de fallos" },
    { id: "test-plans", label: "Planes de prueba", auto: true, trigger: "Cuando generes o actualices un plan de pruebas — guarda la estrategia, flows cubiertos, y prioridades" },
    { id: "coverage", label: "Cobertura", auto: true, trigger: "Despues de cada sesion de tests — actualiza el snapshot de cobertura con flows cubiertos vs pendientes" },
    { id: "notes", label: "Notas", auto: true, trigger: "Cuando descubras tests flakey, configuraciones problematicas, o tips de ejecucion" },
    { id: "sessions", label: "Sesiones", auto: true, trigger: "AUTOMÁTICO — el sistema guarda un digest estructurado al finalizar cada sesión de trabajo" },
  ],
  Debugging: [
    { id: "reports", label: "Reportes", auto: true, trigger: "SIEMPRE al finalizar una investigacion — guarda el diagnostico completo con evidencia y recomendacion" },
    { id: "incidents", label: "Incidentes", auto: true, trigger: "Cuando el error tenga gravedad ALTA o CRITICA, o sea recurrente (2+ ocurrencias) — crea entrada con cronologia" },
    { id: "root-causes", label: "Causas raíz", auto: true, trigger: "Cuando identifiques una causa raiz confirmada — documentala con categoria (API, sesion, UI, crypto, etc.)" },
    { id: "notes", label: "Notas", auto: true, trigger: "Cuando descubras patrones de error, workarounds efectivos, o endpoints inconsistentes" },
    { id: "sessions", label: "Sesiones", auto: true, trigger: "AUTOMÁTICO — el sistema guarda un digest estructurado al finalizar cada sesión de trabajo" },
  ],
  Desarrollo: [
    { id: "reports", label: "Reportes", auto: true, trigger: "SIEMPRE al finalizar una tarea — guarda resumen con archivos creados/modificados y patron aplicado" },
    { id: "artifacts", label: "Artefactos", auto: true, trigger: "Cuando crees codigo reutilizable, templates, o snippets que sirvan como referencia para futuras tareas" },
    { id: "patterns", label: "Patrones", auto: true, trigger: "Cuando descubras un patron arquitectonico nuevo del proyecto o documentes un Gold Standard" },
    { id: "notes", label: "Notas", auto: true, trigger: "Cuando descubras convenciones no documentadas, decisiones de diseno, o lecciones aprendidas" },
    { id: "sessions", label: "Sesiones", auto: true, trigger: "AUTOMÁTICO — el sistema guarda un digest estructurado al finalizar cada sesión de trabajo" },
  ],
  General: [
    { id: "reports", label: "Reportes", auto: true, trigger: "SIEMPRE al finalizar una tarea — guarda el resultado con resumen y artefactos generados" },
    { id: "artifacts", label: "Artefactos", auto: true, trigger: "Cuando generes documentacion, tipos, configuraciones, o cualquier artefacto reutilizable" },
    { id: "references", label: "Referencias", auto: true, trigger: "Cuando descubras recursos externos, endpoints, o documentacion relevante para consultas futuras" },
    { id: "notes", label: "Notas", auto: true, trigger: "Cuando descubras patrones o informacion util que no encaje en las otras secciones" },
    { id: "sessions", label: "Sesiones", auto: true, trigger: "AUTOMÁTICO — el sistema guarda un digest estructurado al finalizar cada sesión de trabajo" },
  ],
};

// ─── Helpers ─────────────────────────────────────────────

function workspacePath(projectPath: string, agentType: string): string {
  return join(projectPath, WORKSPACE_BASE, agentType);
}

function metaPath(projectPath: string, agentType: string): string {
  return join(workspacePath(projectPath, agentType), "_meta.json");
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

// ─── Categorization ──────────────────────────────────────

export function categorizeAgent(agentId: string): AgentCategory {
  const id = agentId.toLowerCase();

  // Debugging must be checked before Testing because "test-debugger" contains both
  if (id.includes("debug") || id.includes("sentry") || id.includes("error")) return "Debugging";
  if (id.includes("test") || id.includes("runner") || id.includes("spec") || id.includes("e2e")) return "Testing";
  if (id.includes("creat") || id.includes("refactor") || id.includes("build")) return "Desarrollo";
  if (id.includes("analy") || id.includes("flow") || id.includes("doc")) return "Analisis";

  return "General";
}

// ─── Default Sections ────────────────────────────────────

export function getDefaultSections(category: AgentCategory): WorkspaceSection[] {
  return DEFAULT_SECTIONS[category].map((s) => ({ ...s }));
}

// ─── Workspace Init ──────────────────────────────────────

export async function initWorkspace(projectPath: string, agentType: string): Promise<void> {
  const wsPath = workspacePath(projectPath, agentType);
  const mp = metaPath(projectPath, agentType);

  const category = categorizeAgent(agentType);
  const defaultSections = getDefaultSections(category);

  // If _meta.json already exists, migrate: add triggers to sections that lack them
  if (await fileExists(mp)) {
    try {
      const raw = await readFile(mp, "utf-8");
      const existing: WorkspaceMeta = JSON.parse(raw);
      let changed = false;

      for (const section of existing.sections) {
        if (!section.trigger) {
          // Find matching default trigger
          const def = defaultSections.find((d) => d.id === section.id);
          if (def?.trigger) {
            section.trigger = def.trigger;
            changed = true;
          }
        }
      }

      // Add any new default sections that don't exist yet
      for (const def of defaultSections) {
        if (!existing.sections.some((s) => s.id === def.id)) {
          existing.sections.push(def);
          await mkdir(join(wsPath, def.id), { recursive: true });
          changed = true;
        }
      }

      if (changed) {
        existing.lastUpdated = new Date().toISOString();
        await writeFile(mp, JSON.stringify(existing, null, 2));
      }
    } catch {
      // Corrupted meta — will be recreated below
    }
    return;
  }

  // Create workspace root + all section directories
  await mkdir(wsPath, { recursive: true });
  for (const section of defaultSections) {
    await mkdir(join(wsPath, section.id), { recursive: true });
  }

  // Write _meta.json with triggers
  const now = new Date().toISOString();
  const metaData: WorkspaceMeta = {
    agentType,
    createdAt: now,
    lastUpdated: now,
    sections: defaultSections,
  };
  await writeFile(mp, JSON.stringify(metaData, null, 2));
}

// ─── Read Meta ───────────────────────────────────────────

export async function readWorkspaceMeta(projectPath: string, agentType: string): Promise<WorkspaceMeta | null> {
  const cacheKey = `${projectPath}::${agentType}`;
  const cached = getCached(wsMetaCache, cacheKey);
  if (cached !== undefined) return cached;

  try {
    const content = await readFile(metaPath(projectPath, agentType), "utf-8");
    const meta: WorkspaceMeta = JSON.parse(content);
    setCache(wsMetaCache, cacheKey, meta);
    return meta;
  } catch {
    setCache(wsMetaCache, cacheKey, null);
    return null;
  }
}

// ─── List Section Files ──────────────────────────────────

export async function listSectionFiles(
  projectPath: string,
  agentType: string,
  section: string,
): Promise<Array<{ fileName: string; title: string; type: string; date: string; agent: string }>> {
  const sectionDir = join(workspacePath(projectPath, agentType), section);
  try {
    const entries = await readdir(sectionDir);
    const mdFiles = entries.filter((f) => f.endsWith(".md")).sort().reverse();

    const results = [];
    for (const fileName of mdFiles) {
      try {
        const raw = await readFile(join(sectionDir, fileName), "utf-8");
        const { data } = matter(raw);
        results.push({
          fileName,
          title: (data.title as string) || fileName,
          type: (data.type as string) || "unknown",
          date: (data.date as string) || "",
          agent: (data.agent as string) || "",
        });
      } catch {
        // Skip files that can't be parsed
      }
    }
    return results;
  } catch {
    return [];
  }
}

// ─── Read Artifact ───────────────────────────────────────

export async function readArtifact(
  projectPath: string,
  agentType: string,
  section: string,
  fileName: string,
): Promise<WorkspaceArtifact | null> {
  const filePath = join(workspacePath(projectPath, agentType), section, fileName);
  try {
    const raw = await readFile(filePath, "utf-8");
    const { data, content } = matter(raw);
    return {
      fileName,
      title: (data.title as string) || fileName,
      type: (data.type as string) || "unknown",
      date: (data.date as string) || "",
      agent: (data.agent as string) || "",
      session: data.session as string | undefined,
      trigger: data.trigger as string | undefined,
      content: content.trim(),
    };
  } catch {
    return null;
  }
}

// ─── Save Artifact ───────────────────────────────────────

export async function saveArtifact(
  projectPath: string,
  agentType: string,
  section: string,
  title: string,
  type: string,
  content: string,
  extra?: { session?: string; trigger?: string },
): Promise<string> {
  const sectionDir = join(workspacePath(projectPath, agentType), section);
  await mkdir(sectionDir, { recursive: true });

  const date = new Date().toISOString();
  const datePrefix = date.split("T")[0]; // YYYY-MM-DD
  const slug = slugify(title);
  const fileName = `${datePrefix}-${slug}.md`;

  // Build frontmatter data
  const frontmatter: Record<string, string> = {
    type,
    date,
    agent: agentType,
    title,
  };
  if (extra?.session) frontmatter.session = extra.session;
  if (extra?.trigger) frontmatter.trigger = extra.trigger;

  const fileContent = matter.stringify(content, frontmatter);
  await writeFile(join(sectionDir, fileName), fileContent);

  // Update meta lastUpdated
  const meta = await readWorkspaceMeta(projectPath, agentType);
  if (meta) {
    meta.lastUpdated = new Date().toISOString();
    await writeFile(metaPath(projectPath, agentType), JSON.stringify(meta, null, 2));
  }

  // Invalidate caches for this agent
  invalidateWorkspaceCache(agentType);

  return fileName;
}

// ─── Create Section ──────────────────────────────────────

export async function createSection(
  projectPath: string,
  agentType: string,
  sectionId: string,
  label: string,
  trigger?: string,
): Promise<void> {
  const sectionDir = join(workspacePath(projectPath, agentType), sectionId);
  await mkdir(sectionDir, { recursive: true });

  const meta = await readWorkspaceMeta(projectPath, agentType);
  if (meta) {
    // Don't add duplicate sections
    if (!meta.sections.some((s) => s.id === sectionId)) {
      meta.sections.push({ id: sectionId, label, auto: false, trigger });
      meta.lastUpdated = new Date().toISOString();
      await writeFile(metaPath(projectPath, agentType), JSON.stringify(meta, null, 2));
    }
  }
}

// ─── Delete Artifact ─────────────────────────────────────

export async function deleteArtifact(
  projectPath: string,
  agentType: string,
  section: string,
  fileName: string,
): Promise<void> {
  const filePath = join(workspacePath(projectPath, agentType), section, fileName);
  try {
    await unlink(filePath);
  } catch {
    // File may not exist — ignore
  }
}

// ─── Workspace Stats ─────────────────────────────────────

export async function getWorkspaceStats(
  projectPath: string,
  agentType: string,
): Promise<Record<string, number>> {
  const cacheKey = `${projectPath}::${agentType}`;
  const cached = getCached(wsStatsCache, cacheKey);
  if (cached !== undefined) return cached;

  const meta = await readWorkspaceMeta(projectPath, agentType);
  if (!meta) return {};

  const stats: Record<string, number> = {};
  for (const section of meta.sections) {
    const sectionDir = join(workspacePath(projectPath, agentType), section.id);
    try {
      const entries = await readdir(sectionDir);
      stats[section.id] = entries.filter((f) => f.endsWith(".md")).length;
    } catch {
      stats[section.id] = 0;
    }
  }
  setCache(wsStatsCache, cacheKey, stats);
  return stats;
}

// ─── Build Workspace Instructions ────────────────────────

export function buildWorkspaceInstructions(agentType: string, sections: WorkspaceSection[]): string {
  const sectionRows = sections.map((s) => {
    const trigger = s.trigger || "Guarda artefactos relevantes aqui";
    return `| ${s.id}/ | ${s.label} | ${trigger} |`;
  }).join("\n");

  return `## Tu Espacio de Trabajo

Usa \`saveWorkspaceArtifact\` para guardar artefactos y \`listWorkspaceArtifacts\` para ver los existentes.

| Seccion | Nombre | Cuando guardar |
|---------|--------|----------------|
${sectionRows}

**REGLAS DE USO:**
1. **DURANTE el trabajo**: Guarda en la sección apropiada según la tabla cada vez que aplique el trigger. No esperes al final.
2. **AL FINALIZAR**: Guarda SIEMPRE un reporte en "reports" con: resumen, archivos tocados, y resultado. Este es tu entregable principal.
3. Si tu pestaña se cierra sin reporte, tu trabajo se pierde. Guarda temprano y seguido.`;
}

// ─── Build Workspace Context (Index of Existing Artifacts) ──

/**
 * Build a compact index of what the agent has already saved.
 * Injected into agent prompt so it can reference past work.
 * Returns empty string if no artifacts exist.
 */
export async function buildWorkspaceContext(
  projectPath: string,
  agentType: string,
): Promise<string> {
  const cacheKey = `${projectPath}::${agentType}`;
  const cached = getCached(wsContextCache, cacheKey);
  if (cached !== undefined) return cached;

  const meta = await readWorkspaceMeta(projectPath, agentType);
  if (!meta) { setCache(wsContextCache, cacheKey, ""); return ""; }

  const lines: string[] = [];
  let totalArtifacts = 0;

  for (const section of meta.sections) {
    const files = await listSectionFiles(projectPath, agentType, section.id);
    if (files.length === 0) continue;

    totalArtifacts += files.length;
    // Show up to 5 most recent per section
    const recent = files.slice(0, 5);
    const items = recent.map((f) => `  - ${f.title} (${f.date.split("T")[0] || f.date})`).join("\n");
    const extra = files.length > 5 ? ` (+${files.length - 5} más)` : "";
    lines.push(`**${section.label}** (${files.length}${extra}):\n${items}`);
  }

  if (totalArtifacts === 0) { setCache(wsContextCache, cacheKey, ""); return ""; }

  const result = `## Tu trabajo anterior (${totalArtifacts} artefactos)\n\nRevisa tu workspace antes de empezar — puede que ya hayas investigado algo relevante.\n\n${lines.join("\n\n")}`;
  setCache(wsContextCache, cacheKey, result);
  return result;
}

// ─── Sync Workspace From Agent Content ──────────────────

/**
 * Parse workspace sections from an agent .md file content.
 * Looks for markdown tables with section definitions inside
 * "Espacio de Trabajo" or "Workspace" sections.
 *
 * Returns parsed sections or null if none found.
 */
export function parseWorkspaceSections(agentContent: string): WorkspaceSection[] | null {
  // Find workspace section in markdown
  const wsMatch = agentContent.match(/##\s*(?:Espacio de Trabajo|Tu Espacio de Trabajo|Workspace)[^\n]*\n([\s\S]*?)(?=\n##\s|\n#\s|$)/i);
  if (!wsMatch) return null;

  const wsBlock = wsMatch[1];

  // Parse markdown table rows: | id/ | label | trigger |
  // or: | id/ | label | description |
  const rows: WorkspaceSection[] = [];
  const tableRowRegex = /\|\s*`?([a-z][\w-]*)\/?`?\s*\|([^|]+)\|([^|]*)\|/gi;
  let match: RegExpExecArray | null;

  while ((match = tableRowRegex.exec(wsBlock)) !== null) {
    const id = match[1].trim().replace(/\/$/, "");
    const label = match[2].trim();
    const trigger = match[3].trim();

    // Skip header rows
    if (id.toLowerCase() === "seccion" || id.toLowerCase() === "section" || /^-+$/.test(id)) continue;
    if (/^-+$/.test(label)) continue;

    rows.push({
      id,
      label,
      auto: false,
      trigger: trigger || undefined,
    });
  }

  return rows.length > 0 ? rows : null;
}

/**
 * Sync workspace sections from agent .md content to _meta.json.
 * - Adds new sections defined in the agent that don't exist yet
 * - Updates triggers for existing sections
 * - Never removes sections (user may have added custom ones)
 * - Creates directories for new sections
 */
export async function syncWorkspaceFromAgent(
  projectPath: string,
  agentType: string,
  agentContent: string,
): Promise<{ added: string[]; updated: string[] }> {
  const parsed = parseWorkspaceSections(agentContent);
  if (!parsed || parsed.length === 0) {
    // No workspace section in agent — ensure default workspace exists
    await initWorkspace(projectPath, agentType);
    return { added: [], updated: [] };
  }

  const wsPath = workspacePath(projectPath, agentType);
  const mp = metaPath(projectPath, agentType);
  const added: string[] = [];
  const updated: string[] = [];

  // Read or create meta
  let meta = await readWorkspaceMeta(projectPath, agentType);
  if (!meta) {
    // Create fresh workspace with agent-defined sections
    await mkdir(wsPath, { recursive: true });
    for (const section of parsed) {
      await mkdir(join(wsPath, section.id), { recursive: true });
      added.push(section.id);
    }
    const now = new Date().toISOString();
    meta = { agentType, createdAt: now, lastUpdated: now, sections: parsed };
    await writeFile(mp, JSON.stringify(meta, null, 2));
    return { added, updated };
  }

  // Sync: merge agent sections into existing meta
  let changed = false;

  for (const agentSection of parsed) {
    const existing = meta.sections.find((s) => s.id === agentSection.id);
    if (!existing) {
      // New section from agent definition
      meta.sections.push(agentSection);
      await mkdir(join(wsPath, agentSection.id), { recursive: true });
      added.push(agentSection.id);
      changed = true;
    } else if (agentSection.trigger && existing.trigger !== agentSection.trigger) {
      // Update trigger
      existing.trigger = agentSection.trigger;
      updated.push(agentSection.id);
      changed = true;
    }
  }

  if (changed) {
    meta.lastUpdated = new Date().toISOString();
    await writeFile(mp, JSON.stringify(meta, null, 2));
  }

  return { added, updated };
}
