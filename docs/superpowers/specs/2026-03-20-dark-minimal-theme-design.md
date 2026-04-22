# Dark Minimal Theme — Design Spec

**Date:** 2026-03-20
**Status:** Approved
**Scope:** Add a "dark-minimal" theme as an alternative to the existing "pixelart" theme. Users can switch between them. All functionality remains intact — only visual presentation changes.

---

## 1. Architecture

### Approach: CSS Custom Properties + `data-theme` + Zustand Persistence

- CSS variables (custom properties) handle all visual theming
- `data-theme` attribute on `<html>` switches between themes
- Zustand persists the user's choice across sessions
- Components consume semantic tokens — never raw hex values
- Pixi.js canvas is unaffected (sprites stay pixel-art regardless of theme)

### Token Layers

**Layer 1 — Primitives** (raw values, never consumed by components):

```css
/* Neutral grays (dark-minimal) */
--gray-1: #0F0F11;   /* App background */
--gray-2: #19191B;   /* Card/panel background */
--gray-3: #222225;   /* Element background */
--gray-4: #2C2C30;   /* Element hover */
--gray-5: #35353A;   /* Element active/selected */
--gray-6: #3E3E44;   /* Subtle borders */
--gray-7: #51515A;   /* Default borders */
--gray-8: #63636E;   /* Muted text, placeholder */
--gray-9: #7E7E8A;   /* Intermediate */
--gray-10: #9898A5;  /* Intermediate */
--gray-11: #B0B0BB;  /* Secondary text */
--gray-12: #EEEEF0;  /* Primary text */

/* Cyan/teal accent */
--teal-9: #2DD4BF;   /* Accent solid */
--teal-10: #5EEAD4;  /* Accent hover */
--teal-11: #99F6E4;  /* Accent text on dark */

/* Warm tones (pixelart theme) */
--warm-bg-base: #1a1a2e;
--warm-bg-subtle: #2a2a3e;
--warm-bg-element: #3a3a4a;
--warm-text-primary: #e8dcc8;
--warm-text-secondary: #b8a88a;
--warm-text-muted: #8b7355;
--warm-text-accent: #c67b5c;
--warm-border: #3a3a4a;
```

**Layer 2 — Semantic Tokens** (what components consume):

```css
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

  /* Borders */
  --radius-sm: 4px;
  --radius-md: 6px;
  --radius-lg: 8px;
  --border-width: 1px;
}

[data-theme="pixelart"] {
  /* Backgrounds */
  --color-bg-base: #1a1a2e;
  --color-bg-subtle: #2a2a3e;
  --color-bg-element: #3a3a4a;
  --color-bg-element-hover: #4a4a5a;
  --color-bg-element-active: #5a5a6a;

  /* Borders */
  --color-border-subtle: #3a3a4a;
  --color-border-default: #4a4a5a;

  /* Text */
  --color-text-muted: #8b7355;
  --color-text-secondary: #b8a88a;
  --color-text-primary: #e8dcc8;

  /* Accent */
  --color-accent: #c67b5c;
  --color-accent-hover: #d68b6c;
  --color-accent-text: #e8a080;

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

  /* Borders */
  --radius-sm: 0px;
  --radius-md: 0px;
  --radius-lg: 0px;
  --border-width: 0px;
}
```

**Layer 3 — Component Tokens** (defined inside each `[data-theme]` block, not `:root`):

Component tokens are placed inside each `[data-theme]` selector to ensure they resolve correctly. They reference semantic tokens from the same scope:

```css
/* Inside BOTH [data-theme="dark-minimal"] and [data-theme="pixelart"] */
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
```

---

## 2. Theme Switching Mechanism

### Store

```ts
// store.ts — add to existing store
theme: 'pixelart' | 'dark-minimal'  // default: 'pixelart'
setTheme: (theme: ThemeId) => void
```

Add `theme` to `partialize` in persist middleware. **Bump persist version to 3** with migration:

```ts
version: 3,
migrate(persisted: any, version: number) {
  if (version < 3) {
    persisted.theme = persisted.theme || 'pixelart';
  }
  return persisted;
}
```

### Flash Prevention

Set `data-theme` synchronously in `index.html` via inline script (before React hydrates):

```html
<script>
  try {
    const stored = JSON.parse(localStorage.getItem('oficina-store') || '{}');
    const theme = (stored.state && stored.state.theme) || 'pixelart';
    document.documentElement.setAttribute('data-theme', theme);
  } catch(e) {
    document.documentElement.setAttribute('data-theme', 'pixelart');
  }
</script>
```

### Application

```tsx
// App.tsx — single useEffect
useEffect(() => {
  document.documentElement.setAttribute('data-theme', theme);
}, [theme]);
```

### UI Toggle

Button in `Toolbar.tsx`, right side. Simple icon toggle (palette icon or theme-specific icon). Cycles between the two themes.

### Conditional CSS Classes

Components that have structurally different rendering per theme:

```tsx
const theme = useStore(s => s.theme);
const panelClass = theme === 'pixelart' ? 'rpg-panel-brown' : 'dm-panel';
```

---

## 3. Dark Minimal — Component Specs

### Toolbar
- Background: `--toolbar-bg` with bottom border `--color-border-subtle`
- Project name: `--color-text-primary`, 14px, weight 600
- Buttons: ghost style (transparent bg), hover `--color-bg-element-hover`
- No 9-slice borders, no border-image

### Sidebar
- Background: `--sidebar-bg`
- Right border: `--color-border-subtle`
- Icons: `--color-text-secondary`, hover → `--color-text-primary`
- Active indicator: 2px left bar `--color-accent`
- Width: 48px (same as current)

### Panels (Git, Monitor, Workflow, Build, Terminal, Report)
- Background: `--panel-bg`
- Section headers: `--color-text-primary`, 14px, weight 600, bottom border subtle
- Sub-cards: `--color-bg-element` with `--radius-md`
- List rows: hover `--color-bg-element-hover`

### Chat/Messages
- Chat background: `--color-bg-base`
- User messages: `--color-bg-element` with subtle border
- Assistant messages: minimal/no background, or `--color-bg-subtle`
- Code blocks: `--color-bg-element` with `--color-border-subtle` border
- Input: `--input-bg`, border `--input-border`, focus ring `--input-focus`

### StatusBar
- Background: `--toolbar-bg` with top border `--color-border-subtle`
- Status badges: pill shape `--radius-sm`, semantic colors
- Text: `--color-text-secondary`, 11px

### Tabs
- Inactive: `--color-text-secondary`, no background
- Active: `--color-text-primary`, 2px bottom border `--color-accent`
- Hover: `--color-bg-element-hover`
- Notification badge: small dot `--color-accent` (no exaggerated pulse)

### Tables (commit history, PRs, issues)
- Headers: `--color-text-secondary`, 11px, weight 600, uppercase, letter-spacing 0.5px
- Rows: alternating `--color-bg-base` / `--color-bg-subtle`
- Row hover: `--color-bg-element`
- Borders: `--color-border-subtle`

### Scrollbars
- Width: 6px
- Track: transparent
- Thumb: `rgba(255, 255, 255, 0.08)`, hover `rgba(255, 255, 255, 0.15)`
- Border-radius: 3px

### Buttons
- Default: `--button-bg`, border subtle, text `--button-text`
- Hover: `--button-bg-hover`, border more visible
- Active: `--color-bg-element-active`
- Primary/accent: background `--color-accent`, text `#0F0F11`

---

## 4. Transition Effect

Apply transition to specific UI elements (not globally, to avoid interfering with RPG animations):

```css
.dm-panel, .dm-btn, .dm-input, .dm-badge, .dm-tab,
[data-theme] body,
[data-theme] .rpg-panel-brown, [data-theme] .rpg-inset-brown {
  transition: background-color 0.2s ease, color 0.2s ease, border-color 0.2s ease;
}
```

---

## 5. What Does NOT Change

- Pixi.js canvas (sprites, building, animations, OfficeScene)
- All business logic (WebSocket, store actions, server)
- All component functionality (git operations, chat, workflows, etc.)
- Server-side code

**Monaco Editor:** Currently registers a custom `oficina-dark` theme with green-tinted colors matching pixelart. A second Monaco theme (`oficina-minimal`) using neutral grays should be registered and switched based on `data-theme`. This is included in scope.

**Sidebar icons:** Current pixelart sprite icons are acceptable in both themes (they add character). No SVG replacements needed.

---

## 6. New CSS Class Namespace

Dark-minimal classes use `.dm-` prefix:

- `.dm-panel` — clean panel with border-radius and subtle border
- `.dm-panel-inset` — recessed panel (slightly darker bg)
- `.dm-btn` — ghost/minimal button
- `.dm-btn-primary` — accent-colored button
- `.dm-btn-sm` — small button variant
- `.dm-input` — text input
- `.dm-badge` — status badge pill
- `.dm-tab` — tab item
- `.dm-tab-active` — active tab
- `.dm-table` — table styling
- `.dm-scrollbar` — custom scrollbar

---

## 7. Migration Order

### Phase 1 — Foundation
1. **Font loading:** Add Google Fonts import for JetBrains Mono (weights 400, 500, 600) in `index.html`
2. **`global.css`** — define primitive + semantic + component tokens for both themes
3. **`rpg-chat.css`** — add `.dm-*` classes alongside existing `.rpg-*`
4. **`store.ts`** — add `theme` field + `setTheme` action + persist v3 migration
5. **`index.html`** — add inline script for flash prevention (reads theme from localStorage)
6. **`App.tsx`** — add `useEffect` for `data-theme` attribute

### Phase 2 — Structural Refactor (borderImage + fontFamily)
7. **Create `themeStyles.ts` utility** — helper functions that return style objects based on theme:
   ```ts
   export function panelStyle(theme: ThemeId): React.CSSProperties { ... }
   export function insetStyle(theme: ThemeId): React.CSSProperties { ... }
   export function buttonStyle(theme: ThemeId): React.CSSProperties { ... }
   ```
   For pixelart: returns `borderImage` 9-slice styles. For dark-minimal: returns CSS border + radius.
8. **Migrate ~58 inline `borderImage` usages** across 9 files to use `themeStyles` utility or conditional CSS classes. Key files: `MainPanel.tsx` (7), `AgentProfile.tsx` (8), `WorkflowPanel.tsx` (5), `WorkflowRunner.tsx` (5), `ConnectDialog.tsx` (3), `OnboardingWizard.tsx` (3), `ChatPanel.tsx` (1), `Toolbar.tsx` (1), `StatusBar.tsx` (1)
9. **Migrate body CSS rule** — change `global.css` body to: `background: var(--color-bg-base); color: var(--color-text-primary); font-family: var(--font-family); font-size: var(--font-size-base);`
10. **Migrate ~186 inline `fontFamily` references** across ~48 files (~10 are Pixi.js files — excluded, they use canvas text). Strategy: the global body rule from step 9 + `font-family: inherit` on buttons/inputs eliminates most inline overrides. Remaining ~176 across ~44 React files need cleanup. The `workflow/` subdirectory has 8 files as a batch target. `.rpg-*` CSS classes keep hardcoded "Press Start 2P" (they are pixelart-specific). `.dm-*` classes use `var(--font-family)` or `inherit`.

### Phase 3 — Component Migration
10. **`Toolbar.tsx`** — add theme toggle button + migrate inline styles to tokens
11. **`Sidebar.tsx`** — conditional class logic + migrate inline styles
12. **`StatusBar.tsx`** — same treatment
13. **`MainPanel.tsx`** — tab styling per theme
14. **`ConnectDialog.tsx` + `OnboardingWizard.tsx`** — migrate to theme tokens (these render before main app)
15. **Content panels** (ChatPanel, GitPanel, MonitorPanel, WorkflowPanel, BuildPanel, TerminalPanel, ReportPanel) — migrate inline hex → variables
16. **Sub-components** (ToolOutput, CommitHistory, PullRequests, IssuesPanel, BranchManager, etc.) — same
17. **Monaco Editor** — register `oficina-minimal` theme, switch based on store theme

### Phase 4 — Polish
18. **Final pass:** grep for remaining hardcoded hex values, migrate to variables
19. **Contrast audit:** verify all text/bg combinations meet WCAG AA (4.5:1 for normal text, 3:1 for large text)
20. **Deprecate `--oficina-*` variables** — replace references with new tokens, then remove old vars. Mapping:

| Old Variable | New Variable |
|-------------|-------------|
| `--oficina-font-base` | `--font-size-md` |
| `--oficina-font-small` | `--font-size-sm` |
| `--oficina-font-xs` | `--font-size-xs` |
| `--oficina-font-mono` | `--font-family` |
| `--oficina-text-primary` | `--color-text-primary` |
| `--oficina-text-secondary` | `--color-text-secondary` |
| `--oficina-text-muted` | `--color-text-muted` |
| `--oficina-text-accent` | `--color-accent` |
| `--oficina-bg-card` | `--color-bg-subtle` |
| `--oficina-bg-deep` | `--color-bg-base` |
| `--oficina-border` | `--color-border-default` |
| `--oficina-badge-bg` | `rgba(0,0,0,0.3)` (keep as-is, works in both themes) |

---

## 8. Accessibility

### Contrast Requirements (WCAG AA)

| Combination | Ratio | Passes |
|------------|-------|--------|
| `--gray-12` (#EEEEF0) on `--gray-1` (#0F0F11) | ~16:1 | Yes |
| `--gray-11` (#B0B0BB) on `--gray-1` (#0F0F11) | ~9.5:1 | Yes |
| `--gray-8` (#63636E) on `--gray-1` (#0F0F11) | ~4.0:1 | Yes (large text only) |
| `--teal-9` (#2DD4BF) on `--gray-1` (#0F0F11) | ~10.5:1 | Yes |

**Note:** `--color-text-muted` (gray-8) should only be used for placeholder text, disabled states, or decorative elements — never for essential body text at small sizes.

---

## 9. Files Created/Modified

### New files
- `client/src/styles/themeStyles.ts` — utility functions for theme-conditional inline styles (borderImage vs CSS borders)

### Modified files
- `client/index.html` — JetBrains Mono font import + flash prevention script
- `client/src/styles/global.css` — token definitions for both themes
- `client/src/components/rpg-chat.css` — `.dm-*` classes
- `client/src/store.ts` — theme state + persist v3 migration
- `client/src/App.tsx` — theme effect
- `client/src/components/Toolbar.tsx` — toggle + styles
- `client/src/components/Sidebar.tsx` — conditional styles
- `client/src/components/StatusBar.tsx` — conditional styles
- `client/src/components/MainPanel.tsx` — tab styles
- `client/src/components/ChatPanel.tsx` — message styles
- `client/src/components/ConnectDialog.tsx` — theme tokens
- `client/src/components/OnboardingWizard.tsx` — theme tokens
- `client/src/components/CodeEditor.tsx` — Monaco theme switching
- All other panel/component files (~30 files) — inline style migration
