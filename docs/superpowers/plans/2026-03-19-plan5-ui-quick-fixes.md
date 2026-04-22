# UI Quick Fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix 4 UX issues: add project button, branch list readability, commit history with diffs, and typography/contrast improvements.

**Architecture:** Modify existing components (ProjectDashboard, BranchManager, CommitHistory) and add one new server endpoint. Apply global CSS variables for typography.

**Tech Stack:** React 19, TypeScript, Express 5, CSS variables

**Spec:** `docs/superpowers/specs/2026-03-19-ui-fixes-workflow-editor-design.md` (Section 1)

---

## File Structure

```
client/src/
  index.css                         — ADD CSS variables for typography/colors
  components/
    ProjectDashboard.tsx             — MODIFY: add "+" card with input
    BranchManager.tsx                — MODIFY: improve row layout, add delete, hover actions
    CommitHistory.tsx                — MODIFY: expandable rows with diff display

server/src/
  routes.ts                         — MODIFY: add GET /api/git/diff/:hash, extend POST /api/git/branch with delete action
```

---

### Task 1: CSS Variables for Typography and Contrast

**Files:**
- Modify: `client/src/styles/global.css`

- [ ] **Step 1: Add CSS variables to :root**

In `client/src/styles/global.css`, add a `:root` block before the existing `*` selector (before line 3). The file currently has `*`, `body`, `#root`, and `@keyframes pulse` blocks — insert the `:root` block right after the font import:

```css
:root {
  /* Oficina typography */
  --oficina-font-base: 14px;
  --oficina-font-small: 12px;
  --oficina-font-xs: 10px;
  --oficina-font-mono: "JetBrains Mono", "Fira Code", "Consolas", monospace;

  /* Oficina colors — high contrast on dark backgrounds */
  --oficina-text-primary: #e8dcc8;
  --oficina-text-secondary: #b8a88a;
  --oficina-text-muted: #8b7355;
  --oficina-text-accent: #c67b5c;
  --oficina-bg-card: #2a2a3e;
  --oficina-bg-deep: #1e1e2e;
  --oficina-border: #3a3a4a;
  --oficina-badge-bg: rgba(0, 0, 0, 0.3);
}
```

- [ ] **Step 2: Verify dev server loads changes**

Run: `cd /Users/danielsantiagogiraldogomez/Development/oficina-pixelart && npm run dev`
Expected: App starts without errors, no visual regressions (variables are just defined, not yet consumed)

- [ ] **Step 3: Commit**

```bash
git add client/src/styles/global.css
git commit -m "feat: add CSS variables for typography and contrast"
```

---

### Task 2: Add Project Button in ProjectDashboard

**Files:**
- Modify: `client/src/components/ProjectDashboard.tsx`

- [ ] **Step 1: Add state for "adding" mode and input**

After the `projects` useState (the component already has a `fetchProjects` function defined at line 17 that fetches from `/api/projects`), add:

```typescript
const [adding, setAdding] = useState(false);
const [newPath, setNewPath] = useState("");
const [addError, setAddError] = useState("");

const addProject = async () => {
  const path = newPath.trim();
  if (!path) return;
  setAddError("");
  try {
    const res = await fetch(`http://localhost:${SERVER_PORT}/api/connect`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path }),
    });
    if (!res.ok) {
      const d = await res.json();
      setAddError(d.error || "Error conectando proyecto");
      return;
    }
    setNewPath("");
    setAdding(false);
    fetchProjects();
  } catch {
    setAddError("Error de red");
  }
};
```

- [ ] **Step 2: Add the "+" card after the project list**

Inside the `<div style={gridStyle}>`, after the `projects.map(...)` block (line 44), add the AddProjectCard:

```tsx
{/* Add project card */}
{adding ? (
  <div style={{ ...cardStyle, border: "2px dashed #53d8fb", display: "flex", flexDirection: "column", gap: 12, justifyContent: "center" }}>
    <span style={{ color: "#53d8fb", fontSize: 12, textAlign: "center" }}>Ruta del proyecto</span>
    <input
      value={newPath}
      onChange={(e) => setNewPath(e.target.value)}
      onKeyDown={(e) => { if (e.key === "Enter") addProject(); if (e.key === "Escape") setAdding(false); }}
      placeholder="/ruta/al/proyecto..."
      autoFocus
      style={{
        background: "#1e1e2e",
        border: "1px solid #3a3a4a",
        borderRadius: 4,
        color: "var(--oficina-text-primary, #e8dcc8)",
        padding: "8px 12px",
        fontSize: "var(--oficina-font-base, 14px)",
        fontFamily: "var(--oficina-font-mono)",
        outline: "none",
        width: "100%",
        boxSizing: "border-box",
      }}
    />
    {addError && <span style={{ color: "#c17070", fontSize: 11 }}>{addError}</span>}
    <div style={{ display: "flex", gap: 8, justifyContent: "center" }}>
      <button
        onClick={addProject}
        style={{ background: "#2e6b4a", color: "#fff", border: "none", borderRadius: 4, padding: "6px 16px", cursor: "pointer", fontSize: 12 }}
      >
        Conectar
      </button>
      <button
        onClick={() => { setAdding(false); setNewPath(""); setAddError(""); }}
        style={{ background: "#3a3a4a", color: "#b8a88a", border: "none", borderRadius: 4, padding: "6px 16px", cursor: "pointer", fontSize: 12 }}
      >
        Cancelar
      </button>
    </div>
  </div>
) : (
  <div
    onClick={() => setAdding(true)}
    style={{
      ...cardStyle,
      border: "2px dashed #3a3a4a",
      display: "flex",
      flexDirection: "column",
      alignItems: "center",
      justifyContent: "center",
      cursor: "pointer",
      minHeight: 140,
      transition: "border-color 0.15s ease",
    }}
    onMouseEnter={(e) => { (e.currentTarget as HTMLDivElement).style.borderColor = "#53d8fb"; }}
    onMouseLeave={(e) => { (e.currentTarget as HTMLDivElement).style.borderColor = "#3a3a4a"; }}
  >
    <span style={{ fontSize: 32, color: "#53d8fb", marginBottom: 8 }}>+</span>
    <span style={{ color: "#b8a88a", fontSize: 12 }}>Agregar proyecto</span>
  </div>
)}
```

Also update the empty state: replace the entire `{projects.length === 0 ? (...) : (...)}` block so the grid always renders (even with 0 projects), and the add card is always the last item. The structure becomes:

```tsx
<div style={gridStyle}>
  {projects.map((project) => (
    <ProjectCard key={project.path} project={project} onClick={() => onSelectProject(project.path)} />
  ))}
  {/* Add card — always shown as last grid item */}
  {adding ? (
    <div style={{ ...cardStyle, border: "2px dashed #53d8fb", /* ... rest of adding form ... */ }}>
      {/* ... input + buttons from Step 2 above ... */}
    </div>
  ) : (
    <div onClick={() => setAdding(true)} style={{ /* ... + card from Step 2 above ... */ }}>
      <span style={{ fontSize: 32, color: "#53d8fb", marginBottom: 8 }}>+</span>
      <span style={{ color: "#b8a88a", fontSize: 12 }}>Agregar proyecto</span>
    </div>
  )}
</div>
```

Remove the previous `{projects.length === 0 ? <p>...</p> : <div>...</div>}` conditional — the grid now always renders, showing the add card even when empty.

- [ ] **Step 3: Test manually**

1. Open the app with no project connected → should see "+" card
2. Click "+" → input field appears
3. Type a valid project path → click Conectar → project appears in list
4. Type invalid path → should show error
5. Press Escape → cancel

- [ ] **Step 4: Commit**

```bash
git add client/src/components/ProjectDashboard.tsx
git commit -m "feat: add project button in ProjectDashboard"
```

---

### Task 3: Branch List Improvements

**Files:**
- Modify: `client/src/components/BranchManager.tsx`
- Modify: `server/src/routes.ts` (add delete action)

- [ ] **Step 1: Add delete action to server route**

In `server/src/routes.ts`, find the `POST /api/git/branch` handler (search for `router.post("/api/git/branch"`). Update the if/else block to add `action === "delete"` support:

```typescript
router.post("/api/git/branch", async (req, res) => {
  const state = getState();
  if (!state) { res.status(400).json({ error: "No project connected" }); return; }
  const { name, action } = req.body;
  if (!/^[a-zA-Z0-9\-_./]+$/.test(name)) { res.status(400).json({ error: "Invalid branch name" }); return; }
  try {
    const { execFileSync } = await import("child_process");
    if (action === "create") execFileSync("git", ["checkout", "-b", name], { cwd: state.path, encoding: "utf-8" });
    else if (action === "delete") execFileSync("git", ["branch", "-d", name], { cwd: state.path, encoding: "utf-8" });
    else execFileSync("git", ["checkout", name], { cwd: state.path, encoding: "utf-8" });
    res.json({ ok: true });
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});
```

- [ ] **Step 2: Fix branch list API to return structured objects**

The current `GET /api/git/branches` endpoint (search for `router.get("/api/git/branches"`) returns branches as a plain string array. Update to return objects with `{name, current}` shape. **Important:** This changes the response shape — the BranchManager rewrite in Step 3 expects `branches` to be `Array<{name: string, current: boolean}>` instead of `string[]`. Also include stashes in the response:

```typescript
router.get("/api/git/branches", async (_req, res) => {
  const state = getState();
  if (!state) { res.status(400).json({ error: "No project connected" }); return; }
  try {
    const { execSync } = await import("child_process");
    const current = execSync("git branch --show-current", { cwd: state.path, encoding: "utf-8" }).trim();
    const all = execSync("git branch --format='%(refname:short)'", { cwd: state.path, encoding: "utf-8" })
      .trim().split("\n").filter(Boolean);
    const branches = all.map((name: string) => ({ name, current: name === current }));
    // Stashes
    let stashes: { index: number; message: string }[] = [];
    try {
      const stashList = execSync("git stash list", { cwd: state.path, encoding: "utf-8" }).trim();
      if (stashList) {
        stashes = stashList.split("\n").map((line: string, i: number) => ({
          index: i,
          message: line.replace(/^stash@\{\d+\}:\s*/, ""),
        }));
      }
    } catch { /* no stashes */ }
    res.json({ current, branches, stashes });
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});
```

- [ ] **Step 3: Rewrite BranchManager UI with improved layout**

Replace the branch list section in `BranchManager.tsx` (the `{/* Branch list */}` section, lines 194-233) with:

```tsx
{/* Branch list */}
<div style={sectionStyle}>
  <div style={sectionHeaderStyle}>BRANCHES ({branches.length})</div>
  <div style={{ maxHeight: 220, overflowY: "auto" }}>
    {branches.length === 0 ? (
      <span style={mutedStyle}>Sin branches</span>
    ) : (
      branches.map((b) => (
        <div
          key={b.name}
          style={{
            ...branchRowStyle,
            background: b.current ? "rgba(46, 107, 74, 0.15)" : "transparent",
            borderLeft: b.current ? "3px solid #2e6b4a" : "3px solid transparent",
          }}
        >
          <span style={{
            color: b.current ? "var(--oficina-text-primary, #e8dcc8)" : "var(--oficina-text-secondary, #b8a88a)",
            fontSize: 11,
            flex: 1,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}>
            {b.name}
          </span>
          {b.current ? (
            <span style={{
              background: "#2e6b4a",
              color: "#fff",
              fontSize: 8,
              padding: "2px 6px",
              borderRadius: 3,
              whiteSpace: "nowrap",
            }}>
              ACTUAL
            </span>
          ) : (
            <div className="branch-actions" style={{ display: "flex", gap: 4, opacity: 0.7 }}>
              <button
                onClick={() => switchBranch(b.name)}
                disabled={loading}
                className="rpg-btn-beige"
                style={microBtnStyle}
                title="Cambiar a este branch"
              >
                CAMBIAR
              </button>
              <button
                onClick={() => mergeBranch(b.name)}
                disabled={loading}
                className="rpg-btn-brown"
                style={microBtnStyle}
                title={`Merge '${b.name}' en '${currentBranch}'`}
              >
                MERGE
              </button>
              <button
                onClick={() => deleteBranch(b.name)}
                disabled={loading}
                style={{ ...microBtnStyle, background: "#5a2a2a", color: "#c17070", border: "1px solid #8b3a3a", borderRadius: 2, cursor: "pointer" }}
                title="Eliminar branch"
              >
                ✕
              </button>
            </div>
          )}
        </div>
      ))
    )}
  </div>
</div>
```

- [ ] **Step 4: Add deleteBranch function**

After the `mergeBranch` function (line 105), add:

```typescript
const deleteBranch = async (name: string) => {
  if (!confirm(`Eliminar branch '${name}'?`)) return;
  setLoading(true);
  setError("");
  try {
    const res = await fetch(`http://localhost:${SERVER_PORT}/api/git/branch`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, action: "delete" }),
    });
    if (!res.ok) {
      const d = await res.json();
      setError(d.error || "Error eliminando branch");
    } else {
      await refresh();
    }
  } catch {
    setError("Error de red");
  }
  setLoading(false);
};
```

- [ ] **Step 5: Update branchRowStyle for better sizing**

Replace the `branchRowStyle` constant:

```typescript
const branchRowStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  padding: "6px 8px",
  borderRadius: 3,
  marginBottom: 2,
  transition: "background 0.1s ease",
};
```

- [ ] **Step 6: Test manually**

1. Open Estado → Branches tab
2. Should see branch names clearly, current branch highlighted with "ACTUAL" badge
3. Hover over non-current branch → see CAMBIAR, MERGE, ✕ buttons
4. Click ✕ → confirm dialog → branch deleted → list refreshes
5. Create a test branch → verify it appears in list

- [ ] **Step 7: Commit**

```bash
git add server/src/routes.ts client/src/components/BranchManager.tsx
git commit -m "feat: improve branch list with full names, actions, and delete support"
```

---

### Task 4: Commit History with Expandable Diffs

**Files:**
- Modify: `server/src/routes.ts` (add GET /api/git/diff/:hash)
- Modify: `client/src/components/CommitHistory.tsx`

- [ ] **Step 1: Add diff endpoint to server**

In `server/src/routes.ts`, after the `GET /api/git/log` route (search for `router.get("/api/git/log"`), add the new diff endpoint:

```typescript
router.get("/api/git/diff/:hash", async (req, res) => {
  const state = getState();
  if (!state) { res.status(400).json({ error: "No project connected" }); return; }
  const { hash } = req.params;
  if (!/^[a-f0-9]{4,40}$/.test(hash)) { res.status(400).json({ error: "Invalid hash" }); return; }
  try {
    const { execFileSync } = await import("child_process");
    const raw = execFileSync("git", ["diff-tree", "-p", "--no-commit-id", hash], {
      cwd: state.path, encoding: "utf-8", maxBuffer: 1024 * 1024,
    });

    const files: Array<{
      filename: string;
      status: string;
      additions: number;
      deletions: number;
      hunks: Array<{ header: string; lines: Array<{ type: string; content: string }> }>;
    }> = [];

    let currentFile: typeof files[0] | null = null;
    let currentHunk: typeof files[0]["hunks"][0] | null = null;

    for (const line of raw.split("\n")) {
      if (line.startsWith("diff --git")) {
        if (currentFile) files.push(currentFile);
        const match = line.match(/b\/(.+)$/);
        currentFile = {
          filename: match ? match[1] : "unknown",
          status: "M",
          additions: 0,
          deletions: 0,
          hunks: [],
        };
        currentHunk = null;
      } else if (line.startsWith("new file")) {
        if (currentFile) currentFile.status = "A";
      } else if (line.startsWith("deleted file")) {
        if (currentFile) currentFile.status = "D";
      } else if (line.startsWith("rename")) {
        if (currentFile) currentFile.status = "R";
      } else if (line.startsWith("@@") && currentFile) {
        currentHunk = { header: line, lines: [] };
        currentFile.hunks.push(currentHunk);
      } else if (currentHunk) {
        if (line.startsWith("+")) {
          currentHunk.lines.push({ type: "add", content: line.slice(1) });
          if (currentFile) currentFile.additions++;
        } else if (line.startsWith("-")) {
          currentHunk.lines.push({ type: "del", content: line.slice(1) });
          if (currentFile) currentFile.deletions++;
        } else if (line.startsWith(" ")) {
          currentHunk.lines.push({ type: "context", content: line.slice(1) });
        }
      }
    }
    if (currentFile) files.push(currentFile);

    res.json({ hash, files });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});
```

- [ ] **Step 2: Test the endpoint**

Run: `curl http://localhost:4800/api/git/diff/d315281`
Expected: JSON response with `hash` and `files` array containing filenames, status, hunks with lines.

- [ ] **Step 3: Rewrite CommitHistory with expandable rows**

Replace the entire `CommitHistory.tsx` file with:

```tsx
import { useState, useEffect } from "react";
import { SERVER_PORT } from "@oficina/shared";
import "./rpg-chat.css";

interface CommitEntry {
  hash: string;
  message: string;
  author: string;
  date: string;
}

interface DiffFile {
  filename: string;
  status: string;
  additions: number;
  deletions: number;
  hunks: Array<{ header: string; lines: Array<{ type: string; content: string }> }>;
}

export function CommitHistory() {
  const [commits, setCommits] = useState<CommitEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [expandedHash, setExpandedHash] = useState<string | null>(null);
  const [diffData, setDiffData] = useState<Record<string, DiffFile[]>>({});
  const [expandedFile, setExpandedFile] = useState<string | null>(null);

  const refresh = async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`http://localhost:${SERVER_PORT}/api/git/log?limit=30`);
      if (!res.ok) throw new Error("Error fetching log");
      const data = await res.json();
      setCommits(data.commits || []);
    } catch {
      setError("Error cargando historial");
    }
    setLoading(false);
  };

  useEffect(() => { refresh(); }, []);

  const toggleCommit = async (hash: string) => {
    if (expandedHash === hash) {
      setExpandedHash(null);
      return;
    }
    setExpandedHash(hash);
    setExpandedFile(null);
    if (!diffData[hash]) {
      try {
        const res = await fetch(`http://localhost:${SERVER_PORT}/api/git/diff/${hash}`);
        const data = await res.json();
        setDiffData((prev) => ({ ...prev, [hash]: data.files || [] }));
      } catch {
        setDiffData((prev) => ({ ...prev, [hash]: [] }));
      }
    }
  };

  const formatDate = (dateStr: string) => {
    try {
      const d = new Date(dateStr);
      return d.toLocaleDateString("es", { day: "2-digit", month: "short", year: "2-digit" });
    } catch { return dateStr; }
  };

  const statusIcon = (s: string) => {
    if (s === "A") return { symbol: "+", color: "#4ade80" };
    if (s === "D") return { symbol: "−", color: "#f87171" };
    if (s === "R") return { symbol: "→", color: "#53d8fb" };
    return { symbol: "~", color: "#fbbf24" };
  };

  return (
    <div style={{ padding: 8, fontFamily: '"Press Start 2P", monospace' }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
        <span style={{ color: "var(--oficina-text-muted, #8b7355)", fontSize: 8, letterSpacing: 2 }}>
          HISTORIAL ({commits.length})
        </span>
        <button onClick={refresh} disabled={loading} className="rpg-btn-beige" style={{ fontSize: 9, padding: "2px 8px", cursor: "pointer" }}>
          {loading ? "..." : "↻"}
        </button>
      </div>

      {error && (
        <div style={{ color: "#c17070", fontSize: 9, padding: "4px 8px", background: "rgba(139,58,58,0.15)", borderRadius: 2, marginBottom: 6 }}>
          {error}
        </div>
      )}

      <div style={{ display: "flex", flexDirection: "column", gap: 2, maxHeight: 500, overflowY: "auto" }}>
        {commits.map((c) => (
          <div key={c.hash}>
            {/* Commit row */}
            <div
              onClick={() => toggleCommit(c.hash)}
              style={{
                display: "flex", alignItems: "center", gap: 8,
                padding: "6px 8px", borderBottom: "1px solid #2a2a3a",
                cursor: "pointer",
                background: expandedHash === c.hash ? "rgba(83,216,251,0.06)" : "transparent",
              }}
            >
              <span style={{ color: expandedHash === c.hash ? "#53d8fb" : "#6a5a45", fontSize: 9, flexShrink: 0 }}>
                {expandedHash === c.hash ? "▼" : "▶"}
              </span>
              <span style={{ color: "var(--oficina-text-accent, #c67b5c)", fontSize: 10, fontFamily: "var(--oficina-font-mono)", flexShrink: 0 }}>
                {c.hash.slice(0, 7)}
              </span>
              <span style={{ color: "var(--oficina-text-primary, #e8dcc8)", fontSize: 10, flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={c.message}>
                {c.message}
              </span>
              <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", flexShrink: 0 }}>
                <span style={{ color: "var(--oficina-text-muted, #8b7355)", fontSize: 8 }}>{c.author.split(" ")[0]}</span>
                <span style={{ color: "#6a5a45", fontSize: 7 }}>{formatDate(c.date)}</span>
              </div>
            </div>

            {/* Expanded diff */}
            {expandedHash === c.hash && (
              <div style={{ padding: "8px 12px", background: "rgba(0,0,0,0.2)", borderBottom: "1px solid #2a2a3a" }}>
                {!diffData[c.hash] ? (
                  <span style={{ color: "var(--oficina-text-muted)", fontSize: 9 }}>Cargando diff...</span>
                ) : diffData[c.hash].length === 0 ? (
                  <span style={{ color: "var(--oficina-text-muted)", fontSize: 9 }}>Sin cambios</span>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                    {diffData[c.hash].map((file) => {
                      const si = statusIcon(file.status);
                      const fileKey = `${c.hash}:${file.filename}`;
                      const isExpanded = expandedFile === fileKey;
                      return (
                        <div key={file.filename}>
                          <div
                            onClick={(e) => { e.stopPropagation(); setExpandedFile(isExpanded ? null : fileKey); }}
                            style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer", padding: "3px 0" }}
                          >
                            <span style={{ color: si.color, fontSize: 10, fontWeight: "bold", width: 14, textAlign: "center" }}>{si.symbol}</span>
                            <span style={{ color: "var(--oficina-text-primary)", fontSize: 10, fontFamily: "var(--oficina-font-mono)", flex: 1 }}>
                              {file.filename}
                            </span>
                            <span style={{ color: "#4ade80", fontSize: 8 }}>+{file.additions}</span>
                            <span style={{ color: "#f87171", fontSize: 8 }}>−{file.deletions}</span>
                          </div>

                          {/* Inline diff */}
                          {isExpanded && file.hunks.length > 0 && (
                            <div style={{ marginLeft: 20, marginTop: 4, marginBottom: 8, fontFamily: "var(--oficina-font-mono)", fontSize: 9, overflowX: "auto", maxHeight: 300, overflowY: "auto" }}>
                              {file.hunks.map((hunk, hi) => (
                                <div key={hi}>
                                  <div style={{ color: "#53d8fb", fontSize: 8, padding: "2px 0", opacity: 0.7 }}>{hunk.header}</div>
                                  {hunk.lines.map((line, li) => (
                                    <div
                                      key={li}
                                      style={{
                                        color: line.type === "add" ? "#4ade80" : line.type === "del" ? "#f87171" : "var(--oficina-text-secondary)",
                                        background: line.type === "add" ? "rgba(74,222,128,0.08)" : line.type === "del" ? "rgba(248,113,113,0.08)" : "transparent",
                                        padding: "0 4px",
                                        whiteSpace: "pre",
                                      }}
                                    >
                                      {line.type === "add" ? "+" : line.type === "del" ? "-" : " "}{line.content}
                                    </div>
                                  ))}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
```

- [ ] **Step 4: Test manually**

1. Open Estado → Historial tab
2. Should see commits with hash, full message, author, date
3. Click a commit → expands showing files changed with status icons (+ green, ~ yellow, − red)
4. Click a file → shows inline diff with green additions, red deletions
5. Click the commit again → collapses

- [ ] **Step 5: Commit**

```bash
git add server/src/routes.ts client/src/components/CommitHistory.tsx
git commit -m "feat: expandable commit history with inline diffs"
```

---

### Task 5: Typography Updates in Existing Components

**Files:**
- Modify: `client/src/components/ProjectDashboard.tsx` (font sizes)
- Modify: `client/src/components/BranchManager.tsx` (font sizes)

- [ ] **Step 1: Update ProjectDashboard font sizes**

In `ProjectDashboard.tsx`, update these style constants:

- `cardPathStyle.fontSize`: 10 → 11
- `statLabelStyle.fontSize`: 9 → 10
- `statValueStyle.fontSize`: 14 → 15
- `workingLabelStyle.fontSize`: 9 → 10
- `emptyStyle.fontSize`: 14 → `var(--oficina-font-base, 14px)`

- [ ] **Step 2: Update BranchManager font sizes**

In `BranchManager.tsx`, update these style values:

- `sectionHeaderStyle.fontSize`: 8 → 10
- `inputStyle.fontSize`: 9 → 11
- `btnStyle.fontSize`: 8 → 10
- `microBtnStyle.fontSize`: 7 → 9
- `mutedStyle.fontSize`: 9 → 11
- Current branch name `fontSize`: 10 → 12

- [ ] **Step 3: Verify visually**

Run the app and check:
- Text is readable (not tiny)
- Colors have good contrast against dark background
- Labels are clearly visible

- [ ] **Step 4: Commit**

```bash
git add client/src/components/ProjectDashboard.tsx client/src/components/BranchManager.tsx
git commit -m "feat: improve typography sizes for readability across UI"
```
