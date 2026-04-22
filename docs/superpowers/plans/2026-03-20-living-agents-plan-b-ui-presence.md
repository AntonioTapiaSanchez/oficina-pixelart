# Living Agents Plan B: UI Presence

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make agents visually alive in the React UI with animated avatars, speech bubbles, and contextual presence across panels.

**Architecture:** A reusable `AgentAvatar` renders sprite frames via CSS background-position animation. `SpeechBubble` shows floating text. `AgentPresence` orchestrates where agents appear. Individual components (`AlertCorner`, `PanelPeek`, `CelebrationToast`) handle specific presence contexts. Existing components (tabs, profile, chat) get avatar integration.

**Tech Stack:** React 19, CSS sprite animation, Zustand store

**Spec:** `docs/superpowers/specs/2026-03-20-living-agents-design.md` (Sections 5.1-5.8)
**Depends on:** Plan A (personality engine + sprites) — completed

---

## File Map

### New Files
| File | Responsibility |
|---|---|
| `client/src/components/AgentAvatar.tsx` | Reusable animated sprite component (sm/md/lg/xl) |
| `client/src/components/SpeechBubble.tsx` | Floating text bubble with auto-hide |
| `client/src/components/AgentPresence.tsx` | Orchestrator — evaluates which agents show where |
| `client/src/components/AlertCorner.tsx` | Waiting agent overlay (bottom-right) |
| `client/src/components/PanelPeek.tsx` | Ambient agent peek (bottom-left of panel) |
| `client/src/components/CelebrationToast.tsx` | Success/failure momentary toast (top-right) |

### Modified Files
| File | Changes |
|---|---|
| `client/src/components/MainPanel.tsx` | Replace AgentAlertBanner with AgentPresence, add tab avatars |
| `client/src/components/ChatPanel.tsx` | Add Director companion avatar near input |
| `client/src/components/AgentProfile.tsx` | Add hero avatar in header |
| `client/src/components/AgentTab.tsx` | Add avatar thumbnail in agent header |

---

## Task 1: AgentAvatar Component

**Files:**
- Create: `client/src/components/AgentAvatar.tsx`

- [ ] **Step 1: Create the component**

A React component that renders an animated sprite from RPG Maker spritesheets using CSS background-image + background-position.

```tsx
interface AgentAvatarProps {
  characterKey: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';  // 24, 32, 48, 64px
  state?: AgentState;
  animation?: 'idle' | 'walk' | 'none';
  direction?: 'down' | 'left' | 'right' | 'up';
  onClick?: () => void;
  style?: React.CSSProperties;
}
```

Implementation details:
- Sprite source: `/sprites/characters/cyberpunk/{key}.png` or `/sprites/characters/matrix/{key}.png`
- Use same `CYBERPUNK_CHARS` set as SpriteManager to determine path
- Frame cells are 48x48 in a 144x192 sheet (3 cols x 4 rows)
- Direction → row: down=0, left=1, right=2, up=3
- Idle: show col 1 of the direction row, add subtle CSS translateY breathing animation
- Walk: cycle cols 0→1→2→1 via CSS animation (keyframes stepping through background-position)
- Scale via CSS `transform: scale()` based on size prop (sm=0.5, md=0.67, lg=1, xl=1.33)
- State glow: box-shadow pulse for working (cyan), waiting_input (orange), done (green flash), failed (red flash)
- `image-rendering: pixelated` for crisp pixels
- Overflow hidden container clips to frame size
- Fallback: if characterKey unknown, show colored div with first letter

- [ ] **Step 2: Add CSS for animations**

Add to `client/src/styles/global.css`:
```css
@keyframes avatar-breathe {
  0%, 100% { transform: translateY(0); }
  50% { transform: translateY(-2px); }
}
@keyframes avatar-walk {
  0% { background-position-x: 0; }
  33.33% { background-position-x: -48px; }
  66.66% { background-position-x: -96px; }
  100% { background-position-x: -48px; }
}
@keyframes avatar-glow-cyan {
  0%, 100% { box-shadow: 0 0 4px rgba(45,212,191,0.3); }
  50% { box-shadow: 0 0 8px rgba(45,212,191,0.6); }
}
@keyframes avatar-glow-orange {
  0%, 100% { box-shadow: 0 0 4px rgba(255,170,0,0.4); }
  50% { box-shadow: 0 0 10px rgba(255,170,0,0.7); }
}
```

- [ ] **Step 3: Verify it renders**

Import and render `<AgentAvatar characterKey="neomatrix" size="lg" />` temporarily in any component to confirm it shows the sprite.

- [ ] **Step 4: Commit**

```bash
git add client/src/components/AgentAvatar.tsx client/src/styles/global.css
git commit -m "feat: add AgentAvatar component with CSS sprite animation"
```

---

## Task 2: SpeechBubble Component

**Files:**
- Create: `client/src/components/SpeechBubble.tsx`

- [ ] **Step 1: Create the component**

```tsx
interface SpeechBubbleProps {
  text: string;
  position?: 'top' | 'left' | 'right';
  autoHide?: number;  // ms, default 4000
  onHidden?: () => void;
  style?: React.CSSProperties;
}
```

Implementation:
- Small bubble with border-radius, semi-transparent dark bg, light text
- Small triangle pointer toward avatar based on `position`
- Max width 180px, text wraps, font inherits from theme
- FadeIn 200ms via CSS transition, stays for autoHide ms, FadeOut 200ms
- Uses `useState` for visibility + `useEffect` with setTimeout for auto-hide
- Works in both pixelart and dark-minimal themes
- Font size: `var(--font-size-xs)`

- [ ] **Step 2: Commit**

```bash
git add client/src/components/SpeechBubble.tsx
git commit -m "feat: add SpeechBubble component with auto-hide"
```

---

## Task 3: AlertCorner Component

**Files:**
- Create: `client/src/components/AlertCorner.tsx`

- [ ] **Step 1: Create the component**

Shows when an agent needs user attention (`waiting_input` state).

```tsx
interface AlertCornerProps {
  agentId: string;
  personality: AgentPersonality;
  phrase?: string;
  onClick: () => void;
}
```

Implementation:
- Position: absolute, bottom-right of parent container (16px from edges)
- Contains `AgentAvatar` (lg size, restless idle) + `SpeechBubble` with waiting phrase
- Entrance: slide up + fade in (CSS animation)
- Click navigates to agent tab
- Agent name shown below avatar in small text
- Orange glow pulse to draw attention (but not obnoxious)
- z-index high enough to overlay panel content

- [ ] **Step 2: Commit**

```bash
git add client/src/components/AlertCorner.tsx
git commit -m "feat: add AlertCorner component for waiting agents"
```

---

## Task 4: PanelPeek Component

**Files:**
- Create: `client/src/components/PanelPeek.tsx`

- [ ] **Step 1: Create the component**

Subtle ambient peek — agent peeks from bottom-left edge.

```tsx
interface PanelPeekProps {
  agentId: string;
  personality: AgentPersonality;
  phrase?: string;
  onClick: () => void;
}
```

Implementation:
- Position: absolute, bottom-left of parent (8px from left, 0 from bottom)
- AgentAvatar (sm) with bottom 50% clipped (only top half visible — peeking)
- Optional tiny speech bubble (3-4 words max)
- Very subtle fade in (300ms)
- Click navigates to agent tab
- Low z-index (below AlertCorner)

- [ ] **Step 2: Commit**

```bash
git add client/src/components/PanelPeek.tsx
git commit -m "feat: add PanelPeek component for ambient agent presence"
```

---

## Task 5: CelebrationToast Component

**Files:**
- Create: `client/src/components/CelebrationToast.tsx`

- [ ] **Step 1: Create the component**

Momentary toast when agent finishes (success or failure).

```tsx
interface CelebrationToastProps {
  agentId: string;
  personality: AgentPersonality;
  result: 'success' | 'failure';
  phrase?: string;
  onDone: () => void;
}
```

Implementation:
- Position: absolute, top-right of parent (16px from edges)
- AgentAvatar (md) + SpeechBubble
- Success: avatar faces down (happy), green tint
- Failure: avatar faces up (away), red tint
- Auto-dismiss after 3 seconds via useEffect
- Non-interactive (no click handler)
- Fade in 200ms, fade out 300ms

- [ ] **Step 2: Commit**

```bash
git add client/src/components/CelebrationToast.tsx
git commit -m "feat: add CelebrationToast for agent success/failure moments"
```

---

## Task 6: AgentPresence Orchestrator

**Files:**
- Create: `client/src/components/AgentPresence.tsx`

- [ ] **Step 1: Create the orchestrator**

Reads store state and decides which presence components to show.

```tsx
interface AgentPresenceProps {
  activePanelId?: string;
  onGoToTab: (processId: string) => void;
}
```

Implementation:
- Evaluates every 2 seconds via `useRef` + `setInterval`
- Pauses when `document.hidden` (tab not visible)
- Rules:
  1. Check `agentProcesses` for `waiting_input` → render AlertCorner for most recent
  2. Check active panel relevance → render PanelPeek for up to 2 working agents
  3. Check for recently finished agents (last 5s) → render CelebrationToast
- Anti-invasive:
  - Max 2 overlays visible (AlertCorner + 1 other, or 2 PanelPeeks)
  - 30s cooldown between PanelPeek/CelebrationToast appearances
  - No overlays while any input has focus (check `document.activeElement`)
- Renders alerts, peeks, and toasts as absolutely-positioned children
- Panel-to-agent relevance: checks if agent name/type contains keywords related to panel

For now, phrases are simple personality-based strings (Plan C adds LLM phrases):
```ts
function getQuickPhrase(personality: AgentPersonality, situation: string): string {
  return `${personality.title} ${situation === 'waiting_input' ? 'necesita ayuda' : 'trabajando...'}`;
}
```

- [ ] **Step 2: Commit**

```bash
git add client/src/components/AgentPresence.tsx
git commit -m "feat: add AgentPresence orchestrator with anti-invasive rules"
```

---

## Task 7: Integrate into MainPanel (replace AgentAlertBanner)

**Files:**
- Modify: `client/src/components/MainPanel.tsx`

- [ ] **Step 1: Replace AgentAlertBanner with AgentPresence**

At line 436, replace:
```tsx
<AgentAlertBanner onGoToTab={(processId) => setActiveTab(processId)} />
```
with:
```tsx
<div style={{ position: "relative", flex: 1, overflow: "hidden" }}>
  <div style={getContentStyle()}>
    {renderContent()}
  </div>
  <AgentPresence
    activePanelId={effectiveTab}
    onGoToTab={(processId) => setActiveTab(processId)}
  />
</div>
```

This wraps the content area with a relative-positioned container so AlertCorner/PanelPeek/CelebrationToast can position absolutely within it.

Remove the old `<div style={getContentStyle()}>` wrapper since it's now inside the new container.

- [ ] **Step 2: Add tab avatars**

In the TabButton component or where agent tabs render, add a small `AgentAvatar` (sm) before the agent name label. Get personality from store to get characterKey.

- [ ] **Step 3: Commit**

```bash
git add client/src/components/MainPanel.tsx
git commit -m "feat: integrate AgentPresence into MainPanel, add tab avatars"
```

---

## Task 8: Integrate into AgentProfile + AgentTab

**Files:**
- Modify: `client/src/components/AgentProfile.tsx`
- Modify: `client/src/components/AgentTab.tsx`

- [ ] **Step 1: AgentProfile hero avatar**

In the header section (around line 100-127), add `AgentAvatar` (xl) on the left side of the header, before the name:

```tsx
<div style={{ display: "flex", gap: 12, alignItems: "center" }}>
  <AgentAvatar
    characterKey={personality?.characterKey || "neomatrix"}
    size="xl"
    state={agent.state}
    animation="idle"
  />
  <div>
    <h2>...</h2>
    <p>...</p>
  </div>
</div>
```

- [ ] **Step 2: AgentTab header avatar**

In the header section (around line 178-183), add `AgentAvatar` (md) before the agent name:

```tsx
<div style={{ display: "flex", alignItems: "center", gap: 8 }}>
  <AgentAvatar
    characterKey={personality?.characterKey || "neomatrix"}
    size="md"
    state={status === 'processing' ? 'working' : undefined}
    animation={status === 'processing' ? 'walk' : 'idle'}
  />
  <div>
    <span className="rpg-header-name">{agentName}</span>
    <span className="rpg-header-type">{agentType}</span>
  </div>
</div>
```

- [ ] **Step 3: Commit**

```bash
git add client/src/components/AgentProfile.tsx client/src/components/AgentTab.tsx
git commit -m "feat: add avatar to AgentProfile header + AgentTab header"
```

---

## Task 9: ChatPanel Director Companion

**Files:**
- Modify: `client/src/components/ChatPanel.tsx`

- [ ] **Step 1: Add Director avatar companion**

Near the chat input area (around line 527), add a small Director avatar:

```tsx
<AgentAvatar
  characterKey="johnnysilverhand"
  size="md"
  animation={cliStreaming ? 'walk' : 'idle'}
  direction={cliStreaming ? 'right' : 'down'}
/>
```

Place it to the left of the input area or above it, as a small companion figure. The Director walks when Claude is streaming, idles when waiting.

- [ ] **Step 2: Commit**

```bash
git add client/src/components/ChatPanel.tsx
git commit -m "feat: add Director companion avatar to ChatPanel"
```

---

## Task 10: Build Verification + Polish

- [ ] **Step 1: Verify build**

```bash
npm run build
```

- [ ] **Step 2: Visual check**

- [ ] AgentAvatar renders correctly at all sizes
- [ ] AlertCorner appears when agent needs attention
- [ ] PanelPeek shows subtly when agent works on related panel
- [ ] CelebrationToast appears briefly on agent completion
- [ ] Tab avatars show next to agent names
- [ ] Profile hero avatar shows in AgentProfile
- [ ] Director companion in ChatPanel walks while streaming

- [ ] **Step 3: Final commit if fixes needed**

---

## Summary

| Task | Description | Risk |
|---|---|---|
| 1 | AgentAvatar (CSS sprite animation) | Medium — CSS sprite math |
| 2 | SpeechBubble | Low |
| 3 | AlertCorner | Low |
| 4 | PanelPeek | Low |
| 5 | CelebrationToast | Low |
| 6 | AgentPresence orchestrator | Medium — state logic |
| 7 | MainPanel integration | Medium — structural change |
| 8 | AgentProfile + AgentTab avatars | Low |
| 9 | ChatPanel Director companion | Low |
| 10 | Build verification | Verification |

**Total: 10 tasks. After Plan B: agents are visually alive across the entire UI.**
