# Pixelart Theme Redesign — Undertale Style

**Date**: 2026-03-22
**Status**: Approved
**Scope**: Pixelart theme only (dark-minimal unchanged)
**Constraint**: Visual-only changes, zero functionality impact

## Summary

Evolve the pixelart theme from the current brown/beige RPG panel style to an Undertale/Deltarune-inspired design: black backgrounds, white pixel borders, high-contrast text, and yellow accents. Replace "Press Start 2P" with "VT323" for dramatically improved readability. Remove dependency on 9-slice sprite assets for UI chrome, using pure CSS borders instead.

## Problems Solved

1. **Illegible text** — "Press Start 2P" at small sizes (10-16px) is extremely hard to read
2. **Poor contrast** — brown/beige palette creates sections where text blends into background
3. **Inconsistent visual identity** — the current theme feels generic RPG; the new one has a clear, recognizable personality
4. **Asset dependency** — 9-slice PNG sprites for panels/buttons are fragile; CSS borders are simpler and sharper

## Design System

### Color Palette (using existing CSS variable names)

**Primitives replaced** — the `--warm-*` primitives are no longer referenced by the pixelart theme. They remain in `:root` for backwards compatibility but the `[data-theme="pixelart"]` block now uses direct hex values.

| Existing Token | New Value | Usage |
|----------------|-----------|-------|
| `--color-bg-base` | `#000000` | Primary background (body, main panels) |
| `--color-bg-subtle` | `#111111` | Elevated surfaces (cards, sidebar, panel-bg) |
| `--color-bg-element` | `#1a1a1a` | Interactive element backgrounds |
| `--color-bg-element-hover` | `#222222` | Hover states |
| `--color-bg-element-active` | `#333333` | Active/pressed states |
| `--color-border-subtle` | `rgba(255, 255, 255, 0.15)` | Internal separators, table cells |
| `--color-border-default` | `#ffffff` | Panel borders, button outlines, inputs |
| `--color-text-muted` | `#666666` | Disabled text, placeholders |
| `--color-text-secondary` | `#b4b4b4` | Secondary text, labels |
| `--color-text-primary` | `#ffffff` | Primary text |
| `--color-accent` | `#ffff00` | Selection, focus, active items, titles |
| `--color-accent-hover` | `#ffff66` | Accent hover (lighter yellow) |
| `--color-accent-text` | `#ffff00` | Accent text (same as accent) |
| `--color-success` | `#00ff00` | Done, connected |
| `--color-error` | `#ff4444` | Failed, error (slightly softened from pure red) |
| `--color-warning` | `#ffaa00` | Waiting, warning (unchanged) |
| `--color-info` | `#00bfff` | Working, info |

**Component tokens** (also existing, just remapped):

| Token | New Value | Notes |
|-------|-----------|-------|
| `--panel-bg` | `var(--color-bg-subtle)` | unchanged mapping |
| `--panel-border` | `var(--color-border-default)` | **changed**: was subtle, now uses white |
| `--sidebar-bg` | `var(--color-bg-subtle)` | **changed**: was base, now subtle for contrast |
| `--toolbar-bg` | `var(--color-bg-base)` | **changed**: was subtle, now base (pure black) |
| `--input-bg` | `var(--color-bg-base)` | **changed**: was element, now base |
| `--input-border` | `var(--color-border-default)` | unchanged mapping |
| `--input-focus` | `var(--color-accent)` | unchanged mapping |
| `--button-bg` | `var(--color-bg-base)` | **changed**: was element, now base (black) |
| `--button-bg-hover` | `var(--color-text-primary)` | **changed**: inverts to white on hover |
| `--button-text` | `var(--color-text-primary)` | unchanged |
| `--border-width` | `3px` | **changed**: was 0px, now 3px for Undertale-style borders |

### Typography

- **Font family**: `"VT323", monospace` (Google Fonts)
- **Replaces**: `"Press Start 2P"` — VT323 is legible at all sizes while retaining pixel aesthetic
- **Font loading**: Replace `@import` in `global.css` line 1 from Press Start 2P to VT323. Optionally add `<link rel="preload">` in `index.html`
- **Press Start 2P retained**: only for Pixi.js canvas text (agent names, building labels, speech bubbles) — the font import stays alongside VT323

| Existing Token | New Value | Notes |
|----------------|-----------|-------|
| `--font-family` | `"VT323", monospace` | was "Press Start 2P" |
| `--font-size-xs` | `14px` | was 10px |
| `--font-size-sm` | `16px` | was 11px |
| `--font-size-base` | `17px` | was 12px — **must exist, components use it** |
| `--font-size-md` | `18px` | was 13px |
| `--font-size-lg` | `22px` | was 14px |
| `--font-size-xl` | `28px` | was 16px |
| `--font-weight-normal` | `400` | unchanged |
| `--font-weight-medium` | `400` | unchanged (VT323 is single-weight) |
| `--font-weight-semibold` | `400` | unchanged |
| `--line-height-tight` | `1.3` | was 1.6 (VT323 doesn't need extra height) |
| `--line-height-normal` | `1.4` | was 1.8 |

### Borders

- **Standard border**: `3px solid var(--color-border-default)` — panels, main containers, inputs
- **Subtle border**: `1px solid var(--color-border-subtle)` — internal separators, table cells, card items
- **Border radius**: `0px` (already the case, no change needed)

### Buttons

| State | Background | Border | Text |
|-------|-----------|--------|------|
| Normal | `#000` | `3px solid #fff` | `#fff` |
| Hover | `#fff` | `3px solid #fff` | `#000` |
| Active | `#b4b4b4` | `3px solid #b4b4b4` | `#000` |
| Disabled | `#000` | `3px solid #666` | `#666` |

Transition: `background 0.1s, color 0.1s` — snappy, no floaty transforms.

**Important**: In inverted hover state (white bg), accent-colored text (`#ffff00`) is invisible. Any element that uses accent color for text must switch to `#000` on hover. This applies to active sidebar tabs, highlighted list items, etc.

### Effects

- **No shadows** — Undertale uses flat rendering
- **No gradients** — solid colors only
- **No border-radius** — sharp pixel rectangles
- **image-rendering: pixelated** — maintained on all sprite elements

## Component Specifications

### Toolbar (top bar, 40px height)

- Background: `var(--toolbar-bg)` (now `#000`)
- Border bottom: `3px solid var(--color-border-default)`
- "OFICINA" label: `xl` (28px), color `var(--color-accent)` (yellow)
- Project name: `md` (18px), color `var(--color-text-primary)` (white)
- Toolbar buttons: `1px solid #fff` border, standard hover inversion
- Button group separators: `1px solid var(--color-text-muted)` vertical lines

### Sidebar (left nav, 48px width)

- Background: `var(--sidebar-bg)` (now `#111`)
- Border right: `3px solid var(--color-border-default)`
- Icons: white Unicode characters at `lg` (22px)
- **Active tab**: background `#fff`, icon color `#000` (full inversion)
- **Hover**: background `var(--color-bg-element-hover)`
- Badges: background `var(--color-error)`, text white, 0px border-radius

### StatusBar (bottom bar, 32px height)

- Background: `var(--color-bg-base)` (now `#000`)
- Border top: `3px solid var(--color-border-default)`
- Agent counters: each state uses its status color token
- Git branch: color `var(--color-accent)`

### Chat Panel

- Background: `var(--color-bg-base)` (replaces green `#4a6741`)
- **User messages**: border `3px solid #fff`, background `var(--color-bg-subtle)`, padding 12px, align right
- **Assistant messages**: no border, background `var(--color-bg-base)`, text white, align left
- **Tool/system messages**: text `var(--color-text-secondary)`, no border, `sm` size
- **Input area**: background `var(--input-bg)`, border `3px solid var(--input-border)`, placeholder `var(--color-text-muted)`, focus border `var(--color-accent)`
- **Scrollbar**: 6px width, thumb `rgba(255,255,255,0.2)`, hover `rgba(255,255,255,0.4)`

### Content Panels (agent processes, reports, profiles)

- Container: background `var(--color-bg-base)`, border `3px solid var(--color-border-default)`
- Section headers: text `var(--color-accent)`, size `lg`, border bottom `1px solid var(--color-border-subtle)`
- Tables: borders `1px solid var(--color-border-subtle)`, header row background `var(--color-bg-subtle)`
- Cards: border `1px solid var(--color-border-subtle)`, background `var(--color-bg-subtle)`, hover background `var(--color-bg-element-hover)`

### ConnectDialog

- Overlay: `rgba(0, 0, 0, 0.85)`
- Dialog card: background `var(--color-bg-base)`, border `3px solid var(--color-border-default)`, max-width 480px
- Title: color `var(--color-accent)`, size `xl`
- Project list items: border `1px solid var(--color-border-subtle)`, hover inversion (bg white, text black)
- Connect button: standard button style with hover inversion

### Code Editor (Monaco)

- Background: `#000000` (replaces `#1e2a1c`)
- Cursor: `#ffff00`
- Selection: `rgba(255, 255, 0, 0.2)`
- Line numbers: `#666666`
- Active line highlight: `rgba(255, 255, 255, 0.05)`
- Existing syntax highlighting colors maintained, adjusted for black background

### Scrollbars (pixelart theme global)

- Add `[data-theme="pixelart"]` scrollbar rules in `global.css` (mirrors dark-minimal pattern)
- Replaces per-component brown scrollbar (`#8b7355`)
- Width: 6px
- Track: transparent
- Thumb: `rgba(255, 255, 255, 0.2)`
- Thumb hover: `rgba(255, 255, 255, 0.4)`

## Change Strategy

### Layer 1: CSS Variables (auto-propagation)

Most components use CSS variables (`var(--color-*)`, `var(--panel-bg)`, etc.) and will automatically inherit the new values. **No individual file changes needed** for these components. This covers the majority of the 30+ theme-aware components including:

AgentProfile, BranchManager, BuildPanel, CommitHistory, ConflictResolver, CreateIssueForm, CreatePRForm, DiffView, GitHubAuth, GitPanel, InlineDiff, IssuesPanel, CapabilitiesPanel, OnboardingWizard, ProjectPanel, PullRequests, ReportPanel, StagingPanel, TunnelControl, VoiceToggle, WorkflowPanel, MobileLayout, and others.

### Layer 2: themeStyles.ts (panel/button helpers)

The `themeStyles.ts` file provides helper functions (`panelStyle()`, `buttonStyle()`, `insetStyle()`) that currently return 9-slice `border-image` CSS for pixelart theme. These must be rewritten to return CSS border styles instead. All components using these helpers will automatically get the new look.

### Layer 3: rpg-chat.css (comprehensive update)

The `rpg-chat.css` file has extensive hardcoded colors that must ALL be updated:

- **Alert banners** (`.rpg-alert-*`): brown/beige → black/white/yellow
- **Button classes** (`.rpg-btn-brown`, `.rpg-btn-beige`, `.rpg-btn-grey`, `.rpg-btn-square-brown`): remove 9-slice sprites, use CSS border buttons
- **Input wrapper** (`[data-theme="pixelart"] .rpg-input-wrapper`): remove border-image, use 3px solid border
- **Message renderer** (`.rpg-heading`, `.rpg-paragraph`, `.rpg-list`, `.rpg-code-block`, `.rpg-table-*`): update fallback colors
- **Tab badges** (`.rpg-tab-badge`): `#8b3a3a` → `var(--color-error)`
- **Scrollbar** (`.rpg-chat-container::-webkit-scrollbar-thumb`): `#8b7355` → `rgba(255,255,255,0.2)`

### Layer 4: Hardcoded hex colors (manual fixes)

These files contain hardcoded hex values that bypass CSS variables and **must be manually updated**:

| File | Hardcoded Colors | Action |
|------|-----------------|--------|
| `AgentTab.tsx` | `#6b2a00`, `#1a1008`, `#1a5a3a` | Replace with CSS variable references |
| `PermissionCard.tsx` | `#6b2a00`, `#1a1008`, `#1a5a3a` | Replace with CSS variable references |
| `WorkflowRunner.tsx` | `#1a1008`, `#8b3a3a` | Replace with CSS variable references |
| `MainPanel.tsx` | `#8b3a3a`, `#4a7a4a`, `#8b4513`, `#2e6b4a` | Replace with CSS variable references |
| `StatusBar.tsx` | `#8b3a3a` | Replace with `var(--color-error)` |
| `BuildPanel.tsx` | `#8b3a3a` | Replace with `var(--color-error)` |
| `WorkflowPanel.tsx` | `#8b3a3a` | Replace with `var(--color-error)` |
| `FileBrowser.tsx` | Multiple `#8b7355` | Replace with `var(--color-text-muted)` |
| `CodeEditor.tsx` | Monaco theme colors | Update "oficina-dark" theme definition |

### Layer 5: Font loading

1. In `global.css` line 1: change `@import` to load **both** VT323 and Press Start 2P (Pixi.js still needs Press Start 2P)
2. `[data-theme="pixelart"]` sets `--font-family: "VT323", monospace`
3. Pixi.js files (`AgentSprite.ts`, `BubbleManager.ts`, `CityBuilding.ts`, `IsoCityBuilding.ts`) continue to hardcode "Press Start 2P" — this is intentional, canvas text keeps the retro feel while UI chrome becomes readable

## Files to Modify

### Core style files (highest impact)
1. **`client/src/styles/global.css`** — Pixelart theme CSS variables, font import, scrollbar rules
2. **`client/src/styles/themeStyles.ts`** — Remove 9-slice sprite logic, return CSS border styles
3. **`client/src/components/rpg-chat.css`** — All RPG classes: alerts, buttons, messages, tables, scrollbar

### Components with hardcoded colors
4. **`client/src/components/AgentTab.tsx`** — Replace `#6b2a00`, `#1a1008`, `#1a5a3a`
5. **`client/src/components/PermissionCard.tsx`** — Replace `#6b2a00`, `#1a1008`, `#1a5a3a`
6. **`client/src/components/WorkflowRunner.tsx`** — Replace `#1a1008`, `#8b3a3a`
7. **`client/src/components/MainPanel.tsx`** — Replace `#8b3a3a`, `#4a7a4a`, `#8b4513`, `#2e6b4a`
8. **`client/src/components/StatusBar.tsx`** — Replace `#8b3a3a`
9. **`client/src/components/BuildPanel.tsx`** — Replace `#8b3a3a`
10. **`client/src/components/WorkflowPanel.tsx`** — Replace `#8b3a3a`
11. **`client/src/components/FileBrowser.tsx`** — Replace `#8b7355`

### Components with theme-specific inline styles
12. **`client/src/components/Toolbar.tsx`** — Border styling, OFICINA label color
13. **`client/src/components/Sidebar.tsx`** — Active tab inversion style
14. **`client/src/components/ChatPanel.tsx`** — Chat background, input area
15. **`client/src/components/ConnectDialog.tsx`** — Dialog panel border styles
16. **`client/src/components/CodeEditor.tsx`** — Monaco "oficina-dark" theme colors

## Files NOT Modified

- All server files — no backend changes
- `client/src/pixi/` — Pixi.js scene rendering unchanged (keeps Press Start 2P)
- `client/src/store.ts` — State management unchanged
- `client/src/ws-client.ts` — WebSocket unchanged
- Dark-minimal theme — completely untouched
- Sprite assets in `public/sprites/` — still used by Pixi.js scene, not by UI chrome
- Components that only use CSS variables (auto-inherit new values)

## Out of Scope

- Dark-minimal theme changes
- Any functionality changes (state management, WebSocket, routing, keyboard shortcuts)
- Pixi.js canvas rendering or building visualization
- Pixi.js font changes (intentionally keeps Press Start 2P)
- New components or features
- Mobile layout structural changes (MobileLayout inherits new CSS variables automatically)
