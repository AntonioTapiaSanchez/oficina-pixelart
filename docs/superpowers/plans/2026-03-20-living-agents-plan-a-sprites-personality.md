# Living Agents Plan A: Sprites + Personality Engine

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace 4 LimeZu characters with 37 Cyberpunk/Matrix characters and add a deterministic personality engine that auto-generates traits for any agent.

**Architecture:** Copy 37 RPG Maker spritesheets (144x192, 48x48 frames) into the project. Create a personality engine in shared/ that deterministically generates character assignments, traits, and voice prompts from agentId+name+role. Update SpriteManager to load RPG Maker format. Update AgentSprite to use 3-frame walk cycles and personality-driven behavior.

**Tech Stack:** Pixi.js 8 (sprites), TypeScript (personality engine), Vitest (tests)

**Spec:** `docs/superpowers/specs/2026-03-20-living-agents-design.md`

**Important notes:**
- Store hook is `useOfficeStore` (not `useStore`)
- Sprites are 144x192 total, 48x48 per frame cell, 3 cols x 4 rows
- Walk cycle: 3 frames per direction (col 0→1→2→1 loop)
- Characters render at 2x scale on canvas (96x96 on screen)
- The personality engine is DETERMINISTIC — no AI needed, just hash + rules

---

## File Map

### New Files
| File | Responsibility |
|---|---|
| `shared/src/personalityEngine.ts` | Deterministic personality generator (archetype detection, trait generation, character assignment, voicePrompt builder) |
| `shared/src/personalityEngine.test.ts` | Tests for personality engine |
| `client/public/sprites/characters/cyberpunk/*.png` | 21 Cyberpunk character spritesheets (copied from Downloads) |
| `client/public/sprites/characters/matrix/*.png` | 16 Matrix character spritesheets (copied from Downloads) |

### Modified Files
| File | Changes |
|---|---|
| `shared/src/types.ts` | Add `AgentPersonality` interface, `Archetype` type |
| `shared/src/personalities.ts` | Refactor to use personality engine, keep known overrides |
| `client/src/pixi/SpriteManager.ts` | RPG Maker format loader (48x48 frames from 144x192 sheets) |
| `client/src/pixi/AgentSprite.ts` | 3-frame walk cycle, behavior from personality traits |
| `client/src/store.ts` | Add `personalities` map (not persisted), bump persist v4 |

### Removed Files
| File | Reason |
|---|---|
| `shared/src/agent-behaviors.ts` | Replaced by personality engine temperament |
| `shared/src/agent-phrases.ts` | Will be replaced by phrase generator in Plan C (kept as fallback for now) |

---

## Task 1: Copy Sprite Assets

**Files:**
- Create: `client/public/sprites/characters/cyberpunk/` (21 PNGs)
- Create: `client/public/sprites/characters/matrix/` (16 PNGs)

- [ ] **Step 1: Create directories and copy Cyberpunk sprites**

```bash
mkdir -p client/public/sprites/characters/cyberpunk
mkdir -p client/public/sprites/characters/matrix

# Cyberpunk 2077 (14 files)
cp "/Users/danielsantiagogiraldogomez/Downloads/png/2077/rpgmaker compat 48x48/"*.png client/public/sprites/characters/cyberpunk/

# Edgerunners (7 files)
cp "/Users/danielsantiagogiraldogomez/Downloads/png/edgerunners/rpgmaker compat 48x48/"*.png client/public/sprites/characters/cyberpunk/
```

- [ ] **Step 2: Copy Matrix sprites (rename to remove $ prefix)**

The Matrix files have `$` prefix (e.g., `$neomatrix.png`). Rename to remove it:

```bash
for f in "/Users/danielsantiagogiraldogomez/Downloads/matrixSERIESfreebies/upscaled48x48/"*.png; do
  basename=$(basename "$f" | sed 's/^\$//')
  cp "$f" "client/public/sprites/characters/matrix/$basename"
done
```

- [ ] **Step 3: Verify all files copied**

```bash
ls client/public/sprites/characters/cyberpunk/ | wc -l  # Expected: 21
ls client/public/sprites/characters/matrix/ | wc -l      # Expected: 16
```

- [ ] **Step 4: Commit**

```bash
git add client/public/sprites/characters/cyberpunk/ client/public/sprites/characters/matrix/
git commit -m "feat: add 37 Cyberpunk + Matrix character spritesheets"
```

---

## Task 2: AgentPersonality Type

**Files:**
- Modify: `shared/src/types.ts`

- [ ] **Step 1: Add types**

Add after the existing `Agent` interface:

```ts
export type Archetype = 'detective' | 'builder' | 'runner' | 'sentinel' | 'scholar' | 'mechanic' | 'operative';

export interface AgentPersonality {
  // Identity
  displayName: string;
  title: string;
  characterKey: string;
  theme: 'cyberpunk' | 'matrix';
  archetype: Archetype;

  // Temperament (0-100)
  energy: number;
  confidence: number;
  sociability: number;
  patience: number;

  // Voice
  voicePrompt: string;

  // Canvas behavior (derived from temperament)
  moveSpeed: number;
  waitMin: number;
  waitMax: number;

  // Visual behavior
  idleBehavior: 'still' | 'restless' | 'curious';
  celebrationStyle: 'subtle' | 'enthusiastic' | 'cool';
}
```

- [ ] **Step 2: Verify compiles**

Run: `npx tsc --noEmit -p shared/tsconfig.json 2>&1 | head -5`

- [ ] **Step 3: Commit**

```bash
git add shared/src/types.ts
git commit -m "feat: add AgentPersonality type and Archetype type"
```

---

## Task 3: Personality Engine — Core

**Files:**
- Create: `shared/src/personalityEngine.ts`
- Create: `shared/src/personalityEngine.test.ts`

- [ ] **Step 1: Write tests first**

```ts
// shared/src/personalityEngine.test.ts
import { describe, it, expect } from 'vitest';
import { generatePersonality } from './personalityEngine';

describe('personalityEngine', () => {
  it('generates consistent personality for same agentId', () => {
    const p1 = generatePersonality('test-runner', 'Test Runner', 'Runs tests');
    const p2 = generatePersonality('test-runner', 'Test Runner', 'Runs tests');
    expect(p1).toEqual(p2);
  });

  it('detects detective archetype from keywords', () => {
    const p = generatePersonality('my-debugger', 'Debug Agent', 'Debugs code');
    expect(p.archetype).toBe('detective');
  });

  it('detects builder archetype', () => {
    const p = generatePersonality('code-creator', 'Creator', 'Creates components');
    expect(p.archetype).toBe('builder');
  });

  it('detects runner archetype', () => {
    const p = generatePersonality('test-executor', 'Executor', 'Executes tests');
    expect(p.archetype).toBe('runner');
  });

  it('falls back to operative for unknown roles', () => {
    const p = generatePersonality('xyz-unknown', 'Unknown', '');
    expect(p.archetype).toBe('operative');
  });

  it('assigns different characters to different agents', () => {
    const p1 = generatePersonality('agent-a', 'A', '');
    const p2 = generatePersonality('agent-b', 'B', '');
    // Not guaranteed unique but likely different
    expect(p1.characterKey).toBeDefined();
    expect(p2.characterKey).toBeDefined();
  });

  it('generates valid temperament ranges', () => {
    const p = generatePersonality('any-agent', 'Agent', 'Does stuff');
    expect(p.energy).toBeGreaterThanOrEqual(0);
    expect(p.energy).toBeLessThanOrEqual(100);
    expect(p.confidence).toBeGreaterThanOrEqual(0);
    expect(p.confidence).toBeLessThanOrEqual(100);
    expect(p.patience).toBeGreaterThanOrEqual(0);
    expect(p.patience).toBeLessThanOrEqual(100);
    expect(p.sociability).toBeGreaterThanOrEqual(0);
    expect(p.sociability).toBeLessThanOrEqual(100);
  });

  it('derives moveSpeed from energy', () => {
    const p = generatePersonality('test-runner', 'Runner', 'Runs fast');
    expect(p.moveSpeed).toBeGreaterThan(0);
    expect(p.moveSpeed).toBeLessThanOrEqual(2.0);
  });

  it('generates a voicePrompt string', () => {
    const p = generatePersonality('my-agent', 'Agent', 'Works');
    expect(p.voicePrompt).toBeTruthy();
    expect(p.voicePrompt.length).toBeGreaterThan(20);
  });

  it('handles empty name gracefully', () => {
    const p = generatePersonality('agent-id', '', '');
    expect(p.displayName).toBeTruthy();
    expect(p.title).toBeTruthy();
  });

  it('assigns matrix theme to detective archetype', () => {
    const p = generatePersonality('code-analyzer', 'Analyzer', 'Analyzes code');
    expect(p.theme).toBe('matrix');
  });

  it('assigns cyberpunk theme to builder archetype', () => {
    const p = generatePersonality('component-creator', 'Creator', 'Creates stuff');
    expect(p.theme).toBe('cyberpunk');
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -w shared -- --run personalityEngine 2>&1 | tail -20`
Expected: FAIL (module not found)

- [ ] **Step 3: Implement personality engine**

Create `shared/src/personalityEngine.ts` with:

1. **Hash function:** Simple string hash → stable number from agentId
2. **Archetype detection:** Keyword scan on name + role
3. **Character pools** per theme with archetype mapping
4. **Trait generation** from archetype ranges + hash
5. **Name/title generation** from pools + hash
6. **voicePrompt builder** from archetype template + trait modifiers
7. **Behavior derivation:** energy → moveSpeed, patience → waitMin/waitMax
8. **Visual behavior:** energy → idleBehavior, confidence → celebrationStyle

The engine must be pure functions with zero side effects. No imports from client/ or server/.

Key implementation details:
- Character pools: `CYBERPUNK_CHARS` and `MATRIX_CHARS` arrays of characterKey strings
- Archetype → theme mapping: detective/sentinel/scholar → matrix; builder/runner/mechanic → cyberpunk; operative → random
- `DISPLAY_NAMES` pool: ~30 unique names per theme (tech/code-themed)
- `TITLES` pool: ~8 Spanish titles per archetype ("El Detective", "La Arquitecta", etc.)
- moveSpeed = energy * 0.015 + 0.5 (range 0.5-2.0)
- waitMin = (100 - patience) * 5 + 240 (range 240-740 frames)
- waitMax = waitMin + patience * 7 + 360 (range ~600-1340 frames)

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -w shared -- --run personalityEngine 2>&1 | tail -20`
Expected: ALL PASS

- [ ] **Step 5: Commit**

```bash
git add shared/src/personalityEngine.ts shared/src/personalityEngine.test.ts
git commit -m "feat: add deterministic personality engine with tests"
```

---

## Task 4: Refactor personalities.ts

**Files:**
- Modify: `shared/src/personalities.ts`

- [ ] **Step 1: Refactor to use personality engine**

Replace the current `KNOWN_AGENTS` map + `getAgentPersonality` function with:

1. Import `generatePersonality` from `./personalityEngine`
2. Keep `KNOWN_AGENT_OVERRIDES`: a map of agentId → partial `AgentPersonality` overrides (curated displayName, title, characterKey for the 8 known agents)
3. Export `getPersonality(agentId, name, role)`: calls `generatePersonality()`, then applies overrides if the agent is known
4. Export `getAgentDisplayName(agentId)` and `getAgentTitle(agentId)` convenience functions

Known agent override assignments:
```
flow-analyzer → characterKey: "neomatrix", displayName: "Neo", title: "El Detective"
flow-docs → characterKey: "morpheuszion", displayName: "Morpheus", title: "El Profesor"
fiado-creation-agent → characterKey: "jackiewelles", displayName: "Jackie", title: "El Constructor"
fiado-refactoring-agent → characterKey: "takemuracasual", displayName: "Takemura", title: "El Mecanico"
test-generator → characterKey: "lucy", displayName: "Lucy", title: "La Cientifica"
test-runner → characterKey: "rebecca", displayName: "Rebecca", title: "La Corredora"
test-debugger → characterKey: "trinitymatrix", displayName: "Trinity", title: "La Detective Oscura"
sentry-error-analyst → characterKey: "agent", displayName: "Smith", title: "El Centinela"
```

- [ ] **Step 2: Update any imports across the codebase**

Search for files importing from `personalities.ts` and update function calls if signatures changed.

- [ ] **Step 3: Verify compiles**

Run: `npm run build 2>&1 | grep -E "error|Error|built" | head -10`

- [ ] **Step 4: Commit**

```bash
git add shared/src/personalities.ts
git commit -m "refactor: personalities.ts uses personality engine with known agent overrides"
```

---

## Task 5: Store — Add Personalities Map

**Files:**
- Modify: `client/src/store.ts`

- [ ] **Step 1: Add personalities state**

Add to the store interface:
```ts
personalities: Record<string, AgentPersonality>;
setPersonality: (agentId: string, personality: AgentPersonality) => void;
```

Initial state: `personalities: {},`

Action:
```ts
setPersonality: (agentId, personality) => set(state => ({
  personalities: { ...state.personalities, [agentId]: personality }
})),
```

- [ ] **Step 2: Bump persist to v4**

Change `version: 3` to `version: 4`. Add migration:
```ts
if (version < 4) {
  // No new persisted fields — personalities are in-memory only
}
```

Do NOT add `personalities` to `partialize` (it's in-memory, regenerates on reconnect).

- [ ] **Step 3: Auto-generate personalities on agent discovery**

In the `setProject` action (or wherever agents are set from AgentMeta[]), after creating Agent objects, also call `getPersonality()` for each and store via `setPersonality()`.

- [ ] **Step 4: Verify compiles**

- [ ] **Step 5: Commit**

```bash
git add client/src/store.ts
git commit -m "feat: add personalities map to store, auto-generate on agent discovery"
```

---

## Task 6: SpriteManager — RPG Maker Format

**Files:**
- Modify: `client/src/pixi/SpriteManager.ts`

- [ ] **Step 1: Update character path resolution**

Replace the `AGENT_TO_CHARACTER` hardcoded map with a function that resolves characterKey to file path:

```ts
function getSpritePath(characterKey: string): string {
  // Check cyberpunk folder first, then matrix
  // Cyberpunk chars: jackiewelles, davidmartinez, etc.
  // Matrix chars: neomatrix, trinitymatrix, agent, etc.
  const CYBERPUNK_CHARS = ['jackiewelles', 'johnnysilverhand', 'judycasual', ...];
  const MATRIX_CHARS = ['agent', 'agentsmith', 'neomatrix', ...];

  if (CYBERPUNK_CHARS.includes(characterKey)) {
    return `/sprites/characters/cyberpunk/${characterKey}.png`;
  }
  if (MATRIX_CHARS.includes(characterKey)) {
    return `/sprites/characters/matrix/${characterKey}.png`;
  }
  // Fallback
  return `/sprites/characters/cyberpunk/${characterKey}.png`;
}
```

- [ ] **Step 2: Rewrite frame extraction for RPG Maker format**

Replace `loadCharacterFrames()` to load a single 144x192 PNG and extract 48x48 frame cells:

```ts
const FRAME_W = 48;
const FRAME_H = 48;
const COLS = 3;
// Row order: down=0, left=1, right=2, up=3

function extractFrame(source: TextureSource, col: number, row: number): Texture {
  return new Texture({
    source,
    frame: new Rectangle(col * FRAME_W, row * FRAME_H, FRAME_W, FRAME_H),
  });
}

async function loadCharacterFrames(characterKey: string): Promise<CharFrames> {
  const path = getSpritePath(characterKey);
  const texture = await Assets.load(path);
  const source = texture.source;

  // 3 walk frames per direction (cols 0,1,2)
  const walkDown  = [0,1,2].map(c => extractFrame(source, c, 0));
  const walkLeft  = [0,1,2].map(c => extractFrame(source, c, 1));
  const walkRight = [0,1,2].map(c => extractFrame(source, c, 2));
  const walkUp    = [0,1,2].map(c => extractFrame(source, c, 3));

  // Idle = center frame (col 1) of facing down
  const idle = [extractFrame(source, 1, 0)];

  return { idle, walkDown, walkLeft, walkRight, walkUp };
}
```

- [ ] **Step 3: Update getCharacterKey to use personality engine**

```ts
import { getPersonality } from '../../../shared/src/personalities';

function getCharacterKey(agentId: string, agentName?: string, role?: string): string {
  const personality = getPersonality(agentId, agentName || agentId, role || '');
  return personality.characterKey;
}
```

- [ ] **Step 4: Add fallback for missing sprites**

If `Assets.load()` fails, return a fallback `CharFrames` with a single colored rectangle texture.

- [ ] **Step 5: Verify one character loads**

Start dev server, check console for sprite loading errors. One character should render on canvas.

- [ ] **Step 6: Commit**

```bash
git add client/src/pixi/SpriteManager.ts
git commit -m "feat: SpriteManager loads RPG Maker format (48x48 frames, 3-col walk cycle)"
```

---

## Task 7: AgentSprite — 3-Frame Walk + Personality Behavior

**Files:**
- Modify: `client/src/pixi/AgentSprite.ts`

- [ ] **Step 1: Update animation for 3-frame cycle**

Change walk animation speed from 0.15 to 0.10 (smoother with fewer frames).
The walk cycle is now 3 frames: 0→1→2→1 (the AnimatedSprite handles looping).

- [ ] **Step 2: Update scale**

Change from `scale.set(3)` to `scale.set(2)` — renders 48x48 → 96x96 on screen.

- [ ] **Step 3: Replace behavior imports**

Replace `import { getAgentBehavior } from` with personality-based behavior:

```ts
import { getPersonality } from '../../../shared/src/personalities';

// In constructor or loadSprites:
const personality = getPersonality(this.agentId, this.agentName, this.role);
this.moveSpeed = personality.moveSpeed;
this.waitMin = personality.waitMin;
this.waitMax = personality.waitMax;
```

Remove the import of `agent-behaviors.ts`.

- [ ] **Step 4: Update thought bubble system**

Keep the thought bubble mechanism but source text from personality. For now, use simple archetype-based thoughts (the full LLM phrase system comes in Plan C). The `agent-phrases.ts` import stays as fallback for now.

- [ ] **Step 5: Update BitmapText font for dark-minimal**

The thought bubble text currently hardcodes "Press Start 2P". Make it theme-aware by reading `document.documentElement.getAttribute('data-theme')` — if dark-minimal, use a simpler font rendering.

- [ ] **Step 6: Verify all agents render on canvas**

Start dev server, connect to a project with agents. All agents should render with new Cyberpunk/Matrix characters, walking and idling correctly.

- [ ] **Step 7: Commit**

```bash
git add client/src/pixi/AgentSprite.ts
git commit -m "feat: AgentSprite uses 3-frame walk cycle + personality-driven behavior"
```

---

## Task 8: Remove agent-behaviors.ts

**Files:**
- Remove: `shared/src/agent-behaviors.ts`
- Modify: Any files that import from it

- [ ] **Step 1: Find all imports**

```bash
grep -rn "agent-behaviors" shared/ client/ server/ --include='*.ts' --include='*.tsx'
```

- [ ] **Step 2: Remove or update each import**

For each file importing `getAgentBehavior` or `AgentBehaviorProfile`:
- If it's `AgentSprite.ts`: already replaced in Task 7
- If it's any other file: update to use personality engine

- [ ] **Step 3: Delete the file**

```bash
rm shared/src/agent-behaviors.ts
```

- [ ] **Step 4: Verify build passes**

Run: `npm run build 2>&1 | grep -E "error|Error|built" | head -10`

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "refactor: remove agent-behaviors.ts, behavior now from personality engine"
```

---

## Task 9: Integration Test — Full Flow

**Files:**
- All modified files

- [ ] **Step 1: Verify personality generation for all known agents**

Write a quick manual test:
```bash
npm test -w shared -- --run personalityEngine
```
All tests should pass.

- [ ] **Step 2: Verify build**

```bash
npm run build 2>&1 | grep -E "error|Error|built"
```
Expected: builds successfully.

- [ ] **Step 3: Visual verification**

Start `npm run dev`, connect to a project:
- [ ] Agents should appear on canvas with Cyberpunk/Matrix sprites
- [ ] Known agents should have their curated characters (Jackie, Neo, etc.)
- [ ] Unknown agents should get auto-assigned characters
- [ ] Walk animations should be smooth (3-frame cycle)
- [ ] Idle animations should show breathing (subtle Y oscillation)
- [ ] State colors should work (cyan working, green done, etc.)
- [ ] Thought bubbles should appear periodically

- [ ] **Step 4: Final commit if any fixes needed**

```bash
git add -A
git commit -m "fix: integration fixes for living agents Plan A"
```

---

## Summary

| Task | Description | Files | Risk |
|---|---|---|---|
| 1 | Copy sprite assets | 37 PNGs | Low |
| 2 | AgentPersonality type | types.ts | Low |
| 3 | Personality engine + tests | personalityEngine.ts | Medium (core logic) |
| 4 | Refactor personalities.ts | personalities.ts | Medium (imports) |
| 5 | Store personalities map | store.ts | Low |
| 6 | SpriteManager RPG Maker format | SpriteManager.ts | **High** (rendering) |
| 7 | AgentSprite 3-frame + behavior | AgentSprite.ts | **High** (animation) |
| 8 | Remove agent-behaviors.ts | cleanup | Low |
| 9 | Integration test | all | Verification |

**Total: 9 tasks. Estimated: Tasks 6-7 are highest risk (rendering pipeline).**
**After Plan A:** Agents appear on canvas with new characters and personalities. Plan B adds UI presence. Plan C adds voice.
