# Pixelart Theme Redesign — Undertale Style

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Redesign the pixelart theme from brown/beige RPG to Undertale-style (black bg, white borders, VT323 font, yellow accents) without touching functionality or the dark-minimal theme.

**Architecture:** 5-layer approach — CSS variables (auto-propagation) → themeStyles.ts (panel/button helpers) → rpg-chat.css (all RPG classes) → hardcoded hex colors in components → font loading. Each layer builds on the previous.

**Tech Stack:** CSS custom properties, TypeScript inline styles, Google Fonts (VT323), Monaco Editor themes.

**Spec:** `docs/superpowers/specs/2026-03-22-pixelart-theme-redesign-design.md`

---

### Task 1: CSS Variables — global.css pixelart theme block

**Files:**
- Modify: `client/src/styles/global.css:1` (font import)
- Modify: `client/src/styles/global.css:109-176` (pixelart theme block)
- Add: pixelart scrollbar rules after line 233

- [ ] **Step 1: Update font import (line 1)**

Replace:
```css
@import url('https://fonts.googleapis.com/css2?family=Press+Start+2P&display=swap');
```
With:
```css
@import url('https://fonts.googleapis.com/css2?family=Press+Start+2P&family=VT323&display=swap');
```
Keep Press Start 2P because Pixi.js canvas still uses it.

- [ ] **Step 2: Replace the entire `[data-theme="pixelart"]` block (lines 109-176)**

```css
[data-theme="pixelart"] {
  /* Backgrounds */
  --color-bg-base: #000000;
  --color-bg-subtle: #111111;
  --color-bg-element: #1a1a1a;
  --color-bg-element-hover: #222222;
  --color-bg-element-active: #333333;

  /* Borders */
  --color-border-subtle: rgba(255, 255, 255, 0.15);
  --color-border-default: #ffffff;

  /* Text */
  --color-text-muted: #666666;
  --color-text-secondary: #b4b4b4;
  --color-text-primary: #ffffff;

  /* Accent */
  --color-accent: #ffff00;
  --color-accent-hover: #ffff66;
  --color-accent-text: #ffff00;

  /* Status */
  --color-success: #00ff00;
  --color-error: #ff4444;
  --color-warning: #ffaa00;
  --color-info: #00bfff;

  /* Typography */
  --font-family: "VT323", monospace;
  --font-size-xs: 14px;
  --font-size-sm: 16px;
  --font-size-base: 17px;
  --font-size-md: 18px;
  --font-size-lg: 22px;
  --font-size-xl: 28px;
  --font-weight-normal: 400;
  --font-weight-medium: 400;
  --font-weight-semibold: 400;
  --line-height-tight: 1.3;
  --line-height-normal: 1.4;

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
  --border-width: 3px;

  /* Component tokens */
  --panel-bg: var(--color-bg-subtle);
  --panel-border: var(--color-border-default);
  --sidebar-bg: var(--color-bg-subtle);
  --toolbar-bg: var(--color-bg-base);
  --input-bg: var(--color-bg-base);
  --input-border: var(--color-border-default);
  --input-focus: var(--color-accent);
  --button-bg: var(--color-bg-base);
  --button-bg-hover: var(--color-text-primary);
  --button-text: var(--color-text-primary);
}
```

- [ ] **Step 3: Add pixelart scrollbar rules**

After the dark-minimal scrollbar block (line ~233), add:

```css
[data-theme="pixelart"] ::-webkit-scrollbar {
  width: 6px;
  height: 6px;
}
[data-theme="pixelart"] ::-webkit-scrollbar-track {
  background: transparent;
}
[data-theme="pixelart"] ::-webkit-scrollbar-thumb {
  background: rgba(255, 255, 255, 0.2);
}
[data-theme="pixelart"] ::-webkit-scrollbar-thumb:hover {
  background: rgba(255, 255, 255, 0.4);
}
```

- [ ] **Step 4: Visual check**

Run: `npm run dev -w client`
Open browser, switch to pixelart theme. Verify:
- Background is black
- Text is white and readable (VT323 font)
- Status bar and toolbar text visible
- Most components auto-inherit new colors

- [ ] **Step 5: Commit**

```bash
git add client/src/styles/global.css
git commit -m "feat(theme): replace pixelart CSS variables with Undertale palette + VT323 font"
```

---

### Task 2: themeStyles.ts — Replace 9-slice sprites with CSS borders

**Files:**
- Modify: `client/src/styles/themeStyles.ts:1-176` (full rewrite of pixelart branches)

- [ ] **Step 1: Replace the nineSlice helper and all style functions**

The `nineSlice()` helper (lines 6-12) stays (dark-minimal doesn't use it but it doesn't hurt). Every function that returns 9-slice for pixelart must return CSS borders instead.

For **every** style function, change the pixelart branch to return Undertale-style CSS:

**panelStyle / panelBeigeStyle / panelBlueStyle** → all return:
```typescript
// pixelart branch:
return {
  background: "var(--panel-bg)",
  border: "3px solid var(--panel-border)",
  padding: "12px",
};
```

**insetStyle / insetBrownStyle / insetBlueStyle / insetBeigeLightStyle** → all return:
```typescript
// pixelart branch:
return {
  background: "var(--color-bg-base)",
  border: "1px solid var(--color-border-subtle)",
  padding: "8px",
};
```

**buttonBrownStyle / buttonBeigeStyle / buttonGreyStyle** → all return:
```typescript
// pixelart branch:
return {
  background: "var(--button-bg)",
  border: "3px solid var(--color-border-default)",
  color: "var(--button-text)",
  padding: "8px 16px",
  cursor: "pointer",
  fontFamily: "var(--font-family)",
  fontSize: "var(--font-size-base)",
  transition: "background 0.1s, color 0.1s",
};
```

**buttonSquareBeigeStyle / buttonSquareBrownStyle** → return:
```typescript
// pixelart branch:
return {
  background: "var(--button-bg)",
  border: "3px solid var(--color-border-default)",
  color: "var(--button-text)",
  padding: "8px",
  cursor: "pointer",
  aspectRatio: "1",
  fontFamily: "var(--font-family)",
  fontSize: "var(--font-size-base)",
  transition: "background 0.1s, color 0.1s",
};
```

**inputWrapperStyle** → return:
```typescript
// pixelart branch:
return {
  background: "var(--input-bg)",
  border: "3px solid var(--input-border)",
  padding: "8px",
};
```

**msgUserStyle** → return:
```typescript
// pixelart branch:
return {
  background: "var(--color-bg-subtle)",
  border: "3px solid var(--color-border-default)",
  padding: "8px 12px",
  color: "var(--color-text-primary)",
};
```

**msgAssistantStyle** → return:
```typescript
// pixelart branch:
return {
  background: "var(--color-bg-base)",
  border: "none",
  padding: "8px 12px",
  color: "var(--color-text-primary)",
};
```

- [ ] **Step 2: Visual check**

Run dev server. Verify all panels, buttons, cards, and chat messages use clean CSS borders instead of 9-slice sprites.

- [ ] **Step 3: Commit**

```bash
git add client/src/styles/themeStyles.ts
git commit -m "feat(theme): replace 9-slice sprite styles with CSS borders for pixelart"
```

---

### Task 3: rpg-chat.css — Full hardcoded color replacement

**Files:**
- Modify: `client/src/components/rpg-chat.css` (throughout)

This is the largest single file change. Replace ALL hardcoded brown/beige/green colors with Undertale palette equivalents. Work section by section.

**IMPORTANT**: Also replace ALL hardcoded `font-family: "Press Start 2P", monospace` declarations with `font-family: var(--font-family)`. There are ~12 occurrences throughout this file that bypass the CSS variable and would keep the old font.

- [ ] **Step 0: Replace all hardcoded font-family declarations**

Search for `font-family: "Press Start 2P"` in rpg-chat.css and replace every occurrence with `font-family: var(--font-family)`. This ensures the VT323 switch propagates to all styled text in the chat.

- [ ] **Step 1: Chat container background (line ~153)**

Replace `background: #4a6741` with `background: var(--color-bg-base)`.

- [ ] **Step 2: Scrollbar (lines ~170-182)**

Replace:
- Track: `rgba(0,0,0,0.2)` → `transparent`
- Thumb: `#8b7355` → `rgba(255, 255, 255, 0.2)`
- Thumb hover: add `rgba(255, 255, 255, 0.4)`

- [ ] **Step 3: Message colors AND 9-slice borders (lines ~185-240)**

Replace all message text colors AND remove 9-slice border-image:
- `.rpg-msg-user`: remove `border-image` 9-slice, add `border: 3px solid var(--color-border-default)`. Color: `#1a1008` → `var(--color-text-primary)`
- `.rpg-msg-assistant`: remove `border-image` 9-slice, set `border: none`. Color: `#1a1008` → `var(--color-text-primary)`
- `.rpg-msg-assistant pre` (line ~216): color `#1a1008` → `var(--color-text-primary)`
- `.rpg-msg-tool` color: `#b8a88a` → `var(--color-text-secondary)`
- `.rpg-msg-tool::before` (line ~225): replace `content: url("/sprites/ui/arrowBrown_right.png")` with `content: ">"` and style with `color: var(--color-accent)` — removes brown sprite dependency
- `.rpg-msg-system` color: `#2a1a0a` → `var(--color-text-muted)`

- [ ] **Step 4: Role labels (lines ~242-256)**

- `.rpg-role-user` color: `#6b2a00` → `var(--color-accent)`
- `.rpg-role-assistant` color: `#1a5a3a` → `var(--color-info)`

- [ ] **Step 5: Streaming indicator (lines ~259-280)**

- Text color: `#3a2a1a` → `var(--color-text-secondary)`
- Dot background: `#8b7355` → `var(--color-text-secondary)`

- [ ] **Step 6: Empty state (lines ~283-311)**

- `.rpg-empty-title` color: `#3a2010` → `var(--color-accent)`
- `.rpg-empty-sub` color: `#4a3020` → `var(--color-text-secondary)`
- `.rpg-empty-project` color: `#3a2a1a` → `var(--color-text-secondary)`
- `.rpg-empty-project span` color: `#1a5a3a` → `var(--color-success)`

- [ ] **Step 7: Input wrapper pixelart override (lines ~328-334)**

Remove the `[data-theme="pixelart"]` override that applies nineSlice. The base input wrapper styles + CSS variables will handle it.

- [ ] **Step 8: Textarea colors (lines ~335-354)**

- textarea color: `#1a1008` fallback → `var(--color-text-primary)`
- textarea::placeholder: `#8a7a6a` → `var(--color-text-muted)`

- [ ] **Step 9: Header/AgentTab (lines ~356-380)**

- `.rpg-header-name` color: `#1a1008` → `var(--color-text-primary)`
- `.rpg-header-type` color: `#5c4033` → `var(--color-text-secondary)`

- [ ] **Step 10: Button classes (lines ~47-145)**

For `.rpg-btn-brown`, `.rpg-btn-beige`, `.rpg-btn-grey`: Remove border-image/nineSlice, replace with:
```css
.rpg-btn-brown,
.rpg-btn-beige,
.rpg-btn-grey {
  background: var(--button-bg);
  border: 3px solid var(--color-border-default);
  color: var(--button-text);
  padding: 8px 16px;
  cursor: pointer;
  font-family: var(--font-family);
  font-size: var(--font-size-base);
  transition: background 0.1s, color 0.1s;
  image-rendering: auto;
}
.rpg-btn-brown:hover,
.rpg-btn-beige:hover,
.rpg-btn-grey:hover {
  background: var(--color-text-primary);
  color: var(--color-bg-base);
}
.rpg-btn-brown:active,
.rpg-btn-beige:active,
.rpg-btn-grey:active {
  background: var(--color-text-secondary);
  color: var(--color-bg-base);
}
```

Same for `.rpg-btn-square-brown` but with `aspect-ratio: 1; padding: 8px`.

- [ ] **Step 11: Alert banner (lines ~414-455)**

- `.rpg-alert-banner`: remove `border-image` 9-slice, add `border: 3px solid var(--color-border-default); background: var(--color-bg-subtle)`
- `.rpg-alert-badge` background: `#8b3a3a` → `var(--color-error)`
- `.rpg-alert-name` color: `#1a1008` → `var(--color-text-primary)`
- `.rpg-alert-phrase` color: `#3a2510` → `var(--color-text-secondary)`
- `.rpg-alert-action` color/background: `#fff/#8b4513` → `var(--color-bg-base)/var(--color-warning)`
- `.rpg-alert-count` color: `#8b3a3a` → `var(--color-error)`

- [ ] **Step 12: Tab badge (line ~504)**

Background: `#8b3a3a` → `var(--color-error)`

- [ ] **Step 13: Table styling (lines ~513-555)**

- Remove `[data-theme="pixelart"]` nineSlice override for tables
- `.rpg-table-th` color fallback: `#6b2a00` → `var(--color-accent)`
- `.rpg-table-td` color fallback: `#1a1008` → `var(--color-text-primary)`

- [ ] **Step 14: Code block (lines ~558-603)**

- Remove `[data-theme="pixelart"]` nineSlice override for code blocks
- `.rpg-code-lang` color fallback: `#8b7355` → `var(--color-text-muted)`
- `.rpg-code-pre` color fallback: `#1a1008` → `var(--color-text-primary)`
- `.rpg-inline-code` background fallback: `rgba(139, 69, 19, 0.1)` → `var(--color-bg-element)`
- `.rpg-inline-code` color fallback: `#6b2a00` → `var(--color-accent)`

- [ ] **Step 15: Headings and text (lines ~621-675)**

- `.rpg-heading` color fallback: `#6b2a00` → `var(--color-accent)`
- `.rpg-paragraph` color fallback: `#1a1008` → `var(--color-text-primary)`
- `.rpg-list` color fallback: `#1a1008` → `var(--color-text-primary)`
- `.rpg-bold` color fallback: `#3a1a00` → `var(--color-text-primary)`
- `.rpg-italic` color fallback: `#5c4033` → `var(--color-text-secondary)`
- `.rpg-hr` background fallback: `#c4a882` → `var(--color-border-subtle)`

- [ ] **Step 16: Stop button and waiting highlight (lines ~383-410)**

- `.rpg-btn-stop`: remove `border-image` 9-slice, add `border: 3px solid var(--color-error); background: var(--color-bg-base); color: var(--color-error)`. Remove text-shadow (flat design)
- `.rpg-waiting-highlight` color: `#6b2a00` → `var(--color-accent)`

- [ ] **Step 16b: Disabled button state**

Add disabled styling for rpg buttons:
```css
.rpg-btn-brown:disabled,
.rpg-btn-beige:disabled,
.rpg-btn-grey:disabled {
  background: var(--color-bg-base);
  border-color: var(--color-text-muted);
  color: var(--color-text-muted);
  cursor: not-allowed;
}
```

- [ ] **Step 17: Visual check**

Verify chat panel: messages readable, buttons work, alerts display correctly, code blocks render, empty state looks clean.

- [ ] **Step 18: Commit**

```bash
git add client/src/components/rpg-chat.css
git commit -m "feat(theme): update all rpg-chat.css hardcoded colors to Undertale palette"
```

---

### Task 4: Hardcoded hex colors in components

**Files:**
- Modify: `client/src/components/AgentTab.tsx`
- Modify: `client/src/components/PermissionCard.tsx`
- Modify: `client/src/components/WorkflowRunner.tsx`
- Modify: `client/src/components/MainPanel.tsx`
- Modify: `client/src/components/StatusBar.tsx`
- Modify: `client/src/components/BuildPanel.tsx`
- Modify: `client/src/components/WorkflowPanel.tsx`
- Modify: `client/src/components/FileBrowser.tsx`
- Modify: `client/src/components/AgentProfile.tsx`
- Modify: `client/src/components/OnboardingWizard.tsx`
- Modify: `client/src/components/MemoryPanel.tsx`
- Modify: `client/src/components/ProjectDashboard.tsx`
- Modify: `client/src/components/LearningReview.tsx`

All these files have inline hardcoded hex colors from the brown/beige palette. **Use grep to find ALL occurrences** — do NOT rely only on the mappings below, as files may have more instances than listed.

**Master color mapping** (search for ALL of these patterns in each file):
| Old Color | New Value | Semantic |
|-----------|-----------|----------|
| `#8b3a3a` | `"var(--color-error)"` | Error/failed |
| `#6b2a00` | `"var(--color-accent)"` | Accent/highlight |
| `#1a1008` | `"var(--color-text-primary)"` | Dark text (now white) |
| `#1a5a3a` | `"var(--color-success)"` | Success/green |
| `#4a7a4a` | `"var(--color-success)"` | Success/green |
| `#8b4513` | `"var(--color-warning)"` | Warning/saddlebrown |
| `#2e6b4a` | `"var(--color-info)"` | Info/teal |
| `#8b7355` | `"var(--color-text-muted)"` | Muted text |
| `#6b5b3a` | `"var(--color-text-muted)"` | Muted olive |
| `#5c4033` | `"var(--color-text-secondary)"` | Secondary text |
| `#3a2a1a` | `"var(--color-text-secondary)"` | Secondary dark |
| `#b8a88a` | `"var(--color-text-secondary)"` | Secondary tan |

- [ ] **Step 1: Grep and fix each file**

For each file, run:
```bash
grep -n '#8b3a3a\|#6b2a00\|#1a1008\|#1a5a3a\|#4a7a4a\|#8b4513\|#2e6b4a\|#8b7355\|#6b5b3a\|#5c4033\|#3a2a1a\|#b8a88a' <file>
```
Then replace every match according to the master mapping table above.

Files to process (in order):
1. `MainPanel.tsx` — has the most occurrences (~12+)
2. `WorkflowPanel.tsx` — has `#2e6b4a`, `#4a7a4a`, `#8b4513`, `#6b5b3a`, `#8b3a3a`
3. `WorkflowRunner.tsx` — has `#1a1008`, `#8b3a3a`, `#4a7a4a`
4. `AgentTab.tsx` — has `#6b2a00`, `#1a1008`, `#1a5a3a`, `#4a7a4a`, `#2e6b4a`
5. `StatusBar.tsx` — has `#8b3a3a`, `#2e6b4a`, `#4a7a4a`
6. `BuildPanel.tsx` — has `#8b3a3a`, `#2e6b4a`
7. `PermissionCard.tsx` — has `#6b2a00`, `#1a1008`, `#1a5a3a`
8. `FileBrowser.tsx` — has multiple `#8b7355`
9. `AgentProfile.tsx` — has `#2e6b4a`, `#4a7a4a`
10. `OnboardingWizard.tsx` — has `#2e6b4a`, `#4a7a4a`
11. `MemoryPanel.tsx` — has `#4a7a4a`
12. `ProjectDashboard.tsx` — has `#2e6b4a`
13. `LearningReview.tsx` — has `#2e6b4a`

- [ ] **Step 2: Verify no remaining hardcoded colors**

Run:
```bash
grep -rn '#8b3a3a\|#6b2a00\|#1a1008\|#1a5a3a\|#4a7a4a\|#8b4513\|#2e6b4a\|#8b7355\|#6b5b3a' client/src/components/
```
Expected: No results (or only within dark-minimal-specific code).

- [ ] **Step 3: Visual check**

Browse through each component in the UI to verify colors are consistent.

- [ ] **Step 4: Commit**

```bash
git add client/src/components/AgentTab.tsx client/src/components/PermissionCard.tsx client/src/components/WorkflowRunner.tsx client/src/components/MainPanel.tsx client/src/components/StatusBar.tsx client/src/components/BuildPanel.tsx client/src/components/WorkflowPanel.tsx client/src/components/FileBrowser.tsx client/src/components/AgentProfile.tsx client/src/components/OnboardingWizard.tsx client/src/components/MemoryPanel.tsx client/src/components/ProjectDashboard.tsx client/src/components/LearningReview.tsx
git commit -m "feat(theme): replace hardcoded hex colors with CSS variables in components"
```

---

### Task 5: Component-specific inline styles

**Files:**
- Modify: `client/src/components/Toolbar.tsx`
- Modify: `client/src/components/Sidebar.tsx`
- Modify: `client/src/components/ChatPanel.tsx`
- Modify: `client/src/components/ConnectDialog.tsx`

- [ ] **Step 1: Toolbar.tsx**

- Ensure border-bottom on toolbar uses `3px solid var(--panel-border)`
- "OFICINA" label: use `var(--color-accent)` for color
- Button classes: `rpg-btn-brown`/`rpg-btn-beige` will auto-inherit new CSS from rpg-chat.css changes

- [ ] **Step 2: Sidebar.tsx**

- Active tab style: background `#fff`, color `#000` (inversion)
- Remove any pixelart sprite icon rendering if it references brown/beige sprite images for icons — use Unicode icons for both themes
- Badge: use `var(--color-error)` background

- [ ] **Step 3: ChatPanel.tsx**

- Chat container background should use `var(--color-bg-base)` (may already work from rpg-chat.css)
- Input area focus border: `var(--color-accent)`

- [ ] **Step 4: ConnectDialog.tsx**

- Remove pixelart radial gradient from containerStyle (lines 227-230). Use flat `background: var(--color-bg-base)` instead
- cardStyle: `panelStyle(theme)` will auto-inherit new panel borders
- Project buttons: `insetBeigeLightStyle(theme)` will auto-inherit

- [ ] **Step 5: Visual check**

Walk through: connect dialog → toolbar → sidebar navigation → chat panel.

- [ ] **Step 6: Commit**

```bash
git add client/src/components/Toolbar.tsx client/src/components/Sidebar.tsx client/src/components/ChatPanel.tsx client/src/components/ConnectDialog.tsx
git commit -m "feat(theme): update inline styles in Toolbar, Sidebar, ChatPanel, ConnectDialog"
```

---

### Task 6: Monaco Editor theme

**Files:**
- Modify: `client/src/components/CodeEditor.tsx:20-43`

- [ ] **Step 1: Update "oficina-dark" Monaco theme colors**

Replace the color definitions (lines ~25-42) with:

```typescript
colors: {
  "editor.background": "#000000",
  "editor.foreground": "#ffffff",
  "editor.lineHighlightBackground": "rgba(255, 255, 255, 0.05)",
  "editor.selectionBackground": "rgba(255, 255, 0, 0.2)",
  "editor.inactiveSelectionBackground": "#1a1a1a",
  "editorCursor.foreground": "#ffff00",
  "editorLineNumber.foreground": "#666666",
  "editorLineNumber.activeForeground": "#b4b4b4",
  "editorWidget.background": "#111111",
  "editorWidget.border": "#ffffff",
  "editorSuggestWidget.background": "#111111",
  "editorSuggestWidget.border": "#ffffff",
  "editorSuggestWidget.selectedBackground": "#222222",
  "editorSuggestWidget.highlightForeground": "#ffff00",
  "editorGhostText.foreground": "#666666",
  "list.hoverBackground": "#222222",
  "scrollbarSlider.background": "rgba(255, 255, 255, 0.2)",
  "scrollbarSlider.hoverBackground": "rgba(255, 255, 255, 0.4)",
}
```

- [ ] **Step 2: Visual check**

Open a file in the code editor, verify black background, yellow cursor, white line numbers, readable code.

- [ ] **Step 3: Commit**

```bash
git add client/src/components/CodeEditor.tsx
git commit -m "feat(theme): update Monaco oficina-dark theme to Undertale palette"
```

---

### Task 7: Final integration check

- [ ] **Step 1: Full visual walkthrough**

Run `npm run dev` and check every screen in pixelart theme:
1. ConnectDialog — black bg, white borders, yellow title
2. Toolbar — black bg, yellow OFICINA, white project name
3. Sidebar — dark bg, white icons, inverted active tab
4. Chat panel — black bg, white text, bordered user messages
5. Agent tabs — proper status colors
6. Code editor — black bg, yellow cursor
7. Status bar — colored counters on black
8. Alerts/banners — proper colors
9. File browser — readable file extension colors
10. Workflow panels — proper error/success colors

- [ ] **Step 2: Switch to dark-minimal and verify NOTHING changed**

Toggle theme to dark-minimal. Every component should look exactly as before.

- [ ] **Step 3: Build check**

Run: `npm run build`
Verify no TypeScript errors or build failures.

- [ ] **Step 4: Final commit if any touch-ups needed**

Stage only the specific files that needed touch-ups, then commit:
```bash
git commit -m "feat(theme): pixelart Undertale redesign — final polish"
```
