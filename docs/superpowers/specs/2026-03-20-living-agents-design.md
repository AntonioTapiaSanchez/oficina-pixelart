# Living Agents — Design Spec

**Date:** 2026-03-20
**Status:** Approved
**Scope:** Give agents visible personality, voice, and presence throughout the UI. Replace current 4 LimeZu characters with 37 Cyberpunk/Matrix characters. Add a personality engine that auto-generates traits for any agent. Introduce "The Director" as the chat global persona. Show agents in context across all panels — subtle but alive.

---

## 1. Character Roster

### 1.1 — Available Characters (37 total)

**Cyberpunk 2077 (14):** jackiewelles, johnnysilverhand, judycasual, judyscuba, panamcasual, panamcasualalt, panamjacket, riverwardcasual, riverwardjacket, rogue, roguejacket, takemuracasual, takemurajacket, tbug

**Cyberpunk Edgerunners (7):** davidmartinez, dorio, faraday, kiwi, lucy, maine, rebecca

**Matrix (16):** agent, agentsmith, agentsmithFREED, ghostmatrix, ghostmatrixALT, ghostzion, morpheusmatrix, morpheuszion, neomatrix, neomatrixALT, neozion, niobematrix, niobematrixALT, niobezion, trinitymatrix, trinityzion

### 1.2 — Sprite Format (RPG Maker Standard)

Each character is a single PNG spritesheet:
- **Native:** 48x64 pixels (16x16 frame cells, character ~14px tall)
- **Upscaled 3x:** 144x192 pixels (48x48 frame cells, character ~42px tall)
- **Layout:** 3 columns x 4 rows = 12 frames per character
  - Row 0: facing down (3 walk frames)
  - Row 1: facing left (3 walk frames)
  - Row 2: facing right (3 walk frames)
  - Row 3: facing up (3 walk frames)
- **Frame cell size:** 48x48 (upscaled) — character centered within cell
- **Idle:** center frame (column 1) of each direction
- **Walk cycle:** columns 0→1→2→1 looped

**We use the upscaled 144x192 versions** for all rendering (React and Pixi.js).

### 1.3 — Thematic Assignment by Role

| Agent Role Keywords | Theme | Character Pool |
|---|---|---|
| analyze, detect, debug, inspect, lint | Matrix | neo, trinity, morpheus, agent, agentsmith, ghost, niobe |
| create, build, generate, scaffold, init | Cyberpunk | jackiewelles, davidmartinez, maine, panam, judy |
| refactor, clean, optimize, migrate | Cyberpunk | riverward, takemura, kiwi, tbug |
| doc, explain, describe, teach | Matrix | morpheuszion, neozion, trinityzion |
| test, run, execute, deploy | Cyberpunk | rebecca, lucy, dorio, rogue |
| monitor, watch, sentry, alert, guard | Matrix | agent, niobe, ghostzion |
| (unknown/fallback) | Random from remaining pool | Any unassigned character |

**The Director (chat global):** `johnnysilverhand` — iconic leader presence, reserved exclusively.

### 1.4 — Character File Organization

```
client/public/sprites/characters/
  cyberpunk/
    jackiewelles.png        (288x384, upscaled)
    davidmartinez.png
    ...
  matrix/
    neomatrix.png
    trinitymatrix.png
    ...
  director/
    johnnysilverhand.png
```

### 1.5 — Sprite Fallback

If a character PNG is missing or fails to load, render a **colored rectangle** (32x32) with the first letter of the agent's displayName. Color derived from hash of agentId. This ensures no blank agents.

### 1.6 — Lazy Loading

Sprites are loaded on demand when an agent is first discovered — NOT all 37 at startup. `Assets.load()` is called per character when needed. Already-loaded textures are cached by characterKey.

---

## 2. Personality Engine

### 2.1 — AgentPersonality Interface

```ts
interface AgentPersonality {
  // Identity
  displayName: string;        // "Nova", "Cipher" — auto-generated unique name
  title: string;              // "La Arquitecta", "El Detective" — Spanish title
  characterKey: string;       // "lucy" — sprite filename (without .png)
                              // Replaces Agent.spriteKey (deprecated)
  theme: 'cyberpunk' | 'matrix';

  // Temperament (0-100, drives visual behavior)
  energy: number;             // Calm ↔ Hyperactive
  confidence: number;         // Insecure ↔ Arrogant
  sociability: number;        // Lone wolf ↔ Social butterfly
  patience: number;           // Impatient ↔ Zen

  // Voice (injected as system prompt when generating phrases)
  voicePrompt: string;        // "Hablas como un detective noir, sarcástico pero
                              //  perceptivo. Usas metáforas de investigación..."

  // Canvas behavior (derived from temperament, consumed by AgentSprite)
  moveSpeed: number;          // Derived: energy * 0.015 + 0.5 (range 0.5-2.0)
  waitMin: number;            // Derived: patience * 30 + 1000 (range 1000-4000ms)
  waitMax: number;            // Derived: patience * 50 + 3000 (range 3000-8000ms)

  // Visual behavior
  idleBehavior: 'still' | 'restless' | 'curious';
  celebrationStyle: 'subtle' | 'enthusiastic' | 'cool';
}
```

**Note on `spriteKey` deprecation:** The existing `Agent.spriteKey` field is deprecated. All sprite lookups should use `personality.characterKey`. During migration, if `characterKey` is not yet available, fall back to `spriteKey`.

### 2.2 — Generation Algorithm (deterministic, no AI)

**File:** `shared/src/personalityEngine.ts`

```
Input: agentId, agentName, role (optional description)

Step 1: Detect archetype
  - Scan name + role for keywords → archetype
  - Archetypes: detective, builder, runner, sentinel, scholar, mechanic
  - Default: "operative" (generic)

Step 2: Hash agentId → stable seed
  - Simple string hash → number
  - Used for ALL random-like selections (deterministic per agent)

Step 3: Assign traits from archetype ranges
  - detective: energy 20-50, confidence 60-90, sociability 20-50, patience 40-70
  - builder:   energy 60-90, confidence 50-80, sociability 50-80, patience 30-60
  - runner:    energy 70-100, confidence 40-70, sociability 40-70, patience 10-40
  - sentinel:  energy 10-40, confidence 70-100, sociability 10-40, patience 60-90
  - scholar:   energy 20-50, confidence 50-80, sociability 30-60, patience 60-90
  - mechanic:  energy 30-60, confidence 60-90, sociability 20-50, patience 50-80
  - operative: energy 30-70, confidence 30-70, sociability 30-70, patience 30-70

Step 4: Assign character from theme pool
  - Archetype → theme (see section 1.3)
  - Hash selects specific character from pool
  - Already-assigned characters deprioritized (prefer unique)

Step 5: Generate displayName + title
  - Pool of names per theme (cyberpunk: tech names, matrix: code names)
  - Pool of titles per archetype in Spanish
  - Hash selects from pools

Step 6: Build voicePrompt
  - Template: "Eres {displayName}, {title}. {archetype_base_prompt}"
  - Modifiers from traits:
    - energy > 70: "Hablas con entusiasmo y exclamaciones."
    - energy < 30: "Eres calmado y pausado."
    - confidence > 70: "Nunca dudas de tus decisiones."
    - confidence < 30: "A veces expresas duda."
    - patience < 30: "Vas al grano, no te gustan los rodeos."
    - sociability > 70: "Eres amigable y conversador."
    - sociability < 30: "Eres reservado y de pocas palabras."

Step 7: Assign visual behavior
  - idleBehavior from energy: >60 restless, <30 still, else curious
  - celebrationStyle from confidence: >70 cool, energy>70 enthusiastic, else subtle
```

### 2.3 — Known Agent Overrides

The current 8 known agents get **hardcoded overrides** that take precedence over generation. These are curated personalities with specific character assignments for the best experience. Unknown agents use the generator.

### 2.4 — Character Uniqueness

Personality generation is deterministic per agentId. Two agents CAN hash to the same character. This is acceptable — having two "lucy" agents is fine (they'll have different names/titles/personalities). The pool deprioritization is best-effort, not a guarantee.

### 2.5 — Minimum Viable Input

If `agentName` is empty, use `agentId` as seed. If `role` is empty, archetype defaults to "operative". The engine NEVER fails — it always produces a valid personality for any input.

### 2.6 — Persistence

Personalities are generated once per agentId and cached in the Zustand store (`personalities` map). NOT persisted to localStorage (excluded from `partialize`) — they regenerate deterministically on reconnect.

---

## 3. Phrase Generation (Voice)

### 3.1 — Server Endpoint

```
GET /api/office/agent-phrase/:agentId/:situation
```

**Situations:** `idle`, `working`, `success`, `failure`, `waiting_input`, `peek`, `greeting`, `delegating`

### 3.2 — State Vocabulary Mapping

The phrase system uses its own situation names. Here's the canonical mapping:

| AgentState (types.ts) | AgentProcess status | Phrase Situation | Description |
|---|---|---|---|
| `idle` | — | `idle` | No work assigned |
| `walking` | — | `idle` | Moving in canvas (idle for phrases) |
| `working` | `processing` | `working` | Actively working |
| `done` | `done` | `success` | Task completed OK |
| `failed` | `error` | `failure` | Task errored |
| `waiting_input` | `waiting_input` | `waiting_input` | Needs user action |
| — | `starting` | `greeting` | Just launched |
| — | — | `peek` | Ambient appearance |
| — | — | `delegating` | Director assigns task |

### 3.3 — LLM Provider

**Provider:** Uses the Claude API via `@anthropic-ai/sdk` (already in the ecosystem).
**Model:** `claude-haiku-4-5-20251001` (fast, cheap, sufficient for 8-word phrases).
**API Key:** Read from `ANTHROPIC_API_KEY` environment variable. If not set, phrase generation is disabled (fallback only).

**This feature is opt-in.** Without an API key:
- Agents still get personalities (deterministic, no LLM needed)
- Agents still get sprites and visual behavior
- Speech bubbles show archetype-based generic fallback phrases
- Everything works except the dynamic voice

### 3.4 — How it works

```
1. Receive request (agentId, situation)
2. Check cache: (agentId, situation) → cached phrase (TTL 5 min)
3. If cache hit → return cached phrase
4. If no ANTHROPIC_API_KEY → return fallback phrase
5. Get personality from engine
6. Build prompt:
   System: "{voicePrompt} Responde en español en máximo 8 palabras.
            No uses comillas. Sé natural y único."
   User: "Situación: {situation_description}"
7. Call Haiku (fast, <500ms typical)
8. Cache result → return phrase
```

### 3.5 — Situation Descriptions

| Situation | Description sent to LLM |
|---|---|
| idle | "No tienes trabajo asignado, estás esperando" |
| working | "Estás trabajando en una tarea, concentrado" |
| success | "Acabas de terminar una tarea exitosamente" |
| failure | "Algo salió mal en tu tarea" |
| waiting_input | "Necesitas aprobación del usuario para continuar" |
| peek | "Ves al usuario trabajando en {panelName}" |
| greeting | "El usuario acaba de abrir tu perfil" |
| delegating | "El Director te está asignando una nueva tarea" |

### 3.6 — Rate Limiting & Fallbacks

- Max 1 LLM call per agent per 30 seconds
- Cache TTL: 5 minutes per (agentId, situation)
- If LLM unavailable or no API key: return archetype-based generic phrase
- Phrases generated in background (non-blocking)
- Endpoint returns `{ phrase: string, cached: boolean }`

---

## 4. The Director (Chat Global Persona)

### 4.1 — Identity

```ts
interface OfficeDirector {
  characterKey: 'johnnysilverhand';
  displayName: string;        // "Johnny" or user-configurable
  title: string;              // "Director de Oficina"
  voicePrompt: string;        // Personality prompt for the Director
}
```

**Default voicePrompt:** "Eres el Director de la oficina. Coordinas un equipo de agentes especializados. Hablas con autoridad pero cercanía. El usuario es tu jefe — lo tratas con respeto pero le das recomendaciones directas. Cuando delegas trabajo a un agente, lo presentas brevemente. Cuando reportas resultados, eres conciso."

### 4.2 — Director's Role in Chat

The Director's personality gets injected into the Claude CLI agent system prompt when running in the chat global. This is NOT a separate agent — it's a persona layer on top of the existing chat.

**How it manifests:**
- Director's avatar appears next to chat messages (as companion)
- When launching a sub-agent: Director introduces them with their personality
- When a sub-agent finishes: Director summarizes in their voice
- When a sub-agent needs attention: Director alerts the user

### 4.3 — Director Avatar in Chat

- `AgentAvatar` component `md` size next to the chat input area
- Idle breathing animation while waiting
- Walk animation while Claude is responding
- Changes direction to "look at" the latest message

---

## 5. UI Presence System

### 5.1 — AgentAvatar Component

**File:** `client/src/components/AgentAvatar.tsx`

**Props:**
```ts
interface AgentAvatarProps {
  characterKey: string;
  size: 'sm' | 'md' | 'lg' | 'xl';  // 24px, 32px, 48px, 64px
  state?: AgentState;                  // drives glow color
  animation?: 'idle' | 'walk' | 'none';
  direction?: 'down' | 'left' | 'right' | 'up';
  idleBehavior?: 'still' | 'restless' | 'curious';
  onClick?: () => void;
}
```

**Rendering:**
- Uses CSS `background-image` on the spritesheet PNG
- `background-position` selects the current frame
- CSS animation keyframes cycle through frames
- `idle`: subtle Y oscillation (transform translateY) + frame 1 of facing down
- `walk`: cycles frames 0→1→2→1 at configurable speed
- `restless`: idle + occasional random direction change
- `curious`: idle + "looks around" (cycles through down/left/right directions)

**State glow:**
- `idle`: none
- `working`: subtle cyan pulse (`box-shadow`)
- `done`: brief green flash
- `failed`: brief red flash
- `waiting_input`: orange pulse (more prominent)

**Sizes (using upscaled 48x48 source):**
- `sm` (24px): scale 0.5x — tabs, inline mentions
- `md` (32px): scale 0.67x — chat companion, panel peek
- `lg` (48px): scale 1x — alert corner, profile sidebar
- `xl` (64px): scale 1.33x — profile hero

### 5.2 — SpeechBubble Component

**File:** `client/src/components/SpeechBubble.tsx`

```ts
interface SpeechBubbleProps {
  text: string;
  position: 'top' | 'left' | 'right';
  autoHide?: number;          // ms, default 4000
  onHidden?: () => void;
}
```

- Minimal pixel-art style bubble (both themes)
- Max width 180px, text wraps
- FadeIn 200ms, stays for `autoHide` ms, FadeOut 200ms
- Small triangle pointer toward the avatar
- Font: inherits from theme (Press Start 2P or JetBrains Mono)
- Background: semi-transparent dark with light text

### 5.3 — AgentPresence (Orchestrator)

**File:** `client/src/components/AgentPresence.tsx`

This component does NOT render anything itself. It reads store state and decides which presence components to show. Renders its children as portals into different parts of the UI.

**Evaluation loop:** Uses `setInterval(2000)`. Pauses when browser tab is hidden (`document.hidden`) to avoid background CPU.

**Alert priority:** When multiple agents need attention, show the **most recent** `waiting_input` agent (last to enter that state). Others queue and rotate every 5 seconds if unaddressed.

**Logic:**
```
Every 2 seconds, evaluate:
  1. Any agents with waiting_input?
     → Show AlertCorner for most recent one (rotate if multiple)
  2. Current active panel?
     → Check if any working agent relates to this panel
     → Show PanelPeek for up to 2 agents
  3. Any agent just finished (last 5 seconds)?
     → Show CelebrationToast
  4. Respect rules:
     → Max 2 visible simultaneously (excluding tab avatars)
     → 30s cooldown between spontaneous appearances
     → Don't overlay if user is typing
```

**Panel-to-agent relevance mapping:**
| Panel | Relevant agent roles |
|---|---|
| GitPanel | Any agent modifying files |
| BuildPanel | test-runner, test-generator, any agent with "build/test" in name |
| TerminalPanel | Any running agent |
| WorkflowPanel | Any workflow-related agent |
| MonitorPanel | sentry, monitor agents |
| ChatPanel | The Director always, active agent if any |

### 5.4 — AlertCorner

**File:** `client/src/components/AlertCorner.tsx`

- Position: fixed, bottom-right of the main panel area (not the full screen)
- Avatar `lg` with `restless` idle behavior
- SpeechBubble with waiting phrase (from phrase generator)
- Subtle entrance animation (slide up + fade in)
- Click → navigate to agent's tab
- Replaces current `AgentAlertBanner` rotating text with a richer visual

### 5.5 — PanelPeek

**File:** `client/src/components/PanelPeek.tsx`

- Position: absolute, bottom-left corner of the active panel
- Avatar `sm` partially visible (peeking from edge, clipped 50%)
- Optional mini speech bubble (3-4 words max)
- Very subtle — easy to ignore, but adds life
- Click → navigate to agent's tab
- FadeIn/FadeOut 300ms

### 5.6 — CelebrationToast

**File:** `client/src/components/CelebrationToast.tsx`

- Position: top-right of the main panel area
- Avatar `md` + SpeechBubble with success/failure phrase
- Success: brief happy walk cycle
- Failure: avatar faces away (up direction)
- Duration: 3 seconds then fade out
- Non-interactive (no click handler)

### 5.7 — Chat Companion (Director)

- Avatar `md` positioned next to the chat input area in `ChatPanel`
- Always visible when chat is active
- Idle animation when waiting
- Walk animation when Claude is streaming a response
- Direction: faces the message area (right direction)

### 5.8 — Tab Avatars

- In `MainPanel` tab bar, each agent process tab gets a tiny `sm` avatar before the agent name
- Static (no animation) — just the front-facing idle frame
- Replaces the current dot (●/✓/✗/?) with avatar + smaller dot overlay for state

---

## 6. Canvas Pixi.js Updates

### 6.1 — New SpriteManager

Replace current LimeZu-specific sprite loading with RPG Maker format loader:

- Load **144x192** spritesheets (upscaled 3x)
- Extract frames: **48x48** per frame cell
- Frame grid: 3 columns x 4 rows
- Walk cycle: 3 frames per direction (vs current 6)
- Render at **2x scale** (96x96 on screen) — rendered via `sprite.scale.set(2)`
- Anchor at feet: `anchor.set(0.5, 1)` — same convention as current

### 6.2 — AgentSprite Updates

- Update frame extraction for 3-column x 4-row RPG Maker layout
- Adjust animation speed for 3-frame walk cycle: 0.10 (slightly slower than current 0.15 to look smooth with fewer frames)
- Character assignment reads from `personality.characterKey` (not hardcoded map)
- `moveSpeed` and `waitMin/waitMax` read from personality (not from `agent-behaviors.ts`)
- `agent-behaviors.ts` is **replaced** — behavior params are now derived from personality temperament values

### 6.3 — Migration from agent-behaviors.ts / agent-phrases.ts

These files are **removed**:
- `shared/src/agent-behaviors.ts` → behavior now derived from `AgentPersonality.energy/patience` → `moveSpeed/waitMin/waitMax`
- `shared/src/agent-phrases.ts` → phrases now from phrase generator endpoint
- `AgentSprite.ts` updated to read from personality engine instead of these files

### 6.4 — Backward Compatibility

- The 4 LimeZu characters are removed from active use (kept in repo for reference)
- The building layout, floor assignment, and movement logic stay unchanged
- Only the visual sprites and their data source change

### 6.5 — Implementation Risk Mitigation

**SpriteManager rewrite is the highest-risk change.** Implementation plan should:
1. First get ONE character rendering correctly with new format
2. Then wire up personality engine assignment
3. Then migrate all 37 characters
4. Then remove LimeZu sprites from active use

---

## 7. Data Flow Summary

```
Agent discovered (WebSocket)
  → personalityEngine.generate(agentId, name, role)
  → AgentPersonality cached in store
  → Sprite loaded (characterKey → PNG spritesheet)
  → AgentPresence evaluates visibility rules
  → Components render:
      AgentAvatar (sprite animation)
      + SpeechBubble (phrase from server)
      + AlertCorner / PanelPeek / CelebrationToast

Phrase request:
  → Client: GET /api/office/agent-phrase/:id/:situation
  → Server: check cache → miss → build prompt → call LLM → cache → respond
  → Client: SpeechBubble displays phrase

Director in chat:
  → Director personality injected into CLI system prompt
  → Director avatar shown as companion in ChatPanel
  → Sub-agent launches → Director introduces
  → Sub-agent completes → Director summarizes
```

---

## 8. Anti-Invasive Rules

1. **Max 2 agent overlays visible simultaneously** (excluding tab avatars and chat companion)
2. **30-second cooldown** between spontaneous appearances (PanelPeek, CelebrationToast)
3. **No overlays while user is typing** in any input field
4. **Speech bubbles auto-hide** in 4 seconds (except waiting alerts)
5. **All appearances use fadeIn/fadeOut** (200-300ms, never abrupt)
6. **PanelPeek clips avatar 50%** — subtle peek, not full appearance
7. **CelebrationToast is non-interactive** — doesn't demand attention
8. **AlertCorner is the only persistent overlay** (stays until user addresses it)
9. **Phrase generation is async** — UI never blocks waiting for a phrase

---

## 9. Files Created/Modified

### New Files
| File | Purpose |
|---|---|
| `shared/src/personalityEngine.ts` | Deterministic personality generator |
| `server/src/phraseGenerator.ts` | LLM-based phrase generation with caching |
| `client/src/components/AgentAvatar.tsx` | Animated sprite component (CSS-based) |
| `client/src/components/SpeechBubble.tsx` | Text bubble with auto-hide |
| `client/src/components/AgentPresence.tsx` | Orchestrator — decides what shows where |
| `client/src/components/AlertCorner.tsx` | Waiting agent overlay |
| `client/src/components/PanelPeek.tsx` | Ambient agent peek |
| `client/src/components/CelebrationToast.tsx` | Success/failure momentary toast |
| `client/public/sprites/characters/cyberpunk/*.png` | 21 character spritesheets |
| `client/public/sprites/characters/matrix/*.png` | 16 character spritesheets |
| `client/public/sprites/characters/director/*.png` | Director spritesheet |

### Modified Files
| File | Changes |
|---|---|
| `shared/src/personalities.ts` | Overrides for known agents using new engine |
| `shared/src/types.ts` | Add AgentPersonality, OfficeDirector types; deprecate Agent.spriteKey |
| `client/src/store.ts` | Add personalities map, directorConfig, activePhrases; bump persist v4 |
| `client/src/pixi/SpriteManager.ts` | RPG Maker format loader (48x48 frames from 144x192 sheets) |
| `client/src/pixi/AgentSprite.ts` | 3-frame walk cycle, behavior from personality, new scale |
| `client/src/components/MainPanel.tsx` | Tab avatars, AgentPresence integration |
| `client/src/components/ChatPanel.tsx` | Director companion avatar |
| `client/src/components/AgentTab.tsx` | Agent avatar in header |
| `client/src/components/AgentProfile.tsx` | Hero avatar with animation |
| `client/src/components/AgentAlertBanner.tsx` | Deprecated, replaced by AlertCorner |
| `server/src/routes.ts` | New phrase endpoint |

### Removed Files
| File | Reason |
|---|---|
| `shared/src/agent-behaviors.ts` | Replaced by personality engine temperament → moveSpeed/waitMin/waitMax |
| `shared/src/agent-phrases.ts` | Replaced by LLM phrase generator + fallbacks |

---

## 10. What Does NOT Change

- Building layout and floor assignment logic
- WebSocket protocol and agent discovery
- Agent process execution (launching, stopping, messages)
- Git/Workflow/Build/Terminal panel functionality
- Theme system (avatars work in both pixelart and dark-minimal themes)
- Server-side agent scanning and file watching
