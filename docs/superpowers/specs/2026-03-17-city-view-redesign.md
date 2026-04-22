# City View Redesign — Design Spec

**Date:** 2026-03-17
**Status:** Approved
**Scope:** Replace side-view building with top-down pixel-art city

---

## 1. Overview

Transform the visualization from a single side-view building to a **top-down pixel-art city** where each building represents a functional group of agents. Clicking a building triggers a zoom-in animation that transitions to an interior view showing the agents working or resting inside.

### Goals

- Replace the Terraria-style side-view with a top-down city using Kenney Pico-8 City tiles
- Add clickable buildings with zoom-in animated transitions to interiors
- Use Kenney Roguelike Indoors tiles for interior views
- Keep existing LimeZu character sprites and animations
- Make the city feel alive with animated cars, decorations, and dialogue bubbles
- Dynamically assign buildings based on discovered agent groups

### Non-Goals

- No server-side changes (Express, WebSocket, Chokidar stay as-is)
- No changes to the agent discovery or state management protocol
- No full-immersion mode (panel lateral stays, possibly explored later)

---

## 2. Asset Sources

| Asset Pack | Tile Size | Scale | Rendered Size | Usage |
|-----------|-----------|-------|--------------|-------|
| Kenney Pico-8 City | 8x8 | 3x | 24x24 | City tilemap (buildings, roads, trees, cars) |
| Kenney Roguelike Indoors | 16x16 | 2x | 32x32 | Interior tilemaps (walls, floors, furniture) |
| LimeZu Characters | 16x32 | 2x | 32x64 | Agent sprites (existing, no changes) |

All Kenney assets are CC0 licensed.

**Files to copy into project:**
```
client/public/sprites/city/tilemap.png              — Pico-8 City spritesheet
client/public/sprites/indoors/roguelikeIndoor_transparent.png  — Roguelike Indoors spritesheet
```

---

## 3. Scene Architecture

### 3.1 SceneManager

New class that manages which scene is active and handles transitions.

**API:**
```typescript
class SceneManager {
  currentScene: 'city' | 'interior'
  currentBuildingId: string | null

  enterBuilding(buildingId: string): void  // zoom-in transition
  exitToCity(): void                        // zoom-out transition
}
```

**Responsibilities:**
- Holds references to CityScene and InteriorScene
- Orchestrates zoom transitions (scale + pivot + fade)
- Syncs with Zustand store (`currentScene`, `currentBuildingId`)
- Only the active scene renders (`visible = true/false`)

### 3.2 CityScene (Top-Down City View)

**Tilemap:** ~40x30 tiles of Pico-8 City (960x720 base at 3x scale, responsive to canvas).

**Layers (bottom to top):**
1. **Terrain** — Grass, dirt, water
2. **Roads** — Streets connecting buildings
3. **Buildings** — Clickable building containers in predefined slots
4. **Decoration** — Trees, benches, fences, lampposts (static)
5. **Animated** — Cars on roads, water/fountain animation
6. **UI** — Building labels, agent count badges, activity bubbles

**Building Slots:**
- Up to 6 predefined positions in the city layout
- Lobby always occupies the largest slot (bottom center)
- Remaining slots assigned dynamically to agent groups
- Unassigned slots render as "closed" buildings (dark windows, no label)

**Animated Elements:**
- 3-4 car sprites moving in loops along road paths
- Fountain/water with 2-frame animation
- Activity bubbles alternating over active buildings

### 3.3 InteriorScene (Building Interior View)

**Two layout types:**

**Office Interior (work buildings):**
- Walls, floor tiles from Roguelike Indoors
- Desks with monitors (accent-colored screens by building type)
- Up to 4-6 desk positions per building, expandable with rows
- Decorative furniture: bookshelves, plants, coffee machine, whiteboard
- Agents positioned at assigned desks (fixed when working/done/failed)

**Lobby Interior:**
- Relaxed environment: sofas, coffee table, arcade, water cooler, TV
- Predefined waypoints for agent movement
- Agents in `idle` state move freely between waypoints
- When two agents near same waypoint → conversation triggers

### 3.4 Transition Animation

**City → Interior (enter building):**
1. Camera zooms toward clicked building (scale up + pivot shift)
2. At ~4x zoom → fade to black (~200ms)
3. Replace with InteriorScene → fade in (~200ms)
4. Total duration: ~600-800ms

**Interior → City (exit):**
1. Fade out interior (~200ms)
2. Show city at zoomed-in position → zoom out to normal (~400ms)
3. Total duration: ~600ms
4. Triggered by: ESC key or "← Ciudad" button

---

## 4. City Layout

```
┌──────────────────────────────────────────┐
│  🌳🌳   [SLOT 1]     🚗→   [SLOT 2]  🌳│
│         ┌─────────┐   ═══  ┌─────────┐  │
│  🌳     │ edificio│   ═══  │ edificio│  │
│         └─────────┘   ═══  └─────────┘  │
│  ═══════════════════════════════════════ │
│  ═══════════════════════════════════════ │
│  🌳     ┌─────────┐   ═══  ┌─────────┐  │
│         │ edificio│   ═══  │ edificio│  │
│  🚗↓    [SLOT 3]     ═══  [SLOT 4]   🌳│
│         └─────────┘   ═══  └─────────┘  │
│  ═══════════════════════════════════════ │
│  🌳🌳   ┌───────────────────┐    🌳🌳   │
│         │                   │   🚗→     │
│         │    [LOBBY]        │           │
│         └───────────────────┘    🌳     │
│  🌳  bancas  fuente   🌳🌳  🌳         │
└──────────────────────────────────────────┘
```

### Dynamic Building Assignment

Agent grouping is computed **client-side** using the existing `role` field from `AgentMeta`. No server changes needed.

**Category derivation (client-side mapping function):**
```typescript
// client/src/pixi/buildingAssignment.ts
const ROLE_TO_CATEGORY: Record<string, string> = {
  'debugger': 'debugging',
  'sentry': 'debugging',
  'test': 'testing',
  'runner': 'testing',
  'creation': 'desarrollo',
  'refactoring': 'desarrollo',
  'analyzer': 'analisis',
  'docs': 'analisis',
};

function deriveCategory(agent: Agent): string {
  const roleLower = agent.role.toLowerCase();
  for (const [keyword, category] of Object.entries(ROLE_TO_CATEGORY)) {
    if (roleLower.includes(keyword)) return category;
  }
  // Fallback: use agent.id keyword matching
  const idLower = agent.id.toLowerCase();
  for (const [keyword, category] of Object.entries(ROLE_TO_CATEGORY)) {
    if (idLower.includes(keyword)) return category;
  }
  return 'general'; // uncategorized agents go to a "General" building
}
```

**Assignment rules:**
1. Categories are derived client-side from `role` (or `id` as fallback)
2. Each unique category gets assigned to a building slot
3. Lobby always exists — holds all `idle` agents regardless of category
4. If fewer groups than slots → extra slots show "closed" buildings
5. If more groups than slots → the two smallest groups merge into an "Otros" building
6. `buildingGroups` is recomputed whenever agents change (store subscription)

### Building Activity Indicators

| Agent State | Building Visual |
|-------------|----------------|
| `working` | Windows glow cyan (pulsing) |
| `done` | Windows glow green (steady) |
| `failed` | Windows glow red (steady) |
| `idle` | Normal windows (no glow) |
| Mixed states | Dominant state wins |

Agent count badge floats above each building: "3 agentes"

---

## 5. Dialogue Bubbles

### On City View (over buildings)

- Small bubbles emerge from active building roofs
- Show snippets of agent activity: "refactorizando...", "tests passing ✓", "☕ break"
- Alternate between agents if multiple are working
- Appear/disappear with fade, ~3 second duration, ~8 second interval

### In Interior View (over agents)

**Working agents (offices):**
- Thought bubbles based on agent personality (existing system)
- Work-related thoughts: "hmm... este bug...", "✓ test passed!", "compilando..."

**Idle agents (lobby):**
- Conversations between nearby agents (call and response with delay):
  - Agent A: "¿Viste el ultimo deploy?" → Agent B (1.5s later): "Si, paso todo verde 🎉"
  - Agent A: "Necesito cafe ☕" → Agent B: "Yo tambien 😴"
- Triggered when two agents are near the same waypoint
- Pool of conversation pairs per personality type

### BubbleManager

- Manages all bubbles across both scenes
- Object pool: max 3 visible simultaneously
- Fade in/out transitions (200ms)
- Queue system to prevent overlap

---

## 6. Lobby Behavior (Free Movement)

### Waypoint System

Predefined positions in the lobby interior:
- Sofa 1, Sofa 2, Coffee table, Arcade, Water cooler, TV area, Door area

### Movement Logic

```
Agent arrives at lobby (idle state)
  → Pick random waypoint
  → Walk toward it (using existing walk animations)
  → Arrive → idle animation → wait 3-5 seconds
  → Pick new random waypoint (different from current)
  → Repeat
```

### Conversations

- When 2+ agents are within 40px of the same waypoint
- Trigger paired dialogue bubbles (call → 1.5s delay → response)
- After conversation (~6 seconds total), both agents pick new waypoints

---

## 7. Store Changes (Zustand)

### New State

```typescript
interface StoreAdditions {
  currentScene: 'city' | 'interior'
  currentBuildingId: string | null
  buildingGroups: BuildingGroup[]

  enterBuilding: (buildingId: string) => void
  exitToCity: () => void
}

interface BuildingGroup {
  id: string
  name: string            // "Debugging", "Testing", etc.
  slotIndex: number       // Which city slot this group occupies
  agentIds: string[]      // Agents assigned to this building
  accentColor: number     // Hex color for the group
}
```

### Persisted

- `currentScene` and `currentBuildingId` — NOT persisted (always start at city)
- `buildingGroups` — NOT persisted (computed from agents on reconnect)

### Modified

- `showBuilding` → renamed to `showCity` (same toggle behavior)
- Panel split ratio: from 38%/62% to 55%/45%
- **Persist migration:** Bump `persist.version` from `1` to `2`. Add `migrate` function that maps `showBuilding` → `showCity` and drops stale keys

---

## 8. New Files

```
client/src/pixi/
  SceneManager.ts          — Scene lifecycle and transitions
  CityScene.ts             — City tilemap rendering + building slots + animated decorations
  InteriorScene.ts         — Interior tilemap rendering + agent positioning
  TilemapRenderer.ts       — Generic tilemap-from-JSON renderer (shared by both scenes)
  CityBuilding.ts          — Clickable building container (hitbox, label, indicators)
  InteriorLayout.ts        — Generates interior layout from template + agent count
  CarSprite.ts             — Animated car sprite moving along road path
  BubbleManager.ts         — Dialogue bubble pool and lifecycle
  LobbyBehavior.ts         — Waypoint movement + conversation triggers for idle agents

client/src/pixi/data/
  city-map.json            — City tilemap definition (see Tilemap JSON Schema below)
  office-template.json     — Interior template for work buildings
  lobby-template.json      — Interior template for lobby
  conversations.json       — Lobby conversation pairs by personality type
```

### Tilemap JSON Schema

Both city and interior tilemaps use a custom format:

```typescript
interface TilemapData {
  tileSize: number          // 8 for city, 16 for indoors
  cols: number              // map width in tiles
  rows: number              // map height in tiles
  spritesheet: string       // path to spritesheet asset
  sheetCols: number         // columns in spritesheet (for index→UV mapping)
  layers: TilemapLayer[]    // bottom to top render order
  buildingSlots?: BuildingSlot[]  // city-map only
  waypoints?: Waypoint[]          // lobby-template only
  deskPositions?: DeskPosition[]  // office-template only
  carPaths?: CarPath[]            // city-map only
}

interface TilemapLayer {
  name: string              // "terrain", "roads", "buildings", "decoration"
  data: number[]            // flat array of tile indices (row-major), -1 = empty
}

// Tile index → spritesheet UV:
//   col = index % sheetCols
//   row = Math.floor(index / sheetCols)
//   x = col * tileSize, y = row * tileSize

interface BuildingSlot {
  id: string                // "slot-1", "slot-2", ..., "lobby"
  x: number; y: number      // top-left tile position
  w: number; h: number      // size in tiles
  labelOffset: { x: number; y: number }  // label position relative to slot
}

interface Waypoint {
  id: string                // "sofa-1", "coffee", "arcade", etc.
  x: number; y: number      // pixel position within interior
}

interface DeskPosition {
  x: number; y: number      // pixel position for agent sprite
  facing: 'up' | 'down'     // which direction agent faces at desk
}

interface CarPath {
  points: { x: number; y: number }[]  // waypoints car follows in loop
  speed: number              // pixels per frame
}
```
```

## 9. Modified Files

```
client/src/pixi/
  OfficeScene.tsx           — Rewritten: now mounts SceneManager instead of old background
  OfficeBackground.ts       — DELETED (replaced by CityScene + InteriorScene)
  AgentSprite.ts            — Add `walkUp` animation (row 5 already in spritesheet). Clarification: AgentSprite instances only exist in InteriorScene, NOT in CityScene (city uses building indicators instead)
  positions.ts              — Rewritten: positions now depend on active scene
  SpriteManager.ts          — Add `walkUp` to CharFrames interface + extract row 5. Add city + indoor tileset loading (characters unchanged)

client/src/
  store.ts                  — Add new state fields (currentScene, buildingGroups, etc.)
  App.tsx                   — Adjust split ratio to 55%/45%

client/public/sprites/
  city/tilemap.png          — NEW: Pico-8 City spritesheet
  indoors/roguelikeIndoor_transparent.png  — NEW: Roguelike Indoors spritesheet
```

## 10. Performance Considerations

- **Tilemap caching:** Render tilemap layers to static textures (render once, display as single sprite)
- **Scene toggling:** Inactive scene has `visible = false` and skips tick updates
- **Car sprites:** Max 4, simple linear path interpolation
- **Bubble pool:** Max 3 per scene (city and interior each have their own pool). On scene transition, active bubbles are flushed immediately
- **Interior on-demand:** Interior tilemap only built when entering a building (lazy init)
- **No StrictMode** remains (Pixi v8 constraint)
- **Responsive resize:** City tilemap scales uniformly to fit the canvas (maintain aspect ratio). Compute scale factor as `min(canvasW / mapPixelW, canvasH / mapPixelH)`. Center the map if aspect ratios differ. Minimum canvas size: 600x400 — below this the city does not render. Resize is computed manually per CLAUDE.md conventions (no `resizeTo`)

---

## 11. What Does NOT Change

- **Server** (Express + WS + Chokidar) — zero modifications
- **WebSocket protocol** — same events, same payloads
- **Shared types** — new types added, existing untouched
- **Agent state machine** (idle/walking/working/done/failed) — same
- **Character spritesheets** (LimeZu) — same files, same frame extraction
- **SidePanel, StatusBar, ConnectDialog** — functional, just resized
