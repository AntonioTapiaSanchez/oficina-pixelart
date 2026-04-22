import Anthropic from "@anthropic-ai/sdk";

// ─── Types ────────────────────────────────────────────

type Situation =
  | "idle"
  | "working"
  | "success"
  | "failure"
  | "waiting_input"
  | "peek"
  | "greeting"
  | "delegating";

interface PhraseResult {
  phrase: string;
  cached: boolean;
}

interface CacheEntry {
  phrase: string;
  timestamp: number;
}

// ─── Constants ────────────────────────────────────────

const CACHE_TTL_MS = 30 * 1000; // 30 seconds — short so agents keep talking fresh
const RATE_LIMIT_MS = 15 * 1000; // 15 seconds per agent — allow frequent speech
const MODEL = "claude-haiku-4-5-20251001";

const SITUATION_DESCRIPTIONS: Record<Situation, string> = {
  idle: "No tienes trabajo asignado, estas esperando",
  working: "Estas trabajando en una tarea, concentrado",
  success: "Acabas de terminar una tarea exitosamente",
  failure: "Algo salio mal en tu tarea",
  waiting_input: "Necesitas aprobacion del usuario para continuar",
  peek: "Ves al usuario trabajando en el panel",
  greeting: "El usuario acaba de abrir tu perfil",
  delegating: "El Director te esta asignando una nueva tarea",
};

const FALLBACK_PHRASES: Record<Situation, string> = {
  idle: "Esperando ordenes...",
  working: "Trabajando...",
  success: "Listo!",
  failure: "Algo salio mal...",
  waiting_input: "Necesito tu ayuda",
  peek: "Por aqui...",
  greeting: "Hola jefe!",
  delegating: "Entendido, en ello",
};

// ─── State ────────────────────────────────────────────

const phraseCache = new Map<string, CacheEntry>();
const lastCallTime = new Map<string, number>();

let client: Anthropic | null = null;

function getClient(): Anthropic | null {
  if (!process.env.ANTHROPIC_API_KEY) return null;
  if (!client) {
    client = new Anthropic();
  }
  return client;
}

// ─── Cache helpers ────────────────────────────────────

function cacheKey(agentId: string, situation: string): string {
  return `${agentId}::${situation}`;
}

function getCached(agentId: string, situation: string): string | null {
  const key = cacheKey(agentId, situation);
  const entry = phraseCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.timestamp > CACHE_TTL_MS) {
    phraseCache.delete(key);
    return null;
  }
  return entry.phrase;
}

function setCache(agentId: string, situation: string, phrase: string): void {
  const key = cacheKey(agentId, situation);
  phraseCache.set(key, { phrase, timestamp: Date.now() });
}

// ─── Rate limiting ────────────────────────────────────

function isRateLimited(agentId: string): boolean {
  const last = lastCallTime.get(agentId);
  if (!last) return false;
  return Date.now() - last < RATE_LIMIT_MS;
}

function recordCall(agentId: string): void {
  lastCallTime.set(agentId, Date.now());
}

// ─── Main export ──────────────────────────────────────

export async function generatePhrase(
  agentId: string,
  voicePrompt: string,
  situation: string,
): Promise<PhraseResult> {
  const sit = situation as Situation;

  // Check cache first
  const cached = getCached(agentId, sit);
  if (cached) {
    return { phrase: cached, cached: true };
  }

  // If no API key or rate limited, return fallback
  const anthropic = getClient();
  if (!anthropic || isRateLimited(agentId)) {
    const fallback = FALLBACK_PHRASES[sit] || FALLBACK_PHRASES.idle;
    return { phrase: fallback, cached: false };
  }

  // Call the LLM
  try {
    recordCall(agentId);

    const response = await anthropic.messages.create({
      model: MODEL,
      max_tokens: 60,
      system: `${voicePrompt}\n\nResponde SOLO en español. Maximo 10 palabras. Sin comillas. Sin emojis. Se creativo y nunca repitas la misma frase. Muestra tu personalidad unica.`,
      messages: [
        { role: "user", content: SITUATION_DESCRIPTIONS[sit] || SITUATION_DESCRIPTIONS.idle },
      ],
    });

    const textBlock = response.content.find((b) => b.type === "text");
    const phrase = textBlock ? textBlock.text.trim() : FALLBACK_PHRASES[sit] || FALLBACK_PHRASES.idle;

    setCache(agentId, sit, phrase);
    return { phrase, cached: false };
  } catch (err) {
    console.error(`[phraseGenerator] LLM call failed for ${agentId}:`, err);
    const fallback = FALLBACK_PHRASES[sit] || FALLBACK_PHRASES.idle;
    return { phrase: fallback, cached: false };
  }
}
