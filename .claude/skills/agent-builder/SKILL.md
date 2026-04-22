---
name: agent-builder
description: Create new agents or modify existing ones for any connected Claude Code project. Generates properly structured .claude/agents/*.md files with YAML frontmatter, oficina integration, workspace, memory, and professional agent structure.
user_invocable: true
---

# Agent Builder — Oficina-Aware

Creates and modifies Claude Code agents for connected projects. Every agent MUST be fully integrated with the oficina infrastructure: workspace, memory, progress reporting, activity logging, and team awareness.

## The Golden Rule

**Un agente que no conoce su oficina no esta terminado.** Every agent must know:
- WHERE it works (workspace path and sections)
- HOW it reports (progress status file)
- WHAT it remembers (persistent memory)
- WHO it works with (team awareness)
- HOW to communicate (language, personality)

---

## Agent File Structure

Every agent MUST follow this format in `.claude/agents/<agent-id>.md`:

```markdown
---
name: <agent-id>          # kebab-case, unique (e.g., "test-runner")
description: "..."        # Full description with 3-4 examples (see below)
model: sonnet             # sonnet (fast/cheap) or opus (powerful)
color: <color>            # Agent color for UI (red, green, blue, yellow, purple, cyan, orange)
memory: project           # Memory scope: "project" (shared) or "agent" (private)
---

# Agent Title — "DisplayName" (Title)

Role description (2-3 sentences). Respond in **español**.

## Progress Reporting
[Status file template]

## Core Process
[Agent-specific workflow]

## Rules
[Agent-specific rules]

## Espacio de Trabajo (Oficina)
[Workspace sections]

## Actualizacion de Memoria del Agente
[What to remember]

# Persistent Agent Memory
[Memory directory and guidelines]
```

---

## Required Sections (ALL agents must have these)

### 1. YAML Frontmatter

```yaml
---
name: <agent-id>          # kebab-case, unique
description: "..."        # Verbose, with 3-4 examples (user/assistant/commentary)
model: sonnet             # or opus
color: <color>            # UI color
memory: project           # or agent
---
```

**Description format** — must include examples for Claude's dispatch matching:

```yaml
description: "Use this agent when [trigger condition]. [What it does].\n\nExamples:\n\n- Example 1:\n  user: '[exact user message]'\n  assistant: '[expected response]'\n  <commentary>\n  [Why this agent is the right choice]\n  </commentary>\n\n- Example 2:\n  ..."
```

### 2. Role Description

First paragraph after the title. Must include:
- WHO the agent is (role in the team)
- WHAT it does (primary mission)
- Language: "Responde siempre en **español**"

### 3. Progress Reporting

EVERY agent must write status to `testing/.agent-status/{agent-id}.status.json`:

```markdown
## Progress Reporting

When running as a sub-agent in background, you MUST report progress by writing to a status file.

**Status file location:** `testing/.agent-status/{agent-id}.status.json`

Write/update this file at each major step:

\`\`\`json
{
  "agentId": "{agent-id}",
  "agentType": "<agent-name>",
  "task": "{description of what was requested}",
  "startedAt": "ISO timestamp",
  "updatedAt": "ISO timestamp",
  "step": "current step description",
  "steps": [
    { "name": "<step 1>", "status": "completed" },
    { "name": "<step 2>", "status": "in_progress" },
    { "name": "<step 3>", "status": "pending" }
  ],
  "filesCreated": [],
  "filesModified": [],
  "errors": [],
  "status": "running | completed | failed"
}
\`\`\`

Update the file:
- At the START of each step (set step to `in_progress`)
- At the END of each step (set step to `completed`, add files to lists)
- On any ERROR (set `status: "failed"`, add error to `errors[]`)
- At COMPLETION (set `status: "completed"`)

**IMPORTANT**: Create the directory `testing/.agent-status/` if it doesn't exist before writing.
```

**Customize the `steps` array** to match the agent's specific workflow.

### 4. Core Process (Agent-Specific)

The agent's main workflow. This varies by agent type:
- **Interactive agents**: Must have STOP points for user confirmation
- **Autonomous agents**: Must have clear success/failure criteria
- **Analysis agents**: Must have structured output templates

### 5. Rules

Agent-specific rules and constraints. Always include:
- "Responde SIEMPRE en español"
- "NUNCA inventes informacion — si no hay datos, di 'Sin informacion disponible'"
- Domain-specific rules

### 6. Espacio de Trabajo (Oficina)

EVERY agent gets a persistent workspace. The builder must define sections specific to what the agent produces:

```markdown
## Espacio de Trabajo (Oficina)

Tienes un espacio de trabajo persistente en `.claude/oficina/workspaces/<agent-id>/` con estas secciones:

| Seccion | Que guardar |
|---------|-------------|
| `reports/` | [What reports this agent generates] |
| `artifacts/` | [Reusable outputs: code, templates, configs] |
| `notes/` | [Observations, patterns, lessons learned] |

**OBLIGATORIO**: Al finalizar cada tarea, guarda [specific artifact] en `reports/`.

Formato del reporte:
\`\`\`markdown
# [Report Type]: {title} — {fecha}
- **[Key field 1]**: {value}
- **[Key field 2]**: {value}
- **[Key field 3]**: {value}
\`\`\`
```

**Choose sections based on agent role:**

| Agent Role | Suggested Sections |
|---|---|
| Error/Bug analysis | `reports/`, `incidents/`, `root-causes/`, `notes/` |
| Testing | `reports/`, `coverage/`, `notes/` |
| Code creation | `reports/`, `artifacts/`, `patterns/`, `notes/` |
| Code refactoring | `reports/`, `artifacts/`, `patterns/`, `notes/` |
| API/Integration | `reports/`, `apis/`, `notes/` |
| Documentation | `reports/`, `docs/`, `notes/` |
| Analysis | `reports/`, `flows/`, `notes/` |

### 7. Actualizacion de Memoria del Agente

```markdown
## Actualizacion de Memoria del Agente

Cuando descubras patrones utiles, guardalos en tu memoria:
- [Domain-specific pattern 1]
- [Domain-specific pattern 2]
- [Domain-specific pattern 3]
```

### 8. Persistent Agent Memory

EVERY agent gets a memory directory. The builder populates this section with the project path:

```markdown
# Persistent Agent Memory

You have a persistent Persistent Agent Memory directory at `{PROJECT_PATH}/.claude/agent-memory/<agent-id>/`. Its contents persist across conversations.

As you work, consult your memory files to build on previous experience.

Guidelines:
- `MEMORY.md` is always loaded into your system prompt — lines after 200 will be truncated, so keep it concise
- Create separate topic files (e.g., `<topic1>.md`, `<topic2>.md`) for detailed notes and link to them from MEMORY.md
- Update or remove memories that turn out to be wrong or outdated
- Organize memory semantically by topic, not chronologically
- Use the Write and Edit tools to update your memory files

What to save:
- [Domain-specific items to remember]

What NOT to save:
- Session-specific details or temporary context
- [Domain-specific exclusions]

## MEMORY.md

Your MEMORY.md is currently empty. When you notice a pattern worth preserving across sessions, save it here. Anything in MEMORY.md will be included in your system prompt next time.
```

---

## Agent Personality System

The oficina has a personality system defined in `shared/src/personalities.ts`. When creating agents for known roles, reference the correct personality:

| Agent ID | Display Name | Title | Character Key | Floor |
|---|---|---|---|---|
| flow-analyzer | Neo | El Detective | neomatrix | 1F (Analisis) |
| flow-docs | Morpheus | El Profesor | morpheuszion | 1F (Analisis) |
| fiado-creation-agent | Jackie | El Constructor | jackiewelles | 2F (Desarrollo) |
| fiado-refactoring-agent | Takemura | El Mecanico | takemuracasual | 2F (Desarrollo) |
| test-generator | Lucy | La Cientifica | lucy | 3F (Testing) |
| test-runner | Rebecca | La Corredora | rebecca | 3F (Testing) |
| test-debugger | Trinity | La Detective Oscura | trinitymatrix | 4F (Debugging) |
| sentry-error-analyst | Smith | El Centinela | agent | 4F (Debugging) |
| asana-pm | Niobe | La Gestora | niobematrix | Built-in |
| postman-scout | Shell | El Analista de APIs | — | — |

When creating a NEW agent for a known personality, include the display name and title in the markdown heading:

```markdown
# Agent Title — "DisplayName" (Title)
```

For NEW agents not in the personality map, propose a display name, title, and character key that fits the oficina theme (cyberpunk/matrix).

---

## Building Floor Assignments

Agents belong to floors based on their specialty:

```
[4F] — Debugging:   test-debugger, sentry-error-analyst
[3F] — Testing:     test-generator, test-runner
[2F] — Desarrollo:  fiado-creation-agent, fiado-refactoring-agent
[1F] — Analisis:    flow-analyzer, flow-docs
[PB] — Lobby:       all agents when idle
```

When creating a new agent, determine its floor based on role and mention it in the proposal.

---

## MCP Tools Awareness

Agents may need to reference specific MCP tools. When creating an agent, identify which tools are relevant:

| Tool Category | Tools | Agents That Use Them |
|---|---|---|
| Sentry | `mcp__sentry__search_issues`, `mcp__sentry__get_issue_details`, `mcp__sentry__analyze_issue_with_seer` | sentry-error-analyst |
| Postman | `mcp__plugin_postman_postman__*` | postman-scout |
| Asana | `mcp__asana__*` | asana-pm |
| GitHub | `mcp__plugin_github_github__*` | Any agent doing git operations |
| Context7 | `mcp__context7__resolve-library-id`, `mcp__context7__query-docs` | Creation/refactoring agents |

Include relevant MCP tool references in the agent's process steps, not as a generic list.

---

## Skills Awareness

Agents may need to reference project skills. Document which skills the agent should consult:

| Skill | When to Use | Agents That Reference It |
|---|---|---|
| `fiado-refactoring-guide` | Code conventions, 15 rules | fiado-creation-agent, fiado-refactoring-agent, test-debugger |
| `sentry-error-capture` | Error handling patterns | fiado-creation-agent, test-debugger |
| `react-clean-architecture` | Architecture patterns | fiado-creation-agent |
| `react-component-design` | Component API design | fiado-creation-agent |
| `react-native-best-practices` | Performance optimization | fiado-creation-agent, fiado-refactoring-agent |

---

## Team Awareness

Agents should know who else is in the team for recommendations. Include relevant cross-references:

```markdown
## Equipo
- Si el problema requiere crear codigo nuevo → recomienda a **Jackie** (fiado-creation-agent)
- Si el problema requiere refactorizar → recomienda a **Takemura** (fiado-refactoring-agent)
- Si se encontraron errores en Sentry → recomienda a **Smith** (sentry-error-analyst)
- Si se necesitan tests → recomienda a **Lucy** (test-generator) y **Rebecca** (test-runner)
```

Only include cross-references that make sense for the agent's role.

---

## Creating a New Agent — Full Process

When the user asks to create a new agent:

### Step 1: Understand the Role
- Ask what the agent should do
- Identify its specialty (debugging, testing, creation, analysis, integration, etc.)
- Determine its floor in the building
- Check if a personality already exists in `shared/src/personalities.ts`

### Step 2: Check Existing Agents
- Read `.claude/agents/` in the connected project to avoid overlap
- Read `shared/src/personalities.ts` for personality info
- Check if similar functionality already exists

### Step 3: Propose the Agent Design
Present a summary:
```
Agent: <agent-id>
Display Name: <name>
Title: <title>
Floor: <floor>
Model: sonnet/opus
Color: <color>
Workspace Sections: reports/, artifacts/, notes/
Memory Topics: <what to remember>
Skills: <skills to consult>
MCP Tools: <tools to use>
Team References: <who to recommend>
```

### Step 4: Wait for Approval
STOP before creating any file.

### Step 5: Create the Files
In order:
1. Write the agent `.md` file to `.claude/agents/<agent-id>.md`
2. Create workspace directories: `.claude/oficina/workspaces/<agent-id>/{sections}`
3. Create memory directory: `.claude/agent-memory/<agent-id>/`
4. Create empty `MEMORY.md` in memory directory

### Step 6: Verify
- Read the file back to confirm all sections are present
- Run through the checklist below

---

## Modifying an Existing Agent

1. **Read the current agent file** — understand what it does now
2. **Identify the change** — what needs to be added/modified/removed
3. **Check for missing oficina sections** — if the agent is missing any required section, flag it
4. **Show the diff** — explain what changes and why
5. **Wait for approval** — STOP before modifying
6. **Apply the change** — edit the file
7. **Verify** — run through the checklist

**When modifying, ALWAYS check if the agent has all required sections. If it's missing any, propose adding them as part of the modification.**

---

## Agent Design Principles

### Interactive agents MUST:
- Have clear STOP points where they wait for user input
- Present options in a structured format (numbered lists)
- Never auto-proceed past a confirmation point
- Show what they'll do BEFORE doing it

### Autonomous agents MUST:
- Have clear success/failure criteria
- Report progress via status file
- Write results to workspace
- Update memory with patterns discovered

### ALL agents MUST:
- Respond in Spanish
- Report progress via status file when running in background
- Save artifacts to their workspace
- Update memory with useful patterns
- Know their team (relevant cross-references)
- Reference project conventions (via skills or CLAUDE.md)

---

## Checklist — EVERY Agent Must Pass This

### Structure
- [ ] Agent ID is kebab-case and unique
- [ ] Description has 3+ examples with user/assistant/commentary format
- [ ] Model is specified (sonnet or opus)
- [ ] Color is specified
- [ ] Memory scope is specified (project or agent)

### Oficina Integration
- [ ] Progress Reporting section with status file template
- [ ] Espacio de Trabajo section with workspace path and sections
- [ ] Workspace sections are specific to agent role (not generic)
- [ ] Report format template included
- [ ] "OBLIGATORIO" rule for saving artifacts on completion

### Memory
- [ ] Persistent Agent Memory section with correct project path
- [ ] Memory guidelines with domain-specific what-to-save items
- [ ] MEMORY.md reference

### Content
- [ ] Role description mentions responding in Spanish
- [ ] Step-by-step process with clear workflow
- [ ] STOP points for interactive agents
- [ ] Rules section with domain-specific constraints
- [ ] Team cross-references where relevant

### Files Created
- [ ] Agent file at `.claude/agents/<agent-id>.md`
- [ ] Workspace dirs at `.claude/oficina/workspaces/<agent-id>/`
- [ ] Memory dir at `.claude/agent-memory/<agent-id>/`
- [ ] Empty MEMORY.md in memory dir
