# Dark Minimal Theme — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a switchable "dark-minimal" theme alongside the existing "pixelart" theme, with CSS custom properties, Zustand persistence, and a toolbar toggle — without changing any functionality.

**Architecture:** CSS variables define two theme scopes via `[data-theme]` attribute on `<html>`. Zustand persists the user's choice. A `themeStyles.ts` utility provides conditional inline styles for borderImage (pixelart) vs CSS borders (dark-minimal). All 47 components migrate from hardcoded hex/font values to theme tokens.

**Tech Stack:** CSS Custom Properties, Zustand persist v3, React 19, JetBrains Mono font, Monaco Editor custom themes.

**Spec:** `docs/superpowers/specs/2026-03-20-dark-minimal-theme-design.md`

**Important — Store import:** The store exports `useOfficeStore` (not `useStore`). All component migrations must use `const theme = useOfficeStore(s => s.theme)`.

**Important — fontFamily migration has 4 categories:**

| Category | Pattern | Action |
|----------|---------|--------|
| 1. Press Start 2P | `fontFamily: '"Press Start 2P", monospace'` | **Remove** — inherited from body via `var(--font-family)` |
| 2. --oficina-font-mono | `fontFamily: "var(--oficina-font-mono, monospace)"` | **Replace** with `fontFamily: "var(--font-family)"` |
| 3. Explicit monospace | `fontFamily: "monospace"` | **Keep** — intentional override for code content |
| 4. Inherit | `fontFamily: "inherit"` | **Keep** — already correct |

Do NOT blindly remove all `fontFamily` — check which category each occurrence belongs to.

**Important — Tasks 14, 15, 16, and 17 are independent and can be parallelized.**

---

## File Map

### New Files
| File | Responsibility |
|------|---------------|
| `client/src/styles/themeStyles.ts` | Utility functions returning CSSProperties per theme (panel, inset, button styles with borderImage vs CSS borders) |

### Modified Files — Foundation
| File | Changes |
|------|---------|
| `client/index.html` | Add JetBrains Mono font link + flash prevention inline script |
| `client/src/styles/global.css` | Replace `:root` vars with primitive + semantic + component tokens inside `[data-theme]` blocks; migrate `body` rule to use tokens |
| `client/src/components/rpg-chat.css` | Add `.dm-*` class definitions alongside existing `.rpg-*` classes |
| `client/src/store.ts` | Add `theme` field, `setTheme` action, bump persist to v3 with migration |
| `client/src/App.tsx` | Add `useEffect` to sync `data-theme` attribute |

### Modified Files — Layout Components
| File | Changes |
|------|---------|
| `client/src/components/Toolbar.tsx` | Add theme toggle button, use themeStyles for borderImage conditional |
| `client/src/components/Sidebar.tsx` | Conditional styles per theme, migrate fontFamily |
| `client/src/components/StatusBar.tsx` | Conditional styles per theme, migrate fontFamily |
| `client/src/components/MainPanel.tsx` | Tab styling per theme, migrate 7 borderImage + 4 fontFamily refs |

### Modified Files — Dialogs
| File | Changes |
|------|---------|
| `client/src/components/ConnectDialog.tsx` | 3 borderImage + 3 fontFamily → theme tokens |
| `client/src/components/OnboardingWizard.tsx` | 3 borderImage + fontFamily → theme tokens |

### Modified Files — Content Panels
| File | Changes |
|------|---------|
| `client/src/components/ChatPanel.tsx` | 1 borderImage + 11 fontFamily → theme tokens |
| `client/src/components/GitPanel.tsx` | 2 fontFamily → theme tokens |
| `client/src/components/MonitorPanel.tsx` | 1 fontFamily → theme tokens |
| `client/src/components/WorkflowPanel.tsx` | 5 borderImage + 3 fontFamily → theme tokens |
| `client/src/components/WorkflowRunner.tsx` | 5 borderImage → theme tokens |
| `client/src/components/BuildPanel.tsx` | 3 fontFamily → theme tokens |
| `client/src/components/TerminalPanel.tsx` | 3 fontFamily → theme tokens |
| `client/src/components/ReportPanel.tsx` | 1 fontFamily → theme tokens |
| `client/src/components/ProjectPanel.tsx` | 2 fontFamily → theme tokens |

### Modified Files — Sub-Components
| File | Changes |
|------|---------|
| `client/src/components/AgentProfile.tsx` | 8 borderImage → theme tokens |
| `client/src/components/AgentTab.tsx` | 7 fontFamily → theme tokens |
| `client/src/components/CommitHistory.tsx` | 1 fontFamily → theme tokens |
| `client/src/components/PullRequests.tsx` | 6 fontFamily → theme tokens |
| `client/src/components/IssuesPanel.tsx` | 6 fontFamily → theme tokens |
| `client/src/components/StagingPanel.tsx` | 2 fontFamily → theme tokens |
| `client/src/components/BranchManager.tsx` | 2 fontFamily → theme tokens |
| `client/src/components/StashManager.tsx` | 6 fontFamily → theme tokens |
| `client/src/components/ToolOutput.tsx` | 2 fontFamily → theme tokens |
| `client/src/components/FileToolCard.tsx` | 3 fontFamily → theme tokens |
| `client/src/components/PermissionCard.tsx` | 3 fontFamily → theme tokens |
| `client/src/components/DiffView.tsx` | 3 fontFamily → theme tokens |
| `client/src/components/InlineDiff.tsx` | 4 fontFamily → theme tokens |
| `client/src/components/FileBrowser.tsx` | 4 fontFamily → theme tokens |
| `client/src/components/CreatePRForm.tsx` | 4 fontFamily → theme tokens |
| `client/src/components/CreateIssueForm.tsx` | 5 fontFamily → theme tokens |
| `client/src/components/ConflictResolver.tsx` | 1 fontFamily → theme tokens |
| `client/src/components/CapabilitiesPanel.tsx` | 2 fontFamily → theme tokens |
| `client/src/components/GitHubAuth.tsx` | 5 fontFamily → theme tokens |
| `client/src/components/LearningReview.tsx` | fontFamily → theme tokens |
| `client/src/components/MemoryPanel.tsx` | fontFamily → theme tokens |
| `client/src/components/ProjectDashboard.tsx` | fontFamily → theme tokens |
| `client/src/components/AgentAlertBanner.tsx` | fontFamily → theme tokens |
| `client/src/components/RpgMessageRenderer.tsx` | fontFamily → theme tokens |

### Modified Files — Workflow Sub-Components
| File | Changes |
|------|---------|
| `client/src/components/workflow/workflowStyles.ts` | Refactor NODE_COLORS + style objects to use theme tokens |
| `client/src/components/workflow/WorkflowEditor.tsx` | 4 fontFamily → theme tokens |
| `client/src/components/workflow/WorkflowYamlPanel.tsx` | fontFamily → theme tokens |
| `client/src/components/workflow/nodes/GateNode.tsx` | 2 fontFamily → theme tokens |
| `client/src/components/workflow/nodes/DataNode.tsx` | 1 fontFamily → theme tokens |
| `client/src/components/workflow/nodes/ActionStepNode.tsx` | 2 fontFamily → theme tokens |
| `client/src/components/workflow/nodes/AgentStepNode.tsx` | 2 fontFamily → theme tokens |
| `client/src/components/workflow/edges/AnimatedEdge.tsx` | fontFamily → theme tokens |

### Modified Files — Monaco Editor
| File | Changes |
|------|---------|
| `client/src/components/CodeEditor.tsx` | Register `oficina-minimal` theme, switch based on store theme |

---

## Task 1: Font Loading + Flash Prevention

**Files:**
- Modify: `client/index.html`

- [ ] **Step 1: Add JetBrains Mono font import and flash prevention script**

Open `client/index.html` and add inside `<head>`:

```html
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600&display=swap" rel="stylesheet">
<script>
  try {
    var s = JSON.parse(localStorage.getItem('oficina-store') || '{}');
    var t = (s.state && s.state.theme) || 'pixelart';
    document.documentElement.setAttribute('data-theme', t);
  } catch(e) {
    document.documentElement.setAttribute('data-theme', 'pixelart');
  }
</script>
```

- [ ] **Step 2: Verify in browser**

Run: `npm run dev` and check the HTML element has `data-theme="pixelart"` on load (DevTools Elements tab).

- [ ] **Step 3: Commit**

```bash
git add client/index.html
git commit -m "feat: add JetBrains Mono font + theme flash prevention script"
```

---

## Task 2: CSS Token System

**Files:**
- Modify: `client/src/styles/global.css`

- [ ] **Step 1: Rewrite global.css with complete token system**

Replace the entire content of `global.css` with:

```css
@import url('https://fonts.googleapis.com/css2?family=Press+Start+2P&display=swap');

/* ===== LAYER 1: PRIMITIVES ===== */
:root {
  /* Neutral grays */
  --gray-1: #0F0F11;
  --gray-2: #19191B;
  --gray-3: #222225;
  --gray-4: #2C2C30;
  --gray-5: #35353A;
  --gray-6: #3E3E44;
  --gray-7: #51515A;
  --gray-8: #63636E;
  --gray-9: #7E7E8A;
  --gray-10: #9898A5;
  --gray-11: #B0B0BB;
  --gray-12: #EEEEF0;

  /* Teal accent */
  --teal-9: #2DD4BF;
  --teal-10: #5EEAD4;
  --teal-11: #99F6E4;

  /* Warm tones */
  --warm-1: #1a1a2e;
  --warm-2: #2a2a3e;
  --warm-3: #3a3a4a;
  --warm-4: #4a4a5a;
  --warm-5: #5a5a6a;
  --warm-text-1: #e8dcc8;
  --warm-text-2: #b8a88a;
  --warm-text-3: #8b7355;
  --warm-accent: #c67b5c;
  --warm-accent-hover: #d68b6c;
  --warm-accent-text: #e8a080;
}

/* ===== LAYER 2 + 3: SEMANTIC + COMPONENT TOKENS ===== */

[data-theme="dark-minimal"] {
  /* Backgrounds */
  --color-bg-base: var(--gray-1);
  --color-bg-subtle: var(--gray-2);
  --color-bg-element: var(--gray-3);
  --color-bg-element-hover: var(--gray-4);
  --color-bg-element-active: var(--gray-5);

  /* Borders */
  --color-border-subtle: rgba(255, 255, 255, 0.06);
  --color-border-default: rgba(255, 255, 255, 0.10);

  /* Text */
  --color-text-muted: var(--gray-8);
  --color-text-secondary: var(--gray-11);
  --color-text-primary: var(--gray-12);

  /* Accent */
  --color-accent: var(--teal-9);
  --color-accent-hover: var(--teal-10);
  --color-accent-text: var(--teal-11);

  /* Status */
  --color-success: #4ade80;
  --color-error: #f87171;
  --color-warning: #fbbf24;
  --color-info: #60a5fa;

  /* Typography */
  --font-family: "JetBrains Mono", "Fira Code", "Consolas", monospace;
  --font-size-xs: 11px;
  --font-size-sm: 12px;
  --font-size-base: 13px;
  --font-size-md: 14px;
  --font-size-lg: 16px;
  --font-size-xl: 18px;
  --font-weight-normal: 400;
  --font-weight-medium: 500;
  --font-weight-semibold: 600;
  --line-height-tight: 1.25;
  --line-height-normal: 1.5;

  /* Spacing */
  --space-1: 4px;
  --space-2: 8px;
  --space-3: 12px;
  --space-4: 16px;
  --space-6: 24px;
  --space-8: 32px;

  /* Radii + Border */
  --radius-sm: 4px;
  --radius-md: 6px;
  --radius-lg: 8px;
  --border-width: 1px;

  /* Component tokens */
  --panel-bg: var(--color-bg-subtle);
  --panel-border: var(--color-border-subtle);
  --sidebar-bg: var(--color-bg-base);
  --toolbar-bg: var(--color-bg-subtle);
  --input-bg: var(--color-bg-element);
  --input-border: var(--color-border-default);
  --input-focus: var(--color-accent);
  --button-bg: var(--color-bg-element);
  --button-bg-hover: var(--color-bg-element-hover);
  --button-text: var(--color-text-primary);
}

[data-theme="pixelart"] {
  /* Backgrounds */
  --color-bg-base: var(--warm-1);
  --color-bg-subtle: var(--warm-2);
  --color-bg-element: var(--warm-3);
  --color-bg-element-hover: var(--warm-4);
  --color-bg-element-active: var(--warm-5);

  /* Borders */
  --color-border-subtle: var(--warm-3);
  --color-border-default: var(--warm-4);

  /* Text */
  --color-text-muted: var(--warm-text-3);
  --color-text-secondary: var(--warm-text-2);
  --color-text-primary: var(--warm-text-1);

  /* Accent */
  --color-accent: var(--warm-accent);
  --color-accent-hover: var(--warm-accent-hover);
  --color-accent-text: var(--warm-accent-text);

  /* Status */
  --color-success: #4ade80;
  --color-error: #8b3a3a;
  --color-warning: #ffaa00;
  --color-info: #6bb5d4;

  /* Typography */
  --font-family: "Press Start 2P", monospace;
  --font-size-xs: 8px;
  --font-size-sm: 9px;
  --font-size-base: 10px;
  --font-size-md: 11px;
  --font-size-lg: 12px;
  --font-size-xl: 14px;
  --font-weight-normal: 400;
  --font-weight-medium: 400;
  --font-weight-semibold: 400;
  --line-height-tight: 1.4;
  --line-height-normal: 1.6;

  /* Spacing */
  --space-1: 4px;
  --space-2: 8px;
  --space-3: 12px;
  --space-4: 16px;
  --space-6: 24px;
  --space-8: 32px;

  /* Radii + Border */
  --radius-sm: 0px;
  --radius-md: 0px;
  --radius-lg: 0px;
  --border-width: 0px;

  /* Component tokens */
  --panel-bg: var(--color-bg-subtle);
  --panel-border: var(--color-border-subtle);
  --sidebar-bg: var(--color-bg-base);
  --toolbar-bg: var(--color-bg-subtle);
  --input-bg: var(--color-bg-element);
  --input-border: var(--color-border-default);
  --input-focus: var(--color-accent);
  --button-bg: var(--color-bg-element);
  --button-bg-hover: var(--color-bg-element-hover);
  --button-text: var(--color-text-primary);
}

/* ===== GLOBAL RESETS ===== */
* { margin: 0; padding: 0; box-sizing: border-box; }

body {
  background: var(--color-bg-base);
  color: var(--color-text-primary);
  font-family: var(--font-family);
  font-size: var(--font-size-base);
  line-height: var(--line-height-normal);
  overflow: hidden;
}

button, input, textarea, select {
  font-family: inherit;
  font-size: inherit;
}

#root {
  width: 100vw;
  height: 100vh;
  display: flex;
  flex-direction: column;
}

/* ===== ANIMATIONS ===== */
@keyframes pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.3; }
}

@keyframes fadeIn {
  from { opacity: 0; transform: translateY(8px); }
  to { opacity: 1; transform: translateY(0); }
}

/* ===== THEME TRANSITION ===== */
.dm-panel, .dm-btn, .dm-input, .dm-badge, .dm-tab,
body, .rpg-panel-brown, .rpg-inset-brown, .rpg-panel-beige {
  transition: background-color 0.2s ease, color 0.2s ease, border-color 0.2s ease;
}

/* ===== DARK-MINIMAL SCROLLBAR ===== */
[data-theme="dark-minimal"] ::-webkit-scrollbar {
  width: 6px;
  height: 6px;
}
[data-theme="dark-minimal"] ::-webkit-scrollbar-track {
  background: transparent;
}
[data-theme="dark-minimal"] ::-webkit-scrollbar-thumb {
  background: rgba(255, 255, 255, 0.08);
  border-radius: 3px;
}
[data-theme="dark-minimal"] ::-webkit-scrollbar-thumb:hover {
  background: rgba(255, 255, 255, 0.15);
}
```

- [ ] **Step 2: Verify both themes load**

In DevTools console: `document.documentElement.setAttribute('data-theme', 'dark-minimal')` — body background should change to `#0F0F11`. Switch back to `pixelart` — should return to `#1a1a2e`.

- [ ] **Step 3: Commit**

```bash
git add client/src/styles/global.css
git commit -m "feat: add CSS token system with pixelart + dark-minimal theme definitions"
```

---

## Task 3: Dark Minimal CSS Classes

**Files:**
- Modify: `client/src/components/rpg-chat.css`

- [ ] **Step 1: Append `.dm-*` classes at the end of rpg-chat.css**

Do NOT modify existing `.rpg-*` classes. Append at the bottom:

```css
/* ===== DARK MINIMAL THEME CLASSES ===== */

/* Panels */
.dm-panel {
  background: var(--panel-bg);
  border: 1px solid var(--panel-border);
  border-radius: var(--radius-md);
}

.dm-panel-inset {
  background: var(--color-bg-base);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);
}

/* Buttons */
.dm-btn {
  background: var(--button-bg);
  color: var(--button-text);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);
  cursor: pointer;
  font-family: inherit;
  font-size: var(--font-size-sm);
  padding: var(--space-1) var(--space-3);
  line-height: var(--line-height-tight);
}
.dm-btn:hover {
  background: var(--button-bg-hover);
  border-color: var(--color-border-default);
}
.dm-btn:active {
  background: var(--color-bg-element-active);
}

.dm-btn-primary {
  background: var(--color-accent);
  color: #0F0F11;
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  cursor: pointer;
  font-family: inherit;
  font-size: var(--font-size-sm);
  padding: var(--space-1) var(--space-3);
  font-weight: var(--font-weight-medium);
}
.dm-btn-primary:hover {
  background: var(--color-accent-hover);
}

.dm-btn-sm {
  font-size: var(--font-size-xs);
  padding: 2px var(--space-2);
}

.dm-btn-ghost {
  background: transparent;
  color: var(--color-text-secondary);
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  cursor: pointer;
  font-family: inherit;
  font-size: var(--font-size-sm);
  padding: var(--space-1) var(--space-2);
}
.dm-btn-ghost:hover {
  background: var(--color-bg-element-hover);
  color: var(--color-text-primary);
}

/* Inputs */
.dm-input {
  background: var(--input-bg);
  color: var(--color-text-primary);
  border: 1px solid var(--input-border);
  border-radius: var(--radius-sm);
  padding: var(--space-2) var(--space-3);
  font-family: inherit;
  font-size: var(--font-size-base);
  outline: none;
}
.dm-input:focus {
  border-color: var(--input-focus);
  box-shadow: 0 0 0 1px var(--input-focus);
}
.dm-input::placeholder {
  color: var(--color-text-muted);
}

/* Badges */
.dm-badge {
  display: inline-flex;
  align-items: center;
  padding: 2px var(--space-2);
  border-radius: var(--radius-sm);
  font-size: var(--font-size-xs);
  font-weight: var(--font-weight-medium);
  line-height: 1;
}

.dm-badge-success { background: rgba(74, 222, 128, 0.15); color: var(--color-success); }
.dm-badge-error { background: rgba(248, 113, 113, 0.15); color: var(--color-error); }
.dm-badge-warning { background: rgba(251, 191, 36, 0.15); color: var(--color-warning); }
.dm-badge-info { background: rgba(96, 165, 250, 0.15); color: var(--color-info); }
.dm-badge-accent { background: rgba(45, 212, 191, 0.15); color: var(--color-accent); }
.dm-badge-neutral { background: var(--color-bg-element); color: var(--color-text-secondary); }

/* Tabs */
.dm-tab {
  color: var(--color-text-secondary);
  background: transparent;
  border: none;
  border-bottom: 2px solid transparent;
  padding: var(--space-2) var(--space-3);
  cursor: pointer;
  font-family: inherit;
  font-size: var(--font-size-sm);
}
.dm-tab:hover {
  color: var(--color-text-primary);
  background: var(--color-bg-element-hover);
}
.dm-tab-active {
  color: var(--color-text-primary);
  border-bottom-color: var(--color-accent);
}

/* Tables */
.dm-table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--font-size-sm);
}
.dm-table th {
  color: var(--color-text-secondary);
  font-size: var(--font-size-xs);
  font-weight: var(--font-weight-semibold);
  text-transform: uppercase;
  letter-spacing: 0.5px;
  text-align: left;
  padding: var(--space-2) var(--space-3);
  border-bottom: 1px solid var(--color-border-subtle);
}
.dm-table td {
  padding: var(--space-2) var(--space-3);
  border-bottom: 1px solid var(--color-border-subtle);
  color: var(--color-text-primary);
}
.dm-table tr:hover td {
  background: var(--color-bg-element);
}

/* Section headers */
.dm-section-header {
  color: var(--color-text-primary);
  font-size: var(--font-size-md);
  font-weight: var(--font-weight-semibold);
  padding-bottom: var(--space-2);
  border-bottom: 1px solid var(--color-border-subtle);
  margin-bottom: var(--space-3);
}

/* Chat messages (dark-minimal) */
.dm-msg {
  padding: var(--space-3);
  border-radius: var(--radius-md);
  margin-bottom: var(--space-2);
}
.dm-msg-user {
  background: var(--color-bg-element);
  border: 1px solid var(--color-border-subtle);
}
.dm-msg-assistant {
  background: transparent;
}
.dm-msg-tool {
  background: var(--color-bg-subtle);
  border: 1px solid var(--color-border-subtle);
  font-size: var(--font-size-sm);
}
.dm-msg-system {
  background: rgba(45, 212, 191, 0.05);
  border: 1px solid rgba(45, 212, 191, 0.15);
  color: var(--color-accent-text);
  font-size: var(--font-size-sm);
}

/* Code blocks */
.dm-code-block {
  background: var(--color-bg-element);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);
  padding: var(--space-3);
  font-family: var(--font-family);
  font-size: var(--font-size-sm);
  overflow-x: auto;
}

/* Chat input */
.dm-input-wrapper {
  background: var(--color-bg-element);
  border: 1px solid var(--color-border-default);
  border-radius: var(--radius-md);
  padding: var(--space-2);
}
.dm-input-wrapper:focus-within {
  border-color: var(--color-accent);
  box-shadow: 0 0 0 1px var(--color-accent);
}
```

- [ ] **Step 2: Verify classes exist**

In DevTools, add class `dm-panel` to any element — should get the dark-minimal panel styling.

- [ ] **Step 3: Commit**

```bash
git add client/src/components/rpg-chat.css
git commit -m "feat: add .dm-* dark-minimal CSS classes alongside .rpg-* classes"
```

---

## Task 4: Theme Styles Utility

**Files:**
- Create: `client/src/styles/themeStyles.ts`

- [ ] **Step 1: Create the themeStyles utility**

```ts
import type { CSSProperties } from "react";

export type ThemeId = "pixelart" | "dark-minimal";

/* ---- 9-slice helper (pixelart only) ---- */
function nineSlice(sprite: string, slice: number): CSSProperties {
  return {
    border: `${slice}px solid transparent`,
    borderImage: `url("/sprites/ui/${sprite}") ${slice} fill stretch`,
    imageRendering: "pixelated" as const,
  };
}

/* ---- Panel styles ---- */
export function panelStyle(theme: ThemeId): CSSProperties {
  if (theme === "pixelart") return nineSlice("panel_brown.png", 16);
  return {
    background: "var(--panel-bg)",
    border: "1px solid var(--panel-border)",
    borderRadius: "var(--radius-md)",
  };
}

export function panelBeigeStyle(theme: ThemeId): CSSProperties {
  if (theme === "pixelart") return nineSlice("panel_beige.png", 16);
  return {
    background: "var(--color-bg-element)",
    border: "1px solid var(--color-border-subtle)",
    borderRadius: "var(--radius-md)",
  };
}

export function panelBlueStyle(theme: ThemeId): CSSProperties {
  if (theme === "pixelart") return nineSlice("panel_blue.png", 16);
  return {
    background: "var(--color-bg-subtle)",
    border: "1px solid var(--color-border-default)",
    borderRadius: "var(--radius-md)",
  };
}

/* ---- Inset styles ---- */
export function insetStyle(theme: ThemeId): CSSProperties {
  if (theme === "pixelart") return nineSlice("panelInset_beige.png", 12);
  return {
    background: "var(--color-bg-base)",
    border: "1px solid var(--color-border-subtle)",
    borderRadius: "var(--radius-sm)",
  };
}

export function insetBrownStyle(theme: ThemeId): CSSProperties {
  if (theme === "pixelart") return nineSlice("panelInset_brown.png", 12);
  return {
    background: "var(--color-bg-base)",
    border: "1px solid var(--color-border-subtle)",
    borderRadius: "var(--radius-sm)",
  };
}

export function insetBlueStyle(theme: ThemeId): CSSProperties {
  if (theme === "pixelart") return nineSlice("panelInset_blue.png", 12);
  return {
    background: "var(--color-bg-base)",
    border: "1px solid var(--color-border-default)",
    borderRadius: "var(--radius-sm)",
  };
}

/* ---- Button styles ---- */
export function buttonBrownStyle(theme: ThemeId): CSSProperties {
  if (theme === "pixelart") return nineSlice("buttonLong_brown.png", 10);
  return {
    background: "var(--button-bg)",
    color: "var(--button-text)",
    border: "1px solid var(--color-border-subtle)",
    borderRadius: "var(--radius-sm)",
    cursor: "pointer",
  };
}

export function buttonBeigeStyle(theme: ThemeId): CSSProperties {
  if (theme === "pixelart") return nineSlice("buttonLong_beige.png", 10);
  return {
    background: "var(--color-bg-element)",
    color: "var(--color-text-primary)",
    border: "1px solid var(--color-border-subtle)",
    borderRadius: "var(--radius-sm)",
    cursor: "pointer",
  };
}

export function buttonGreyStyle(theme: ThemeId): CSSProperties {
  if (theme === "pixelart") return nineSlice("buttonLong_grey.png", 10);
  return {
    background: "var(--color-bg-element-active)",
    color: "var(--color-text-secondary)",
    border: "1px solid var(--color-border-subtle)",
    borderRadius: "var(--radius-sm)",
    cursor: "pointer",
  };
}

export function buttonSquareBrownStyle(theme: ThemeId): CSSProperties {
  if (theme === "pixelart") return nineSlice("buttonSquare_brown.png", 10);
  return {
    background: "var(--button-bg)",
    color: "var(--button-text)",
    border: "1px solid var(--color-border-subtle)",
    borderRadius: "var(--radius-sm)",
    cursor: "pointer",
    aspectRatio: "1",
  };
}

/* ---- Input wrapper ---- */
export function inputWrapperStyle(theme: ThemeId): CSSProperties {
  if (theme === "pixelart") return nineSlice("panelInset_beige.png", 10);
  return {
    background: "var(--input-bg)",
    border: "1px solid var(--input-border)",
    borderRadius: "var(--radius-md)",
  };
}

/* ---- Message bubbles ---- */
export function msgUserStyle(theme: ThemeId): CSSProperties {
  if (theme === "pixelart") {
    return {
      ...nineSlice("panelInset_beige.png", 8),
      padding: "8px 12px",
    };
  }
  return {
    background: "var(--color-bg-element)",
    border: "1px solid var(--color-border-subtle)",
    borderRadius: "var(--radius-md)",
    padding: "var(--space-3)",
  };
}

export function msgAssistantStyle(theme: ThemeId): CSSProperties {
  if (theme === "pixelart") {
    return {
      ...nineSlice("panelInset_brown.png", 8),
      padding: "8px 12px",
    };
  }
  return {
    background: "transparent",
    borderRadius: "var(--radius-md)",
    padding: "var(--space-3)",
  };
}
```

- [ ] **Step 2: Verify TypeScript compiles**

Run: `npx tsc --noEmit -p client/tsconfig.json 2>&1 | head -20`
Expected: No errors from themeStyles.ts

- [ ] **Step 3: Commit**

```bash
git add client/src/styles/themeStyles.ts
git commit -m "feat: add themeStyles utility for conditional borderImage/CSS border styles"
```

---

## Task 5: Store Theme State

**Files:**
- Modify: `client/src/store.ts`

- [ ] **Step 1: Add ThemeId type import and theme state**

At the top of store.ts, add the type. In the store interface, add:
```ts
theme: ThemeId;
setTheme: (theme: ThemeId) => void;
```

In the initial state, add: `theme: 'pixelart' as ThemeId,`

Add the action: `setTheme: (theme) => set({ theme }),`

- [ ] **Step 2: Update partialize to include theme**

Add `theme: state.theme` to the partialize return object.

- [ ] **Step 3: Bump persist version to 3 with migration**

Change `version: 2` to `version: 3`. Update the migrate function:

```ts
migrate: (persisted: unknown, version: number) => {
  const state = persisted as Record<string, unknown>;
  if (version < 2) {
    if ('showBuilding' in state) {
      state.showCity = state.showBuilding;
      delete state.showBuilding;
    }
  }
  if (version < 3) {
    if (!state.theme) {
      state.theme = 'pixelart';
    }
  }
  return state as never;
},
```

- [ ] **Step 4: Verify store compiles**

Run: `npx tsc --noEmit -p client/tsconfig.json 2>&1 | head -20`
Expected: No errors

- [ ] **Step 5: Commit**

```bash
git add client/src/store.ts
git commit -m "feat: add theme state to Zustand store with persist v3 migration"
```

---

## Task 6: App.tsx Theme Effect

**Files:**
- Modify: `client/src/App.tsx`

- [ ] **Step 1: Add useEffect to sync data-theme attribute**

Add at top of the App component function:

```tsx
const theme = useOfficeStore(s => s.theme);

useEffect(() => {
  document.documentElement.setAttribute('data-theme', theme);
}, [theme]);
```

- [ ] **Step 2: Verify in browser**

Open DevTools, change theme in console: `window.__ZUSTAND_STORE?.setState({ theme: 'dark-minimal' })` or toggle via React DevTools. The `<html>` element should update its `data-theme` attribute.

- [ ] **Step 3: Commit**

```bash
git add client/src/App.tsx
git commit -m "feat: sync data-theme attribute from Zustand store"
```

---

## Task 7: Toolbar — Theme Toggle + Style Migration

**Files:**
- Modify: `client/src/components/Toolbar.tsx`

- [ ] **Step 1: Add theme toggle button and migrate inline styles**

Import `useOfficeStore` for theme + `setTheme`. Import `panelStyle` from themeStyles. Add a toggle button in the right-side controls area. Replace the hardcoded toolbar `borderImage` style with `panelStyle(theme)`. Remove hardcoded `fontFamily` references — they inherit from body now.

The toggle button should look like:
```tsx
<button
  className={theme === 'pixelart' ? 'rpg-btn-beige' : 'dm-btn'}
  style={btnOverride}
  onClick={() => setTheme(theme === 'pixelart' ? 'dark-minimal' : 'pixelart')}
  title="Cambiar tema"
>
  {theme === 'pixelart' ? '🎨' : '🌙'}
</button>
```

- [ ] **Step 2: Verify toggle works**

Click the theme button — entire app chrome should switch. Toolbar background, borders, and font should change.

- [ ] **Step 3: Commit**

```bash
git add client/src/components/Toolbar.tsx
git commit -m "feat: add theme toggle button to toolbar + migrate toolbar styles to tokens"
```

---

## Task 8: Sidebar Style Migration

**Files:**
- Modify: `client/src/components/Sidebar.tsx`

- [ ] **Step 1: Migrate inline styles to theme tokens**

Replace hardcoded colors with `var()` tokens:
- Background: `var(--sidebar-bg)`
- Border: `var(--color-border-subtle)`
- Icon colors: `var(--color-text-secondary)`, hover: `var(--color-text-primary)`
- Active indicator: `var(--color-accent)`
- Remove all `fontFamily: '"Press Start 2P"...'` references
- Font sizes: use `var(--font-size-xs)`, `var(--font-size-sm)` etc.

- [ ] **Step 2: Verify both themes**

Switch between themes — sidebar should look correct in both.

- [ ] **Step 3: Commit**

```bash
git add client/src/components/Sidebar.tsx
git commit -m "feat: migrate Sidebar styles to theme tokens"
```

---

## Task 9: StatusBar Style Migration

**Files:**
- Modify: `client/src/components/StatusBar.tsx`

- [ ] **Step 1: Migrate inline styles**

Replace hardcoded borderImage with `panelStyle(theme)` or `panelBeigeStyle(theme)`. Replace colors with `var()` tokens. Remove fontFamily references.

- [ ] **Step 2: Verify both themes**

- [ ] **Step 3: Commit**

```bash
git add client/src/components/StatusBar.tsx
git commit -m "feat: migrate StatusBar styles to theme tokens"
```

---

## Task 10: MainPanel Style Migration

**Files:**
- Modify: `client/src/components/MainPanel.tsx`

- [ ] **Step 1: Migrate 7 borderImage references**

Use `panelStyle(theme)`, `insetStyle(theme)`, `buttonBrownStyle(theme)` from themeStyles for each inline borderImage. Replace tab styling with conditional classes (`rpg-btn-*` vs `dm-tab`).

- [ ] **Step 2: Migrate 4 fontFamily references**

Remove all `fontFamily` inline props — inherited from body.

- [ ] **Step 3: Migrate hardcoded hex colors**

Replace `#e8dcc8`, `#b8a88a`, `#8b7355`, `#c67b5c`, `#1a1a2e`, `#2a2a3e`, etc. with `var(--color-text-primary)`, `var(--color-text-secondary)`, etc.

- [ ] **Step 4: Verify both themes**

- [ ] **Step 5: Commit**

```bash
git add client/src/components/MainPanel.tsx
git commit -m "feat: migrate MainPanel styles to theme tokens"
```

---

## Task 11: ConnectDialog + OnboardingWizard Migration

**Files:**
- Modify: `client/src/components/ConnectDialog.tsx`
- Modify: `client/src/components/OnboardingWizard.tsx`

- [ ] **Step 1: Migrate ConnectDialog**

Replace 3 borderImage refs with themeStyles functions. Replace 3 fontFamily refs. Replace hardcoded colors with `var()` tokens.

- [ ] **Step 2: Migrate OnboardingWizard**

Same treatment: 3 borderImage refs + fontFamily refs.

- [ ] **Step 3: Verify both dialogs in both themes**

Disconnect from project to see ConnectDialog. The theme toggle should work even on this screen.

- [ ] **Step 4: Commit**

```bash
git add client/src/components/ConnectDialog.tsx client/src/components/OnboardingWizard.tsx
git commit -m "feat: migrate ConnectDialog + OnboardingWizard to theme tokens"
```

---

## Task 12: ChatPanel Style Migration

**Files:**
- Modify: `client/src/components/ChatPanel.tsx`

- [ ] **Step 1: Migrate borderImage + fontFamily**

Replace 1 borderImage with themeStyles. Remove 11 fontFamily references. Replace hardcoded colors (green chat background `#4a6741`, message colors) with `var()` tokens. For dark-minimal, chat background should be `var(--color-bg-base)` instead of forest green.

- [ ] **Step 2: Verify chat in both themes**

Send messages, check user/assistant/tool message styling in both themes.

- [ ] **Step 3: Commit**

```bash
git add client/src/components/ChatPanel.tsx
git commit -m "feat: migrate ChatPanel styles to theme tokens"
```

---

## Task 13: AgentProfile + AgentTab Migration

**Files:**
- Modify: `client/src/components/AgentProfile.tsx`
- Modify: `client/src/components/AgentTab.tsx`

- [ ] **Step 1: Migrate AgentProfile**

Replace 8 borderImage refs with themeStyles functions. Replace hardcoded colors.

- [ ] **Step 2: Migrate AgentTab**

Remove 7 fontFamily refs. Replace hardcoded colors with `var()` tokens.

- [ ] **Step 3: Verify both components in both themes**

- [ ] **Step 4: Commit**

```bash
git add client/src/components/AgentProfile.tsx client/src/components/AgentTab.tsx
git commit -m "feat: migrate AgentProfile + AgentTab styles to theme tokens"
```

---

## Task 14: Git Components Migration (batch)

**Files:**
- Modify: `client/src/components/GitPanel.tsx`
- Modify: `client/src/components/CommitHistory.tsx`
- Modify: `client/src/components/PullRequests.tsx`
- Modify: `client/src/components/IssuesPanel.tsx`
- Modify: `client/src/components/StagingPanel.tsx`
- Modify: `client/src/components/BranchManager.tsx`
- Modify: `client/src/components/StashManager.tsx`
- Modify: `client/src/components/CreatePRForm.tsx`
- Modify: `client/src/components/CreateIssueForm.tsx`
- Modify: `client/src/components/ConflictResolver.tsx`
- Modify: `client/src/components/GitHubAuth.tsx`

- [ ] **Step 1: Migrate all Git-related components**

For each file: remove `fontFamily` inline props, replace hardcoded hex colors with `var()` tokens. Total: ~39 fontFamily refs across 11 files.

Pattern for each file:
- Search for `fontFamily:` — delete the line (inherited from body)
- Search for hardcoded hex colors (`#e8dcc8`, `#b8a88a`, `#8b7355`, `#c67b5c`, `#1a1a2e`, `#2a2a3e`, `#3a3a4a`, `#4a6741`, etc.) — replace with `var()` equivalents
- Search for `fontSize:` with hardcoded px — replace with `var(--font-size-*)` tokens

- [ ] **Step 2: Verify Git panel in both themes**

Open Git panel, check staging, commit history, branches, PRs.

- [ ] **Step 3: Commit**

```bash
git add client/src/components/GitPanel.tsx client/src/components/CommitHistory.tsx \
  client/src/components/PullRequests.tsx client/src/components/IssuesPanel.tsx \
  client/src/components/StagingPanel.tsx client/src/components/BranchManager.tsx \
  client/src/components/StashManager.tsx client/src/components/CreatePRForm.tsx \
  client/src/components/CreateIssueForm.tsx client/src/components/ConflictResolver.tsx \
  client/src/components/GitHubAuth.tsx
git commit -m "feat: migrate Git component styles to theme tokens"
```

---

## Task 15: Content Panels Migration (batch)

**Files:**
- Modify: `client/src/components/WorkflowPanel.tsx`
- Modify: `client/src/components/WorkflowRunner.tsx`
- Modify: `client/src/components/BuildPanel.tsx`
- Modify: `client/src/components/TerminalPanel.tsx`
- Modify: `client/src/components/ReportPanel.tsx`
- Modify: `client/src/components/MonitorPanel.tsx`
- Modify: `client/src/components/ProjectPanel.tsx`
- Modify: `client/src/components/CapabilitiesPanel.tsx`
- Modify: `client/src/components/LearningReview.tsx`
- Modify: `client/src/components/MemoryPanel.tsx`
- Modify: `client/src/components/ProjectDashboard.tsx`

- [ ] **Step 1: Migrate WorkflowPanel + WorkflowRunner**

Replace 5+5 borderImage refs with themeStyles. Remove fontFamily refs. Replace hardcoded colors.

- [ ] **Step 2: Migrate remaining panels**

For each: remove fontFamily, replace hex colors with `var()` tokens.

- [ ] **Step 3: Verify all panels in both themes**

Click through each sidebar section, verify styling.

- [ ] **Step 4: Commit**

```bash
git add client/src/components/WorkflowPanel.tsx client/src/components/WorkflowRunner.tsx \
  client/src/components/BuildPanel.tsx client/src/components/TerminalPanel.tsx \
  client/src/components/ReportPanel.tsx client/src/components/MonitorPanel.tsx \
  client/src/components/ProjectPanel.tsx client/src/components/CapabilitiesPanel.tsx \
  client/src/components/LearningReview.tsx client/src/components/MemoryPanel.tsx \
  client/src/components/ProjectDashboard.tsx
git commit -m "feat: migrate content panel styles to theme tokens"
```

---

## Task 16: Sub-Components Migration (batch)

**Files:**
- Modify: `client/src/components/ToolOutput.tsx`
- Modify: `client/src/components/FileToolCard.tsx`
- Modify: `client/src/components/PermissionCard.tsx`
- Modify: `client/src/components/DiffView.tsx`
- Modify: `client/src/components/InlineDiff.tsx`
- Modify: `client/src/components/FileBrowser.tsx`
- Modify: `client/src/components/RpgMessageRenderer.tsx`
- Modify: `client/src/components/AgentAlertBanner.tsx`

- [ ] **Step 1: Migrate all sub-components**

Remove fontFamily refs, replace hardcoded colors with `var()` tokens.

- [ ] **Step 2: Verify in both themes**

- [ ] **Step 3: Commit**

```bash
git add client/src/components/ToolOutput.tsx client/src/components/FileToolCard.tsx \
  client/src/components/PermissionCard.tsx client/src/components/DiffView.tsx \
  client/src/components/InlineDiff.tsx client/src/components/FileBrowser.tsx \
  client/src/components/RpgMessageRenderer.tsx client/src/components/AgentAlertBanner.tsx
git commit -m "feat: migrate sub-component styles to theme tokens"
```

---

## Task 17: Workflow Sub-Components Migration

**Files:**
- Modify: `client/src/components/workflow/workflowStyles.ts`
- Modify: `client/src/components/workflow/WorkflowEditor.tsx`
- Modify: `client/src/components/workflow/WorkflowYamlPanel.tsx`
- Modify: `client/src/components/workflow/nodes/GateNode.tsx`
- Modify: `client/src/components/workflow/nodes/DataNode.tsx`
- Modify: `client/src/components/workflow/nodes/ActionStepNode.tsx`
- Modify: `client/src/components/workflow/nodes/AgentStepNode.tsx`
- Modify: `client/src/components/workflow/edges/AnimatedEdge.tsx`

- [ ] **Step 1: Refactor workflowStyles.ts**

Change `NODE_COLORS` and pre-built style objects to use `var()` CSS tokens instead of hardcoded hex. Remove `fontFamily` from all style objects — inherited from body.

- [ ] **Step 2: Migrate remaining workflow files**

Remove fontFamily refs, replace hardcoded colors.

- [ ] **Step 3: Verify workflow editor in both themes**

- [ ] **Step 4: Commit**

```bash
git add client/src/components/workflow/
git commit -m "feat: migrate workflow component styles to theme tokens"
```

---

## Task 18: Monaco Editor Theme Switching

**Files:**
- Modify: `client/src/components/CodeEditor.tsx`

- [ ] **Step 1: Register oficina-minimal theme**

Add a second theme definition alongside the existing `oficina-dark`:

```ts
monaco.editor.defineTheme("oficina-minimal", {
  base: "vs-dark",
  inherit: true,
  rules: [],
  colors: {
    "editor.background": "#19191B",
    "editor.lineHighlightBackground": "#222225",
    "editor.selectionBackground": "#35353A",
    "editor.inactiveSelectionBackground": "#2C2C30",
    "editorCursor.foreground": "#2DD4BF",
    "editorLineNumber.foreground": "#51515A",
    "editorLineNumber.activeForeground": "#B0B0BB",
    "editorWidget.background": "#19191B",
    "editorWidget.border": "#3E3E44",
    "editorSuggestWidget.background": "#19191B",
    "editorSuggestWidget.border": "#3E3E44",
    "editorSuggestWidget.selectedBackground": "#2C2C30",
    "editorSuggestWidget.highlightForeground": "#2DD4BF",
    "editorGhostText.foreground": "#63636E",
    "list.hoverBackground": "#222225",
    "scrollbarSlider.background": "#3E3E4480",
    "scrollbarSlider.hoverBackground": "#51515Aa0",
  },
});
```

- [ ] **Step 2: Switch Monaco theme based on store**

Where the editor is mounted, read `theme` from store and pass `theme={theme === 'pixelart' ? 'oficina-dark' : 'oficina-minimal'}` to the Monaco Editor component.

- [ ] **Step 3: Remove hardcoded fontFamily in CodeEditor**

Remove 9 `fontFamily` references — Monaco handles its own fonts.

- [ ] **Step 4: Verify editor in both themes**

Open a file, switch themes — editor chrome should match.

- [ ] **Step 5: Commit**

```bash
git add client/src/components/CodeEditor.tsx
git commit -m "feat: add oficina-minimal Monaco theme + switch based on app theme"
```

---

## Task 19: App.tsx Final Cleanup

**Files:**
- Modify: `client/src/App.tsx`

- [ ] **Step 1: Migrate remaining hardcoded styles**

Replace `borderRight: "2px solid #0f3460"` with `borderRight: "1px solid var(--color-border-subtle)"`. Remove any remaining hardcoded colors.

- [ ] **Step 2: Commit**

```bash
git add client/src/App.tsx
git commit -m "feat: migrate App.tsx remaining styles to theme tokens"
```

---

## Task 20: Final Polish Pass

**Files:**
- All component files

- [ ] **Step 1: Grep for remaining hardcoded hex colors**

Run: `grep -rn '#[0-9a-fA-F]\{6\}' client/src/components/ --include='*.tsx' --include='*.ts' | grep -v node_modules | grep -v '.css'`

Review each hit — if it's a color that should be themed, replace with `var()` token. Skip: Pixi.js files, status colors already defined as tokens, one-off colors used only in one theme context.

- [ ] **Step 2: Grep for remaining fontFamily references**

Run: `grep -rn 'fontFamily' client/src/components/ --include='*.tsx' --include='*.ts' | grep -v '.css'`

Any remaining `fontFamily: '"Press Start 2P"'` should be removed (inherited from body). Only keep fontFamily overrides that are intentional (e.g., monospace for specific code displays).

- [ ] **Step 3: Remove deprecated --oficina-* variables**

In `global.css`, the old `--oficina-*` variables have been replaced by the new token system. Search all files for `--oficina-` references and replace per the mapping table in the spec. Then remove the old `:root` definitions.

- [ ] **Step 4: Full visual QA in both themes**

Switch between themes and verify every screen:
- [ ] ConnectDialog
- [ ] OnboardingWizard
- [ ] Toolbar
- [ ] Sidebar (all 6 sections)
- [ ] ChatPanel (send messages, tool outputs)
- [ ] AgentTab (launch an agent)
- [ ] GitPanel (staging, commits, branches, PRs, issues)
- [ ] MonitorPanel (memory, learnings)
- [ ] WorkflowPanel (editor, runner)
- [ ] BuildPanel
- [ ] TerminalPanel
- [ ] ReportPanel
- [ ] CodeEditor (open a file)
- [ ] StatusBar
- [ ] Scrollbars

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: final polish — remove deprecated vars, fix remaining hardcoded styles"
```

---

## Summary

| Phase | Tasks | Description |
|-------|-------|-------------|
| Foundation | 1-6 | Fonts, tokens, CSS classes, themeStyles utility, store, App effect |
| Layout | 7-9 | Toolbar (with toggle), Sidebar, StatusBar |
| Panels | 10-15 | MainPanel, Dialogs, ChatPanel, AgentProfile, Git batch, Content batch |
| Sub-components | 16-17 | UI sub-components, Workflow sub-components |
| Editor | 18 | Monaco Editor theme switching |
| Polish | 19-20 | App cleanup, final grep + visual QA |

**Total: 20 tasks, ~47 files modified, 1 file created**
