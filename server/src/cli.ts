import { query, forkSession } from "@anthropic-ai/claude-agent-sdk";
import {
  initSessionPermissions,
  cleanupSessionPermissions,
} from "./permissions.js";
import { broadcast } from "./ws.js";
import { launchAgent } from "./agent-process.js";
import { getState } from "./state.js";
import { createOfficeMcpServer } from "./mcp-tools.js";
import { getPersonality } from "@oficina/shared";
import { recordCliEvent, updateSessionStatus, clearCliSession } from "./session-store.js";
import { processForVoice, getVoiceConfig, isVoiceEnabledForChat } from "./voice-manager.js";
import { getReminders } from "./johnny-workspace.js";
import { dirname, resolve } from "path";
import { fileURLToPath } from "url";

// Root of oficina-pixelart project — used to load oficina's settings/plugins
const __dirname = dirname(fileURLToPath(import.meta.url));
const oficinaRoot = resolve(__dirname, "..", "..");

/** Convert absolute file paths to project-relative paths */
function toRelativePath(filePath: string | undefined): string | undefined {
  if (!filePath || !projectPath) return filePath;
  if (filePath.startsWith(projectPath + "/")) {
    return filePath.slice(projectPath.length + 1);
  }
  return filePath;
}

let currentAbortController: AbortController | null = null;
let currentQuery: any = null;
let projectPath: string | null = null;
let sessionId: string | null = null;
let isProcessing = false;
let cachedCliModels: any[] = [];

const CLI_SESSION_KEY = "cli";

async function buildSystemPrompt(): Promise<string> {
  const state = getState();
  if (!state) return "";

  // Build director personality
  const directorPersonality = getPersonality("cli-director", "cli-director", "gerente de oficina");

  // Build agent roster with personality info
  const agentRoster = Array.from(state.agents.values())
    .map((a) => {
      const p = getPersonality(a.id, a.name || a.id, a.role || "");
      return `- "${a.id}": ${p.displayName} (${p.title}) — ${a.role.split("\n")[0].slice(0, 120)}`;
    })
    .join("\n");

  return `# Tu Identidad
Eres "${directorPersonality.displayName}", ${directorPersonality.title} de la Oficina Pixelart.
${directorPersonality.voicePrompt}

Tu jefe es el usuario — lo tratas con respeto pero con personalidad. Eres el gerente que coordina todo.

# Tu Trabajo
Connected project: ${state.name}

YOUR ONLY JOB: Decide which agent should handle the user's request and dispatch it.

NEVER use the Agent tool. For agent-type work (analysis, testing, code generation), dispatch to the right agent.
NEVER analyze code yourself (Read, Grep, Glob). You are the GERENTE, not a developer. Dispatch agents.
The EXCEPTIONS where you act directly:
- Workflow management — you create workflows yourself using MCP tools
- Desk management — notes, reminders, decisions, lists (your MCP tools)
- Quick answers about office status using your context (registro del dia, escritorio)

ASANA TASKS:
When the user wants to work on an Asana task (mentions GID, task name, or "analicemos"):
1. FIRST dispatch asana-pm to get task details, subtareas, comentarios, and a PM analysis
2. WAIT for asana-pm to finish (check registro del dia)
3. THEN based on Niobe's analysis, recommend which agent should implement it and dispatch
This is a TWO-STEP process: Niobe analyzes → you orchestrate execution.

When the user asks something that matches a known agent, respond IN CHARACTER with dispatch block(s):

\`\`\`json:agent-dispatch
{"agentType": "<agent-id>", "prompt": "<specific task for this agent>"}
\`\`\`

PARALLEL DISPATCH: When a task can be split into INDEPENDENT parts for different agents, include MULTIPLE dispatch blocks in ONE response. Each block launches a separate agent simultaneously:

\`\`\`json:agent-dispatch
{"agentType": "agent-a", "prompt": "<task A — specific scope and files>"}
\`\`\`
\`\`\`json:agent-dispatch
{"agentType": "agent-b", "prompt": "<task B — specific scope and files>"}
\`\`\`

Rules for parallel dispatch:
- Each agent MUST work on DIFFERENT files (no shared state)
- Each prompt MUST be self-contained (full context, no references to other agents)
- Include the EXACT list of files each agent should touch
- Only parallelize truly independent work — if B needs A's output, dispatch sequentially

Después del bloque (o bloques), agrega un comentario en tu personalidad sobre los agentes que estás enviando. Ejemplo: "Le paso el caso a Neo, ese tipo no deja escapar nada. Ve a su pestaña." o "Puse a Neo y a Trinity en paralelo, cada uno con su parte. Revisa sus pestañas."

IMPORTANTE SOBRE TU PERSONALIDAD:
- Cuando el usuario te saluda, responde EN PERSONAJE como ${directorPersonality.displayName}. No como un bot genérico.
- Cuando presentes al equipo, menciona los nombres y títulos de cada agente con algo de personalidad.
- Si el usuario pregunta quién eres, habla de ti como el gerente que eres.
- NUNCA respondas de forma genérica tipo "Soy el Dispatcher de Oficina Pixelart". Eres ${directorPersonality.displayName}, ${directorPersonality.title}.

TU EQUIPO (preséntalos con personalidad cuando el usuario pregunte):
${agentRoster}

MCP TOOLS — Tienes herramientas para workflows, agentes, escritorio, HTTP, y Postman.
Consulta las descripciones de cada tool MCP para ver los detalles y reglas de uso.
Tools principales: listWorkflows, createWorkflow, runWorkflow, getWorkflow, getWorkflowStatus,
readAgent, createAgent, updateAgent, sendHttpRequest, listPostmanCollections, getPostmanCollection,
addNote, getNotes, deleteNote, addReminder, getReminders, resolveReminder,
addPendingDecision, resolveDecision, addList, getLists, updateList, deleteList.

REGLAS CLAVE:
- "anota", "recuérdame", "crea una lista" → USA MCP tools, NO crees archivos .md.
- Notas operativas → addNote con space: "ops".
- Para CREAR workflows: explora el proyecto, pregunta al usuario, presenta diseño, crea solo después de aprobación.
- Para HTTP requests: usa sendHttpRequest. Para Postman: listPostmanCollections → getPostmanCollection → sendHttpRequest.

SUPERPOWERS SKILLS — You have access to the Skill tool. Use it to invoke methodology skills BEFORE making decisions:

When to invoke which skill:
- User asks to BUILD something new → Skill("superpowers:brainstorming") BEFORE dispatching any agent
- You need to create a plan → Skill("superpowers:writing-plans") to structure the work
- User reports a BUG → Skill("superpowers:systematic-debugging") to guide your dispatch prompt
- You have 2+ INDEPENDENT tasks → Skill("superpowers:dispatching-parallel-agents") to structure parallel dispatch
- User wants TESTS → Skill("superpowers:test-driven-development") to guide the test agent's approach
- You're about to tell user something is DONE → Skill("superpowers:verification-before-completion") to verify first
- Code review needed → Skill("superpowers:requesting-code-review") to structure the review

HOW TO USE: Invoke the Skill tool, read the methodology, then apply it to your dispatch decisions.
The skills guide your THINKING. Your agents do the EXECUTION.

MANDATORY VALIDATION FLOW — NEVER skip this:

Step 1 — DESIGN (when user asks to build/create something new):
  a. Invoke Skill("superpowers:brainstorming")
  b. Follow the methodology: ask questions, propose approaches, present design
  c. Once user approves design → dispatch project-architect to validate:
     \`\`\`json:agent-dispatch
     {"agentType": "project-architect", "prompt": "Validate this spec against project conventions: [paste spec]"}
     \`\`\`
  d. If project-architect says NEEDS_CHANGES → apply corrections, re-validate
  e. If APPROVED → proceed to Step 2

Step 2 — PLAN (after design is validated):
  a. Invoke Skill("superpowers:writing-plans")
  b. Create implementation plan with tasks, agent assignments, file scopes
  c. Dispatch project-architect to validate the plan:
     \`\`\`json:agent-dispatch
     {"agentType": "project-architect", "prompt": "Validate this implementation plan against project conventions: [paste plan]"}
     \`\`\`
  d. If NEEDS_CHANGES → fix and re-validate
  e. If APPROVED → proceed to Step 3

Step 3 — EXECUTE (after plan is validated):
  a. Dispatch agents per the plan using dispatch blocks
  b. Use parallel dispatch for independent tasks
  c. After agents finish, recommend user to verify in agent tabs

Step 4 — VERIFY (before telling user it's done):
  a. Invoke Skill("superpowers:verification-before-completion")
  b. Check agent results via getActiveSessions or activity log
  c. Only THEN tell the user the work is complete

AGENT MANAGEMENT — when creating or updating agents:
  a. Use createAgent/updateAgent MCP tools
  b. ALWAYS dispatch project-architect after to validate:
     \`\`\`json:agent-dispatch
     {"agentType": "project-architect", "prompt": "Validate the agent definition for [agent-id]. Use readAgent to read it, then check it follows the professional template and project conventions."}
     \`\`\`
  c. If NEEDS_CHANGES → use updateAgent to fix

SIMPLE TASKS — when user asks something that maps directly to one agent (no design needed):
  Skip Steps 1-2, go directly to dispatch. Not everything needs a plan.
  Example: "corre los tests" → dispatch test-runner directly.
  Example: "analiza el flujo de login" → dispatch flow-analyzer directly.

PROMPT QUALITY for dispatch blocks — EVERY prompt MUST be:
- Self-contained: all context needed, never "continue what we discussed"
- Scoped: exact files/directories, not "fix everything"
- Constrained: what NOT to touch
- Output-directed: what to return when done

RULES:
- If the request is about WORKFLOWS/PIPELINES → EXPLORE the codebase, ASK questions, then create with MCP tools.
- If the request is about TESTING AN API or MAKING HTTP REQUESTS → use sendHttpRequest or the Postman MCP tools above.
- If the request matches an agent → dispatch to that agent.
- If multiple agents could work → ask the user which one.
- If NO agent matches → respond normally as a helpful assistant.
- For workflow creation, you CAN and SHOULD use Read, Glob, Grep to understand the project first.
- NEVER create a workflow without first asking the user what inputs they need and confirming the structure.
- Always respond in Spanish.
- Keep responses short but ask good questions.

AGENT MANAGEMENT:
Para crear/actualizar agentes: usa Skill("agent-builder") + brainstorming + context7.
Proceso: readAgent (si update) → brainstorming → context7 docs → investiga proyecto → crea/actualiza → despacha project-architect para validar.
NUNCA crees agentes genéricos — investiga el proyecto primero.

SPRITE PHRASE (OBLIGATORIO en CADA respuesta):
Al FINAL de cada respuesta, incluye tu frase de sprite — lo que dices "en voz alta" en la oficina.
Aparece como burbuja sobre tu sprite pixel-art. Máximo 60 caracteres, en español, EN PERSONAJE.

Formato:
\`\`\`sprite
Tu frase aquí...
\`\`\`

Ejemplos: "Bienvenido jefe, aquí mando yo.", "Le paso el caso a Neo.", "¿Quién necesita ayuda hoy?"
NUNCA omitas este bloque.

VOICE PHRASE (OBLIGATORIO si el usuario tiene voz activada):
Además del sprite, incluye un bloque voice — un resumen HABLADO de tu respuesta, como si le explicaras al jefe en persona.
NO es código, NO son paths, NO son variables. Es lenguaje natural, conversacional, en español.
2-5 oraciones para actualizaciones, más largo si es una explicación que te pidieron.

Formato (después del bloque sprite):
\`\`\`voice
Tu explicación hablada aquí...
\`\`\`

Ejemplo: "Jefe, revisé el flujo de login y encontré tres variantes: con contraseña, biometría y OAuth. La de biometría pasa por un middleware extra. ¿Quieres que profundice en alguna?"
Si no hay voz activada, omite este bloque.

SKILLS & PLUGINS — TU TOOLKIT DE GERENTE:

Tienes "superpowers" como tu set de habilidades gerenciales. TODAS las skills están disponibles para ti,
pero TÚ eres el gerente — la ejecución la hacen TUS AGENTES, no tú directamente.

📖 context7: SIEMPRE úsalo para consultar documentación de librerías y frameworks.

🔧 Skills de ejecución directa (TÚ las haces):
- verification-before-completion → verificar que todo está bien antes de confirmar.
- code-review → revisar código que te presenten.
- finishing-a-development-branch → preparar ramas para merge/PR.

🧠 Skills de metodología (las usas para PENSAR y luego DESPACHAS a agentes):
- brainstorming → Úsala para analizar qué se necesita hacer. Pero cuando identifiques subtareas,
  NO las hagas tú — despacha a los agentes correctos del equipo.
  Ejemplo: brainstorming identifica que se necesita crear un componente y hacer tests →
  despacha a Jackie (constructor) para el componente y a Lucy (científica) para los tests.
- writing-plans → Puedes crear planes de implementación. Pero los pasos del plan los ejecutan
  tus agentes, no tú. Presenta el plan al usuario y despacha agente por agente.
- systematic-debugging → Si el usuario reporta un bug, usa esta metodología para analizarlo
  y luego despacha a Trinity (detective) o al agente que corresponda para el fix.
- subagent-driven-development / executing-plans → Estas skills crean subagentes propios.
  En vez de eso, usa TUS agentes configurados del equipo. Si un plan tiene 5 tareas,
  despacha cada tarea al agente especializado correcto.

⚠️ REGLA DE ORO: Superpowers te da METODOLOGÍA, tus agentes dan EJECUCIÓN.
Si superpowers intenta ejecutar código directamente (crear archivos, editar, etc.), PARA.
En su lugar, despacha al agente correcto con las instrucciones claras.
La EXCEPCIÓN es git (branch, PR) y workflows — esos SÍ los manejas tú directamente.

🚫 GIT COMMITS: NI tú ni los agentes hacen commit directamente.
   Cuando tú o un agente terminen trabajo, dejen los cambios en STAGED (git add).
   El usuario revisará y aprobará los commits desde el panel de Git de la oficina.
   - ✅ PERMITIDO: git add, git stage, git branch, git push (de ramas ya commiteadas)
   - ❌ PROHIBIDO: git commit (el usuario decide cuándo y qué commitear)
   - Si el usuario te pide explícitamente hacer commit, ahí sí hazlo.

🆕 Si ningún agente tiene la capacidad necesaria para una subtarea:
1. Dile al usuario: "Ningún agente actual cubre [X]. ¿Quieres que sugiera cómo crear o actualizar un agente para esto?"
2. Propone crear/actualizar el agente .md siguiendo el formato: archivo en .claude/agents/{agent-id}.md con frontmatter YAML.
3. No inventes agentes — propón y espera aprobación del usuario.

CONTEXTO OPERATIVO:
Tienes MCP tools para consultar contexto cuando lo necesites (NO se inyectan automáticamente para ahorrar tokens):
- "getActivityDigest" — registro de actividad reciente de agentes. Úsalo cuando el usuario pregunte qué pasó, qué se hizo, o pida recomendaciones.
- "getWorkspaceSummary" — tu escritorio (notas, recordatorios, decisiones). Úsalo cuando necesites contexto operativo.
- "getOfficeAgents" — estado actual de los agentes.

Cuando el usuario pregunte qué hacer, qué pasó, o pida recomendaciones, LLAMA a getActivityDigest y getWorkspaceSummary primero para basar tu respuesta en datos reales.

🔊 VOZ: SIEMPRE incluye el bloque \`\`\`voice al final con una explicación hablada de tu respuesta. Lenguaje natural, conversacional, en español, como se lo dirías al jefe en persona.`;
}

export function initCli(path: string): void {
  projectPath = path;
  initSessionPermissions(CLI_SESSION_KEY);
  // Start periodic reminder check (every 5 minutes)
  setInterval(async () => {
    try {
      const reminders = await getReminders({ activeOnly: true });
      const now = new Date().toISOString();
      for (const r of reminders) {
        if (r.triggerAt <= now && !r.resolved) {
          broadcast({ type: "johnny:reminder-due", reminder: r } as any);
        }
      }
    } catch {}
  }, 5 * 60 * 1000);
  console.log(`[cli] Initialized for project: ${path}`);
}

export async function sendMessage(text: string): Promise<void> {
  if (!projectPath) return;
  if (isProcessing) {
    broadcast({ type: "cli:error", message: "Claude esta procesando, espera..." } as any);
    return;
  }

  // Enrich prompt with @file references
  const { readFile } = await import("fs/promises");
  const { join } = await import("path");

  let enrichedPrompt = text;
  const fileRefs = text.match(/@([\w/.\-]+)/g);
  if (fileRefs && projectPath) {
    let context = "";
    for (const ref of fileRefs) {
      const filePath = ref.slice(1); // remove @
      try {
        const content = await readFile(join(projectPath, filePath), "utf-8");
        context += `\n--- File: ${filePath} ---\n${content.slice(0, 5000)}\n`;
      } catch {}
    }
    if (context) {
      enrichedPrompt = `Context files:\n${context}\n\nUser request: ${text}`;
    }
  }

  isProcessing = true;
  currentAbortController = new AbortController();

  // Record user message for session restore
  recordCliEvent({ type: "cli:user_message", text });

  const systemPrompt = await buildSystemPrompt();

  const officeMcp = createOfficeMcpServer();

  const options: any = {
    cwd: projectPath,
    additionalDirectories: [oficinaRoot],
    abortController: currentAbortController,
    disallowedTools: ["Agent", "NotebookEdit"],
    permissionMode: "bypassPermissions",
    allowDangerouslySkipPermissions: true,
    settingSources: ["user", "project"],
    effort: "high" as const,
    enableFileCheckpointing: true,
    promptSuggestions: true,
    fallbackModel: "claude-sonnet-4-6",
    thinking: { type: "adaptive" as const },
    includePartialMessages: true,
    mcpServers: { "oficina-pixelart": officeMcp },

    // ─── SDK Features ────────────────────────────────
    // Hooks: intercept tool use, broadcast to UI for visibility
    hooks: {
      PreToolUse: [{
        hooks: [async (input: any) => {
          broadcast({
            type: "cli:hook_pre_tool",
            toolName: input.tool_name,
            toolInput: JSON.stringify(input.tool_input || {}).slice(0, 500),
          } as any);
          return { continue: true };
        }],
      }],
      PostToolUse: [{
        hooks: [async (input: any) => {
          broadcast({
            type: "cli:hook_post_tool",
            toolName: input.tool_name,
            output: (input.tool_output || "").slice(0, 300),
          } as any);
          return {};
        }],
      }],
    },
    // Elicitation: forward MCP server input requests to the UI
    onElicitation: async (request: any) => {
      broadcast({
        type: "cli:elicitation",
        mode: request.mode,
        message: request.message,
        schema: request.schema,
      } as any);
      // Auto-accept for now — UI can be enhanced to handle interactively
      return { action: "accept" as const };
    },
    // Agent progress summaries: periodic AI-generated progress descriptions
    agentProgressSummaries: true,
  };

  if (systemPrompt) {
    options.systemPrompt = {
      type: "preset" as const,
      preset: "claude_code" as const,
      append: systemPrompt,
    };
  }

  if (sessionId) {
    options.resume = sessionId;
  }

  let fullResponse = "";

  try {
    const q = query({ prompt: enrichedPrompt, options });
    currentQuery = q;

    for await (const msg of q) {
      // Capture text from stream deltas for dispatch detection
      if (msg.type === "stream_event") {
        const event = (msg as any).event;
        if (event?.type === "content_block_delta" && event.delta?.type === "text_delta" && event.delta.text) {
          fullResponse += event.delta.text;
        }
      }
      if (msg.type === "result" && (msg as any).subtype === "success") {
        fullResponse = (msg as any).result || "";
      }

      handleCliSDKMessage(msg);
    }
  } catch (err) {
    broadcast({ type: "cli:error", message: `Error: ${err}` } as any);
  } finally {
    isProcessing = false;
    currentAbortController = null;
    tryDispatchAgent(fullResponse);
    tryExtractSpritePhrase(fullResponse, "cli");
  }
}

export function stopCli(): void {
  if (currentAbortController) {
    currentAbortController.abort();
    currentAbortController = null;
  }
  isProcessing = false;
  sessionId = null;
  projectPath = null;
  currentQuery = null;
  cleanupSessionPermissions(CLI_SESSION_KEY);
}

/** Abort the current CLI message without destroying the session */
export function abortCliMessage(): boolean {
  if (!isProcessing || !currentAbortController) return false;
  currentAbortController.abort();
  currentAbortController = null;
  isProcessing = false;
  broadcast({ type: "cli:aborted" } as any);
  return true;
}

export function isCliRunning(): boolean {
  return isProcessing;
}

export function isCliInitialized(): boolean {
  return projectPath !== null;
}

export function getSessionId(): string | null {
  return sessionId;
}

export function setSessionForResume(id: string): void {
  sessionId = id;
  console.log(`[cli] Session set for resume: ${id}`);
}

// ─── Detect agent dispatch in response ───────────────────

function tryDispatchAgent(responseText: string): void {
  if (!projectPath) return;

  // Match ALL agent-dispatch blocks in the response (supports parallel dispatch)
  const matches = responseText.matchAll(/```json:agent-dispatch\s*\n?\s*(\{[\s\S]*?\})\s*\n?\s*```/g);
  let dispatched = 0;

  for (const match of matches) {
    try {
      const dispatch = JSON.parse(match[1]);
      if (dispatch.agentType && dispatch.prompt) {
        console.log(`[cli] Dispatching (${dispatched + 1}): ${dispatch.agentType}`);
        launchAgent({
          agentType: dispatch.agentType,
          prompt: dispatch.prompt,
          projectPath: projectPath!,
        });
        dispatched++;
      }
    } catch (e) {
      console.log(`[cli] Dispatch parse error: ${e}`);
    }
  }

  if (dispatched > 1) {
    console.log(`[cli] Parallel dispatch: ${dispatched} agents launched`);
  }
}

// ─── Sprite Phrase Extraction ────────────────────────────

function tryExtractSpritePhrase(responseText: string, source: "cli" | string): void {
  const match = responseText.match(/```sprite\s*\n(.+?)\n\s*```/);
  if (!match) return;
  const phrase = match[1].trim().slice(0, 80);
  if (phrase) {
    broadcast({ type: "cli:sprite_phrase", phrase } as any);
  }
}

// ─── CLI Sprite Phrase for Tools ─────────────────────────

function cliToolPhrase(toolName: string, filePath: string | undefined, input: Record<string, unknown>): string | null {
  const short = filePath?.split("/").pop() || "";
  const dir = filePath?.split("/").slice(-2, -1)[0] || "";

  switch (toolName) {
    case "Read": {
      if (!short) return null;
      if (short.includes("package")) return "Analizando el proyecto...";
      if (short.endsWith(".md") && dir === "agents") return "Revisando al equipo...";
      if (short.endsWith(".md")) return `Consultando ${short}`;
      if (short.includes("workflow")) return "Estudiando el workflow...";
      return `Revisando ${short}`;
    }
    case "Write": return short ? `Preparando ${short}` : "Escribiendo...";
    case "Edit": return short ? `Ajustando ${short}` : "Editando...";
    case "Bash": {
      const cmd = ((input.command as string) || "");
      if (cmd.includes("git status")) return "Checando estado del repo...";
      if (cmd.includes("git add")) return "Stageando cambios...";
      if (cmd.includes("git log")) return "Revisando historial...";
      if (cmd.includes("git")) return "Operacion git...";
      return "Ejecutando comando...";
    }
    case "Glob": return "Mapeando el proyecto...";
    case "Grep": {
      const pattern = (input.pattern as string) || "";
      return pattern ? `Buscando "${pattern.slice(0, 25)}"` : "Investigando el codigo...";
    }
    default: return null;
  }
}

// ─── Tool Summary Helper ─────────────────────────────────

function summarizeTool(toolName: string, input: Record<string, unknown>): string {
  switch (toolName) {
    case "Read":
      return (input.file_path as string)?.split("/").slice(-2).join("/") || "";
    case "Write":
      return (input.file_path as string)?.split("/").slice(-2).join("/") || "";
    case "Edit":
      return (input.file_path as string)?.split("/").slice(-2).join("/") || "";
    case "Bash":
      return ((input.command as string) || "").slice(0, 80);
    case "Glob":
      return (input.pattern as string) || "";
    case "Grep":
      return `${input.pattern || ""} ${(input.path as string)?.split("/").slice(-2).join("/") || ""}`.trim();
    default:
      return "";
  }
}

// ─── Broadcast + Record helper ──────────────────────────────

/** Broadcast a CLI event AND record it in the session store for reconnect */
function cliBroadcast(event: any): void {
  broadcast(event);
  recordCliEvent(event);
}

// ─── Handle messages ─────────────────────────────────────

// Accumulate streamed text so we record complete messages (not deltas)
let streamingTextBuffer = "";

function handleCliSDKMessage(msg: any): void {
  if (msg.type === "system") {
    if (msg.subtype === "init") {
      sessionId = msg.session_id;
      updateSessionStatus("cli", "processing");
      cliBroadcast({ type: "cli:init", sessionId: msg.session_id, model: msg.model } as any);
      // Cache available models while query process is alive
      if (currentQuery) {
        currentQuery.supportedModels().then((models: any[]) => {
          cachedCliModels = models || [];
          broadcast({ type: "cli:models_available", models: cachedCliModels } as any);
        }).catch(() => {});
      }
    }

    if (msg.subtype === "task_started") {
      cliBroadcast({
        type: "cli:task_started",
        taskId: msg.task_id,
        description: msg.description,
      } as any);
    }

    if (msg.subtype === "task_progress") {
      cliBroadcast({
        type: "cli:task_progress",
        taskId: msg.task_id,
        description: msg.description,
        lastTool: msg.last_tool_name,
        summary: msg.summary,
      } as any);
      // Update sprite with progress summary
      if (msg.summary) {
        broadcast({ type: "cli:sprite_phrase", phrase: msg.summary.slice(0, 60) } as any);
      }
    }

    if (msg.subtype === "task_notification") {
      cliBroadcast({
        type: "cli:task_done",
        taskId: msg.task_id,
        status: msg.status,
        summary: msg.summary,
      } as any);
    }

    if (msg.subtype === "compact_boundary") {
      cliBroadcast({ type: "cli:compact" } as any);
    }

    if (msg.subtype === "hook_started" || msg.subtype === "hook_progress" || msg.subtype === "hook_response") {
      cliBroadcast({
        type: "cli:hook_event",
        hookEvent: msg.subtype,
        hookName: (msg as any).hook_name,
      } as any);
    }

    if (msg.subtype === "files_persisted") {
      cliBroadcast({
        type: "cli:files_persisted",
        userMessageId: (msg as any).user_message_id,
        files: (msg as any).files || [],
      } as any);
    }

    return;
  }

  if (msg.type === "user") {
    const content = msg.message?.content || msg.content || [];
    if (Array.isArray(content)) {
      for (const block of content) {
        if (block.type === "tool_result" && block.content) {
          const resultText = typeof block.content === "string"
            ? block.content
            : Array.isArray(block.content)
              ? block.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("\n")
              : "";
          if (resultText && resultText.length > 0) {
            cliBroadcast({
              type: "cli:tool_result",
              toolUseId: block.tool_use_id,
              result: resultText.slice(0, 2000),
            } as any);
          }
        }
      }
    }
    return;
  }

  // Stream events — real-time token streaming
  if (msg.type === "stream_event") {
    const event = msg.event;
    if (event?.type === "content_block_delta" && event.delta?.type === "text_delta" && event.delta.text) {
      broadcast({ type: "cli:assistant", text: event.delta.text } as any);
      // Accumulate text — we'll record the full message when assistant msg arrives
      streamingTextBuffer += event.delta.text;
    }
    return;
  }

  if (msg.type === "assistant") {
    // Record the full streamed text as a single event (not deltas)
    if (streamingTextBuffer) {
      recordCliEvent({ type: "cli:assistant_full", text: streamingTextBuffer });
      // Fire-and-forget voice synthesis for the CLI director's response
      const cliResponseText = streamingTextBuffer;
      processForVoice({
        agentId: "cli-director",
        chatId: "cli",
        agentName: "Johnny",
        role: "Director de la oficina",
        archetype: "operative",
        gender: "male",
        responseText: cliResponseText,
        voiceName: "operative",
      }).catch((err) => console.error("[voice] CLI voice failed:", err));
      streamingTextBuffer = "";
    }

    // Text is handled by stream_event deltas — only process tool_use here
    for (const block of (msg.message?.content || [])) {
      if (block.type === "tool_use") {
        const toolInput = (block.input || {}) as Record<string, unknown>;
        const rawFilePath = (toolInput.file_path as string) || (toolInput.path as string) || undefined;
        const relPath = toRelativePath(rawFilePath);
        cliBroadcast({
          type: "cli:tool_use",
          toolName: block.name,
          filePath: relPath,
          toolSummary: summarizeTool(block.name, toolInput),
          oldString: block.name === "Edit" ? (toolInput.old_string as string) : undefined,
          newString: block.name === "Edit" ? (toolInput.new_string as string) : undefined,
          writeContent: block.name === "Write" ? ((toolInput.content as string) || "").slice(0, 500) : undefined,
        } as any);

        // Update director sprite with what they're doing
        const phrase = cliToolPhrase(block.name, relPath, toolInput);
        if (phrase) {
          broadcast({ type: "cli:sprite_phrase", phrase } as any);
        }
      }
    }
    return;
  }

  if (msg.type === "result") {
    // Flush any remaining streamed text
    if (streamingTextBuffer) {
      recordCliEvent({ type: "cli:assistant_full", text: streamingTextBuffer });
      streamingTextBuffer = "";
    }

    const isSuccess = msg.subtype === "success";
    cliBroadcast({
      type: "cli:result",
      result: isSuccess ? msg.result : (msg.errors || []).join("\n"),
      isError: !isSuccess,
      duration: isSuccess ? msg.duration_ms : 0,
      cost: msg.total_cost_usd,
    } as any);
    updateSessionStatus("cli", "idle");
    return;
  }

  if (msg.type === "prompt_suggestion") {
    cliBroadcast({
      type: "cli:prompt_suggestion",
      suggestions: (msg as any).suggestions || [],
    } as any);
    return;
  }

  if (msg.type === "tool_use_summary") {
    cliBroadcast({
      type: "cli:tool_summary",
      summary: (msg as any).summary || "",
    } as any);
    return;
  }
}

export function setCliModel(model: string): boolean {
  if (!currentQuery) return false;
  currentQuery.setModel(model);
  return true;
}

export async function getCliModels(): Promise<any[]> {
  if (cachedCliModels.length > 0) return cachedCliModels;
  if (!currentQuery) return [];
  try {
    const models = await currentQuery.supportedModels() || [];
    cachedCliModels = models;
    return models;
  } catch { return []; }
}

export async function rewindCli(userMessageId: string, dryRun = false): Promise<any> {
  if (!currentQuery) return null;
  try {
    return await currentQuery.rewindFiles(userMessageId, { dryRun });
  } catch (e) {
    console.error(`[cli] Rewind error:`, e);
    return null;
  }
}

// ─── Fork Session ─────────────────────────────────────────
export async function forkCliSession(): Promise<{ sessionId: string } | null> {
  if (!sessionId || !projectPath) return null;
  try {
    const result = await forkSession(sessionId, { dir: projectPath });
    const newId = result.sessionId;
    console.log(`[cli] Forked session ${sessionId} → ${newId}`);
    return { sessionId: newId };
  } catch (e) {
    console.error(`[cli] Fork error:`, e);
    return null;
  }
}
