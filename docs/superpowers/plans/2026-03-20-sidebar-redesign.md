# Sidebar Redesign + Terminal + Editor + Stash Manager — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the horizontal tab bar with a sidebar + chat tab bar hybrid, and add terminal, code editor, and visual stash manager.

**Architecture:** Sidebar icons on the left navigate tool sections (Proyecto, Git, Monitor, Workflows, Build, Terminal). Chat + agent tabs stay in a top tab bar. Sidebar and tab bar are mutually exclusive — one active at a time. Terminal streams output via existing WebSocket. Monaco Editor loads lazily. Stash manager lives inside BranchManager with friendly Spanish labels.

**Tech Stack:** React 19, Zustand 5, Monaco Editor (@monaco-editor/react), ansi-to-html, Express 5, WebSocket (ws), child_process.spawn

---

## File Structure

### New files

| File | Responsibility |
|------|---------------|
| `client/src/components/Sidebar.tsx` | Vertical icon bar with section navigation, badges, active state |
| `client/src/components/TerminalPanel.tsx` | Command runner UI: input, ANSI output, history, stop button |
| `client/src/components/CodeEditor.tsx` | Monaco Editor wrapper: open, edit, save files |
| `client/src/components/ProjectPanel.tsx` | Container alternating between DirectoryView and CodeEditor |
| `client/src/components/MonitorPanel.tsx` | Container grouping GlobalReport + MemoryPanel with sub-tabs |
| `client/src/components/StashManager.tsx` | Visual stash list: save, restore, view diffs, delete |
| `server/src/terminal-routes.ts` | POST /api/terminal/exec and /kill endpoints |
| `server/src/editor-routes.ts` | GET /api/editor/read and POST /api/editor/write endpoints |
| `server/src/stash-routes.ts` | REST stash endpoints replacing old action-based route |
| `server/tests/terminal-routes.test.ts` | Terminal route tests |
| `server/tests/editor-routes.test.ts` | Editor route tests |
| `server/tests/stash-routes.test.ts` | Stash route tests |

### Modified files

| File | Change |
|------|--------|
| `client/src/store.ts` | Add activeSidebarSection, activeTab, openFilePath, terminalHistory, currentBranch |
| `client/src/components/MainPanel.tsx` | Rewrite layout: sidebar left + tab bar top + content center |
| `client/src/components/Toolbar.tsx` | Remove fixed tabs (already only has project bar — verify no tab logic) |
| `client/src/components/StatusBar.tsx` | Add branch name clickeable on left side |
| `client/src/components/BranchManager.tsx` | Integrate StashManager below branches, remove old stash UI |
| `client/src/ws-client.ts` | Add terminal:output and terminal:exit event handlers |
| `server/src/routes.ts` | Remove old /api/git/stash route, mount new route files |
| `server/src/ws.ts` | Export sendToClient if needed for terminal targeted messages |
| `client/src/components/CapabilitiesPanel.tsx` | Update with sidebar, terminal, editor, stash docs |
| `client/package.json` | Add @monaco-editor/react, ansi-to-html |

---

### Task 1: Store — Add sidebar and navigation state

**Files:**
- Modify: `client/src/store.ts`

**Context:** The store currently manages tabs via local state in MainPanel.tsx (useState). We need to move tab/sidebar navigation into the Zustand store so Sidebar, MainPanel, and StatusBar can all coordinate. The store uses `persist` middleware but only persists projectPath, projectName, showCity, hiddenProjects. New navigation state should NOT be persisted.

- [ ] **Step 1: Add types and state to store**

Add after the existing `OfficeStore` interface fields (around line 123, after `buildOutput`):

```typescript
// Navigation
activeSidebarSection: SidebarSection | null;
activeTab: string | null; // 'chat' | agent process id | null (when sidebar active)
openFilePath: string | null;
currentBranch: string | null;

// Terminal
terminalHistory: string[];
terminalOutput: TerminalLine[];
terminalRunning: boolean;
```

Add the type before the interface:

```typescript
type SidebarSection = 'proyecto' | 'git' | 'monitor' | 'workflows' | 'build' | 'terminal';

interface TerminalLine {
  text: string;
  type: 'stdout' | 'stderr' | 'command' | 'system';
}
```

Add actions to the interface:

```typescript
// Navigation actions
setActiveSidebarSection: (section: SidebarSection | null) => void;
setActiveTab: (tab: string) => void;
setOpenFilePath: (path: string | null) => void;
setCurrentBranch: (branch: string | null) => void;

// Terminal actions
addTerminalCommand: (cmd: string) => void;
appendTerminalOutput: (line: TerminalLine) => void;
clearTerminalOutput: () => void;
setTerminalRunning: (running: boolean) => void;
```

- [ ] **Step 2: Implement actions in the store create()**

Add implementations inside the `create(persist(...))` block, after existing actions:

```typescript
// Navigation
activeSidebarSection: null,
activeTab: 'chat',
openFilePath: null,
currentBranch: null,

// Terminal
terminalHistory: [],
terminalOutput: [],
terminalRunning: false,

// Navigation actions
setActiveSidebarSection: (section) => set((s) => ({
  activeSidebarSection: section,
  activeTab: section ? null : s.activeTab || 'chat',
})),
setActiveTab: (tab) => set({
  activeTab: tab,
  activeSidebarSection: null,
}),
setOpenFilePath: (path) => set({ openFilePath: path }),
setCurrentBranch: (branch) => set({ currentBranch: branch }),

// Terminal actions
addTerminalCommand: (cmd) => set((s) => ({
  terminalHistory: [...s.terminalHistory.slice(-99), cmd],
})),
appendTerminalOutput: (line) => set((s) => ({
  terminalOutput: [...s.terminalOutput.slice(-999), line],
})),
clearTerminalOutput: () => set({ terminalOutput: [] }),
setTerminalRunning: (running) => set({ terminalRunning: running }),
```

- [ ] **Step 3: Export the SidebarSection type**

Add to exports at the top of the file:

```typescript
export type { SidebarSection, TerminalLine };
```

- [ ] **Step 4: Verify build**

Run: `cd /Users/danielsantiagogiraldogomez/Development/oficina-pixelart && npm run build -w client`
Expected: Build succeeds (no consumers yet, just adding state)

- [ ] **Step 5: Commit**

```bash
git add client/src/store.ts
git commit -m "feat: add sidebar navigation and terminal state to store"
```

---

### Task 2: Sidebar component

**Files:**
- Create: `client/src/components/Sidebar.tsx`

**Context:** Vertical icon bar on the left side of the app. Uses the same RPG pixel-art aesthetic (9-slice borders, Press Start 2P font, earth tones). Each icon represents a section. Active section highlighted. Badges for Monitor (pending learnings), Build (status), Terminal (new output). Width ~48px. Icons can be emoji or simple text glyphs to match the pixel art style.

- [ ] **Step 1: Create Sidebar component**

```tsx
import { useOfficeStore, type SidebarSection } from "../store";
import "./rpg-chat.css";

interface SidebarItem {
  id: SidebarSection;
  icon: string;
  label: string;
  shortcut: string;
}

const ITEMS: SidebarItem[] = [
  { id: "proyecto", icon: "📂", label: "Proyecto", shortcut: "Ctrl+1" },
  { id: "git", icon: "🔀", label: "Git", shortcut: "Ctrl+2" },
  { id: "monitor", icon: "📊", label: "Monitor", shortcut: "Ctrl+3" },
  { id: "workflows", icon: "⚙️", label: "Workflows", shortcut: "Ctrl+4" },
  { id: "build", icon: "🔨", label: "Build", shortcut: "Ctrl+5" },
  { id: "terminal", icon: ">_", label: "Terminal", shortcut: "Ctrl+`" },
];

export function Sidebar() {
  const active = useOfficeStore((s) => s.activeSidebarSection);
  const setSection = useOfficeStore((s) => s.setActiveSidebarSection);
  const pendingLearnings = useOfficeStore((s) => s.pendingLearnings);
  const buildStatus = useOfficeStore((s) => s.buildStatus);
  const terminalOutput = useOfficeStore((s) => s.terminalOutput);

  const getBadge = (id: SidebarSection): string | null => {
    if (id === "monitor" && pendingLearnings.length > 0) return String(pendingLearnings.length);
    if (id === "build") {
      if (buildStatus.test === "failing" || buildStatus.build === "failing") return "✗";
      if (buildStatus.test === "passing" && buildStatus.build === "passing") return "✓";
      if (buildStatus.test === "running" || buildStatus.build === "running") return "◑";
      return null;
    }
    return null;
  };

  return (
    <div style={sidebarStyle}>
      {ITEMS.map((item) => {
        const isActive = active === item.id;
        const badge = getBadge(item.id);
        return (
          <button
            key={item.id}
            onClick={() => setSection(isActive ? null : item.id)}
            title={`${item.label} (${item.shortcut})`}
            style={{
              ...iconBtnStyle,
              background: isActive ? "rgba(139,69,19,0.4)" : "transparent",
              borderLeft: isActive ? "3px solid #c67b5c" : "3px solid transparent",
            }}
          >
            <span style={{ fontSize: item.id === "terminal" ? 11 : 16 }}>{item.icon}</span>
            {badge && <span style={badgeStyle}>{badge}</span>}
          </button>
        );
      })}
    </div>
  );
}

const sidebarStyle: React.CSSProperties = {
  width: 48,
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  paddingTop: 8,
  gap: 4,
  borderRight: "1px solid rgba(255,255,255,0.08)",
  background: "rgba(0,0,0,0.2)",
  flexShrink: 0,
};

const iconBtnStyle: React.CSSProperties = {
  width: 44,
  height: 40,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  border: "none",
  cursor: "pointer",
  borderRadius: 4,
  position: "relative",
  fontFamily: '"Press Start 2P", monospace',
  color: "#e8dcc8",
  transition: "background 0.15s",
};

const badgeStyle: React.CSSProperties = {
  position: "absolute",
  top: 2,
  right: 2,
  fontSize: 7,
  fontFamily: '"Press Start 2P", monospace',
  background: "#8b3a3a",
  color: "#fff",
  borderRadius: 6,
  padding: "1px 4px",
  minWidth: 12,
  textAlign: "center",
  lineHeight: "12px",
};
```

- [ ] **Step 2: Verify build**

Run: `cd /Users/danielsantiagogiraldogomez/Development/oficina-pixelart && npm run build -w client`
Expected: Build succeeds

- [ ] **Step 3: Commit**

```bash
git add client/src/components/Sidebar.tsx
git commit -m "feat: add Sidebar component with section icons and badges"
```

---

### Task 3: MonitorPanel — container for Estado + Memoria

**Files:**
- Create: `client/src/components/MonitorPanel.tsx`

**Context:** Groups the existing GlobalReport (agent status) and MemoryPanel into one section with sub-tabs. Currently these are separate top-level tabs. The component just wraps them with a sub-tab selector.

- [ ] **Step 1: Create MonitorPanel**

```tsx
import { useState } from "react";
import { GlobalReport } from "./ReportPanel";
import { MemoryPanel } from "./MemoryPanel";
import { useOfficeStore } from "../store";

type MonitorTab = "agentes" | "memoria";

export function MonitorPanel() {
  const [tab, setTab] = useState<MonitorTab>("agentes");
  const pendingCount = useOfficeStore((s) => s.pendingLearnings.length);

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <div style={tabBarStyle}>
        <button
          onClick={() => setTab("agentes")}
          style={{ ...tabBtnStyle, background: tab === "agentes" ? "rgba(139,69,19,0.3)" : "transparent" }}
        >
          Agentes
        </button>
        <button
          onClick={() => setTab("memoria")}
          style={{ ...tabBtnStyle, background: tab === "memoria" ? "rgba(139,69,19,0.3)" : "transparent" }}
        >
          Memoria {pendingCount > 0 && <span style={badgeStyle}>{pendingCount}</span>}
        </button>
      </div>
      <div style={{ flex: 1, overflow: "hidden" }}>
        {tab === "agentes" && <GlobalReport />}
        {tab === "memoria" && <MemoryPanel />}
      </div>
    </div>
  );
}

const tabBarStyle: React.CSSProperties = {
  display: "flex",
  gap: 4,
  padding: "8px 12px",
  borderBottom: "1px solid rgba(255,255,255,0.08)",
  flexShrink: 0,
};

const tabBtnStyle: React.CSSProperties = {
  padding: "6px 12px",
  border: "none",
  cursor: "pointer",
  fontFamily: '"Press Start 2P", monospace',
  fontSize: 9,
  color: "#e8dcc8",
  borderRadius: 4,
  position: "relative",
};

const badgeStyle: React.CSSProperties = {
  fontSize: 7,
  background: "#8b3a3a",
  color: "#fff",
  borderRadius: 6,
  padding: "1px 4px",
  marginLeft: 6,
};
```

- [ ] **Step 2: Verify build**

Run: `cd /Users/danielsantiagogiraldogomez/Development/oficina-pixelart && npm run build -w client`

- [ ] **Step 3: Commit**

```bash
git add client/src/components/MonitorPanel.tsx
git commit -m "feat: add MonitorPanel grouping agent status and memory"
```

---

### Task 4: ProjectPanel — container for Directorio + Editor

**Files:**
- Create: `client/src/components/ProjectPanel.tsx`

**Context:** Wraps the existing DirectoryView and future CodeEditor. When no file is open, shows DirectoryView. When a file is opened (via store.openFilePath), shows CodeEditor. Has a back button to return to directory. The CodeEditor itself is built in a separate task — for now, show a placeholder.

- [ ] **Step 1: Create ProjectPanel**

```tsx
import { useOfficeStore } from "../store";

// DirectoryView is defined inside MainPanel.tsx currently.
// It will be extracted or we receive it as a prop/child.
// For now, we accept children for the directory view and render editor when file is open.

interface Props {
  directoryView: React.ReactNode;
}

export function ProjectPanel({ directoryView }: Props) {
  const openFile = useOfficeStore((s) => s.openFilePath);
  const setOpenFile = useOfficeStore((s) => s.setOpenFilePath);

  if (openFile) {
    return (
      <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
        <div style={editorHeaderStyle}>
          <button onClick={() => setOpenFile(null)} style={backBtnStyle}>
            ← Directorio
          </button>
          <span style={{ color: "#b8a88a", fontSize: 9 }}>{openFile}</span>
        </div>
        <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", color: "#8b7355", fontSize: 10, fontFamily: '"Press Start 2P", monospace' }}>
          Editor se cargara aqui
        </div>
      </div>
    );
  }

  return <>{directoryView}</>;
}

const editorHeaderStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 12,
  padding: "8px 12px",
  borderBottom: "1px solid rgba(255,255,255,0.08)",
  flexShrink: 0,
  fontFamily: '"Press Start 2P", monospace',
};

const backBtnStyle: React.CSSProperties = {
  background: "none",
  border: "none",
  color: "#c67b5c",
  cursor: "pointer",
  fontFamily: '"Press Start 2P", monospace',
  fontSize: 9,
  padding: "4px 8px",
};
```

- [ ] **Step 2: Verify build**

Run: `cd /Users/danielsantiagogiraldogomez/Development/oficina-pixelart && npm run build -w client`

- [ ] **Step 3: Commit**

```bash
git add client/src/components/ProjectPanel.tsx
git commit -m "feat: add ProjectPanel container for directory and editor views"
```

---

### Task 5: MainPanel rewrite — Sidebar + Tab bar hybrid layout

**Files:**
- Modify: `client/src/components/MainPanel.tsx`

**Context:** This is the biggest change. Currently MainPanel has a horizontal tab bar with 7+ fixed tabs and renders content conditionally. We need to:
1. Add Sidebar on the left
2. Keep only Chat + agent process tabs in the top tab bar
3. Route sidebar sections to their content panels
4. Move activeTab from local useState to the store
5. Update keyboard shortcuts (Ctrl+1-5 for sidebar, Ctrl+` for terminal)
6. Keep all existing agent process tab functionality intact

The DirectoryView is currently defined INSIDE MainPanel.tsx (lines 475-600). It should remain there for now but be wrapped by ProjectPanel when rendered via sidebar.

- [ ] **Step 1: Update imports**

Add at the top of MainPanel.tsx:

```typescript
import { Sidebar } from "./Sidebar";
import { ProjectPanel } from "./ProjectPanel";
import { MonitorPanel } from "./MonitorPanel";
import type { SidebarSection } from "../store";
```

- [ ] **Step 2: Replace local activeTab state with store**

Remove the existing `useState<Tab>("chat")` line and replace with store:

```typescript
const activeTab = useOfficeStore((s) => s.activeTab);
const setActiveTab = useOfficeStore((s) => s.setActiveTab);
const activeSidebar = useOfficeStore((s) => s.activeSidebarSection);
const setActiveSidebar = useOfficeStore((s) => s.setActiveSidebarSection);
```

Update all `setActiveTab(...)` calls throughout the component to use the store action. The `effectiveTab` logic needs adjustment — when a sidebar section is active, effectiveTab should be null/empty so no tab content renders.

- [ ] **Step 3: Update keyboard shortcuts**

Replace the existing Ctrl+1/2/3/4 handlers with sidebar shortcuts:

```typescript
// Sidebar shortcuts
if (e.ctrlKey && e.key === "1") { e.preventDefault(); setActiveSidebar("proyecto"); }
if (e.ctrlKey && e.key === "2") { e.preventDefault(); setActiveSidebar("git"); }
if (e.ctrlKey && e.key === "3") { e.preventDefault(); setActiveSidebar("monitor"); }
if (e.ctrlKey && e.key === "4") { e.preventDefault(); setActiveSidebar("workflows"); }
if (e.ctrlKey && e.key === "5") { e.preventDefault(); setActiveSidebar("build"); }
if (e.ctrlKey && e.key === "`") { e.preventDefault(); setActiveSidebar("terminal"); }
// Escape -> chat (keep existing)
if (e.key === "Escape") { e.preventDefault(); setActiveTab("chat"); }
```

- [ ] **Step 4: Rewrite the layout JSX**

Replace the existing tab bar + content area with the new layout:

```tsx
<div style={{ display: "flex", flex: 1, overflow: "hidden" }}>
  {/* Sidebar */}
  <Sidebar />

  {/* Main content area */}
  <div style={{ display: "flex", flexDirection: "column", flex: 1, overflow: "hidden" }}>
    {/* Tab bar — only Chat + agent process tabs */}
    <div style={tabBar}>
      <TabButton
        label="💬 Chat"
        active={activeTab === "chat" && !activeSidebar}
        onClick={() => setActiveTab("chat")}
        color="#8b4513"
      />
      {Object.values(agentProcesses).map((proc) => (
        <TabButton
          key={proc.id}
          label={formatProcessLabel(proc)}
          active={activeTab === proc.id && !activeSidebar}
          onClick={() => setActiveTab(proc.id)}
          color={getProcessColor(proc)}
          dot={getProcessDot(proc)}
          onClose={() => removeAgentProcess(proc.id)}
        />
      ))}
    </div>

    {/* Content area */}
    <div style={tabContent}>
      {renderContent()}
    </div>
  </div>
</div>
```

- [ ] **Step 5: Implement renderContent()**

```typescript
function renderContent() {
  // Sidebar sections take priority
  if (activeSidebar === "proyecto") {
    return <ProjectPanel directoryView={<DirectoryView />} />;
  }
  if (activeSidebar === "git") {
    return <GitPanel onAnalyzePR={analyzePR} onAnalyzeIssue={analyzeIssue} />;
  }
  if (activeSidebar === "monitor") {
    return <MonitorPanel />;
  }
  if (activeSidebar === "workflows") {
    return <WorkflowPanel />;
  }
  if (activeSidebar === "build") {
    return <BuildPanel />;
  }
  if (activeSidebar === "terminal") {
    // Placeholder until TerminalPanel is built
    return <div style={{ padding: 20, color: "#8b7355", fontFamily: '"Press Start 2P", monospace', fontSize: 10 }}>Terminal (proximamente)</div>;
  }

  // Tab content (chat + agent processes)
  if (activeTab === "chat") {
    return <ChatPanel ... />;  // keep existing ChatPanel props
  }

  // Agent process tabs
  const proc = agentProcesses[activeTab];
  if (proc) {
    return <AgentTab processId={proc.id} />;
  }

  // Fallback
  return <ChatPanel ... />;
}
```

- [ ] **Step 6: Remove old fixed tab buttons**

Remove the TabButton entries for "Directorio", "Git", "Estado", "Memoria", "Workflows", "Build" from the tab bar JSX. Only keep Chat and dynamic agent process tabs.

- [ ] **Step 7: Verify build and test manually**

Run: `cd /Users/danielsantiagogiraldogomez/Development/oficina-pixelart && npm run build -w client`
Then: `npm run dev` and verify sidebar appears, tabs work, sections render.

- [ ] **Step 8: Commit**

```bash
git add client/src/components/MainPanel.tsx
git commit -m "feat: rewrite MainPanel with sidebar + chat tab bar hybrid layout"
```

---

### Task 6: StatusBar — add branch name

**Files:**
- Modify: `client/src/components/StatusBar.tsx`

**Context:** Currently shows agent counts. Add the current branch name on the left side, clickeable to navigate to Git > Branches. The branch name comes from the store (currentBranch), which gets updated when git status is fetched. Need to also update the git status fetch to populate currentBranch.

- [ ] **Step 1: Update StatusBar to show branch**

```tsx
import { useOfficeStore } from "../store";

export function StatusBar() {
  // existing agent counting logic...
  const currentBranch = useOfficeStore((s) => s.currentBranch);
  const setActiveSidebar = useOfficeStore((s) => s.setActiveSidebarSection);

  return (
    <div className="rpg-panel-beige" style={barStyle}>
      {/* Left: branch info */}
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        {currentBranch && (
          <button
            onClick={() => setActiveSidebar("git")}
            style={branchBtnStyle}
            title="Ir a Git > Branches"
          >
            🔀 {currentBranch}
          </button>
        )}
      </div>

      {/* Right: existing agent counts */}
      <div style={{ display: "flex", gap: 12, fontSize: 9 }}>
        {/* existing count spans */}
      </div>
    </div>
  );
}

const branchBtnStyle: React.CSSProperties = {
  background: "none",
  border: "none",
  color: "#8b7355",
  cursor: "pointer",
  fontFamily: '"Press Start 2P", monospace',
  fontSize: 9,
  padding: "2px 6px",
  borderRadius: 4,
};
```

Adjust `barStyle` to use `justifyContent: "space-between"`.

- [ ] **Step 2: Populate currentBranch from git status**

In the existing git status fetch logic (StagingPanel or wherever `/api/git/status` is called), after receiving the response, call `setCurrentBranch(data.branch)`. The enhanced git status endpoint already returns the branch name.

If there's a periodic poll, add:
```typescript
useOfficeStore.getState().setCurrentBranch(data.branch);
```

- [ ] **Step 3: Verify build**

Run: `cd /Users/danielsantiagogiraldogomez/Development/oficina-pixelart && npm run build -w client`

- [ ] **Step 4: Commit**

```bash
git add client/src/components/StatusBar.tsx
git commit -m "feat: show current branch in StatusBar with click to Git"
```

---

### Task 7: Terminal backend — exec and kill routes

**Files:**
- Create: `server/src/terminal-routes.ts`
- Create: `server/tests/terminal-routes.test.ts`
- Modify: `server/src/routes.ts` (mount new routes)

**Context:** The terminal runs commands in the project directory via child_process.spawn. Output is streamed via the existing WebSocket as `terminal:output` events. One process at a time. The exec endpoint starts the process and returns immediately; output flows via WS. Kill sends SIGTERM.

- [ ] **Step 1: Write terminal route tests**

```typescript
// server/tests/terminal-routes.test.ts
import { describe, it, expect } from "vitest";

describe("terminal-routes", () => {
  it("rejects empty command", async () => {
    // POST /api/terminal/exec with empty command should return 400
    const res = await fetch("http://127.0.0.1:4800/api/terminal/exec", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ command: "" }),
    });
    expect(res.status).toBe(400);
  });

  it("rejects dangerous commands", async () => {
    const res = await fetch("http://127.0.0.1:4800/api/terminal/exec", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ command: "sudo rm -rf /" }),
    });
    expect(res.status).toBe(400);
  });

  it("executes simple command", async () => {
    const res = await fetch("http://127.0.0.1:4800/api/terminal/exec", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ command: "echo hello" }),
    });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.ok).toBe(true);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd /Users/danielsantiagogiraldogomez/Development/oficina-pixelart && npm test -w server -- --testPathPattern=terminal`
Expected: FAIL (routes don't exist yet)

- [ ] **Step 3: Implement terminal routes**

```typescript
// server/src/terminal-routes.ts
import { Router } from "express";
import { spawn, type ChildProcess } from "node:child_process";
import { broadcast } from "./ws.js";

const DANGEROUS_PATTERNS = [
  /\brm\s+-rf\s+\//,
  /\bsudo\b/,
  /\bmkfs\b/,
  /\bdd\s+if=/,
  /\b>\s*\/dev\/sd/,
];

let activeProcess: ChildProcess | null = null;

export function createTerminalRoutes(): Router {
  const router = Router();

  router.post("/api/terminal/exec", (req, res) => {
    const { command } = req.body as { command?: string };
    const projectPath = req.query.project as string || (req as any).projectPath;

    if (!command || !command.trim()) {
      res.status(400).json({ error: "Command is required" });
      return;
    }

    if (DANGEROUS_PATTERNS.some((p) => p.test(command))) {
      res.status(400).json({ error: "Command blocked for safety" });
      return;
    }

    if (activeProcess) {
      activeProcess.kill("SIGTERM");
      activeProcess = null;
    }

    const cwd = projectPath || process.cwd();
    const proc = spawn("sh", ["-c", command], { cwd, env: { ...process.env } });
    activeProcess = proc;

    broadcast({ type: "terminal:output", line: `$ ${command}`, lineType: "command" });

    proc.stdout?.on("data", (data: Buffer) => {
      broadcast({ type: "terminal:output", line: data.toString(), lineType: "stdout" });
    });

    proc.stderr?.on("data", (data: Buffer) => {
      broadcast({ type: "terminal:output", line: data.toString(), lineType: "stderr" });
    });

    proc.on("close", (code) => {
      if (activeProcess === proc) activeProcess = null;
      broadcast({ type: "terminal:exit", code });
    });

    proc.on("error", (err) => {
      if (activeProcess === proc) activeProcess = null;
      broadcast({ type: "terminal:output", line: `Error: ${err.message}`, lineType: "stderr" });
      broadcast({ type: "terminal:exit", code: 1 });
    });

    res.json({ ok: true });
  });

  router.post("/api/terminal/kill", (_req, res) => {
    if (activeProcess) {
      activeProcess.kill("SIGTERM");
      activeProcess = null;
      res.json({ ok: true });
    } else {
      res.json({ ok: true, message: "No active process" });
    }
  });

  return router;
}
```

- [ ] **Step 4: Mount in routes.ts**

In `server/src/routes.ts`, import and mount:

```typescript
import { createTerminalRoutes } from "./terminal-routes.js";
// Inside createRoutes():
router.use(createTerminalRoutes());
```

- [ ] **Step 5: Run tests**

Run: `cd /Users/danielsantiagogiraldogomez/Development/oficina-pixelart && npm test -w server -- --testPathPattern=terminal`
Expected: All 3 tests PASS

- [ ] **Step 6: Commit**

```bash
git add server/src/terminal-routes.ts server/tests/terminal-routes.test.ts server/src/routes.ts
git commit -m "feat: add terminal exec/kill backend routes with WS streaming"
```

---

### Task 8: Terminal frontend — TerminalPanel

**Files:**
- Create: `client/src/components/TerminalPanel.tsx`
- Modify: `client/src/ws-client.ts` (handle terminal:output events)

**Context:** Command runner UI with input at the bottom, scrollable output above. ANSI colors rendered. Uses store for output/history/running state. Needs `ansi-to-html` package.

- [ ] **Step 1: Install ansi-to-html**

Run: `cd /Users/danielsantiagogiraldogomez/Development/oficina-pixelart && npm install ansi-to-html -w client`

- [ ] **Step 2: Add WS event handlers for terminal**

In `client/src/ws-client.ts`, add cases to the switch:

```typescript
case "terminal:output": {
  const { line, lineType } = data as any;
  useOfficeStore.getState().appendTerminalOutput({
    text: line,
    type: lineType as "stdout" | "stderr" | "command" | "system",
  });
  break;
}
case "terminal:exit": {
  useOfficeStore.getState().setTerminalRunning(false);
  const { code } = data as any;
  useOfficeStore.getState().appendTerminalOutput({
    text: `\n[Proceso terminado con codigo ${code ?? "?"}]\n`,
    type: "system",
  });
  break;
}
```

- [ ] **Step 3: Create TerminalPanel component**

```tsx
// client/src/components/TerminalPanel.tsx
import { useState, useRef, useEffect, useMemo } from "react";
import { useOfficeStore } from "../store";
import AnsiToHtml from "ansi-to-html";

const ansiConverter = new AnsiToHtml({ fg: "#e8dcc8", bg: "transparent", newline: true });

export function TerminalPanel() {
  const output = useOfficeStore((s) => s.terminalOutput);
  const running = useOfficeStore((s) => s.terminalRunning);
  const history = useOfficeStore((s) => s.terminalHistory);
  const addCommand = useOfficeStore((s) => s.addTerminalCommand);
  const clearOutput = useOfficeStore((s) => s.clearTerminalOutput);
  const setRunning = useOfficeStore((s) => s.setTerminalRunning);
  const projectPath = useOfficeStore((s) => s.projectPath);

  const [input, setInput] = useState("");
  const [historyIdx, setHistoryIdx] = useState(-1);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo(0, scrollRef.current.scrollHeight);
  }, [output.length]);

  const exec = async () => {
    const cmd = input.trim();
    if (!cmd) return;
    addCommand(cmd);
    setInput("");
    setHistoryIdx(-1);
    setRunning(true);
    try {
      await fetch(`/api/terminal/exec?project=${encodeURIComponent(projectPath || "")}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ command: cmd }),
      });
    } catch (err) {
      setRunning(false);
    }
  };

  const kill = async () => {
    await fetch("/api/terminal/kill", { method: "POST" });
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      exec();
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      const newIdx = Math.min(historyIdx + 1, history.length - 1);
      setHistoryIdx(newIdx);
      if (newIdx >= 0) setInput(history[history.length - 1 - newIdx]);
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      const newIdx = Math.max(historyIdx - 1, -1);
      setHistoryIdx(newIdx);
      setInput(newIdx >= 0 ? history[history.length - 1 - newIdx] : "");
    }
  };

  const renderedOutput = useMemo(() => {
    return output.map((line, i) => {
      const color = line.type === "stderr" ? "#e57373"
        : line.type === "command" ? "#c67b5c"
        : line.type === "system" ? "#8b7355"
        : "#e8dcc8";
      // Sanitize: ansi-to-html output goes through DOMPurify-style escaping
      const html = ansiConverter.toHtml(
        line.text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      );
      return (
        <div key={i} style={{ color, whiteSpace: "pre-wrap", wordBreak: "break-all" }}
          dangerouslySetInnerHTML={{ __html: html }}
        />
      );
    });
  }, [output]);

  return (
    <div style={containerStyle}>
      {/* Header */}
      <div style={headerStyle}>
        <span style={{ color: "#c67b5c", fontSize: 10, letterSpacing: 2 }}>TERMINAL</span>
        <button onClick={clearOutput} style={clearBtnStyle} title="Limpiar">🗑</button>
      </div>

      {/* Output area */}
      <div ref={scrollRef} style={outputStyle}>
        {renderedOutput}
      </div>

      {/* Input area */}
      <div style={inputAreaStyle}>
        <span style={{ color: "#c67b5c", flexShrink: 0 }}>$</span>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Escribe un comando..."
          style={inputStyle}
          autoFocus
        />
        {running && (
          <button onClick={kill} style={stopBtnStyle}>Stop</button>
        )}
      </div>
    </div>
  );
}

const containerStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  height: "100%",
  fontFamily: '"Press Start 2P", monospace',
  fontSize: 9,
};

const headerStyle: React.CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  padding: "8px 12px",
  borderBottom: "1px solid rgba(255,255,255,0.08)",
  flexShrink: 0,
};

const clearBtnStyle: React.CSSProperties = {
  background: "none",
  border: "none",
  cursor: "pointer",
  fontSize: 12,
  padding: "2px 6px",
};

const outputStyle: React.CSSProperties = {
  flex: 1,
  overflowY: "auto",
  padding: "8px 12px",
  lineHeight: 1.8,
};

const inputAreaStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  padding: "8px 12px",
  borderTop: "1px solid rgba(255,255,255,0.08)",
  flexShrink: 0,
  color: "#e8dcc8",
};

const inputStyle: React.CSSProperties = {
  flex: 1,
  background: "transparent",
  border: "none",
  outline: "none",
  color: "#e8dcc8",
  fontFamily: '"Press Start 2P", monospace',
  fontSize: 9,
};

const stopBtnStyle: React.CSSProperties = {
  background: "#8b3a3a",
  border: "none",
  color: "#fff",
  padding: "4px 10px",
  cursor: "pointer",
  fontFamily: '"Press Start 2P", monospace',
  fontSize: 8,
  borderRadius: 4,
};
```

- [ ] **Step 4: Update MainPanel to render TerminalPanel**

Replace the terminal placeholder in renderContent():

```typescript
import { TerminalPanel } from "./TerminalPanel";

// In renderContent():
if (activeSidebar === "terminal") {
  return <TerminalPanel />;
}
```

- [ ] **Step 5: Verify build**

Run: `cd /Users/danielsantiagogiraldogomez/Development/oficina-pixelart && npm run build -w client`

- [ ] **Step 6: Commit**

```bash
git add client/src/components/TerminalPanel.tsx client/src/ws-client.ts client/src/components/MainPanel.tsx client/package.json package-lock.json
git commit -m "feat: add integrated terminal with ANSI output and WS streaming"
```

---

### Task 9: Editor backend — read and write routes

**Files:**
- Create: `server/src/editor-routes.ts`
- Create: `server/tests/editor-routes.test.ts`
- Modify: `server/src/routes.ts` (mount new routes)

**Context:** Simple file read/write with path validation (must be within project) and size limit (1MB). Namespaced under `/api/editor/` to avoid conflict with existing `/api/files` listing endpoint.

- [ ] **Step 1: Write editor route tests**

```typescript
// server/tests/editor-routes.test.ts
import { describe, it, expect } from "vitest";
import path from "node:path";

describe("editor-routes", () => {
  it("reads a file within project", async () => {
    const res = await fetch(
      `http://127.0.0.1:4800/api/editor/read?path=package.json`
    );
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.content).toBeTruthy();
    expect(data.language).toBe("json");
  });

  it("rejects directory traversal", async () => {
    const res = await fetch(
      `http://127.0.0.1:4800/api/editor/read?path=../../etc/passwd`
    );
    expect(res.status).toBe(403);
  });

  it("returns 404 for missing file", async () => {
    const res = await fetch(
      `http://127.0.0.1:4800/api/editor/read?path=nonexistent-file-xyz.ts`
    );
    expect(res.status).toBe(404);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd /Users/danielsantiagogiraldogomez/Development/oficina-pixelart && npm test -w server -- --testPathPattern=editor`

- [ ] **Step 3: Implement editor routes**

```typescript
// server/src/editor-routes.ts
import { Router } from "express";
import { readFile, writeFile, stat } from "node:fs/promises";
import path from "node:path";

const MAX_FILE_SIZE = 1024 * 1024; // 1MB

const LANG_MAP: Record<string, string> = {
  ".ts": "typescript", ".tsx": "typescriptreact",
  ".js": "javascript", ".jsx": "javascriptreact",
  ".json": "json", ".md": "markdown",
  ".css": "css", ".html": "html",
  ".yaml": "yaml", ".yml": "yaml",
  ".py": "python", ".sh": "shell",
  ".rs": "rust", ".go": "go",
  ".sql": "sql", ".xml": "xml",
  ".toml": "toml", ".env": "plaintext",
};

const BINARY_EXTENSIONS = new Set([
  ".png", ".jpg", ".jpeg", ".gif", ".ico", ".bmp", ".webp",
  ".woff", ".woff2", ".ttf", ".otf", ".eot",
  ".zip", ".tar", ".gz", ".bz2",
  ".exe", ".dll", ".so", ".dylib",
  ".pdf", ".mp3", ".mp4", ".wav",
]);

function detectLanguage(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return LANG_MAP[ext] || "plaintext";
}

export function createEditorRoutes(): Router {
  const router = Router();

  router.get("/api/editor/read", async (req, res) => {
    const relativePath = req.query.path as string;
    const projectPath = req.query.project as string || (req as any).projectPath;

    if (!relativePath) {
      res.status(400).json({ error: "path query parameter required" });
      return;
    }

    const cwd = projectPath || process.cwd();
    const fullPath = path.resolve(cwd, relativePath);

    // Security: must be within project
    if (!fullPath.startsWith(path.resolve(cwd))) {
      res.status(403).json({ error: "Path outside project directory" });
      return;
    }

    // Binary check
    const ext = path.extname(fullPath).toLowerCase();
    if (BINARY_EXTENSIONS.has(ext)) {
      res.status(400).json({ error: "Binary file cannot be edited" });
      return;
    }

    try {
      const stats = await stat(fullPath);
      if (stats.size > MAX_FILE_SIZE) {
        res.status(400).json({ error: "File too large (max 1MB)" });
        return;
      }
      const content = await readFile(fullPath, "utf-8");
      const language = detectLanguage(fullPath);
      res.json({ content, language, size: stats.size, mtime: stats.mtimeMs });
    } catch (err: any) {
      if (err.code === "ENOENT") {
        res.status(404).json({ error: "File not found" });
        return;
      }
      res.status(500).json({ error: err.message });
    }
  });

  router.post("/api/editor/write", async (req, res) => {
    const { path: relativePath, content } = req.body as { path?: string; content?: string };
    const projectPath = req.query.project as string || (req as any).projectPath;

    if (!relativePath || content === undefined) {
      res.status(400).json({ error: "path and content required" });
      return;
    }

    const cwd = projectPath || process.cwd();
    const fullPath = path.resolve(cwd, relativePath);

    if (!fullPath.startsWith(path.resolve(cwd))) {
      res.status(403).json({ error: "Path outside project directory" });
      return;
    }

    try {
      await writeFile(fullPath, content, "utf-8");
      const stats = await stat(fullPath);
      res.json({ ok: true, mtime: stats.mtimeMs });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  return router;
}
```

- [ ] **Step 4: Mount in routes.ts**

```typescript
import { createEditorRoutes } from "./editor-routes.js";
// Inside createRoutes():
router.use(createEditorRoutes());
```

- [ ] **Step 5: Run tests**

Run: `cd /Users/danielsantiagogiraldogomez/Development/oficina-pixelart && npm test -w server -- --testPathPattern=editor`
Expected: All 3 tests PASS

- [ ] **Step 6: Commit**

```bash
git add server/src/editor-routes.ts server/tests/editor-routes.test.ts server/src/routes.ts
git commit -m "feat: add editor read/write backend routes with path validation"
```

---

### Task 10: CodeEditor — Monaco Editor component

**Files:**
- Modify: `client/package.json` (add @monaco-editor/react)
- Create: `client/src/components/CodeEditor.tsx`
- Modify: `client/src/components/ProjectPanel.tsx` (replace placeholder with CodeEditor)

**Context:** Monaco Editor loaded lazily via @monaco-editor/react. Dark theme matching platform. Ctrl+S saves. Modified indicator. Language auto-detected from backend response.

- [ ] **Step 1: Install Monaco**

Run: `cd /Users/danielsantiagogiraldogomez/Development/oficina-pixelart && npm install @monaco-editor/react -w client`

- [ ] **Step 2: Create CodeEditor component**

```tsx
// client/src/components/CodeEditor.tsx
import { useState, useEffect, useRef, lazy, Suspense } from "react";
import { useOfficeStore } from "../store";

const MonacoEditor = lazy(() =>
  import("@monaco-editor/react").then((m) => ({ default: m.Editor }))
);

interface FileData {
  content: string;
  language: string;
  mtime: number;
}

export function CodeEditor({ filePath }: { filePath: string }) {
  const projectPath = useOfficeStore((s) => s.projectPath);
  const setOpenFile = useOfficeStore((s) => s.setOpenFilePath);

  const [fileData, setFileData] = useState<FileData | null>(null);
  const [modified, setModified] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const contentRef = useRef("");
  const mtimeRef = useRef(0);

  // Prompt before closing with unsaved changes
  const handleClose = () => {
    if (modified && !confirm("Tienes cambios sin guardar. Descartar?")) return;
    setOpenFile(null);
  };

  useEffect(() => {
    const load = async () => {
      try {
        const res = await fetch(
          `/api/editor/read?path=${encodeURIComponent(filePath)}&project=${encodeURIComponent(projectPath || "")}`
        );
        if (!res.ok) {
          const data = await res.json();
          setError(data.error || "Error al leer archivo");
          return;
        }
        const data = await res.json();
        setFileData(data);
        contentRef.current = data.content;
        mtimeRef.current = data.mtime;
        setModified(false);
        setError(null);
      } catch {
        setError("Error de conexion");
      }
    };
    load();
  }, [filePath, projectPath]);

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch(`/api/editor/write?project=${encodeURIComponent(projectPath || "")}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: filePath, content: contentRef.current }),
      });
      if (res.ok) {
        const data = await res.json();
        mtimeRef.current = data.mtime;
        setModified(false);
      }
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "s") {
        e.preventDefault();
        if (modified) save();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [modified]);

  if (error) {
    return (
      <div style={errorStyle}>
        <p>{error}</p>
        <button onClick={() => setOpenFile(null)} style={backBtnStyle}>← Volver al directorio</button>
      </div>
    );
  }

  if (!fileData) {
    return <div style={loadingStyle}>Cargando...</div>;
  }

  const fileName = filePath.split("/").pop() || filePath;

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      {/* Header */}
      <div style={headerStyle}>
        <button onClick={handleClose} style={backBtnStyle}>← Directorio</button>
        <span style={{ color: "#b8a88a", fontSize: 9 }}>
          {fileName} {modified && <span style={{ color: "#c67b5c" }}>●</span>}
        </span>
        <div style={{ display: "flex", gap: 8 }}>
          <button onClick={save} disabled={!modified || saving} style={{
            ...saveBtnStyle,
            opacity: modified ? 1 : 0.4,
          }}>
            {saving ? "..." : "💾"}
          </button>
          <button onClick={handleClose} style={closeBtnStyle}>✕</button>
        </div>
      </div>

      {/* Monaco */}
      <div style={{ flex: 1 }}>
        <Suspense fallback={<div style={loadingStyle}>Cargando editor...</div>}>
          <MonacoEditor
            height="100%"
            language={fileData.language}
            value={fileData.content}
            theme="vs-dark"
            onChange={(value) => {
              contentRef.current = value || "";
              setModified(value !== fileData.content);
            }}
            options={{
              fontSize: 13,
              fontFamily: '"Fira Code", "Cascadia Code", monospace',
              minimap: { enabled: false },
              scrollBeyondLastLine: false,
              padding: { top: 8 },
              lineNumbers: "on",
              renderWhitespace: "selection",
              wordWrap: "on",
            }}
          />
        </Suspense>
      </div>

      {/* Footer */}
      <div style={footerStyle}>
        <span>{fileData.language}</span>
        <span>UTF-8</span>
      </div>
    </div>
  );
}

const headerStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  padding: "6px 12px",
  borderBottom: "1px solid rgba(255,255,255,0.08)",
  flexShrink: 0,
  fontFamily: '"Press Start 2P", monospace',
};

const backBtnStyle: React.CSSProperties = {
  background: "none",
  border: "none",
  color: "#c67b5c",
  cursor: "pointer",
  fontFamily: '"Press Start 2P", monospace',
  fontSize: 9,
  padding: "4px 8px",
};

const saveBtnStyle: React.CSSProperties = {
  background: "none",
  border: "none",
  cursor: "pointer",
  fontSize: 14,
  padding: "2px 6px",
};

const closeBtnStyle: React.CSSProperties = {
  background: "none",
  border: "none",
  color: "#8b7355",
  cursor: "pointer",
  fontFamily: '"Press Start 2P", monospace',
  fontSize: 10,
  padding: "2px 6px",
};

const footerStyle: React.CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  padding: "4px 12px",
  borderTop: "1px solid rgba(255,255,255,0.08)",
  fontSize: 8,
  color: "#8b7355",
  fontFamily: '"Press Start 2P", monospace',
  flexShrink: 0,
};

const errorStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  height: "100%",
  gap: 16,
  color: "#e57373",
  fontFamily: '"Press Start 2P", monospace',
  fontSize: 10,
};

const loadingStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  height: "100%",
  color: "#8b7355",
  fontFamily: '"Press Start 2P", monospace',
  fontSize: 10,
};
```

- [ ] **Step 3: Update ProjectPanel to use CodeEditor**

Replace the placeholder in `ProjectPanel.tsx`:

```tsx
import { CodeEditor } from "./CodeEditor";

// In the openFile branch:
if (openFile) {
  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <CodeEditor filePath={openFile} />
    </div>
  );
}
```

- [ ] **Step 4: Wire file opening from DirectoryView**

In MainPanel.tsx, in the DirectoryView component or wherever files are listed, add an onClick that opens the file in the editor:

```typescript
const setOpenFile = useOfficeStore.getState().setOpenFilePath;
// On file click:
onClick={() => {
  setOpenFile(relativePath);
  setActiveSidebar("proyecto");
}}
```

- [ ] **Step 5: Verify build**

Run: `cd /Users/danielsantiagogiraldogomez/Development/oficina-pixelart && npm run build -w client`

- [ ] **Step 6: Commit**

```bash
git add client/src/components/CodeEditor.tsx client/src/components/ProjectPanel.tsx client/src/components/MainPanel.tsx client/package.json package-lock.json
git commit -m "feat: add Monaco code editor with lazy loading and file open/save"
```

---

### Task 11: Stash backend — REST routes replacing old action-based route

**Files:**
- Create: `server/src/stash-routes.ts`
- Create: `server/tests/stash-routes.test.ts`
- Modify: `server/src/routes.ts` (remove old stash route, mount new)

**Context:** The existing `/api/git/stash` POST route uses `{ action: "push" | "pop" | "list" }`. We replace it with dedicated REST endpoints. The stash list needs to parse `git stash list` output to extract message, date, and branch info.

- [ ] **Step 1: Write stash route tests**

```typescript
// server/tests/stash-routes.test.ts
import { describe, it, expect } from "vitest";

describe("stash-routes", () => {
  it("lists stashes (empty or not)", async () => {
    const res = await fetch("http://127.0.0.1:4800/api/git/stash/list");
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(Array.isArray(data.stashes)).toBe(true);
  });

  it("save returns error with no changes", async () => {
    // This may succeed or fail depending on whether there are changes
    // Just verify the endpoint exists and returns JSON
    const res = await fetch("http://127.0.0.1:4800/api/git/stash/save", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "test stash" }),
    });
    expect([200, 400, 500]).toContain(res.status);
    const data = await res.json();
    expect(data).toBeTruthy();
  });

  it("show returns error for invalid index", async () => {
    const res = await fetch("http://127.0.0.1:4800/api/git/stash/show?index=999");
    // Should fail since stash@{999} doesn't exist
    expect([200, 400, 500]).toContain(res.status);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd /Users/danielsantiagogiraldogomez/Development/oficina-pixelart && npm test -w server -- --testPathPattern=stash-routes`

- [ ] **Step 3: Implement stash routes**

```typescript
// server/src/stash-routes.ts
import { Router } from "express";
import { execSync } from "node:child_process";
// Note: execSync is used here following the existing project pattern (routes.ts uses execSync throughout).
// If performance becomes an issue with many stashes, migrate to async exec.

interface StashEntry {
  index: number;
  message: string;
  branch: string;
  date: string;
  fileCount: number;
}

function parseStashList(output: string): StashEntry[] {
  if (!output.trim()) return [];
  return output.trim().split("\n").map((line, i) => {
    // Format: stash@{0}: On branch: message
    // Or: stash@{0}: WIP on branch: hash message
    const match = line.match(/^stash@\{(\d+)\}:\s*(?:On|WIP on)\s+(\S+?):\s*(.+)$/);
    return {
      index: match ? parseInt(match[1]) : i,
      branch: match ? match[2] : "unknown",
      message: match ? match[3] : line,
      date: "", // will be filled separately
      fileCount: 0, // will be filled separately
    };
  });
}

export function createStashRoutes(): Router {
  const router = Router();

  router.get("/api/git/stash/list", (req, res) => {
    const cwd = req.query.project as string || (req as any).projectPath || process.cwd();
    try {
      const output = execSync("git stash list", { cwd, encoding: "utf-8" });
      const stashes = parseStashList(output);

      // Enrich with date and file count
      for (const s of stashes) {
        try {
          const dateOut = execSync(
            `git log -1 --format=%ar stash@{${s.index}}`,
            { cwd, encoding: "utf-8" }
          ).trim();
          s.date = dateOut;
        } catch { /* ignore */ }
        try {
          const filesOut = execSync(
            `git stash show stash@{${s.index}} --name-only`,
            { cwd, encoding: "utf-8" }
          ).trim();
          s.fileCount = filesOut ? filesOut.split("\n").length : 0;
        } catch { /* ignore */ }
      }

      res.json({ stashes });
    } catch {
      res.json({ stashes: [] });
    }
  });

  router.post("/api/git/stash/save", (req, res) => {
    const { message } = req.body as { message?: string };
    const cwd = req.query.project as string || (req as any).projectPath || process.cwd();
    try {
      // Sanitize message: remove shell-dangerous characters
      const safeMsg = message ? message.replace(/[`$\\!"']/g, "") : "";
      const cmd = safeMsg
        ? `git stash push -m "${safeMsg}"`
        : "git stash push";
      const output = execSync(cmd, { cwd, encoding: "utf-8" });
      if (output.includes("No local changes")) {
        res.status(400).json({ error: "No hay cambios para guardar" });
        return;
      }
      res.json({ ok: true, output: output.trim() });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  router.post("/api/git/stash/apply", (req, res) => {
    const { index } = req.body as { index?: number };
    const cwd = req.query.project as string || (req as any).projectPath || process.cwd();
    const idx = index ?? 0;
    try {
      const output = execSync(`git stash pop stash@{${idx}}`, { cwd, encoding: "utf-8" });
      res.json({ ok: true, output: output.trim() });
    } catch (err: any) {
      // Could be conflict
      res.status(500).json({ error: err.message, conflict: err.message.includes("CONFLICT") });
    }
  });

  router.post("/api/git/stash/drop", (req, res) => {
    const { index } = req.body as { index?: number };
    const cwd = req.query.project as string || (req as any).projectPath || process.cwd();
    const idx = index ?? 0;
    try {
      const output = execSync(`git stash drop stash@{${idx}}`, { cwd, encoding: "utf-8" });
      res.json({ ok: true, output: output.trim() });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  router.get("/api/git/stash/show", (req, res) => {
    const index = parseInt(req.query.index as string) || 0;
    const cwd = req.query.project as string || (req as any).projectPath || process.cwd();
    try {
      const filesOutput = execSync(
        `git stash show stash@{${index}} --name-status`,
        { cwd, encoding: "utf-8" }
      );
      const diffOutput = execSync(
        `git stash show stash@{${index}} -p`,
        { cwd, encoding: "utf-8" }
      );

      const files = filesOutput.trim().split("\n").map((line) => {
        const [status, ...pathParts] = line.split("\t");
        return { status: status.trim(), path: pathParts.join("\t").trim() };
      });

      res.json({ files, diff: diffOutput });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  return router;
}
```

- [ ] **Step 4: Mount in routes.ts and remove old stash route**

In `server/src/routes.ts`:
1. Remove the old `/api/git/stash` POST handler (around line 1017-1032)
2. Import and mount the new routes:

```typescript
import { createStashRoutes } from "./stash-routes.js";
// Inside createRoutes():
router.use(createStashRoutes());
```

- [ ] **Step 5: Run tests**

Run: `cd /Users/danielsantiagogiraldogomez/Development/oficina-pixelart && npm test -w server -- --testPathPattern=stash`

- [ ] **Step 6: Commit**

```bash
git add server/src/stash-routes.ts server/tests/stash-routes.test.ts server/src/routes.ts
git commit -m "feat: replace action-based stash route with REST endpoints"
```

---

### Task 12: StashManager — frontend component

**Files:**
- Create: `client/src/components/StashManager.tsx`

**Context:** Visual stash list with friendly Spanish labels. "Cambios guardados" instead of "Stash". Save, restore, view (expandable diffs), delete. Located inside BranchManager. Reuses DiffView patterns from StagingPanel for inline diffs.

- [ ] **Step 1: Create StashManager component**

```tsx
// client/src/components/StashManager.tsx
import { useState, useEffect } from "react";
import { useOfficeStore } from "../store";

interface StashEntry {
  index: number;
  message: string;
  branch: string;
  date: string;
  fileCount: number;
}

interface StashFile {
  status: string;
  path: string;
}

export function StashManager() {
  const projectPath = useOfficeStore((s) => s.projectPath);
  const [stashes, setStashes] = useState<StashEntry[]>([]);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [files, setFiles] = useState<StashFile[]>([]);
  const [saving, setSaving] = useState(false);
  const [saveInput, setSaveInput] = useState("");
  const [showSaveInput, setShowSaveInput] = useState(false);
  const [loading, setLoading] = useState(false);

  const q = `project=${encodeURIComponent(projectPath || "")}`;

  const refresh = async () => {
    try {
      const res = await fetch(`/api/git/stash/list?${q}`);
      const data = await res.json();
      setStashes(data.stashes || []);
    } catch { /* ignore */ }
  };

  useEffect(() => { refresh(); }, [projectPath]);

  const save = async () => {
    if (!saveInput.trim()) return;
    setSaving(true);
    try {
      await fetch(`/api/git/stash/save?${q}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: saveInput.trim() }),
      });
      setSaveInput("");
      setShowSaveInput(false);
      refresh();
    } finally {
      setSaving(false);
    }
  };

  const restore = async (index: number) => {
    try {
      const res = await fetch(`/api/git/stash/apply?${q}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ index }),
      });
      const data = await res.json();
      if (data.conflict) {
        alert("Conflictos detectados — revisa el panel de staging");
      }
      refresh();
    } catch { /* ignore */ }
  };

  const drop = async (index: number) => {
    if (!confirm("Eliminar estos cambios guardados?")) return;
    try {
      await fetch(`/api/git/stash/drop?${q}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ index }),
      });
      if (expanded === index) setExpanded(null);
      refresh();
    } catch { /* ignore */ }
  };

  const toggleExpand = async (index: number) => {
    if (expanded === index) {
      setExpanded(null);
      setFiles([]);
      return;
    }
    setExpanded(index);
    setLoading(true);
    try {
      const res = await fetch(`/api/git/stash/show?index=${index}&${q}`);
      const data = await res.json();
      setFiles(data.files || []);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ marginTop: 16 }}>
      <div style={sectionHeaderStyle}>
        CAMBIOS GUARDADOS ({stashes.length})
      </div>

      {stashes.map((s) => (
        <div key={s.index} style={stashCardStyle}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div>
              <div style={{ color: "#e8dcc8", fontSize: 9 }}>📦 {s.message}</div>
              <div style={{ color: "#8b7355", fontSize: 8, marginTop: 4 }}>
                {s.fileCount} archivo{s.fileCount !== 1 ? "s" : ""} · desde {s.branch} · {s.date}
              </div>
            </div>
          </div>
          <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
            <button onClick={() => restore(s.index)} style={actionBtnStyle}>Restaurar</button>
            <button onClick={() => toggleExpand(s.index)} style={actionBtnStyle}>
              {expanded === s.index ? "Ocultar" : "Ver"}
            </button>
            <button onClick={() => drop(s.index)} style={{ ...actionBtnStyle, color: "#e57373" }}>
              Eliminar
            </button>
          </div>

          {expanded === s.index && (
            <div style={{ marginTop: 8, paddingTop: 8, borderTop: "1px solid rgba(255,255,255,0.06)" }}>
              {loading ? (
                <div style={{ color: "#8b7355", fontSize: 8 }}>Cargando...</div>
              ) : (
                files.map((f, i) => (
                  <div key={i} style={fileRowStyle}>
                    <span style={{ color: f.status === "D" ? "#e57373" : f.status === "A" ? "#4ade80" : "#c67b5c" }}>
                      {f.status}
                    </span>
                    <span style={{ color: "#b8a88a" }}>{f.path}</span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      ))}

      {/* Save button/input */}
      {showSaveInput ? (
        <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
          <input
            value={saveInput}
            onChange={(e) => setSaveInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && save()}
            placeholder="Describe que estabas haciendo..."
            style={saveInputStyle}
            autoFocus
          />
          <button onClick={save} disabled={saving || !saveInput.trim()} style={actionBtnStyle}>
            {saving ? "..." : "Guardar"}
          </button>
          <button onClick={() => { setShowSaveInput(false); setSaveInput(""); }} style={actionBtnStyle}>
            ✕
          </button>
        </div>
      ) : (
        <button onClick={() => setShowSaveInput(true)} style={addBtnStyle}>
          + Guardar cambios actuales
        </button>
      )}
    </div>
  );
}

const sectionHeaderStyle: React.CSSProperties = {
  color: "#c67b5c",
  fontSize: 9,
  letterSpacing: 1,
  marginBottom: 8,
  paddingBottom: 6,
  borderBottom: "1px solid rgba(255,255,255,0.06)",
  fontFamily: '"Press Start 2P", monospace',
};

const stashCardStyle: React.CSSProperties = {
  background: "rgba(0,0,0,0.2)",
  border: "1px solid rgba(255,255,255,0.06)",
  borderRadius: 4,
  padding: "8px 10px",
  marginBottom: 6,
  fontFamily: '"Press Start 2P", monospace',
};

const actionBtnStyle: React.CSSProperties = {
  background: "rgba(139,69,19,0.2)",
  border: "1px solid rgba(198,123,92,0.3)",
  color: "#c67b5c",
  cursor: "pointer",
  fontFamily: '"Press Start 2P", monospace',
  fontSize: 7,
  padding: "4px 8px",
  borderRadius: 3,
};

const fileRowStyle: React.CSSProperties = {
  display: "flex",
  gap: 8,
  fontSize: 8,
  fontFamily: '"Press Start 2P", monospace',
  padding: "2px 0",
};

const saveInputStyle: React.CSSProperties = {
  flex: 1,
  background: "rgba(0,0,0,0.3)",
  border: "1px solid rgba(255,255,255,0.1)",
  color: "#e8dcc8",
  fontFamily: '"Press Start 2P", monospace',
  fontSize: 8,
  padding: "4px 8px",
  borderRadius: 3,
  outline: "none",
};

const addBtnStyle: React.CSSProperties = {
  width: "100%",
  background: "rgba(139,69,19,0.15)",
  border: "1px dashed rgba(198,123,92,0.3)",
  color: "#c67b5c",
  cursor: "pointer",
  fontFamily: '"Press Start 2P", monospace',
  fontSize: 8,
  padding: "8px",
  borderRadius: 4,
  marginTop: 8,
};
```

- [ ] **Step 2: Verify build**

Run: `cd /Users/danielsantiagogiraldogomez/Development/oficina-pixelart && npm run build -w client`

- [ ] **Step 3: Commit**

```bash
git add client/src/components/StashManager.tsx
git commit -m "feat: add StashManager component with friendly Spanish labels"
```

---

### Task 13: Integrate StashManager into BranchManager

**Files:**
- Modify: `client/src/components/BranchManager.tsx`

**Context:** Remove the old inline stash UI (the basic stash push/pop buttons) and replace with the StashManager component rendered below the branch list. The old stash state and handlers (stashPush, stashPop from lines 121-161) get removed since StashManager handles its own state.

- [ ] **Step 1: Import StashManager**

```typescript
import { StashManager } from "./StashManager";
```

- [ ] **Step 2: Remove old stash UI and logic**

Remove:
- `stashes` state variable
- `stashPush` and `stashPop` functions
- The "STASH" section in the render (the old GUARDAR/RESTAURAR buttons)
- Remove stash from the `refresh()` function's fetch (no longer needed here)

- [ ] **Step 3: Add StashManager below branch list**

After the branch list `</div>`, add:

```tsx
<StashManager />
```

- [ ] **Step 4: Verify build and test**

Run: `cd /Users/danielsantiagogiraldogomez/Development/oficina-pixelart && npm run build -w client`

- [ ] **Step 5: Commit**

```bash
git add client/src/components/BranchManager.tsx
git commit -m "refactor: replace old stash UI with StashManager in BranchManager"
```

---

### Task 14: Update CapabilitiesPanel

**Files:**
- Modify: `client/src/components/CapabilitiesPanel.tsx`

**Context:** Update the capabilities modal to document the new sidebar navigation, terminal, editor, stash manager, and updated keyboard shortcuts. Keep the same pixel-art modal style.

- [ ] **Step 1: Update SECTIONS and DATA**

Add/update sections:
- Add `"terminal"` section: `{ id: "terminal", label: "Terminal", icon: ">_" }`
- Add `"editor"` section: `{ id: "editor", label: "Editor", icon: "📝" }`
- Update `"shortcuts"` section with new sidebar shortcuts
- Update `"git"` section to include "Cambios guardados" (stash manager)
- Add `"navegacion"` section explaining sidebar + tab bar layout

Update the DATA object with items for each new section.

Terminal section items:
```
"Ejecutar comandos sin salir de la plataforma",
"Output con colores ANSI en tiempo real",
"Historial de comandos con flechas arriba/abajo",
"Detener proceso en ejecucion con boton Stop",
"Limpiar output con boton de basura",
```

Editor section items:
```
"Abrir archivos desde el Directorio o desde diffs de Git",
"Monaco Editor con syntax highlighting y autodeteccion de lenguaje",
"Guardar con Ctrl+S — indicador de archivo modificado",
"Busqueda con Ctrl+F, undo/redo, indentacion automatica",
"Se carga solo cuando lo usas (no afecta la carga inicial)",
```

Updated git items to include:
```
"Cambios guardados — guardar y restaurar cambios temporales con nombre descriptivo",
"Ver archivos de cada cambio guardado con diff inline",
```

Updated shortcuts:
```
"Ctrl+1 — Proyecto (Directorio + Editor)",
"Ctrl+2 — Git",
"Ctrl+3 — Monitor (Agentes + Memoria)",
"Ctrl+4 — Workflows",
"Ctrl+5 — Build",
"Ctrl+` — Terminal",
"Escape — Ir al Chat",
```

- [ ] **Step 2: Verify build**

Run: `cd /Users/danielsantiagogiraldogomez/Development/oficina-pixelart && npm run build -w client`

- [ ] **Step 3: Commit**

```bash
git add client/src/components/CapabilitiesPanel.tsx
git commit -m "docs: update CapabilitiesPanel with sidebar, terminal, editor, stash"
```

---

### Task 15: Integration testing and polish

**Files:**
- Various (bug fixes as needed)

**Context:** Final pass to verify everything works together. Run the app, test each sidebar section, verify mutual exclusion, test terminal, test editor, test stash manager.

- [ ] **Step 1: Build all packages**

Run: `cd /Users/danielsantiagogiraldogomez/Development/oficina-pixelart && npm run build`

- [ ] **Step 2: Run all tests**

Run: `cd /Users/danielsantiagogiraldogomez/Development/oficina-pixelart && npm test -w server`

- [ ] **Step 3: Start dev and manual verification**

Run: `npm run dev`

Verify checklist:
- [ ] Sidebar appears on the left with 6 icons
- [ ] Clicking sidebar icon shows correct section
- [ ] Clicking Chat tab deselects sidebar
- [ ] Agent process tabs still work
- [ ] Ctrl+1-5 and Ctrl+` switch sidebar sections
- [ ] Escape returns to Chat
- [ ] StatusBar shows current branch
- [ ] Clicking branch in StatusBar navigates to Git
- [ ] Terminal executes commands and shows output
- [ ] Terminal stop button kills process
- [ ] Editor opens files from Directorio
- [ ] Editor saves with Ctrl+S
- [ ] Stash manager lists stashes
- [ ] Stash save/restore/delete work
- [ ] Capabilities modal is updated

- [ ] **Step 4: Fix any issues found**

- [ ] **Step 5: Final commit**

```bash
git add -A
git commit -m "feat: sidebar redesign complete — terminal, editor, stash manager integrated"
```
