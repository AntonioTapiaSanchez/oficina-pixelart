# Workflows

Automated pipelines where users configure inputs and agents execute with those inputs.

## Concepts

- **DataNode**: Form that collects user inputs. No agent, no action. Uses `_meta.nodeType: "data"`.
- **GateNode**: Approval checkpoint. Pauses until user approves/rejects. Only has `gate:` block.
- **AgentNode**: Executes work. Must have `agent:` with a real agent ID from the project.
- **Variables**: `{{variableName}}` — resolved at runtime from workflow `variables:` block.
- **fileOverrides**: Engine modifies files before agent launch, restores after.

## YAML Format

```yaml
name: "Workflow Name"
description: "What this workflow does"
trigger: manual
variables:
  field1: "default value"
  field2: ""
steps:
  - id: datos
    _meta:
      nodeType: data
    outputs:
      - name: config
        description: "User configuration"

  - id: revisar
    depends_on: [datos]
    gate:
      type: approval
      message: "Review before running"

  - id: ejecutar
    agent: agent-name
    prompt: |
      Work with: field1={{field1}}, field2={{field2}}
    depends_on: [revisar]
    fileOverrides:
      - file: "e2e/helpers.ts"
        mappings:
          TEST_PHONE: field1
          TEST_ENV: field2
```

## fileOverrides

When an agent step needs to use workflow values that live in project files:

```yaml
fileOverrides:
  - file: "e2e/helpers.ts"        # relative to project root
    mappings:
      FILE_VAR: workflowVarKey    # variable in file → workflow variable
```

The engine:
1. Reads the file, finds each variable (supports `export const X = "val"`, `X: "val"`, etc.)
2. Replaces with workflow value + adds `// __WORKFLOW_OLD__ original` comment
3. Launches the agent
4. Restores original file contents after agent finishes

## Visual Editor

React Flow-based canvas at `WorkflowEditor.tsx`:
- Drag nodes, connect with edges
- Edit node properties inline
- YAML panel for manual editing (bidirectional sync)
- Dual mode: Editor / Execution monitor
- Auto-layout with dagre (LR direction)

## Creating via Chat

The CLI chat can create workflows using MCP tools:
1. Chat explores the codebase first (Read, Glob, Grep)
2. Asks user about inputs and structure
3. Presents design for approval
4. Creates with `createWorkflow` MCP tool

## Execution Flow

1. User clicks "Ejecutar" on a workflow
2. DataNodes auto-complete with workflow variables
3. GateNodes pause for user approval
4. AgentNodes launch via `agent-bridge.ts` which polls session status
5. `fileOverrides` applied before agent launch, restored after
6. Progress streamed to frontend via WebSocket events
