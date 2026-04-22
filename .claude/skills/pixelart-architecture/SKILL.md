---
name: pixelart-architecture
description: Architecture guide for the oficina-pixelart project — Pixi.js v8 scene management, sprite system, building layout, React integration patterns, and code organization standards.
---

# Oficina Pixelart — Architecture Guide

## Scene Architecture

### Container Hierarchy

```
Application.stage
  ├── backgroundContainer    # Static — drawn once, never updated
  │   ├── sky + stars
  │   ├── roof
  │   └── floors[] (background, walls, furniture, labels)
  ├── agentContainer         # Dynamic — agents sorted by Y for depth
  │   └── AgentSprite[]
  └── uiContainer            # Overlay — tooltips, selection highlights
```

### Why This Matters
- Background is static: draw once, never re-render
- Agent container uses `sortableChildren = true` for depth sorting
- UI overlay renders on top of everything

## Sprite System

### Character Spritesheets (LimeZu)

Frame size: **16x32** (width x height)

**Walk sheet** (`{Name}_walk.png` — 384x224):
- 24 columns, 7 rows of 16x32 frames
- Row 0-1: idle directions
- Row 2: walk down (6 frames)
- Row 3: walk left (6 frames)
- Row 4: walk right (6 frames)
- Row 5: walk up (6 frames)
- Row 6: other

**Idle anim** (`{Name}_idle.png` — 384x32):
- 24 frames of 16x32, single row, facing down

### Display Scale
- Render at **2x**: 16x32 → 32x64 pixels on screen
- Use `image-rendering: pixelated` on canvas for crisp pixels
- Anchor at feet: `sprite.anchor.set(0.5, 1)`

### Animation State Machine

```
idle ←→ walking ←→ working
                 ←→ done
                 ←→ failed
```

- `idle`: idle breathing animation, agent in lobby
- `walking`: directional walk based on dx/dy to target
- `working`: walk animation at desk (busy)
- `done`: idle at desk (success)
- `failed`: idle at desk (error)

### Texture Caching

```ts
// Cache per character name, not per agent
const cache = new Map<string, CharFrames>();
// Multiple agents can share the same character sprite
// e.g., flow-analyzer and test-debugger both use "Bob"
```

## Building Layout

### Floor Configuration

```ts
const FLOORS = [
  { id: "4F", label: "4F DEBUGGING",  agents: ["test-debugger", "sentry-error-analyst"] },
  { id: "3F", label: "3F TESTING",    agents: ["test-generator", "test-runner"] },
  { id: "2F", label: "2F DESARROLLO", agents: ["fiado-creation-agent", "fiado-refactoring-agent"] },
  { id: "1F", label: "1F ANALISIS",   agents: ["flow-analyzer", "flow-docs"] },
  { id: "PB", label: "PB LOBBY",      agents: [] },  // all idle agents go here
];
```

### Dynamic Sizing

Floor height is computed at runtime to fill 100% of available canvas:

```ts
FLOOR_HEIGHT = (canvasHeight - MARGIN_TOP - ROOF_HEIGHT) / FLOOR_COUNT
```

No wasted space. Building fills the entire viewport.

### Agent Positioning

- **Idle agents** → Lobby (PB), spread horizontally
- **Working agents** → Their assigned floor, at their desk position
- Each floor has 2 desk positions (left and right)
- Y position = floor bottom line (agents stand ON the floor)

## React + Pixi.js Integration Rules

1. **No StrictMode** — Pixi v8 crashes on destroy during double-mount
2. **Single useEffect** for Pixi init — never re-create the Application
3. **Refs for Pixi objects** — `appRef`, `spritesRef`, `readyRef`
4. **Zustand getState()** inside Pixi callbacks — not hooks
5. **Sync pattern**: when agents change in Zustand, a useEffect calls `syncSprites()`
6. **Race condition guard**: Pixi init is async; check `readyRef.current` before adding sprites

## Text Rendering

### When to Use BitmapText vs Text

| Use Case | Type | Reason |
|----------|------|--------|
| Floor labels | BitmapText | Static, many instances, performance |
| Agent names | BitmapText | Many instances, small text |
| UI panels | React/HTML | Outside canvas, rich styling |
| Tooltips | Text | Few instances, dynamic content |

### BitmapFont Setup

```ts
BitmapFont.install({
  name: "pixel",
  style: { fontFamily: "Press Start 2P", fontSize: 16, fill: "#ffffff" },
});
```

Scale down BitmapText instances for small sizes (render at 16px, scale 0.5 for 8px).

## File Organization

```
client/src/pixi/
  OfficeScene.tsx        # React component — Pixi app lifecycle + agent sync
  OfficeBackground.ts    # Static background — floor layout, furniture, decorations
  AgentSprite.ts         # AgentSpriteContainer class — character animation + movement
  SpriteManager.ts       # Texture loading, frame extraction, caching
  positions.ts           # Position calculations (desk, lobby)
  constants.ts           # Shared Pixi constants (colors, sizes)
```

## Performance Rules

1. **Draw background ONCE** — never in the game loop
2. **Minimize Graphics objects** — batch draws in a single Graphics where possible
3. **Use spritesheets** — fewer texture swaps = better batching
4. **Sort agents by Y** for correct depth (sortableChildren)
5. **Pool AnimatedSprites** — don't destroy/recreate on every state change
6. **Limit ticker work** — only update moving agents, not static ones

## Adaptability to Any Project

When connecting to a new project:
1. Scan `.claude/agents/*.md` for agent definitions
2. Match against `KNOWN_AGENTS` personality map
3. Unknown agents get "generic" sprite with name from filename
4. Floor assignment: unknown agents default to Lobby
5. Building adapts: if project has fewer agents, floors still show but desks are empty

## Checklist for New Features

- [ ] Does it follow the container hierarchy?
- [ ] Are textures cached and reused?
- [ ] Is the background drawn once (not in ticker)?
- [ ] Are positions computed from floor layout constants?
- [ ] Does text use BitmapText for in-canvas labels?
- [ ] Is the React/Pixi boundary clean (refs, not hooks in Pixi)?
- [ ] Does it work with dynamic canvas sizing?
