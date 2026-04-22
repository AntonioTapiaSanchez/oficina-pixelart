# City View Redesign Implementation Plan

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the side-view building visualization with a top-down pixel-art city where each building is a clickable area that zooms into an interior scene with agents.

**Architecture:** Two-scene system (CityScene + InteriorScene) managed by a SceneManager that orchestrates zoom transitions. City uses Kenney Pico-8 City tiles (8x8@3x), interiors use Kenney Roguelike Indoors tiles (16x16@2x). Existing LimeZu character sprites are reused in interior views only.

**Tech Stack:** Pixi.js v8, TypeScript, React 19, Zustand 5, Kenney CC0 tile assets

**Spec:** `docs/superpowers/specs/2026-03-17-city-view-redesign.md`

---

## File Structure

### New Files

| File | Responsibility |
|------|---------------|
| `client/src/pixi/TilemapRenderer.ts` | Generic tilemap renderer: loads spritesheet, parses JSON tilemap data, renders tile layers as Pixi Containers |
| `client/src/pixi/buildingAssignment.ts` | Derives agent categories from `role`/`id`, computes BuildingGroup[], assigns to building slots |
| `client/src/pixi/CityBuilding.ts` | Pixi Container for a single city building: hitbox, label, agent count badge, activity glow |
| `client/src/pixi/CityScene.ts` | City tilemap + building slots + animated cars + decorations. Composes TilemapRenderer + CityBuilding[] |
| `client/src/pixi/InteriorLayout.ts` | Generates interior positions (desk positions or lobby waypoints) from template data + agent count |
| `client/src/pixi/InteriorScene.ts` | Interior tilemap + agent sprites positioned inside. Uses TilemapRenderer + InteriorLayout + AgentSpriteContainer[] |
| `client/src/pixi/SceneManager.ts` | Manages CityScene/InteriorScene lifecycle, zoom transitions, syncs with store |
| `client/src/pixi/CarSprite.ts` | Animated car sprite that follows a looping path on city roads |
| `client/src/pixi/BubbleManager.ts` | Object pool for speech bubbles with fade in/out, per-scene pools, queue system |
| `client/src/pixi/LobbyBehavior.ts` | Waypoint-based free movement for idle agents in lobby + conversation triggers |
| `client/src/pixi/data/city-map.json` | City tilemap definition: tile layers, building slots, car paths, decoration positions |
| `client/src/pixi/data/office-template.json` | Interior template for work buildings: walls, floor, furniture tiles, desk positions |
| `client/src/pixi/data/lobby-template.json` | Interior template for lobby: walls, floor, furniture tiles, waypoints |
| `client/src/pixi/data/conversations.json` | Conversation pairs for lobby agent interactions |

### Modified Files

| File | Changes |
|------|---------|
| `client/src/store.ts` | Add `currentScene`, `currentBuildingId`, `buildingGroups`, `showCity`; persist migration v1→v2 |
| `client/src/pixi/SpriteManager.ts` | Add `walkUp` to CharFrames + extract row 5; add tileset loading for city/indoors |
| `client/src/pixi/AgentSprite.ts` | Add `walkUp` animation support; add `walkUp` frames field |
| `client/src/pixi/OfficeScene.tsx` | Rewrite: mount SceneManager instead of old background |
| `client/src/pixi/positions.ts` | Rewrite: positions now delegate to InteriorLayout based on active scene |
| `client/src/App.tsx` | Change split ratio 38%→55%, rename showBuilding→showCity |
| `client/src/components/Toolbar.tsx` | Rename showBuilding→showCity, update button text |

### Deleted Files

| File | Reason |
|------|--------|
| `client/src/pixi/OfficeBackground.ts` | Replaced by CityScene + InteriorScene |

---

## Task 1: Copy Assets + Setup

**Files:**
- Create: `client/public/sprites/city/tilemap.png`
- Create: `client/public/sprites/indoors/roguelikeIndoor_transparent.png`

- [ ] **Step 1: Create asset directories**

```bash
mkdir -p client/public/sprites/city
mkdir -p client/public/sprites/indoors
```

- [ ] **Step 2: Copy Kenney assets into project**

```bash
cp ~/Downloads/kenney_pico-8-city/Tilemap/tilemap.png client/public/sprites/city/tilemap.png
cp ~/Downloads/kenney_roguelike-indoors/Tilesheets/roguelikeIndoor_transparent.png client/public/sprites/indoors/roguelikeIndoor_transparent.png
```

- [ ] **Step 3: Verify assets are accessible**

Start dev server (`npm run dev` in client) and open browser console:
```javascript
// Should load without 404
fetch('/sprites/city/tilemap.png').then(r => console.log('city:', r.status))
fetch('/sprites/indoors/roguelikeIndoor_transparent.png').then(r => console.log('indoors:', r.status))
```
Expected: Both return 200.

- [ ] **Step 4: Commit**

```bash
git add client/public/sprites/city/tilemap.png client/public/sprites/indoors/roguelikeIndoor_transparent.png
git commit -m "chore: add Kenney Pico-8 City and Roguelike Indoors tilesets"
```

---

## Task 2: Store Changes + Persist Migration

**Files:**
- Modify: `client/src/store.ts`
- Modify: `client/src/components/Toolbar.tsx`
- Modify: `client/src/App.tsx`

- [ ] **Step 1: Add new types and state to store**

In `client/src/store.ts`, add the `BuildingGroup` interface after the existing `AgentProcess` interface:

```typescript
export interface BuildingGroup {
  id: string;
  name: string;
  slotIndex: number;
  agentIds: string[];
  accentColor: number;
}
```

Add these fields to the `OfficeStore` interface (replace `showBuilding` / `toggleBuilding`):

```typescript
// Replace:
//   showBuilding: boolean;
//   toggleBuilding: () => void;
// With:
showCity: boolean;
toggleCity: () => void;
currentScene: 'city' | 'interior';
currentBuildingId: string | null;
buildingGroups: BuildingGroup[];
enterBuilding: (buildingId: string) => void;
exitToCity: () => void;
setBuildingGroups: (groups: BuildingGroup[]) => void;
```

- [ ] **Step 2: Implement new state in the store body**

In the `create(...)` body, replace `showBuilding` / `toggleBuilding` implementations:

```typescript
showCity: true,
toggleCity: () => set((s) => ({ showCity: !s.showCity })),
currentScene: 'city' as const,
currentBuildingId: null,
buildingGroups: [],
enterBuilding: (buildingId) => set({ currentScene: 'interior', currentBuildingId: buildingId }),
exitToCity: () => set({ currentScene: 'city', currentBuildingId: null }),
setBuildingGroups: (groups) => set({ buildingGroups: groups }),
```

- [ ] **Step 3: Update persist config with migration**

Replace the persist config object:

```typescript
{
  name: "oficina-store",
  version: 2,
  partialize: (state) => ({
    projectPath: state.projectPath,
    projectName: state.projectName,
    showCity: state.showCity,
  }),
  migrate: (persisted: unknown, version: number) => {
    const state = persisted as Record<string, unknown>;
    if (version < 2) {
      // Migrate showBuilding → showCity
      if ('showBuilding' in state) {
        state.showCity = state.showBuilding;
        delete state.showBuilding;
      }
    }
    return state as never;
  },
},
```

- [ ] **Step 4: Update Toolbar.tsx**

The Toolbar "← Ciudad" button must trigger the Pixi transition in `SceneManager`, not just update the store. The store's `exitToCity()` only changes state — the actual animation lives in `SceneManager.exitToCity()`. Use a custom event to bridge Toolbar → SceneManager:

```typescript
// In Toolbar, dispatch a custom DOM event:
const handleExitToCity = () => {
  window.dispatchEvent(new CustomEvent('oficina:exit-to-city'));
};
```

In `OfficeScene.tsx` (Task 14), add a listener:

```typescript
const handleExitEvent = () => {
  sceneManagerRef.current?.handleExitRequest();
};
window.addEventListener('oficina:exit-to-city', handleExitEvent);
// Clean up in the return of the useEffect
return () => {
  window.removeEventListener('keydown', handleKeyDown);
  window.removeEventListener('oficina:exit-to-city', handleExitEvent);
};
```

Full Toolbar update:

```typescript
export function Toolbar() {
  const projectName = useOfficeStore((s) => s.projectName);
  const disconnect = useOfficeStore((s) => s.disconnect);
  const showCity = useOfficeStore((s) => s.showCity);
  const toggleCity = useOfficeStore((s) => s.toggleCity);
  const currentScene = useOfficeStore((s) => s.currentScene);

  const handleExitToCity = () => {
    window.dispatchEvent(new CustomEvent('oficina:exit-to-city'));
  };

  return (
    <div style={toolbar}>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <span style={{ color: "#e94560", fontSize: 11 }}>OFICINA</span>
        <span style={{ color: "#53d8fb" }}>{projectName}</span>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        {currentScene === 'interior' && (
          <button onClick={handleExitToCity} style={toggleBtn} title="Volver a la ciudad">
            {"← Ciudad"}
          </button>
        )}
        <button onClick={toggleCity} style={toggleBtn} title={showCity ? "Ocultar ciudad" : "Mostrar ciudad"}>
          {showCity ? "◧ Ocultar ciudad" : "◨ Mostrar ciudad"}
        </button>
        <button onClick={disconnect} style={disconnectBtn}>
          DESCONECTAR
        </button>
      </div>
    </div>
  );
}
```

- [ ] **Step 5: Update App.tsx split ratio and rename**

In `client/src/App.tsx`, the current code has a React Rules of Hooks violation — `showBuilding` hook is called after a conditional return. Fix both issues at once:

Move the hook to the **top** of the `App` function (before any conditional returns), and rename it:

```typescript
export function App() {
  const projectName = useOfficeStore((s) => s.projectName);
  const projectPath = useOfficeStore((s) => s.projectPath);
  const agentCount = useOfficeStore((s) => Object.keys(s.agents).length);
  const reconnect = useOfficeStore((s) => s.reconnect);
  const showCity = useOfficeStore((s) => s.showCity);      // ← MOVED UP (was line 51, after conditional returns)
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const [onboardingDone, setOnboardingDone] = useState(false);

  // ... rest of the function unchanged except:
  // - remove the old `const showBuilding = ...` line that was after the conditional returns
  // - change {showBuilding && ( to {showCity && (
  // - change width: "38%" to width: "55%"
  // - change minWidth: 360 to minWidth: 400
}
```

- [ ] **Step 6: Verify TypeScript compiles**

```bash
cd client && npx tsc --noEmit
```
Expected: No errors.

- [ ] **Step 7: Commit**

```bash
git add client/src/store.ts client/src/components/Toolbar.tsx client/src/App.tsx
git commit -m "feat: add city scene state to store with persist migration v1→v2"
```

---

## Task 3: SpriteManager — Add walkUp + Tileset Loading

**Files:**
- Modify: `client/src/pixi/SpriteManager.ts`

- [ ] **Step 1: Add walkUp to CharFrames interface**

```typescript
interface CharFrames {
  idle: Texture[];
  walkDown: Texture[];
  walkRight: Texture[];
  walkLeft: Texture[];
  walkUp: Texture[];   // NEW
}
```

- [ ] **Step 2: Extract walkUp row in loadCharacterFrames**

After `const walkRight = extractRow(walkTex, 4, 6);` add:

```typescript
const walkUp = extractRow(walkTex, 5, 6);
```

Update the frames object:

```typescript
const frames: CharFrames = { idle, walkDown, walkRight, walkLeft, walkUp };
```

- [ ] **Step 3: Add tileset loading functions**

Add at the bottom of `SpriteManager.ts`:

```typescript
// ─── Tileset Loading ────────────────────────────────────

let cityTilesetTexture: Texture | null = null;
let indoorsTilesetTexture: Texture | null = null;

export async function loadCityTileset(): Promise<Texture> {
  if (cityTilesetTexture) return cityTilesetTexture;
  cityTilesetTexture = await Assets.load('/sprites/city/tilemap.png');
  return cityTilesetTexture;
}

export async function loadIndoorsTileset(): Promise<Texture> {
  if (indoorsTilesetTexture) return indoorsTilesetTexture;
  indoorsTilesetTexture = await Assets.load('/sprites/indoors/roguelikeIndoor_transparent.png');
  return indoorsTilesetTexture;
}

export function extractTile(
  sheetTexture: Texture,
  tileIndex: number,
  tileSize: number,
  sheetCols: number,
  margin: number = 1,
): Texture {
  const col = tileIndex % sheetCols;
  const row = Math.floor(tileIndex / sheetCols);
  const x = col * (tileSize + margin);
  const y = row * (tileSize + margin);
  return new Texture({
    source: sheetTexture.source,
    frame: new Rectangle(x, y, tileSize, tileSize),
  });
}
```

- [ ] **Step 4: Verify TypeScript compiles**

```bash
cd client && npx tsc --noEmit
```
Expected: No errors.

- [ ] **Step 5: Commit**

```bash
git add client/src/pixi/SpriteManager.ts
git commit -m "feat: add walkUp animation + tileset loading to SpriteManager"
```

---

## Task 4: AgentSprite — Add walkUp Support

**Files:**
- Modify: `client/src/pixi/AgentSprite.ts`

- [ ] **Step 1: Add walkUp frames field**

After `private walkRightFrames: Texture[] = [];` add:

```typescript
private walkUpFrames: Texture[] = [];
```

- [ ] **Step 2: Load walkUp frames in loadSprites**

In `loadSprites()`, after `this.walkRightFrames = frames.walkRight;` add:

```typescript
this.walkUpFrames = frames.walkUp;
```

- [ ] **Step 3: Add walkUp case in playAnimation**

In the `switch (name)` inside `playAnimation()`, add before `default`:

```typescript
case "walkUp": frames = this.walkUpFrames; break;
```

- [ ] **Step 4: Use walkUp in tick movement**

In the `tick()` method, replace the movement direction logic:

```typescript
// Replace:
//   if (Math.abs(dx) > Math.abs(dy)) {
//     this.playAnimation(dx > 0 ? "walkRight" : "walkLeft");
//   } else {
//     this.playAnimation("walkDown");
//   }
// With:
if (Math.abs(dx) > Math.abs(dy)) {
  this.playAnimation(dx > 0 ? "walkRight" : "walkLeft");
} else {
  this.playAnimation(dy > 0 ? "walkDown" : "walkUp");
}
```

- [ ] **Step 5: Add destroyed guard in loadSprites**

In `loadSprites()`, after `const frames = await loadCharacterFrames(charKey);` add:

```typescript
// Guard against async completion after scene cleanup/destroy
if (this.destroyed) return;
```

This prevents "cannot read properties of destroyed object" if the scene is cleaned up while sprites are loading.

- [ ] **Step 6: Verify TypeScript compiles**

```bash
cd client && npx tsc --noEmit
```

- [ ] **Step 7: Commit**

```bash
git add client/src/pixi/AgentSprite.ts
git commit -m "feat: add walkUp animation to AgentSprite for top-down movement"
```

---

## Task 5: TilemapRenderer

**Files:**
- Create: `client/src/pixi/TilemapRenderer.ts`

- [ ] **Step 1: Create TilemapRenderer**

```typescript
import { Container, Sprite, Texture, Rectangle } from "pixi.js";

// ─── Tilemap Types ──────────────────────────────────────

export interface TilemapLayer {
  name: string;
  data: number[];    // flat row-major, -1 = empty
}

export interface BuildingSlot {
  id: string;
  x: number; y: number;
  w: number; h: number;
  labelOffset: { x: number; y: number };
}

export interface Waypoint {
  id: string;
  x: number; y: number;
}

export interface DeskPosition {
  x: number; y: number;
  facing: "up" | "down";
}

export interface CarPath {
  points: { x: number; y: number }[];
  speed: number;
}

export interface TilemapData {
  tileSize: number;
  cols: number;
  rows: number;
  spritesheet: string;
  sheetCols: number;
  margin?: number;
  layers: TilemapLayer[];
  buildingSlots?: BuildingSlot[];
  waypoints?: Waypoint[];
  deskPositions?: DeskPosition[];
  carPaths?: CarPath[];
}

// ─── Tile texture cache ─────────────────────────────────

const tileCache = new Map<string, Texture>();

function getTileTexture(
  sheetTexture: Texture,
  tileIndex: number,
  tileSize: number,
  sheetCols: number,
  margin: number,
): Texture {
  // Include tileSize + sheetCols + margin in key to avoid collisions across different tilesets
  const key = `${sheetTexture.uid}-${tileIndex}-${tileSize}-${sheetCols}-${margin}`;
  if (tileCache.has(key)) return tileCache.get(key)!;

  const col = tileIndex % sheetCols;
  const row = Math.floor(tileIndex / sheetCols);
  const x = col * (tileSize + margin);
  const y = row * (tileSize + margin);
  const tex = new Texture({
    source: sheetTexture.source,
    frame: new Rectangle(x, y, tileSize, tileSize),
  });
  tileCache.set(key, tex);
  return tex;
}

// ─── Renderer ───────────────────────────────────────────

export function renderTilemapLayer(
  sheetTexture: Texture,
  layer: TilemapLayer,
  cols: number,
  rows: number,
  tileSize: number,
  sheetCols: number,
  scale: number,
  margin: number = 1,
): Container {
  const container = new Container();

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      const tileIndex = layer.data[idx];
      if (tileIndex < 0) continue; // empty

      const tex = getTileTexture(sheetTexture, tileIndex, tileSize, sheetCols, margin);
      const sprite = new Sprite(tex);
      sprite.x = c * tileSize * scale;
      sprite.y = r * tileSize * scale;
      sprite.scale.set(scale);
      container.addChild(sprite);
    }
  }

  return container;
}

export function renderAllLayers(
  sheetTexture: Texture,
  data: TilemapData,
  scale: number,
): Container {
  const container = new Container();
  const margin = data.margin ?? 1;

  for (const layer of data.layers) {
    const layerContainer = renderTilemapLayer(
      sheetTexture, layer, data.cols, data.rows,
      data.tileSize, data.sheetCols, scale, margin,
    );
    layerContainer.label = layer.name;
    container.addChild(layerContainer);
  }

  return container;
}
```

- [ ] **Step 2: Verify TypeScript compiles**

```bash
cd client && npx tsc --noEmit
```

- [ ] **Step 3: Commit**

```bash
git add client/src/pixi/TilemapRenderer.ts
git commit -m "feat: add TilemapRenderer for rendering tilesheet-based maps"
```

---

## Task 6: Building Assignment Logic

**Files:**
- Create: `client/src/pixi/buildingAssignment.ts`

- [ ] **Step 1: Create buildingAssignment.ts**

```typescript
import type { Agent } from "@oficina/shared";
import type { BuildingGroup } from "../store";

// ─── Category derivation ────────────────────────────────

const ROLE_TO_CATEGORY: Record<string, string> = {
  debugger: "debugging",
  sentry: "debugging",
  test: "testing",
  runner: "testing",
  creation: "desarrollo",
  refactoring: "desarrollo",
  analyzer: "analisis",
  docs: "analisis",
};

const CATEGORY_NAMES: Record<string, string> = {
  debugging: "Debugging",
  testing: "Testing",
  desarrollo: "Desarrollo",
  analisis: "Analisis",
  general: "General",
};

const CATEGORY_COLORS: Record<string, number> = {
  debugging: 0xe94560,
  testing: 0x53d8fb,
  desarrollo: 0x4ade80,
  analisis: 0x8b5cf6,
  general: 0xffaa00,
};

export function deriveCategory(agent: Agent): string {
  const roleLower = agent.role.toLowerCase();
  for (const [keyword, category] of Object.entries(ROLE_TO_CATEGORY)) {
    if (roleLower.includes(keyword)) return category;
  }
  const idLower = agent.id.toLowerCase();
  for (const [keyword, category] of Object.entries(ROLE_TO_CATEGORY)) {
    if (idLower.includes(keyword)) return category;
  }
  return "general";
}

// ─── Building group computation ─────────────────────────

const MAX_BUILDING_SLOTS = 4; // excluding lobby

export function computeBuildingGroups(agents: Record<string, Agent>): BuildingGroup[] {
  // Group agents by category
  const categoryMap = new Map<string, string[]>();
  for (const [id, agent] of Object.entries(agents)) {
    const cat = deriveCategory(agent);
    if (!categoryMap.has(cat)) categoryMap.set(cat, []);
    categoryMap.get(cat)!.push(id);
  }

  // Convert to array and sort by size (largest first)
  let groups = Array.from(categoryMap.entries()).map(([cat, ids]) => ({
    category: cat,
    agentIds: ids,
  }));
  groups.sort((a, b) => b.agentIds.length - a.agentIds.length);

  // Merge smallest groups if too many
  while (groups.length > MAX_BUILDING_SLOTS) {
    // Merge two smallest
    const last = groups.pop()!;
    const secondLast = groups.pop()!;
    groups.push({
      category: "general",
      agentIds: [...secondLast.agentIds, ...last.agentIds],
    });
    groups.sort((a, b) => b.agentIds.length - a.agentIds.length);
  }

  // Assign to building slots
  const buildingGroups: BuildingGroup[] = groups.map((g, i) => ({
    id: `building-${g.category}`,
    name: CATEGORY_NAMES[g.category] || g.category,
    slotIndex: i,
    agentIds: g.agentIds,
    accentColor: CATEGORY_COLORS[g.category] || 0xffaa00,
  }));

  // Always add lobby
  buildingGroups.push({
    id: "lobby",
    name: "Lobby",
    slotIndex: MAX_BUILDING_SLOTS, // last slot
    agentIds: [], // all idle agents go here regardless
    accentColor: 0xffaa00,
  });

  return buildingGroups;
}
```

- [ ] **Step 2: Verify TypeScript compiles**

```bash
cd client && npx tsc --noEmit
```

- [ ] **Step 3: Commit**

```bash
git add client/src/pixi/buildingAssignment.ts
git commit -m "feat: add building assignment — derive categories from agent role/id"
```

---

## Task 7: City Tilemap Data

**Files:**
- Create: `client/src/pixi/data/city-map.json`

- [ ] **Step 1: Design the city tilemap**

This is the most visually creative step. Study the Kenney Pico-8 City sample map (`~/Downloads/kenney_pico-8-city/Tiled/sample-map.tmx`) and the individual tiles in `~/Downloads/kenney_pico-8-city/Tiles/` to identify the tile indices for:
- Grass (terrain base)
- Road tiles (horizontal, vertical, intersections, crossings)
- Building roofs and walls (various colors)
- Trees (multiple types)
- Water/fountain
- Benches, fences

The Pico-8 City spritesheet is 24 columns x 15 rows (360 tiles), 8x8 with 1px margin.

Key tile indices from the sample map (0-indexed, sample uses 1-indexed so subtract 1):
- Grass: ~44 (green), ~2 (light green variant)
- Roads: ~289-294, ~337-339 (horizontal), ~296-297, ~267-270 (vertical)
- Building walls: ~97-100, 121-124, 145-148, etc.
- Trees: ~263-264, ~287-288 (trunk+canopy pairs)
- Cars: ~324-325, ~302-303, ~276-277 (various orientations)

- [ ] **Step 2: Create city-map.json**

Create `client/src/pixi/data/city-map.json` with the following structure. The map should be approximately 40 columns x 30 rows. Design a city layout with:
- 4 building slots in a 2x2 grid (upper area)
- 1 lobby slot (larger, bottom center)
- Roads connecting all buildings
- Trees and decorations filling empty spaces
- 2-3 car paths along the roads

The JSON should follow the `TilemapData` interface from `TilemapRenderer.ts`. Use the terrain layer from the sample map as reference for tile indices. Building slots define rectangular regions where buildings will be rendered.

```json
{
  "tileSize": 8,
  "cols": 40,
  "rows": 30,
  "spritesheet": "/sprites/city/tilemap.png",
  "sheetCols": 24,
  "margin": 1,
  "layers": [
    {
      "name": "terrain",
      "data": [/* 1200 tile indices - grass base + dirt patches */]
    },
    {
      "name": "roads",
      "data": [/* 1200 tile indices - road network, -1 for empty */]
    },
    {
      "name": "buildings",
      "data": [/* 1200 tile indices - building roofs/walls at slot positions, -1 for empty */]
    },
    {
      "name": "decoration",
      "data": [/* 1200 tile indices - trees, benches, fences, -1 for empty */]
    }
  ],
  "buildingSlots": [
    { "id": "slot-0", "x": 3, "y": 2, "w": 8, "h": 6, "labelOffset": { "x": 4, "y": -1 } },
    { "id": "slot-1", "x": 22, "y": 2, "w": 8, "h": 6, "labelOffset": { "x": 4, "y": -1 } },
    { "id": "slot-2", "x": 3, "y": 12, "w": 8, "h": 6, "labelOffset": { "x": 4, "y": -1 } },
    { "id": "slot-3", "x": 22, "y": 12, "w": 8, "h": 6, "labelOffset": { "x": 4, "y": -1 } },
    { "id": "lobby", "x": 10, "y": 22, "w": 14, "h": 7, "labelOffset": { "x": 7, "y": -1 } }
  ],
  "carPaths": [
    {
      "points": [
        { "x": 0, "y": 72 },
        { "x": 320, "y": 72 }
      ],
      "speed": 0.5
    },
    {
      "points": [
        { "x": 320, "y": 168 },
        { "x": 0, "y": 168 }
      ],
      "speed": 0.4
    },
    {
      "points": [
        { "x": 120, "y": 0 },
        { "x": 120, "y": 240 }
      ],
      "speed": 0.3
    }
  ]
}
```

**IMPORTANT:** The actual tile data arrays must be filled with real tile indices from the Pico-8 City tileset. Study the sample-map.tmx CSV data (terrain layer) and the individual tile images to select appropriate tiles. The building layer should contain building roof/wall tiles at the slot positions. This requires manual tile selection — reference `~/Downloads/kenney_pico-8-city/Tiles/tile_NNNN.png` to visually identify tiles.

**Starter fallback while building:** To get the scene rendering immediately (for smoke testing), fill all terrain layer data with tile index `44` (grass) and all other layers with `-1` (empty). This ensures the tilemap renders something visible before artistic tile placement is done. Example for a 40x30 map:
```javascript
// Generate a flat-grass city-map.json data array (run in node):
const grass = Array(40 * 30).fill(44);
const empty = Array(40 * 30).fill(-1);
console.log(JSON.stringify(grass)); // use as terrain layer data
console.log(JSON.stringify(empty)); // use as roads/buildings/decoration layers
```

- [ ] **Step 3: Verify JSON is valid**

```bash
node -e "JSON.parse(require('fs').readFileSync('client/src/pixi/data/city-map.json', 'utf8')); console.log('Valid JSON')"
```

- [ ] **Step 4: Commit**

```bash
git add client/src/pixi/data/city-map.json
git commit -m "feat: add city tilemap data — layout with 5 building slots"
```

---

## Task 8: Interior Tilemap Data

**Files:**
- Create: `client/src/pixi/data/office-template.json`
- Create: `client/src/pixi/data/lobby-template.json`

- [ ] **Step 1: Study indoor tile indices**

The Roguelike Indoors spritesheet is 16x16 tiles with 1px margin. The sheet is 458x305 pixels. Calculate: (458 + 1) / (16 + 1) = 27 columns, (305 + 1) / (16 + 1) = 18 rows → 27 columns x 18 rows.

Study the preview image at `~/Downloads/kenney_roguelike-indoors/Preview.png` and identify tile indices for:
- Wood floor tiles
- Stone/brick wall tiles
- Desk/table tiles
- Chair tiles
- Bookshelf tiles
- Door tiles
- Computer/monitor tiles (or closest equivalent)
- Sofa/couch tiles
- Plant/decorative tiles

- [ ] **Step 2: Create office-template.json**

Create `client/src/pixi/data/office-template.json` for a 16x12 tile room (256x192 pixels at 1x, 512x384 at 2x):

```json
{
  "tileSize": 16,
  "cols": 16,
  "rows": 12,
  "spritesheet": "/sprites/indoors/roguelikeIndoor_transparent.png",
  "sheetCols": 27,
  "margin": 1,
  "layers": [
    {
      "name": "floor",
      "data": [/* 192 tile indices - wood floor base */]
    },
    {
      "name": "walls",
      "data": [/* 192 tile indices - walls on edges, -1 for interior */]
    },
    {
      "name": "furniture",
      "data": [/* 192 tile indices - desks, chairs, shelves, plants, -1 for empty */]
    }
  ],
  "deskPositions": [
    { "x": 96, "y": 96, "facing": "up" },
    { "x": 224, "y": 96, "facing": "up" },
    { "x": 96, "y": 192, "facing": "up" },
    { "x": 224, "y": 192, "facing": "up" }
  ]
}
```

**Note:** Desk positions are in pixels at 1x scale (multiply by scale factor for rendered positions). They indicate where agent sprites stand.

- [ ] **Step 3: Create lobby-template.json**

Create `client/src/pixi/data/lobby-template.json` for a 20x14 tile room (320x224 pixels at 1x):

```json
{
  "tileSize": 16,
  "cols": 20,
  "rows": 14,
  "spritesheet": "/sprites/indoors/roguelikeIndoor_transparent.png",
  "sheetCols": 27,
  "margin": 1,
  "layers": [
    {
      "name": "floor",
      "data": [/* 280 tile indices */]
    },
    {
      "name": "walls",
      "data": [/* 280 tile indices */]
    },
    {
      "name": "furniture",
      "data": [/* 280 tile indices - sofas, coffee table, arcade, water cooler, TV */]
    }
  ],
  "waypoints": [
    { "id": "sofa-1", "x": 64, "y": 80 },
    { "id": "sofa-2", "x": 64, "y": 176 },
    { "id": "coffee", "x": 160, "y": 128 },
    { "id": "arcade", "x": 256, "y": 80 },
    { "id": "water-cooler", "x": 256, "y": 176 },
    { "id": "tv", "x": 160, "y": 48 },
    { "id": "door", "x": 160, "y": 208 }
  ]
}
```

- [ ] **Step 4: Verify JSON is valid**

```bash
node -e "JSON.parse(require('fs').readFileSync('client/src/pixi/data/office-template.json', 'utf8')); console.log('office OK')"
node -e "JSON.parse(require('fs').readFileSync('client/src/pixi/data/lobby-template.json', 'utf8')); console.log('lobby OK')"
```

- [ ] **Step 5: Commit**

```bash
git add client/src/pixi/data/office-template.json client/src/pixi/data/lobby-template.json
git commit -m "feat: add interior tilemap templates — office and lobby layouts"
```

---

## Task 9: CityBuilding Component

**Files:**
- Create: `client/src/pixi/CityBuilding.ts`

- [ ] **Step 1: Create CityBuilding.ts**

```typescript
import { Container, Graphics, Text, TextStyle } from "pixi.js";
import type { BuildingGroup } from "../store";
import type { BuildingSlot } from "./TilemapRenderer";

const LABEL_STYLE = new TextStyle({
  fontFamily: "Press Start 2P, monospace",
  fontSize: 8,
  fill: "#ffffff",
  align: "center",
  dropShadow: { alpha: 0.8, color: "#000000", distance: 1, blur: 1 },
});

const BADGE_STYLE = new TextStyle({
  fontFamily: "Press Start 2P, monospace",
  fontSize: 6,
  fill: "#ffffff",
  align: "center",
});

export class CityBuilding extends Container {
  private hitbox: Graphics;
  private label: Text;
  private badge: Text;
  private glowGraphic: Graphics;
  private slot: BuildingSlot;
  private group: BuildingGroup | null = null;
  private glowPhase = 0;
  private closed = false;
  private tileScale: number;

  constructor(slot: BuildingSlot, tileScale: number) {
    super();
    this.slot = slot;
    this.tileScale = tileScale;

    const pixelW = slot.w * 8 * tileScale;
    const pixelH = slot.h * 8 * tileScale;
    const pixelX = slot.x * 8 * tileScale;
    const pixelY = slot.y * 8 * tileScale;

    this.x = pixelX;
    this.y = pixelY;

    // Glow overlay (behind hitbox)
    this.glowGraphic = new Graphics();
    this.glowGraphic.visible = false;
    this.addChild(this.glowGraphic);

    // Invisible hitbox for click detection
    this.hitbox = new Graphics();
    this.hitbox.rect(0, 0, pixelW, pixelH);
    this.hitbox.fill({ color: 0xffffff, alpha: 0.001 }); // near-invisible
    this.addChild(this.hitbox);

    // Label above building
    this.label = new Text({ text: "", style: LABEL_STYLE });
    this.label.anchor.set(0.5, 1);
    this.label.x = slot.labelOffset.x * 8 * tileScale;
    this.label.y = slot.labelOffset.y * 8 * tileScale;
    this.addChild(this.label);

    // Agent count badge
    this.badge = new Text({ text: "", style: BADGE_STYLE });
    this.badge.anchor.set(0.5, 0);
    this.badge.x = slot.labelOffset.x * 8 * tileScale;
    this.badge.y = slot.labelOffset.y * 8 * tileScale + 4;
    this.addChild(this.badge);

    // Interactive
    this.eventMode = "static";
    this.cursor = "pointer";
    this.on("pointerover", () => { this.alpha = 0.9; });
    this.on("pointerout", () => { this.alpha = 1; });
  }

  assignGroup(group: BuildingGroup | null): void {
    this.group = group;
    this.closed = group === null;

    if (group) {
      this.label.text = group.name;
      this.badge.text = `${group.agentIds.length} agentes`;
      this.badge.visible = group.agentIds.length > 0;
      this.eventMode = "static";
      this.cursor = "pointer";
    } else {
      this.label.text = "";
      this.badge.visible = false;
      this.eventMode = "none";
      this.cursor = "default";
    }
  }

  setActivityState(dominantState: string | null): void {
    this.glowGraphic.clear();
    if (!dominantState || dominantState === "idle" || this.closed) {
      this.glowGraphic.visible = false;
      return;
    }

    const pixelW = this.slot.w * 8 * this.tileScale;
    const pixelH = this.slot.h * 8 * this.tileScale;
    const colors: Record<string, number> = {
      working: 0x53d8fb,
      done: 0x4ade80,
      failed: 0xff6b6b,
    };
    const color = colors[dominantState] || 0x53d8fb;

    this.glowGraphic.rect(0, 0, pixelW, pixelH);
    this.glowGraphic.fill({ color, alpha: 0.15 });
    this.glowGraphic.visible = true;
  }

  tick(delta: number): void {
    if (this.glowGraphic.visible) {
      this.glowPhase += delta * 0.03;
      this.glowGraphic.alpha = 0.5 + Math.sin(this.glowPhase) * 0.3;
    }
  }

  getSlot(): BuildingSlot { return this.slot; }
  getGroup(): BuildingGroup | null { return this.group; }
}
```

- [ ] **Step 2: Verify TypeScript compiles**

```bash
cd client && npx tsc --noEmit
```

- [ ] **Step 3: Commit**

```bash
git add client/src/pixi/CityBuilding.ts
git commit -m "feat: add CityBuilding — clickable building with label, badge, glow"
```

---

## Task 10: CarSprite

**Files:**
- Create: `client/src/pixi/CarSprite.ts`

- [ ] **Step 1: Create CarSprite.ts**

```typescript
import { Sprite, Texture, Rectangle } from "pixi.js";
import type { CarPath } from "./TilemapRenderer";

// Car tile indices from Pico-8 City (0-indexed)
// These are common car tiles — adjust based on actual tileset inspection
const CAR_TILES = [
  { index: 275, flipX: false }, // car right
  { index: 276, flipX: false }, // car pair 1
  { index: 301, flipX: false }, // car pair 2
  { index: 323, flipX: false }, // car down
];

export class CarSprite extends Sprite {
  private path: CarPath;
  private progress = 0; // 0..1 along the path
  private segmentIndex = 0;
  private carSpeed: number;

  constructor(
    sheetTexture: Texture,
    path: CarPath,
    tileSize: number,
    sheetCols: number,
    scale: number,
    carIndex: number,
  ) {
    // Pick a car tile
    const car = CAR_TILES[carIndex % CAR_TILES.length];
    const col = car.index % sheetCols;
    const row = Math.floor(car.index / sheetCols);
    const margin = 1;
    const frame = new Rectangle(
      col * (tileSize + margin),
      row * (tileSize + margin),
      tileSize,
      tileSize,
    );
    const tex = new Texture({ source: sheetTexture.source, frame });

    super(tex);
    this.anchor.set(0.5, 0.5);
    this.scale.set(scale);
    if (car.flipX) this.scale.x *= -1;

    this.path = path;
    this.carSpeed = path.speed;
    // Path coordinates are in city tilemap pixel space (pre-CITY_SCALE).
    // The CityScene container applies CITY_SCALE, so car x/y must be raw path coords.
    this.x = path.points[0].x;
    this.y = path.points[0].y;
  }

  tick(delta: number): void {
    const pts = this.path.points;
    if (pts.length < 2) return;

    const from = pts[this.segmentIndex];
    const to = pts[(this.segmentIndex + 1) % pts.length];
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const segLen = Math.sqrt(dx * dx + dy * dy);

    this.progress += (this.carSpeed * delta) / segLen;

    if (this.progress >= 1) {
      this.progress = 0;
      this.segmentIndex = (this.segmentIndex + 1) % pts.length;
      // If looped back to start, reset to first point
      if (this.segmentIndex === 0) {
        this.x = pts[0].x;
        this.y = pts[0].y;
        return;
      }
    }

    // Use raw path coords — parent CityScene container applies CITY_SCALE
    this.x = from.x + dx * this.progress;
    this.y = from.y + dy * this.progress;
  }
}
```

- [ ] **Step 2: Verify TypeScript compiles**

```bash
cd client && npx tsc --noEmit
```

- [ ] **Step 3: Commit**

```bash
git add client/src/pixi/CarSprite.ts
git commit -m "feat: add CarSprite — animated car following road paths"
```

---

## Task 11: CityScene

**Files:**
- Create: `client/src/pixi/CityScene.ts`

- [ ] **Step 1: Create CityScene.ts**

```typescript
import { Container, Assets } from "pixi.js";
import { renderAllLayers } from "./TilemapRenderer";
import type { TilemapData } from "./TilemapRenderer";
import { CityBuilding } from "./CityBuilding";
import { CarSprite } from "./CarSprite";
import type { BuildingGroup } from "../store";
import cityMapData from "./data/city-map.json";

const CITY_SCALE = 3; // 8px tiles rendered at 24px

export class CityScene extends Container {
  private tilemapContainer: Container | null = null;
  private buildingLayer = new Container();
  private animatedLayer = new Container();
  private buildings: CityBuilding[] = [];
  private cars: CarSprite[] = [];
  private ready = false;

  async init(): Promise<void> {
    const mapData = cityMapData as TilemapData;
    const sheetTexture = await Assets.load(mapData.spritesheet);

    // Render tile layers
    this.tilemapContainer = renderAllLayers(sheetTexture, mapData, CITY_SCALE);
    this.addChild(this.tilemapContainer);

    // Building slots (interactive overlay)
    this.addChild(this.buildingLayer);
    if (mapData.buildingSlots) {
      for (const slot of mapData.buildingSlots) {
        const building = new CityBuilding(slot, CITY_SCALE);
        this.buildings.push(building);
        this.buildingLayer.addChild(building);
      }
    }

    // Animated cars
    this.addChild(this.animatedLayer);
    if (mapData.carPaths) {
      for (let i = 0; i < mapData.carPaths.length; i++) {
        const car = new CarSprite(
          sheetTexture, mapData.carPaths[i],
          mapData.tileSize, mapData.sheetCols, CITY_SCALE, i,
        );
        this.cars.push(car);
        this.animatedLayer.addChild(car);
      }
    }

    this.ready = true;
  }

  updateBuildingGroups(groups: BuildingGroup[]): void {
    for (const building of this.buildings) {
      const slot = building.getSlot();
      const group = groups.find((g) => {
        if (slot.id === "lobby") return g.id === "lobby";
        return g.slotIndex === parseInt(slot.id.replace("slot-", ""), 10);
      });
      building.assignGroup(group || null);
    }
  }

  updateActivityStates(agents: Record<string, { state: string }>, groups: BuildingGroup[]): void {
    for (const building of this.buildings) {
      const group = building.getGroup();
      if (!group) {
        building.setActivityState(null);
        continue;
      }

      // Find dominant state among group's agents
      const states = group.agentIds
        .map((id) => agents[id]?.state)
        .filter(Boolean);

      let dominant: string | null = null;
      if (states.includes("failed")) dominant = "failed";
      else if (states.includes("working")) dominant = "working";
      else if (states.includes("done")) dominant = "done";

      building.setActivityState(dominant);
    }
  }

  onBuildingClick(callback: (buildingId: string) => void): void {
    for (const building of this.buildings) {
      building.on("pointertap", () => {
        const group = building.getGroup();
        if (group) callback(group.id);
      });
    }
  }

  tick(delta: number): void {
    if (!this.ready) return;
    for (const car of this.cars) car.tick(delta);
    for (const building of this.buildings) building.tick(delta);
  }

  getMapPixelSize(): { w: number; h: number } {
    const map = cityMapData as TilemapData;
    return {
      w: map.cols * map.tileSize * CITY_SCALE,
      h: map.rows * map.tileSize * CITY_SCALE,
    };
  }

  getBuildingWorldPosition(buildingId: string): { x: number; y: number; w: number; h: number } | null {
    for (const building of this.buildings) {
      const group = building.getGroup();
      if (group?.id === buildingId) {
        const slot = building.getSlot();
        return {
          x: slot.x * 8 * CITY_SCALE,
          y: slot.y * 8 * CITY_SCALE,
          w: slot.w * 8 * CITY_SCALE,
          h: slot.h * 8 * CITY_SCALE,
        };
      }
    }
    return null;
  }
}
```

- [ ] **Step 2: Verify TypeScript compiles**

```bash
cd client && npx tsc --noEmit
```

- [ ] **Step 3: Commit**

```bash
git add client/src/pixi/CityScene.ts
git commit -m "feat: add CityScene — city tilemap with buildings, cars, click handlers"
```

---

## Task 12: InteriorLayout + InteriorScene

**Files:**
- Create: `client/src/pixi/InteriorLayout.ts`
- Create: `client/src/pixi/InteriorScene.ts`

- [ ] **Step 1: Create InteriorLayout.ts**

```typescript
import type { DeskPosition, Waypoint } from "./TilemapRenderer";

export interface InteriorPositions {
  type: "office" | "lobby";
  deskPositions: DeskPosition[];
  waypoints: Waypoint[];
  scale: number;
}

export function getInteriorPositions(
  buildingId: string,
  officeTemplate: { deskPositions?: DeskPosition[] },
  lobbyTemplate: { waypoints?: Waypoint[] },
  scale: number,
): InteriorPositions {
  if (buildingId === "lobby") {
    return {
      type: "lobby",
      deskPositions: [],
      waypoints: (lobbyTemplate.waypoints || []).map((wp) => ({
        ...wp,
        x: wp.x * scale,
        y: wp.y * scale,
      })),
      scale,
    };
  }

  return {
    type: "office",
    deskPositions: (officeTemplate.deskPositions || []).map((dp) => ({
      ...dp,
      x: dp.x * scale,
      y: dp.y * scale,
    })),
    waypoints: [],
    scale,
  };
}
```

- [ ] **Step 2: Create InteriorScene.ts**

```typescript
import { Container, Assets } from "pixi.js";
import { renderAllLayers } from "./TilemapRenderer";
import type { TilemapData } from "./TilemapRenderer";
import { getInteriorPositions } from "./InteriorLayout";
import { AgentSpriteContainer } from "./AgentSprite";
import type { Agent } from "@oficina/shared";
import officeTemplateData from "./data/office-template.json";
import lobbyTemplateData from "./data/lobby-template.json";

const INTERIOR_SCALE = 2; // 16px tiles rendered at 32px

export class InteriorScene extends Container {
  private tilemapContainer: Container | null = null;
  private agentContainer = new Container();
  private sprites: Record<string, AgentSpriteContainer> = {};
  private currentBuildingId: string | null = null;
  private ready = false;
  private onAgentClick: ((agentId: string) => void) | null = null;

  constructor() {
    super();
    this.addChild(this.agentContainer);
  }

  async loadInterior(buildingId: string, agents: Record<string, Agent>, agentIds: string[]): Promise<void> {
    // Clean previous interior
    this.cleanup();
    this.currentBuildingId = buildingId;

    const isLobby = buildingId === "lobby";
    const templateData = (isLobby ? lobbyTemplateData : officeTemplateData) as TilemapData;

    // Load tileset and render
    const sheetTexture = await Assets.load(templateData.spritesheet);
    this.tilemapContainer = renderAllLayers(sheetTexture, templateData, INTERIOR_SCALE);
    this.addChildAt(this.tilemapContainer, 0);

    // Get positions
    const positions = getInteriorPositions(
      buildingId,
      officeTemplateData as { deskPositions?: { x: number; y: number; facing: "up" | "down" }[] },
      lobbyTemplateData as { waypoints?: { id: string; x: number; y: number }[] },
      INTERIOR_SCALE,
    );

    // Place agents
    if (isLobby) {
      // In lobby: all idle agents from the full agents map
      const idleAgents = Object.entries(agents)
        .filter(([, a]) => a.state === "idle")
        .map(([id]) => id);

      for (let i = 0; i < idleAgents.length; i++) {
        const agentId = idleAgents[i];
        const agent = agents[agentId];
        const wp = positions.waypoints[i % positions.waypoints.length];
        this.createAgentSprite(agent, wp.x, wp.y);
      }
    } else {
      // In office: agents assigned to this building
      for (let i = 0; i < agentIds.length; i++) {
        const agent = agents[agentIds[i]];
        if (!agent) continue;
        const desk = positions.deskPositions[i % positions.deskPositions.length];
        this.createAgentSprite(agent, desk.x, desk.y);
      }
    }

    this.ready = true;
  }

  private createAgentSprite(agent: Agent, x: number, y: number): void {
    const sprite = new AgentSpriteContainer(agent, x, y);
    sprite.on("pointertap", () => {
      if (this.onAgentClick) this.onAgentClick(agent.id);
    });
    this.sprites[agent.id] = sprite;
    this.agentContainer.addChild(sprite);
  }

  setOnAgentClick(callback: (agentId: string) => void): void {
    this.onAgentClick = callback;
  }

  updateAgents(agents: Record<string, Agent>): void {
    for (const [id, sprite] of Object.entries(this.sprites)) {
      const agent = agents[id];
      if (agent) sprite.updateState(agent);
    }
  }

  setAgentSelected(agentId: string | null): void {
    for (const [id, sprite] of Object.entries(this.sprites)) {
      sprite.setSelected(id === agentId);
    }
  }

  tick(delta: number): void {
    if (!this.ready) return;
    for (const sprite of Object.values(this.sprites)) {
      sprite.tick(delta);
    }
  }

  cleanup(): void {
    if (this.tilemapContainer) {
      this.removeChild(this.tilemapContainer);
      this.tilemapContainer.destroy({ children: true });
      this.tilemapContainer = null;
    }
    for (const sprite of Object.values(this.sprites)) {
      this.agentContainer.removeChild(sprite);
      sprite.destroy({ children: true });
    }
    this.sprites = {};
    this.ready = false;
  }

  getScenePixelSize(): { w: number; h: number } {
    const isLobby = this.currentBuildingId === "lobby";
    const data = (isLobby ? lobbyTemplateData : officeTemplateData) as TilemapData;
    return {
      w: data.cols * data.tileSize * INTERIOR_SCALE,
      h: data.rows * data.tileSize * INTERIOR_SCALE,
    };
  }
}
```

- [ ] **Step 3: Verify TypeScript compiles**

```bash
cd client && npx tsc --noEmit
```

- [ ] **Step 4: Commit**

```bash
git add client/src/pixi/InteriorLayout.ts client/src/pixi/InteriorScene.ts
git commit -m "feat: add InteriorScene — tilemap interior with agent placement"
```

---

## Task 13: SceneManager + Transitions

**Files:**
- Create: `client/src/pixi/SceneManager.ts`

- [ ] **Step 1: Create SceneManager.ts**

```typescript
import { Container, Graphics } from "pixi.js";
import { CityScene } from "./CityScene";
import { InteriorScene } from "./InteriorScene";
import { useOfficeStore } from "../store";
import { computeBuildingGroups } from "./buildingAssignment";
import type { Agent } from "@oficina/shared";

const TRANSITION_DURATION = 700; // ms
const ZOOM_TARGET = 4;

export class SceneManager extends Container {
  private cityScene: CityScene;
  private interiorScene: InteriorScene;
  private fadeOverlay: Graphics;
  private transitioning = false;
  private canvasW: number;
  private canvasH: number;

  constructor(canvasW: number, canvasH: number) {
    super();
    this.canvasW = canvasW;
    this.canvasH = canvasH;

    this.cityScene = new CityScene();
    this.interiorScene = new InteriorScene();
    this.interiorScene.visible = false;

    // Fade overlay for transitions
    this.fadeOverlay = new Graphics();
    this.fadeOverlay.rect(0, 0, canvasW, canvasH);
    this.fadeOverlay.fill(0x000000);
    this.fadeOverlay.alpha = 0;
    this.fadeOverlay.visible = false;

    this.addChild(this.cityScene);
    this.addChild(this.interiorScene);
    this.addChild(this.fadeOverlay); // always on top

    // Scale city to fit canvas
    this.scaleCityToFit();
  }

  async init(): Promise<void> {
    await this.cityScene.init();

    // Set up building click handler
    this.cityScene.onBuildingClick((buildingId) => {
      if (!this.transitioning) {
        this.enterBuilding(buildingId);
      }
    });

    // Set up agent click handler
    this.interiorScene.setOnAgentClick((agentId) => {
      useOfficeStore.getState().selectAgent(agentId);
    });

    // Initial building group sync
    const agents = useOfficeStore.getState().agents;
    this.syncBuildingGroups(agents);
  }

  private scaleCityToFit(): void {
    // Spec requires minimum canvas size 600x400. Below this, city does not render.
    if (this.canvasW < 600 || this.canvasH < 400) {
      this.cityScene.visible = false;
      return;
    }
    this.cityScene.visible = true;
    const mapSize = this.cityScene.getMapPixelSize();
    const scaleX = this.canvasW / mapSize.w;
    const scaleY = this.canvasH / mapSize.h;
    const fitScale = Math.min(scaleX, scaleY);
    this.cityScene.scale.set(fitScale);

    // Center
    this.cityScene.x = (this.canvasW - mapSize.w * fitScale) / 2;
    this.cityScene.y = (this.canvasH - mapSize.h * fitScale) / 2;
  }

  syncBuildingGroups(agents: Record<string, Agent>): void {
    const groups = computeBuildingGroups(agents);
    useOfficeStore.getState().setBuildingGroups(groups);
    this.cityScene.updateBuildingGroups(groups);
    this.cityScene.updateActivityStates(agents, groups);
  }

  async enterBuilding(buildingId: string): Promise<void> {
    if (this.transitioning) return;
    this.transitioning = true;

    const store = useOfficeStore.getState();
    const group = store.buildingGroups.find((g) => g.id === buildingId);
    if (!group) { this.transitioning = false; return; }

    // Get building position for zoom target
    const pos = this.cityScene.getBuildingWorldPosition(buildingId);

    // Phase 1: Zoom in on city (animate scale + pivot)
    await this.animateZoomIn(pos);

    // Phase 2: Fade to black
    await this.animateFade(0, 1, 200);

    // Phase 3: Switch scenes
    this.cityScene.visible = false;
    this.cityScene.scale.set(1);
    this.cityScene.pivot.set(0, 0);
    this.scaleCityToFit(); // reset for when we come back

    // Load interior
    await this.interiorScene.loadInterior(
      buildingId,
      store.agents,
      group.agentIds,
    );

    // Center interior in canvas
    const intSize = this.interiorScene.getScenePixelSize();
    this.interiorScene.x = (this.canvasW - intSize.w) / 2;
    this.interiorScene.y = (this.canvasH - intSize.h) / 2;
    this.interiorScene.visible = true;

    // Phase 4: Fade in
    await this.animateFade(1, 0, 200);

    store.enterBuilding(buildingId);
    this.transitioning = false;
  }

  async exitToCity(): Promise<void> {
    if (this.transitioning) return;
    this.transitioning = true;

    // Phase 1: Fade out interior
    await this.animateFade(0, 1, 200);

    // Phase 2: Switch scenes
    this.interiorScene.visible = false;
    this.interiorScene.cleanup();

    this.scaleCityToFit();
    this.cityScene.visible = true;

    // Refresh building states
    const agents = useOfficeStore.getState().agents;
    this.syncBuildingGroups(agents);

    // Phase 3: Fade in city
    await this.animateFade(1, 0, 200);

    useOfficeStore.getState().exitToCity();
    this.transitioning = false;
  }

  private animateZoomIn(pos: { x: number; y: number; w: number; h: number } | null): Promise<void> {
    return new Promise((resolve) => {
      if (!pos) { resolve(); return; }

      const cityScale = this.cityScene.scale.x;
      const centerX = (pos.x + pos.w / 2) * cityScale + this.cityScene.x;
      const centerY = (pos.y + pos.h / 2) * cityScale + this.cityScene.y;

      const startScale = cityScale;
      const targetScale = cityScale * ZOOM_TARGET;
      const duration = TRANSITION_DURATION - 400; // leave room for fades
      const startTime = Date.now();

      const animate = () => {
        const elapsed = Date.now() - startTime;
        const t = Math.min(elapsed / duration, 1);
        const eased = 1 - Math.pow(1 - t, 3); // ease-out cubic

        const currentScale = startScale + (targetScale - startScale) * eased;
        this.cityScene.scale.set(currentScale);

        // Keep building center fixed on screen.
        // Pixi renders container at: screenPos = position - pivot * scale
        // So to keep centerX on screen: position = centerX + pivot * scale... but
        // we want to zoom toward the building center so pivot = building center in local coords.
        const pivotX = centerX / currentScale;
        const pivotY = centerY / currentScale;
        this.cityScene.pivot.set(pivotX, pivotY);
        // Position such that pivot lands at screen center
        this.cityScene.x = this.canvasW / 2;
        this.cityScene.y = this.canvasH / 2;

        if (t < 1) requestAnimationFrame(animate);
        else resolve();
      };
      requestAnimationFrame(animate);
    });
  }

  private animateFade(fromAlpha: number, toAlpha: number, duration: number): Promise<void> {
    return new Promise((resolve) => {
      this.fadeOverlay.visible = true;
      this.fadeOverlay.alpha = fromAlpha;
      const startTime = Date.now();

      const animate = () => {
        const elapsed = Date.now() - startTime;
        const t = Math.min(elapsed / duration, 1);
        this.fadeOverlay.alpha = fromAlpha + (toAlpha - fromAlpha) * t;

        if (t < 1) {
          requestAnimationFrame(animate);
        } else {
          if (toAlpha === 0) this.fadeOverlay.visible = false;
          resolve();
        }
      };
      requestAnimationFrame(animate);
    });
  }

  tick(delta: number): void {
    const currentScene = useOfficeStore.getState().currentScene;
    if (currentScene === "city") {
      this.cityScene.tick(delta);
    } else {
      this.interiorScene.tick(delta);
    }
  }

  updateAgents(agents: Record<string, Agent>): void {
    const currentScene = useOfficeStore.getState().currentScene;
    if (currentScene === "city") {
      this.syncBuildingGroups(agents);
    } else {
      this.interiorScene.updateAgents(agents);
    }
  }

  setAgentSelected(agentId: string | null): void {
    this.interiorScene.setAgentSelected(agentId);
  }

  handleExitRequest(): void {
    const currentScene = useOfficeStore.getState().currentScene;
    if (currentScene === "interior" && !this.transitioning) {
      this.exitToCity();
    }
  }
}
```

- [ ] **Step 2: Verify TypeScript compiles**

```bash
cd client && npx tsc --noEmit
```

- [ ] **Step 3: Commit**

```bash
git add client/src/pixi/SceneManager.ts
git commit -m "feat: add SceneManager — zoom transitions between city and interior"
```

---

## Task 14: Rewrite OfficeScene.tsx

**Files:**
- Modify: `client/src/pixi/OfficeScene.tsx`
- Delete: `client/src/pixi/OfficeBackground.ts`

- [ ] **Step 1: Rewrite OfficeScene.tsx**

Replace the entire file content of `client/src/pixi/OfficeScene.tsx`:

```typescript
import { useEffect, useRef, useCallback } from "react";
import { Application } from "pixi.js";
import { useOfficeStore } from "../store";
import { SceneManager } from "./SceneManager";
import type { Agent } from "@oficina/shared";

export function OfficeScene() {
  const containerRef = useRef<HTMLDivElement>(null);
  const appRef = useRef<Application | null>(null);
  const sceneManagerRef = useRef<SceneManager | null>(null);
  const readyRef = useRef(false);

  const agents = useOfficeStore((s) => s.agents);
  const selectedAgentId = useOfficeStore((s) => s.selectedAgentId);

  const syncAgents = useCallback((agentRecord: Record<string, Agent>) => {
    const manager = sceneManagerRef.current;
    if (!manager || !readyRef.current) return;
    manager.updateAgents(agentRecord);
  }, []);

  // Init Pixi
  useEffect(() => {
    const container = containerRef.current;
    if (!container || appRef.current) return;

    const app = new Application();
    appRef.current = app;

    const width = container.clientWidth || 800;
    const height = container.clientHeight || 550;

    app.init({
      width,
      height,
      background: 0x0a0a1a,
      antialias: false,
      autoDensity: true,
      resolution: window.devicePixelRatio || 1,
    }).then(async () => {
      container.appendChild(app.canvas);
      app.canvas.style.width = "100%";
      app.canvas.style.height = "100%";
      app.canvas.style.imageRendering = "pixelated";

      // Create and init SceneManager
      const manager = new SceneManager(width, height);
      sceneManagerRef.current = manager;
      app.stage.addChild(manager);

      await manager.init();

      // Ticker
      app.ticker.add((ticker) => {
        manager.tick(ticker.deltaTime);
      });

      readyRef.current = true;

      // Initial sync
      const currentAgents = useOfficeStore.getState().agents;
      if (Object.keys(currentAgents).length > 0) {
        syncAgents(currentAgents);
      }
    });

    // ESC key handler
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        sceneManagerRef.current?.handleExitRequest();
      }
    };
    // Custom event from Toolbar "← Ciudad" button (bridges React → Pixi)
    const handleExitEvent = () => {
      sceneManagerRef.current?.handleExitRequest();
    };
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("oficina:exit-to-city", handleExitEvent);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("oficina:exit-to-city", handleExitEvent);
    };
  }, [syncAgents]);

  // Sync on agent changes
  useEffect(() => {
    syncAgents(agents);
  }, [agents, syncAgents]);

  // Selection highlight
  useEffect(() => {
    sceneManagerRef.current?.setAgentSelected(selectedAgentId);
  }, [selectedAgentId]);

  return <div ref={containerRef} style={{ width: "100%", height: "100%" }} />;
}
```

- [ ] **Step 2: Delete OfficeBackground.ts**

```bash
rm client/src/pixi/OfficeBackground.ts
```

- [ ] **Step 3: Update positions.ts**

Replace the entire file content of `client/src/pixi/positions.ts`:

```typescript
// positions.ts is now a thin wrapper.
// Actual position logic lives in InteriorLayout.ts and CityBuilding.ts.
// This file exists for backwards compatibility with any remaining imports.

export interface Position {
  x: number;
  y: number;
}
```

- [ ] **Step 4: Verify TypeScript compiles**

```bash
cd client && npx tsc --noEmit
```
Expected: No errors. If there are import errors from other files referencing `OfficeBackground` exports, remove those imports.

- [ ] **Step 5: Commit**

```bash
git add client/src/pixi/OfficeScene.tsx client/src/pixi/positions.ts
git rm client/src/pixi/OfficeBackground.ts
git commit -m "feat: replace building view with city scene — rewrite OfficeScene, delete OfficeBackground"
```

---

## Task 15: BubbleManager

**Files:**
- Create: `client/src/pixi/BubbleManager.ts`

- [ ] **Step 1: Create BubbleManager.ts**

```typescript
import { Container, Graphics, Text, TextStyle } from "pixi.js";

const BUBBLE_STYLE = new TextStyle({
  fontFamily: "Press Start 2P, monospace",
  fontSize: 8,
  fill: "#111111",
  align: "center",
  wordWrap: true,
  wordWrapWidth: 100,
});

const MAX_VISIBLE = 3;
const BUBBLE_DURATION = 180; // ~3 seconds at 60fps
const BUBBLE_FADE = 12; // ~200ms fade

interface ActiveBubble {
  container: Container;
  timer: number;
  fading: boolean;
}

export class BubbleManager {
  private parent: Container;
  private activeBubbles: ActiveBubble[] = [];
  private queue: { x: number; y: number; text: string }[] = [];

  constructor(parent: Container) {
    this.parent = parent;
  }

  showBubble(x: number, y: number, text: string): void {
    if (this.activeBubbles.length >= MAX_VISIBLE) {
      this.queue.push({ x, y, text });
      return;
    }
    this.createBubble(x, y, text);
  }

  private createBubble(x: number, y: number, text: string): void {
    const container = new Container();
    container.x = x;
    container.y = y;

    const textObj = new Text({ text, style: BUBBLE_STYLE });
    textObj.anchor.set(0.5, 0.5);

    const padding = 6;
    const tw = textObj.width + padding * 2;
    const th = textObj.height + padding * 2;

    const bg = new Graphics();
    bg.roundRect(-tw / 2, -th / 2, tw, th, 4);
    bg.fill({ color: 0xffffff, alpha: 0.92 });
    bg.stroke({ color: 0x888888, width: 0.5 });
    // Tail
    bg.moveTo(-3, th / 2);
    bg.lineTo(0, th / 2 + 5);
    bg.lineTo(3, th / 2);
    bg.fill({ color: 0xffffff, alpha: 0.92 });

    container.addChild(bg);
    container.addChild(textObj);
    container.alpha = 0;

    this.parent.addChild(container);
    this.activeBubbles.push({ container, timer: 0, fading: false });
  }

  tick(delta: number): void {
    for (let i = this.activeBubbles.length - 1; i >= 0; i--) {
      const bubble = this.activeBubbles[i];
      bubble.timer += delta;

      // Fade in
      if (bubble.timer < BUBBLE_FADE) {
        bubble.container.alpha = bubble.timer / BUBBLE_FADE;
      }
      // Visible
      else if (bubble.timer < BUBBLE_DURATION - BUBBLE_FADE) {
        bubble.container.alpha = 1;
      }
      // Fade out
      else if (bubble.timer < BUBBLE_DURATION) {
        const fadeProgress = (bubble.timer - (BUBBLE_DURATION - BUBBLE_FADE)) / BUBBLE_FADE;
        bubble.container.alpha = 1 - fadeProgress;
      }
      // Remove
      else {
        this.parent.removeChild(bubble.container);
        bubble.container.destroy({ children: true });
        this.activeBubbles.splice(i, 1);

        // Process queue
        if (this.queue.length > 0) {
          const next = this.queue.shift()!;
          this.createBubble(next.x, next.y, next.text);
        }
      }
    }
  }

  flush(): void {
    for (const bubble of this.activeBubbles) {
      this.parent.removeChild(bubble.container);
      bubble.container.destroy({ children: true });
    }
    this.activeBubbles = [];
    this.queue = [];
  }
}
```

- [ ] **Step 2: Verify TypeScript compiles**

```bash
cd client && npx tsc --noEmit
```

- [ ] **Step 3: Commit**

```bash
git add client/src/pixi/BubbleManager.ts
git commit -m "feat: add BubbleManager — pooled speech bubbles with fade transitions"
```

---

## Task 16: LobbyBehavior + Conversations Data

**Files:**
- Create: `client/src/pixi/LobbyBehavior.ts`
- Create: `client/src/pixi/data/conversations.json`

- [ ] **Step 1: Create conversations.json**

```json
{
  "pairs": [
    { "a": "Viste el ultimo deploy?", "b": "Si, paso todo verde!" },
    { "a": "Necesito cafe", "b": "Yo tambien..." },
    { "a": "Que estas leyendo?", "b": "La documentacion" },
    { "a": "Listo para el sprint?", "b": "Siempre listo!" },
    { "a": "Encontraste el bug?", "b": "Era un typo..." },
    { "a": "Como va el refactor?", "b": "Casi termino" },
    { "a": "Hora del almuerzo?", "b": "Dale, vamos!" },
    { "a": "Revisaste los tests?", "b": "Todos en verde" },
    { "a": "Me prestas tu cargador?", "b": "Si, toma" },
    { "a": "Que musica escuchas?", "b": "Lo-fi beats" }
  ]
}
```

- [ ] **Step 2: Create LobbyBehavior.ts**

```typescript
import type { AgentSpriteContainer } from "./AgentSprite";
import type { Waypoint } from "./TilemapRenderer";
import { BubbleManager } from "./BubbleManager";
import conversationData from "./data/conversations.json";

const WAIT_MIN = 180;  // 3 seconds at 60fps
const WAIT_MAX = 300;  // 5 seconds
const CONVERSATION_RANGE = 40; // pixels

// Conversation uses frame-countdown (delta-based) instead of setTimeout
// to stay consistent with the Pixi ticker timing system and avoid stale
// closures when the scene is cleaned up during a pending timer.
const RESPONSE_DELAY = 90;   // ~1.5s at 60fps before B responds
const CONVERSATION_END = 270; // ~4.5s total before both agents move on

interface AgentBehavior {
  sprite: AgentSpriteContainer;
  agentId: string;
  currentWaypoint: number;
  waitTimer: number;
  waitDuration: number;
  inConversation: boolean;
  conversationTimer: number;       // counts up while inConversation
  conversationPartner: AgentBehavior | null;
  conversationPhase: 'idle' | 'speaking' | 'responding' | 'ending';
  pendingResponseText: string;
}

export class LobbyBehavior {
  private agents: AgentBehavior[] = [];
  private waypoints: Waypoint[];
  private bubbleManager: BubbleManager;
  private conversationCooldown = 0;

  constructor(waypoints: Waypoint[], bubbleManager: BubbleManager) {
    this.waypoints = waypoints;
    this.bubbleManager = bubbleManager;
  }

  addAgent(agentId: string, sprite: AgentSpriteContainer): void {
    const wpIdx = Math.floor(Math.random() * this.waypoints.length);
    this.agents.push({
      sprite,
      agentId,
      currentWaypoint: wpIdx,
      waitTimer: 0,
      waitDuration: WAIT_MIN + Math.random() * (WAIT_MAX - WAIT_MIN),
      inConversation: false,
      conversationTimer: 0,
      conversationPartner: null,
      conversationPhase: 'idle',
      pendingResponseText: '',
    });
  }

  tick(delta: number): void {
    this.conversationCooldown = Math.max(0, this.conversationCooldown - delta);

    for (const agent of this.agents) {
      // Advance conversation timers for agents in conversation
      if (agent.inConversation) {
        agent.conversationTimer += delta;

        // Phase: waiting for B to respond
        if (agent.conversationPhase === 'speaking' &&
            agent.conversationTimer >= RESPONSE_DELAY &&
            agent.conversationPartner) {
          agent.conversationPhase = 'responding';
          const partner = agent.conversationPartner;
          this.bubbleManager.showBubble(
            partner.sprite.x, partner.sprite.y - 70, agent.pendingResponseText,
          );
        }

        // Phase: end conversation
        if (agent.conversationPhase === 'responding' &&
            agent.conversationTimer >= CONVERSATION_END) {
          agent.inConversation = false;
          agent.conversationPhase = 'idle';
          agent.conversationPartner = null;
          agent.conversationTimer = 0;
          // Pick new waypoint
          agent.currentWaypoint = Math.floor(Math.random() * this.waypoints.length);
          agent.sprite.setTarget(
            this.waypoints[agent.currentWaypoint].x,
            this.waypoints[agent.currentWaypoint].y,
          );
        }
        continue;
      }

      // Check if agent has reached waypoint
      const wp = this.waypoints[agent.currentWaypoint];
      const dx = wp.x - agent.sprite.x;
      const dy = wp.y - agent.sprite.y;
      const dist = Math.sqrt(dx * dx + dy * dy);

      if (dist < 4) {
        // At waypoint, wait
        agent.waitTimer += delta;
        if (agent.waitTimer >= agent.waitDuration) {
          // Pick new waypoint
          let newWp = agent.currentWaypoint;
          while (newWp === agent.currentWaypoint && this.waypoints.length > 1) {
            newWp = Math.floor(Math.random() * this.waypoints.length);
          }
          agent.currentWaypoint = newWp;
          agent.waitTimer = 0;
          agent.waitDuration = WAIT_MIN + Math.random() * (WAIT_MAX - WAIT_MIN);

          const target = this.waypoints[newWp];
          agent.sprite.setTarget(target.x, target.y);
        }
      }
    }

    // Check for conversations
    if (this.conversationCooldown <= 0) {
      this.checkConversations();
    }
  }

  private checkConversations(): void {
    for (let i = 0; i < this.agents.length; i++) {
      for (let j = i + 1; j < this.agents.length; j++) {
        const a = this.agents[i];
        const b = this.agents[j];
        if (a.inConversation || b.inConversation) continue;

        // Check if same waypoint and both stationary
        if (a.currentWaypoint !== b.currentWaypoint) continue;

        const dx = a.sprite.x - b.sprite.x;
        const dy = a.sprite.y - b.sprite.y;
        const dist = Math.sqrt(dx * dx + dy * dy);

        if (dist < CONVERSATION_RANGE) {
          this.triggerConversation(a, b);
          return; // one conversation at a time
        }
      }
    }
  }

  private triggerConversation(a: AgentBehavior, b: AgentBehavior): void {
    const pair = conversationData.pairs[
      Math.floor(Math.random() * conversationData.pairs.length)
    ];

    // Agent A starts conversation — tracks timer and drives the phase transitions
    a.inConversation = true;
    a.conversationPhase = 'speaking';
    a.conversationTimer = 0;
    a.conversationPartner = b;
    a.pendingResponseText = pair.b; // B's response, shown after RESPONSE_DELAY

    // Agent B waits — does not drive the timer, just marks inConversation
    b.inConversation = true;
    b.conversationPhase = 'responding'; // B will be "ended" when A ends
    b.conversationTimer = CONVERSATION_END; // B ends on next tick after A ends
    b.conversationPartner = a;
    b.pendingResponseText = '';

    this.conversationCooldown = 600; // ~10 seconds before another conversation can start

    // Agent A speaks first immediately
    this.bubbleManager.showBubble(a.sprite.x, a.sprite.y - 70, pair.a);
  }

  cleanup(): void {
    this.agents = [];
  }
}
```

- [ ] **Step 3: Verify TypeScript compiles**

```bash
cd client && npx tsc --noEmit
```

- [ ] **Step 4: Commit**

```bash
git add client/src/pixi/LobbyBehavior.ts client/src/pixi/data/conversations.json
git commit -m "feat: add LobbyBehavior — waypoint movement + agent conversations"
```

---

## Task 17: Integration — Wire LobbyBehavior into InteriorScene

**Files:**
- Modify: `client/src/pixi/InteriorScene.ts`

- [ ] **Step 1: Add LobbyBehavior to InteriorScene**

Add imports at top of `InteriorScene.ts`:

```typescript
import { LobbyBehavior } from "./LobbyBehavior";
import { BubbleManager } from "./BubbleManager";
```

Add fields to the class:

```typescript
private lobbyBehavior: LobbyBehavior | null = null;
private bubbleManager: BubbleManager | null = null;
```

- [ ] **Step 2: Initialize LobbyBehavior in loadInterior**

In the `loadInterior` method, **inside the `if (isLobby)` branch**, after the agent sprite creation loop, add the LobbyBehavior init. The `idleAgents` variable is declared inside `if (isLobby)` so this code must remain in the same scope:

```typescript
// IMPORTANT: this entire block stays inside `if (isLobby) { ... }`
// idleAgents is declared above in this same scope
if (positions.waypoints.length > 0) {
  this.bubbleManager = new BubbleManager(this);
  this.lobbyBehavior = new LobbyBehavior(positions.waypoints, this.bubbleManager);

  // Register agents with lobby behavior
  for (const agentId of idleAgents) {
    const sprite = this.sprites[agentId];
    if (sprite) {
      this.lobbyBehavior.addAgent(agentId, sprite);
      // Set initial target to a random waypoint
      const wp = positions.waypoints[Math.floor(Math.random() * positions.waypoints.length)];
      sprite.setTarget(wp.x, wp.y);
    }
  }
}
```

- [ ] **Step 3: Update tick to include lobby behavior**

In the `tick` method, add after the sprite tick loop:

```typescript
if (this.lobbyBehavior) this.lobbyBehavior.tick(delta);
if (this.bubbleManager) this.bubbleManager.tick(delta);
```

- [ ] **Step 4: Clean up lobby behavior in cleanup method**

In the `cleanup` method, add before `this.ready = false`:

```typescript
if (this.lobbyBehavior) {
  this.lobbyBehavior.cleanup();
  this.lobbyBehavior = null;
}
if (this.bubbleManager) {
  this.bubbleManager.flush();
  this.bubbleManager = null;
}
```

- [ ] **Step 5: Verify TypeScript compiles**

```bash
cd client && npx tsc --noEmit
```

- [ ] **Step 6: Commit**

```bash
git add client/src/pixi/InteriorScene.ts
git commit -m "feat: wire LobbyBehavior into InteriorScene — free movement + conversations"
```

---

## Task 18: Integration — Add City Bubbles to CityScene

**Files:**
- Modify: `client/src/pixi/CityScene.ts`

- [ ] **Step 1: Add BubbleManager to CityScene**

Add import at top:

```typescript
import { BubbleManager } from "./BubbleManager";
```

Add fields:

```typescript
private bubbleManager: BubbleManager | null = null;
private bubbleTimer = 0;
private readonly BUBBLE_INTERVAL = 480; // ~8 seconds at 60fps
```

- [ ] **Step 2: Initialize BubbleManager in init()**

After `this.ready = true;` add:

```typescript
this.bubbleManager = new BubbleManager(this);
```

- [ ] **Step 3: Add bubble cycling in tick()**

In the `tick` method, after existing car/building ticks, add:

```typescript
if (this.bubbleManager) {
  this.bubbleManager.tick(delta);
  this.bubbleTimer += delta;
  if (this.bubbleTimer >= this.BUBBLE_INTERVAL) {
    this.bubbleTimer = 0;
    this.showRandomBuildingBubble();
  }
}
```

- [ ] **Step 4: Add showRandomBuildingBubble method**

```typescript
private showRandomBuildingBubble(): void {
  // Pick a random active building
  const activeBuildings = this.buildings.filter((b) => {
    const group = b.getGroup();
    return group && group.agentIds.length > 0;
  });
  if (activeBuildings.length === 0 || !this.bubbleManager) return;

  const building = activeBuildings[Math.floor(Math.random() * activeBuildings.length)];
  const slot = building.getSlot();
  const centerX = (slot.x + slot.w / 2) * 8 * 3; // CITY_SCALE = 3
  const topY = slot.y * 8 * 3 - 10;

  const snippets = [
    "trabajando...", "compilando...", "tests passing!", "refactorizando...",
    "revisando PR", "buscando bug...", "documentando", "cafe break",
  ];
  const text = snippets[Math.floor(Math.random() * snippets.length)];
  this.bubbleManager.showBubble(centerX, topY, text);
}
```

- [ ] **Step 5: Verify TypeScript compiles**

```bash
cd client && npx tsc --noEmit
```

- [ ] **Step 6: Commit**

```bash
git add client/src/pixi/CityScene.ts
git commit -m "feat: add activity bubbles over city buildings"
```

---

## Task 19: End-to-End Smoke Test

**Files:** None (manual testing)

- [ ] **Step 1: Start dev servers**

```bash
npm run dev
```

- [ ] **Step 2: Connect to a project with agents**

Open `http://localhost:5173`, connect to a project directory that has agents.

- [ ] **Step 3: Verify city view renders**

Check:
- City tilemap renders with buildings, roads, trees
- Building labels show group names
- Cars animate along roads
- Agent count badges visible on active buildings
- Activity bubbles appear periodically over active buildings

- [ ] **Step 4: Click a building**

Check:
- Zoom-in animation plays smoothly
- Fade to black transition
- Interior loads with correct tilemap
- Agents appear at desk positions
- Agents show correct state (idle/working/done/failed)

- [ ] **Step 5: Click an agent in interior**

Check:
- Agent selection highlight appears
- Side panel shows agent details

- [ ] **Step 6: Press ESC to return to city**

Check:
- Fade out plays
- City view appears
- Building states reflect current agent states

- [ ] **Step 7: Enter Lobby**

Check:
- Idle agents appear
- Agents walk between waypoints
- Conversations trigger when agents are near each other
- Speech bubbles appear with paired dialogue

- [ ] **Step 8: Toggle city visibility**

Check:
- "Ocultar ciudad" / "Mostrar ciudad" button works
- Panel takes full width when city hidden

- [ ] **Step 9: Fix any issues found**

Debug and fix any visual glitches, crashes, or incorrect behaviors discovered during testing.

- [ ] **Step 10: Commit fixes**

```bash
git add -A
git commit -m "fix: smoke test fixes for city view redesign"
```

---

## Task 20: Clean Up + Final Commit

- [ ] **Step 1: Remove unused imports**

Search for any remaining references to `OfficeBackground`, `buildOfficeBackground`, `FLOORS`, `FLOOR_HEIGHT`, `FLOOR_COUNT`, `BUILDING_MARGIN_X`, `getFloorY`, `getFloorForAgent`, `getDeskPosition`, `getLobbyPosition` and remove them.

```bash
cd client && grep -r "OfficeBackground\|buildOfficeBackground\|FLOORS\|FLOOR_HEIGHT\|FLOOR_COUNT\|BUILDING_MARGIN_X\|getFloorY\|getFloorForAgent\|getDeskPosition\|getLobbyPosition" src/ --include="*.ts" --include="*.tsx"
```

- [ ] **Step 2: Run TypeScript check**

```bash
cd client && npx tsc --noEmit
```

- [ ] **Step 3: Run any existing tests**

```bash
npm test
```

- [ ] **Step 4: Final commit**

```bash
git add -A
git commit -m "chore: clean up old building view references"
```
