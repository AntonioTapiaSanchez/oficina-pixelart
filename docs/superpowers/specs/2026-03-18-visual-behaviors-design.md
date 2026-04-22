# Visual Behaviors: Reactions + Personality-Driven Idle — Design Spec

## Goal

Make agents visually alive in the Pixi.js scene. Each agent has a distinct behavior profile that controls how they move, wait, and think. When events happen (done, failed, waiting_input), nearby agents react visually.

## Scope

- Pixi.js only — no panel/tab changes
- Lobby scene (where idle agents live) is the primary target
- Interior office scenes benefit from reaction system too

---

## Feature C: Reaction System

### Trigger Events

| Agent State Change | Source Agent | Nearby Agents (radius 150px) |
|---|---|---|
| `working` (start) | Burbuja: arranque phrase | Nothing |
| `done` | Burbuja: celebration phrase | Burbujas: congratulation phrases |
| `failed` | Burbuja: frustration phrase | Burbujas: concern phrases |
| `waiting_input` | Burbuja: personality request phrase | Sprites turn to face the requesting agent |

### Reaction Phrases (per personality)

New phrase types in `shared/src/agent-phrases.ts`:

```ts
type PhraseState =
  | "waiting_input" | "done" | "failed"           // existing
  | "start_working"                                 // new: self
  | "react_to_done" | "react_to_failed"            // new: observing others
  | "react_to_waiting"                              // new: observing others
```

Each agent has 3-4 phrases per reaction type. Example:
- El Corredor reacting to done: "Bien! Siguiente!", "Rapido como yo!"
- El Robot reacting to failed: "Error detectado en colega. Ofreciendo soporte.", "Analizando fallo ajeno..."

### ReactionSystem Module

New file: `client/src/pixi/ReactionSystem.ts`

```
class ReactionSystem {
  sprites: Record<string, AgentSpriteContainer>
  bubbleManager: BubbleManager
  cooldown: number = 0  // frames until next reaction allowed

  onStateChange(agentId, oldState, newState):
    1. Find source sprite
    2. Show source's own phrase (done/failed/start_working)
    3. Find neighbors within REACTION_RADIUS (150px)
    4. For each neighbor, after staggered delay (200ms apart):
       - Show reaction bubble (react_to_done / react_to_failed)
       - For waiting_input: turn neighbor to face source sprite
    5. Set cooldown = 480 frames (~8 seconds)

  tick(delta):
    Decrement cooldown
}
```

### Face-Toward Mechanic

When agent enters `waiting_input`, nearby agents turn to look:
- Calculate dx from neighbor to source
- Set neighbor's animation direction (walkLeft or walkRight) on first idle frame
- After 3 seconds, resume normal behavior

---

## Feature B: Personality-Driven Idle Behaviors

### Behavior Profile

New file: `shared/src/agent-behaviors.ts`

```ts
interface AgentBehaviorProfile {
  moveSpeed: number      // multiplier (1.0 = normal, 0.6 = slow, 1.8 = fast)
  waitMin: number        // frames before moving again (min)
  waitMax: number        // frames before moving again (max)
  idleThoughts: string[] // personality thought bubbles when idle
  workingThoughts: string[] // thought bubbles when working
}
```

### Profiles Per Agent

| Agent | moveSpeed | waitMin-Max (frames) | Character |
|---|---|---|---|
| flow-analyzer (Detective) | 0.7 | 360-480 (6-8s) | Slow, methodical pauses |
| flow-docs (Profesor) | 0.6 | 480-720 (8-12s) | Barely moves, long stays |
| fiado-creation (Constructor) | 1.4 | 120-180 (2-3s) | Fast, restless |
| fiado-refactoring (Mecanico) | 0.7 | 300-420 (5-7s) | Slow, careful |
| test-generator (Cientifico) | 1.0 | 300-420 (5-7s) | Normal speed, methodical |
| test-runner (Corredor) | 1.8 | 60-120 (1-2s) | Very fast, barely stops |
| test-debugger (Detective Oscuro) | 0.5 | 420-600 (7-10s) | Very slow, lurks |
| sentry-error-analyst (Robot) | 1.0 | 300-300 (exactly 5s) | Mechanical precision |

### Idle Thoughts (move from hardcoded AgentSprite.ts to shared)

Each agent gets 6-8 idle thoughts reflecting their personality. Examples:

- **El Corredor**: ">> corriendo en su lugar", "mirando el reloj", "VAMOS!", "haciendo sentadillas", "chugging energy drink", "impaciente..."
- **El Robot**: "Escaneando...", "beep boop", "EJECUTANDO: humor.exe", "recargando baterias", "intentando entender memes", "sleep(0)"
- **El Detective Oscuro**: "Algo no huele bien...", "~o buscando bugs invisibles", "revisando logs del 2019", "cafe negro, sin azucar", "lista de sospechosos"

### Integration with LobbyBehavior

Current `LobbyBehavior` uses fixed constants:
```ts
WAIT_MIN = 180, WAIT_MAX = 300  // same for all
speed = 3.0  // same for all
```

Change to read per-agent profile:
```ts
const profile = getAgentBehavior(agentId)
waitDuration = random(profile.waitMin, profile.waitMax)
speed = 3.0 * profile.moveSpeed
```

### Integration with AgentSprite.ts

Current thought bubbles are hardcoded in `IDLE_THOUGHTS` and `WORKING_THOUGHTS` objects inside AgentSprite.ts.

Change to import from shared:
```ts
import { getAgentBehavior } from "@oficina/shared"
// In thought cycle:
const profile = getAgentBehavior(this.agentId)
const thought = profile.idleThoughts[random]
```

---

## Architecture

### New Files
- `shared/src/agent-behaviors.ts` — AgentBehaviorProfile data + getAgentBehavior()
- `client/src/pixi/ReactionSystem.ts` — event reaction logic

### Modified Files
- `shared/src/agent-phrases.ts` — add reaction phrase types
- `shared/src/index.ts` — export new module
- `client/src/pixi/AgentSprite.ts` — use shared thoughts instead of hardcoded
- `client/src/pixi/LobbyBehavior.ts` — per-agent speed/timing from profile
- `client/src/pixi/InteriorScene.ts` — wire ReactionSystem into tick + state changes

### Data Flow

```
Agent state changes (via WebSocket)
  → InteriorScene.updateAgents()
    → ReactionSystem.onStateChange(agentId, oldState, newState)
      → Source sprite: show self-phrase bubble
      → Neighbor sprites: show reaction bubbles (staggered)
      → For waiting_input: turn neighbors to face source

LobbyBehavior.tick()
  → Per agent: read AgentBehaviorProfile
    → Apply moveSpeed to movement
    → Apply waitMin/waitMax to pauses
    → AgentSprite thought cycle reads idleThoughts from profile
```

---

## Not In Scope

- New sprite assets or animations (using existing idle/walk sheets)
- Conversation system improvements (Feature A — future)
- Panel/tab integration (Pixi-only)
- City scene changes (interior/lobby only)
