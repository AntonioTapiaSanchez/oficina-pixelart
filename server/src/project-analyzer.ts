import { readdir, readFile, access } from "fs/promises";
import { join, extname } from "path";

// ─── Analyze a project to recommend agents ───────────────

export interface ProjectAnalysis {
  name: string;
  path: string;
  hasClaudeDir: boolean;
  hasAgents: boolean;
  hasOfficeConfig: boolean;
  agentCount: number;
  techStack: TechStackInfo;
  structure: ProjectStructure;
  recommendations: AgentRecommendation[];
}

export interface TechStackInfo {
  languages: string[];
  frameworks: string[];
  testing: string[];
  tools: string[];
}

export interface ProjectStructure {
  hasTests: boolean;
  hasSrc: boolean;
  hasE2E: boolean;
  hasCI: boolean;
  hasDocs: boolean;
  screenCount: number;
  componentCount: number;
  totalFiles: number;
}

export interface AgentRecommendation {
  id: string;
  name: string;
  reason: string;
  priority: "essential" | "recommended" | "optional";
  category: string;
}

export async function analyzeProject(projectPath: string): Promise<ProjectAnalysis> {
  const name = projectPath.split("/").pop() || "proyecto";

  const hasClaudeDir = await dirExists(join(projectPath, ".claude"));
  const hasAgents = await dirExists(join(projectPath, ".claude", "agents"));
  const hasOfficeConfig = await fileExists(join(projectPath, ".claude", "oficina", "config.json"));

  let agentCount = 0;
  if (hasAgents) {
    try {
      const files = await readdir(join(projectPath, ".claude", "agents"));
      agentCount = files.filter((f) => f.endsWith(".md")).length;
    } catch {}
  }

  const techStack = await detectTechStack(projectPath);
  const structure = await analyzeStructure(projectPath);
  const recommendations = generateRecommendations(techStack, structure);

  return {
    name, path: projectPath,
    hasClaudeDir, hasAgents, hasOfficeConfig, agentCount,
    techStack, structure, recommendations,
  };
}

// ─── Tech Stack Detection ────────────────────────────────

async function detectTechStack(projectPath: string): Promise<TechStackInfo> {
  const languages: string[] = [];
  const frameworks: string[] = [];
  const testing: string[] = [];
  const tools: string[] = [];

  // Check package.json
  const pkg = await readJsonSafe(join(projectPath, "package.json"));
  if (pkg) {
    languages.push("TypeScript/JavaScript");
    const allDeps = { ...pkg.dependencies, ...pkg.devDependencies };

    // Frameworks
    if (allDeps["react-native"] || allDeps["expo"]) frameworks.push("React Native");
    if (allDeps["react"] && !allDeps["react-native"]) frameworks.push("React");
    if (allDeps["next"]) frameworks.push("Next.js");
    if (allDeps["vue"]) frameworks.push("Vue");
    if (allDeps["angular"]) frameworks.push("Angular");
    if (allDeps["express"]) frameworks.push("Express");
    if (allDeps["fastify"]) frameworks.push("Fastify");
    if (allDeps["expo"]) frameworks.push("Expo");

    // Testing
    if (allDeps["jest"]) testing.push("Jest");
    if (allDeps["vitest"]) testing.push("Vitest");
    if (allDeps["detox"]) testing.push("Detox (E2E)");
    if (allDeps["cypress"]) testing.push("Cypress");
    if (allDeps["playwright"]) testing.push("Playwright");
    if (allDeps["@testing-library/react"] || allDeps["@testing-library/react-native"]) testing.push("Testing Library");

    // Tools
    if (allDeps["@reduxjs/toolkit"]) tools.push("RTK (Redux Toolkit)");
    if (allDeps["zustand"]) tools.push("Zustand");
    if (allDeps["@sentry/react-native"] || allDeps["@sentry/react"]) tools.push("Sentry");
    if (allDeps["i18next"]) tools.push("i18next");
    if (allDeps["storybook"] || allDeps["@storybook/react"]) tools.push("Storybook");
    if (allDeps["eslint"]) tools.push("ESLint");
    if (allDeps["prettier"]) tools.push("Prettier");
  }

  // Python
  if (await fileExists(join(projectPath, "requirements.txt")) ||
      await fileExists(join(projectPath, "pyproject.toml"))) {
    languages.push("Python");
  }

  // Go
  if (await fileExists(join(projectPath, "go.mod"))) languages.push("Go");

  // Rust
  if (await fileExists(join(projectPath, "Cargo.toml"))) languages.push("Rust");

  return { languages, frameworks, testing, tools };
}

// ─── Structure Analysis ──────────────────────────────────

async function analyzeStructure(projectPath: string): Promise<ProjectStructure> {
  const hasTests = await dirExists(join(projectPath, "__tests__")) ||
    await dirExists(join(projectPath, "tests")) ||
    await dirExists(join(projectPath, "test")) ||
    await dirExists(join(projectPath, "testing"));

  const hasSrc = await dirExists(join(projectPath, "src"));
  const hasE2E = await dirExists(join(projectPath, "e2e")) ||
    await dirExists(join(projectPath, "cypress"));
  const hasCI = await dirExists(join(projectPath, ".github")) ||
    await fileExists(join(projectPath, ".gitlab-ci.yml"));
  const hasDocs = await dirExists(join(projectPath, "docs"));

  let screenCount = 0;
  let componentCount = 0;

  // Count screens
  try {
    screenCount = await countFilesMatching(projectPath, (name) =>
      name.endsWith("Screen.tsx") || name.endsWith("Screen.vue") || name.endsWith("Page.tsx")
    );
  } catch {}

  // Count components
  const compDir = join(projectPath, "src", "components");
  try {
    if (await dirExists(compDir)) {
      const entries = await readdir(compDir, { withFileTypes: true });
      componentCount = entries.filter((e) => e.isDirectory()).length;
    }
  } catch {}

  let totalFiles = 0;
  try {
    totalFiles = await countFilesMatching(projectPath, () => true, 2); // only 2 levels deep
  } catch {}

  return { hasTests, hasSrc, hasE2E, hasCI, hasDocs, screenCount, componentCount, totalFiles };
}

// ─── Generate Recommendations ────────────────────────────

function generateRecommendations(
  tech: TechStackInfo,
  structure: ProjectStructure,
): AgentRecommendation[] {
  const recs: AgentRecommendation[] = [];

  // Testing agents
  if (tech.testing.length > 0 || structure.hasTests) {
    recs.push({
      id: "test-runner",
      name: "Test Runner",
      reason: `Ejecutar y gestionar tests (${tech.testing.join(", ") || "tests detectados"})`,
      priority: "essential",
      category: "Testing",
    });
  }

  if (structure.hasTests || tech.testing.length > 0) {
    recs.push({
      id: "test-generator",
      name: "Test Generator",
      reason: "Generar tests automaticamente para funcionalidad existente",
      priority: "recommended",
      category: "Testing",
    });
  }

  // Analysis agents
  if (structure.screenCount > 2 || tech.frameworks.some((f) => f.includes("React"))) {
    recs.push({
      id: "flow-analyzer",
      name: "Flow Analyzer",
      reason: `Analizar los ${structure.screenCount} screens y mapear flujos de usuario`,
      priority: "recommended",
      category: "Analisis",
    });
  }

  // Development agents
  if (structure.hasSrc) {
    recs.push({
      id: "code-creator",
      name: "Code Creator",
      reason: "Crear nuevos screens, componentes, hooks siguiendo las convenciones del proyecto",
      priority: "recommended",
      category: "Desarrollo",
    });

    recs.push({
      id: "code-refactorer",
      name: "Code Refactorer",
      reason: "Refactorizar codigo existente, separar responsabilidades, aplicar SOLID",
      priority: "optional",
      category: "Desarrollo",
    });
  }

  // Debugging agents
  if (tech.tools.includes("Sentry")) {
    recs.push({
      id: "sentry-analyst",
      name: "Sentry Analyst",
      reason: "Investigar y analizar errores reportados en Sentry",
      priority: "recommended",
      category: "Debugging",
    });
  }

  recs.push({
    id: "bug-debugger",
    name: "Bug Debugger",
    reason: "Investigar bugs, reproducirlos y proponer fixes",
    priority: "recommended",
    category: "Debugging",
  });

  // Documentation
  if (structure.hasDocs || structure.screenCount > 3) {
    recs.push({
      id: "doc-generator",
      name: "Doc Generator",
      reason: "Documentar flujos, APIs, y arquitectura del proyecto",
      priority: "optional",
      category: "Documentacion",
    });
  }

  // Code review
  recs.push({
    id: "code-reviewer",
    name: "Code Reviewer",
    reason: "Revisar codigo por calidad, seguridad, y mejores practicas",
    priority: "optional",
    category: "Calidad",
  });

  // E2E specific
  if (structure.hasE2E || tech.testing.some((t) => t.includes("E2E") || t.includes("Cypress") || t.includes("Playwright"))) {
    recs.push({
      id: "e2e-tester",
      name: "E2E Tester",
      reason: `Ejecutar y gestionar tests end-to-end (${tech.testing.filter((t) => t.includes("E2E") || t.includes("Cypress") || t.includes("Playwright")).join(", ")})`,
      priority: "recommended",
      category: "Testing",
    });
  }

  return recs;
}

// ─── Helpers ─────────────────────────────────────────────

async function dirExists(path: string): Promise<boolean> {
  try { await access(path); return true; } catch { return false; }
}

async function fileExists(path: string): Promise<boolean> {
  try { await access(path); return true; } catch { return false; }
}

async function readJsonSafe(path: string): Promise<any> {
  try {
    const content = await readFile(path, "utf-8");
    return JSON.parse(content);
  } catch { return null; }
}

async function countFilesMatching(
  dir: string,
  predicate: (name: string) => boolean,
  maxDepth = 5,
  currentDepth = 0,
): Promise<number> {
  if (currentDepth > maxDepth) return 0;
  let count = 0;
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name === "node_modules" || entry.name === ".git" || entry.name === "dist") continue;
      if (entry.isDirectory()) {
        count += await countFilesMatching(join(dir, entry.name), predicate, maxDepth, currentDepth + 1);
      } else if (predicate(entry.name)) {
        count++;
      }
    }
  } catch {}
  return count;
}
