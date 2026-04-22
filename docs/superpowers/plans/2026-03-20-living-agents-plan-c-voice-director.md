# Living Agents Plan C: Voice + Director

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give agents their own voice via LLM-generated phrases and establish the Director as the chat global persona.

**Architecture:** Server-side phrase generator endpoint calls Claude Haiku with the agent's voicePrompt to produce short contextual phrases. Caching prevents excessive API calls. Client components fetch phrases asynchronously. The Director persona is configured in the store and its avatar/personality are shown in the chat.

**Tech Stack:** @anthropic-ai/sdk (already installed), Express routes, React

**Spec:** `docs/superpowers/specs/2026-03-20-living-agents-design.md` (Sections 3-4)
**Depends on:** Plan A (personality engine) + Plan B (UI presence) — completed

---

## File Map

### New Files
| File | Responsibility |
|---|---|
| `server/src/phraseGenerator.ts` | LLM phrase generation with caching, rate limiting, fallbacks |

### Modified Files
| File | Changes |
|---|---|
| `server/src/routes.ts` | Add GET /api/office/agent-phrase/:agentId/:situation endpoint |
| `client/src/store.ts` | Add activePhrases cache, directorConfig |
| `client/src/components/AgentPresence.tsx` | Fetch phrases from server instead of hardcoded |
| `client/src/components/AlertCorner.tsx` | Accept async phrase loading |
| `client/src/components/AgentTab.tsx` | Show personality title below agent name |
| `client/src/components/ChatPanel.tsx` | Director name + title display |

---

## Task 1: Phrase Generator (Server)

**Files:**
- Create: `server/src/phraseGenerator.ts`

- [ ] **Step 1: Create the phrase generator module**

```ts
import Anthropic from "@anthropic-ai/sdk";

interface PhraseCache {
  phrase: string;
  timestamp: number;
}

const CACHE_TTL = 5 * 60 * 1000; // 5 minutes
const RATE_LIMIT_MS = 30 * 1000; // 30 seconds between calls per agent
const cache = new Map<string, PhraseCache>();
const lastCallPerAgent = new Map<string, number>();

const SITUATION_DESCRIPTIONS: Record<string, string> = {
  idle: "No tienes trabajo asignado, estas esperando",
  working: "Estas trabajando en una tarea, concentrado",
  success: "Acabas de terminar una tarea exitosamente",
  failure: "Algo salio mal en tu tarea",
  waiting_input: "Necesitas aprobacion del usuario para continuar",
  peek: "Ves al usuario trabajando en el panel",
  greeting: "El usuario acaba de abrir tu perfil",
  delegating: "El Director te esta asignando una nueva tarea",
};

const FALLBACK_PHRASES: Record<string, string> = {
  idle: "Esperando ordenes...",
  working: "Trabajando...",
  success: "Listo!",
  failure: "Algo salio mal...",
  waiting_input: "Necesito tu ayuda",
  peek: "Por aqui...",
  greeting: "Hola jefe!",
  delegating: "Entendido, en ello",
};

export async function generatePhrase(
  agentId: string,
  voicePrompt: string,
  situation: string,
): Promise<{ phrase: string; cached: boolean }> {
  // 1. Check cache
  const cacheKey = `${agentId}:${situation}`;
  const cached = cache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    return { phrase: cached.phrase, cached: true };
  }

  // 2. Check API key
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return { phrase: FALLBACK_PHRASES[situation] || "...", cached: false };
  }

  // 3. Rate limit
  const lastCall = lastCallPerAgent.get(agentId) || 0;
  if (Date.now() - lastCall < RATE_LIMIT_MS) {
    return { phrase: cached?.phrase || FALLBACK_PHRASES[situation] || "...", cached: false };
  }

  // 4. Call LLM
  try {
    const client = new Anthropic({ apiKey });
    lastCallPerAgent.set(agentId, Date.now());

    const description = SITUATION_DESCRIPTIONS[situation] || situation;
    const response = await client.messages.create({
      model: "claude-haiku-4-5-20251001",
      max_tokens: 50,
      system: `${voicePrompt} Responde en espanol en maximo 8 palabras. No uses comillas. Se natural y unico. Solo responde la frase, nada mas.`,
      messages: [{ role: "user", content: `Situacion: ${description}` }],
    });

    const phrase = response.content[0]?.type === "text"
      ? response.content[0].text.trim()
      : FALLBACK_PHRASES[situation] || "...";

    cache.set(cacheKey, { phrase, timestamp: Date.now() });
    return { phrase, cached: false };
  } catch (err) {
    console.error("[phraseGenerator] LLM call failed:", err);
    return { phrase: FALLBACK_PHRASES[situation] || "...", cached: false };
  }
}
```

- [ ] **Step 2: Commit**

```bash
git add server/src/phraseGenerator.ts
git commit -m "feat: add phrase generator with LLM, caching, rate limiting, fallbacks"
```

---

## Task 2: Phrase API Endpoint

**Files:**
- Modify: `server/src/routes.ts`

- [ ] **Step 1: Add the endpoint**

Inside `createRoutes()`, add:

```ts
import { generatePhrase } from "./phraseGenerator.js";
import { getPersonality } from "@oficina/shared";

router.get("/api/office/agent-phrase/:agentId/:situation", async (req, res) => {
  const { agentId, situation } = req.params;

  if (!agentId || !situation) {
    res.status(400).json({ error: "agentId and situation required" });
    return;
  }

  const personality = getPersonality(agentId, agentId, "");
  const result = await generatePhrase(agentId, personality.voicePrompt, situation);
  res.json(result);
});
```

- [ ] **Step 2: Verify server compiles and starts**

- [ ] **Step 3: Commit**

```bash
git add server/src/routes.ts
git commit -m "feat: add GET /api/office/agent-phrase/:agentId/:situation endpoint"
```

---

## Task 3: Client Phrase Fetching

**Files:**
- Modify: `client/src/store.ts`

- [ ] **Step 1: Add activePhrases to store**

```ts
// In store interface:
activePhrases: Record<string, string>;  // key: "agentId:situation" → phrase text
fetchPhrase: (agentId: string, situation: string) => Promise<string>;
```

```ts
// Initial state:
activePhrases: {},

// Action:
fetchPhrase: async (agentId, situation) => {
  const key = `${agentId}:${situation}`;
  const existing = get().activePhrases[key];
  if (existing) return existing;

  try {
    const res = await fetch(`http://localhost:${SERVER_PORT}/api/office/agent-phrase/${agentId}/${situation}`);
    if (!res.ok) return "...";
    const data = await res.json();
    set(s => ({ activePhrases: { ...s.activePhrases, [key]: data.phrase } }));
    return data.phrase;
  } catch {
    return "...";
  }
},
```

Do NOT persist activePhrases.

- [ ] **Step 2: Commit**

```bash
git add client/src/store.ts
git commit -m "feat: add activePhrases cache + fetchPhrase action to store"
```

---

## Task 4: Wire Phrases into AgentPresence

**Files:**
- Modify: `client/src/components/AgentPresence.tsx`

- [ ] **Step 1: Replace hardcoded phrases with fetched phrases**

In the AgentPresence orchestrator, replace the `getQuickPhrase` function with actual phrase fetching:

```ts
const { fetchPhrase } = useOfficeStore.getState();

// When showing AlertCorner:
fetchPhrase(agentId, 'waiting_input').then(phrase => {
  // Update state with fetched phrase
});

// When showing CelebrationToast:
fetchPhrase(agentId, result === 'success' ? 'success' : 'failure').then(phrase => { ... });

// When showing PanelPeek:
fetchPhrase(agentId, 'peek').then(phrase => { ... });
```

Use `useState` to hold the current phrases, fetch in the background, update when received. If no phrase yet, show the personality title as fallback.

- [ ] **Step 2: Commit**

```bash
git add client/src/components/AgentPresence.tsx
git commit -m "feat: AgentPresence fetches LLM phrases for alerts/peeks/toasts"
```

---

## Task 5: Director Configuration

**Files:**
- Modify: `client/src/store.ts`

- [ ] **Step 1: Add Director config to store**

```ts
// In store interface:
directorConfig: {
  characterKey: string;
  displayName: string;
  title: string;
};
```

```ts
// Initial state:
directorConfig: {
  characterKey: "johnnysilverhand",
  displayName: "Johnny",
  title: "Director de Oficina",
},
```

- [ ] **Step 2: Update ChatPanel to show Director name**

In ChatPanel, show the Director's name and title near the companion avatar:

```tsx
const director = useOfficeStore(s => s.directorConfig);
// Near the avatar, add a small label:
<span style={{ fontSize: "var(--font-size-xs)", color: "var(--color-text-muted)" }}>
  {director.displayName}
</span>
```

- [ ] **Step 3: Commit**

```bash
git add client/src/store.ts client/src/components/ChatPanel.tsx
git commit -m "feat: add Director config to store + show name in ChatPanel"
```

---

## Task 6: Polish Agent Identity in UI

**Files:**
- Modify: `client/src/components/AgentTab.tsx`
- Modify: `client/src/components/AgentProfile.tsx`

- [ ] **Step 1: AgentTab — show personality title**

Below the agent name in the header, show the personality title:

```tsx
{personality && (
  <span style={{ fontSize: "var(--font-size-xs)", color: "var(--color-text-muted)", display: "block" }}>
    {personality.title}
  </span>
)}
```

- [ ] **Step 2: AgentProfile — show personality details**

In the header, show the personality displayName and title more prominently:

```tsx
{personality && (
  <>
    <span style={{ color: "var(--color-accent)", fontSize: "var(--font-size-xs)" }}>
      "{personality.displayName}" — {personality.title}
    </span>
  </>
)}
```

- [ ] **Step 3: Commit**

```bash
git add client/src/components/AgentTab.tsx client/src/components/AgentProfile.tsx
git commit -m "feat: show personality title in AgentTab + AgentProfile headers"
```

---

## Task 7: Build Verification

- [ ] **Step 1: Run tests**
```bash
npx vitest run shared/src/personalityEngine.test.ts
```

- [ ] **Step 2: Build**
```bash
npm run build
```

- [ ] **Step 3: Commit if fixes needed**

---

## Summary

| Task | Description | Risk |
|---|---|---|
| 1 | Phrase generator (LLM + cache + fallback) | Medium — API integration |
| 2 | API endpoint | Low |
| 3 | Client phrase fetching | Low |
| 4 | Wire phrases into AgentPresence | Medium — async state |
| 5 | Director configuration | Low |
| 6 | Polish personality display | Low |
| 7 | Build verification | Verification |

**Total: 7 tasks. After Plan C: agents speak with their own LLM-generated voice.**
