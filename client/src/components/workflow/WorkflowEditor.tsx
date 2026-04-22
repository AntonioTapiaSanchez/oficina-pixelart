import { useState, useCallback, useEffect, useRef } from "react";
import {
  ReactFlow, Background, MiniMap, Controls, BackgroundVariant,
  addEdge, useNodesState, useEdgesState,
  type Connection, type Node, type Edge,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";

import { AgentStepNode } from "./nodes/AgentStepNode";
import { ActionStepNode } from "./nodes/ActionStepNode";
import { GateNode } from "./nodes/GateNode";
import { DataNode } from "./nodes/DataNode";
import { HttpRequestNode } from "./nodes/HttpRequestNode";
import { AnimatedEdge } from "./edges/AnimatedEdge";
import { WorkflowYamlPanel } from "./WorkflowYamlPanel";
import { parseToFlow, serializeToYaml, wouldCreateCycle } from "./workflowConverter";
import { NODE_COLORS, CANVAS_BG_COLOR, CANVAS_DOT_COLOR } from "./workflowStyles";

// ─── Type registrations (must be defined outside component) ─────────────────

const nodeTypes = { agent: AgentStepNode, action: ActionStepNode, gate: GateNode, data: DataNode, "http-request": HttpRequestNode };
const edgeTypes = { animated: AnimatedEdge };

// ─── Styles ─────────────────────────────────────────────────────────────────

const toolbarStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  padding: "6px 12px",
  background: NODE_COLORS.bg,
  borderBottom: `1px solid ${NODE_COLORS.border}`,
  fontSize: "var(--font-size-xs)",
  color: NODE_COLORS.text,
  flexShrink: 0,
};

const toolbarBtnStyle: React.CSSProperties = {
  background: "transparent",
  border: `1px solid ${NODE_COLORS.border}`,
  borderRadius: 3,
  padding: "4px 10px",
  fontSize: "var(--font-size-xs)",
  color: NODE_COLORS.text,
  cursor: "pointer",
  whiteSpace: "nowrap",
};

const nameInputStyle: React.CSSProperties = {
  background: "transparent",
  border: `1px solid ${NODE_COLORS.border}`,
  borderRadius: 3,
  padding: "4px 10px",
  fontSize: "var(--font-size-sm)",
  color: NODE_COLORS.text,
  outline: "none",
  width: 200,
};

const dropdownStyle: React.CSSProperties = {
  position: "absolute",
  top: "100%",
  left: 0,
  marginTop: 4,
  background: NODE_COLORS.bg,
  border: `1px solid ${NODE_COLORS.border}`,
  borderRadius: 4,
  zIndex: 100,
  minWidth: 160,
  boxShadow: "0 4px 12px rgba(0,0,0,0.5)",
};

const dropdownItemStyle: React.CSSProperties = {
  padding: "6px 12px",
  cursor: "pointer",
  fontSize: "var(--font-size-xs)",
  color: NODE_COLORS.text,
  whiteSpace: "nowrap",
};

// ─── Props ──────────────────────────────────────────────────────────────────

interface Props {
  filename?: string;
  onClose: () => void;
  executionId?: string;
}

// ─── Component ──────────────────────────────────────────────────────────────

export function WorkflowEditor({ filename, onClose, executionId }: Props) {
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([] as Node[]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([] as Edge[]);
  const [meta, setMeta] = useState({ name: "Nuevo Workflow", description: "", trigger: "manual", variables: {} as Record<string, string> });
  const [showYaml, setShowYaml] = useState(false);
  const [yamlContent, setYamlContent] = useState("");
  const [yamlError, setYamlError] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState("");
  const [isExecutionMode, setIsExecutionMode] = useState(!!executionId);
  const [availableAgents, setAvailableAgents] = useState<string[]>([]);
  const [addDropdownOpen, setAddDropdownOpen] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

  const nodeIdCounter = useRef(1);
  const yamlSourceRef = useRef(false);
  const initialLoadRef = useRef(true);

  const baseUrl = ``;

  // ─── Effect: Load existing workflow ─────────────────────────────────────

  useEffect(() => {
    if (!filename) return;

    fetch(`${baseUrl}/api/workflows/file/${filename}`)
      .then((r) => r.json())
      .then((data: { content: string }) => {
        const result = parseToFlow(data.content);
        setNodes(result.nodes);
        setEdges(result.edges);
        setMeta(result.workflowMeta);
        setYamlContent(data.content);

        // Set counter past existing node ids
        const maxNum = result.nodes.reduce((max, n) => {
          const m = n.id.match(/\d+$/);
          return m ? Math.max(max, parseInt(m[0], 10)) : max;
        }, 0);
        nodeIdCounter.current = maxNum + 1;
      })
      .catch((err) => console.error("Failed to load workflow:", err));
  }, [filename, baseUrl, setNodes, setEdges]);

  // ─── Effect: Fetch available agents ─────────────────────────────────────

  useEffect(() => {
    fetch(`${baseUrl}/api/agents`)
      .then((r) => r.json())
      .then((data: Array<{ name: string }>) => {
        setAvailableAgents(data.map((a) => a.name));
      })
      .catch((err) => console.error("Failed to fetch agents:", err));
  }, [baseUrl]);

  // ─── Effect: Listen for node updates ────────────────────────────────────

  useEffect(() => {
    function handler(e: Event) {
      const { id, field, value } = (e as CustomEvent).detail;
      setNodes((nds) =>
        nds.map((n) =>
          n.id === id ? { ...n, data: { ...n.data, [field]: value } } : n
        )
      );
    }
    window.addEventListener("workflow:node-update", handler);
    return () => window.removeEventListener("workflow:node-update", handler);
  }, [setNodes]);

  // ─── Effect: Sync YAML from canvas ──────────────────────────────────────

  useEffect(() => {
    if (isExecutionMode) return;
    if (yamlSourceRef.current) {
      yamlSourceRef.current = false;
      return;
    }
    if (nodes.length === 0 && edges.length === 0) return;

    try {
      const yml = serializeToYaml(nodes, edges, meta);
      setYamlContent(yml);
      setYamlError("");
      // Mark as dirty (skip initial load)
      if (!initialLoadRef.current) {
        setHasUnsavedChanges(true);
      }
      initialLoadRef.current = false;
    } catch {
      // ignore serialization errors from partial state
    }
  }, [nodes, edges, meta, isExecutionMode]);

  // ─── Effect: Live execution status ──────────────────────────────────────

  useEffect(() => {
    if (!isExecutionMode) return;

    const onStepStarted = (e: Event) => {
      const { stepId } = (e as CustomEvent).detail;
      setNodes(nds => nds.map(n =>
        n.id === stepId ? { ...n, data: { ...n.data, status: "running" } } : n
      ));
    };

    const onStepCompleted = (e: Event) => {
      const { stepId, status } = (e as CustomEvent).detail;
      setNodes(nds => nds.map(n =>
        n.id === stepId ? { ...n, data: { ...n.data, status: status || "completed" } } : n
      ));
      setEdges(eds => eds.map(e =>
        e.source === stepId ? { ...e, data: { ...e.data, completed: true } } : e
      ));
    };

    const onStepData = (e: Event) => {
      const { stepId, data: stepData } = (e as CustomEvent).detail;
      setNodes(nds => nds.map(n =>
        n.id === stepId ? { ...n, data: { ...n.data, outputData: stepData } } : n
      ));
    };

    const onGateWaiting = (e: Event) => {
      const { stepId } = (e as CustomEvent).detail;
      setNodes(nds => nds.map(n =>
        n.id === stepId ? { ...n, data: { ...n.data, status: "gate-waiting" } } : n
      ));
    };

    const onWorkflowCompleted = () => {
      setSaveMsg("Workflow completado");
      setTimeout(() => setSaveMsg(""), 3000);
    };

    const onWorkflowFailed = (e: Event) => {
      const { stepId } = (e as CustomEvent).detail;
      setNodes(nds => nds.map(n =>
        n.id === stepId ? { ...n, data: { ...n.data, status: "failed" } } : n
      ));
      setSaveMsg("Workflow falló");
    };

    window.addEventListener("workflow:step-started", onStepStarted);
    window.addEventListener("workflow:step-completed", onStepCompleted);
    window.addEventListener("workflow:step-data", onStepData);
    window.addEventListener("workflow:gate-waiting", onGateWaiting);
    window.addEventListener("workflow:completed", onWorkflowCompleted);
    window.addEventListener("workflow:failed", onWorkflowFailed);

    return () => {
      window.removeEventListener("workflow:step-started", onStepStarted);
      window.removeEventListener("workflow:step-completed", onStepCompleted);
      window.removeEventListener("workflow:step-data", onStepData);
      window.removeEventListener("workflow:gate-waiting", onGateWaiting);
      window.removeEventListener("workflow:completed", onWorkflowCompleted);
      window.removeEventListener("workflow:failed", onWorkflowFailed);
    };
  }, [isExecutionMode, setNodes, setEdges]);

  // ─── Callbacks ──────────────────────────────────────────────────────────

  const onConnect = useCallback(
    (conn: Connection) => {
      if (wouldCreateCycle(edges, conn.source!, conn.target!)) {
        setSaveMsg("No se puede conectar: crearía un ciclo");
        setTimeout(() => setSaveMsg(""), 3000);
        return;
      }
      setEdges((eds) => addEdge({ ...conn, type: "animated" }, eds));
    },
    [edges, setEdges]
  );

  const isValidConnection = useCallback(
    (conn: Connection | Edge) => {
      return !wouldCreateCycle(edges, conn.source!, conn.target!);
    },
    [edges]
  );

  const addNode = useCallback(
    (type: string) => {
      const id = `${type}_${nodeIdCounter.current++}`;
      const x = 100 + Math.random() * 300;
      const y = 100 + Math.random() * 200;

      let data: Record<string, unknown>;
      switch (type) {
        case "agent":
          data = { label: id, agent: "", prompt: "", inputs: [], outputs: [] };
          break;
        case "action":
          data = { label: id, action: "", command: "", inputs: [], outputs: [] };
          break;
        case "gate":
          data = { label: id, gateType: "approval", message: "" };
          break;
        case "data":
          data = { label: id, fields: [] };
          break;
        case "http-request":
          data = { label: id, method: "GET", url: "", headers: "", body: "", inputs: [], outputs: [] };
          break;
        default:
          data = { label: id };
      }

      const newNode: Node = { id, type, position: { x, y }, data };
      setNodes((nds) => [...nds, newNode]);
      setAddDropdownOpen(false);
    },
    [setNodes]
  );

  const save = useCallback(async () => {
    setSaving(true);
    try {
      const yml = serializeToYaml(nodes, edges, meta);
      const fname = filename ?? `${meta.name.replace(/\s+/g, "-").toLowerCase()}.yaml`;
      const res = await fetch(`${baseUrl}/api/workflows/save`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filename: fname, content: yml }),
      });
      if (!res.ok) throw new Error(await res.text());
      setSaveMsg("Guardado");
      setHasUnsavedChanges(false);
      setTimeout(() => setSaveMsg(""), 2000);
    } catch (err) {
      setSaveMsg(`Error: ${err}`);
      setTimeout(() => setSaveMsg(""), 4000);
    } finally {
      setSaving(false);
    }
  }, [nodes, edges, meta, filename, baseUrl]);

  const execute = useCallback(async () => {
    // Save first
    await save();

    try {
      // Collect variables from data nodes (fields use key/value, not name/value)
      const variables: Record<string, string> = {};
      for (const node of nodes) {
        if (node.type === "data") {
          const fields = (node.data.fields as Array<{ key: string; value?: string }>) ?? [];
          for (const field of fields) {
            if (field.key) {
              variables[field.key] = field.value ?? "";
            }
          }
        }
      }

      const fname = filename ?? `${meta.name.replace(/\s+/g, "-").toLowerCase()}.yaml`;
      const res = await fetch(`${baseUrl}/api/workflows/run`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filename: fname, variables }),
      });
      if (!res.ok) throw new Error(await res.text());
      setIsExecutionMode(true);
      setSaveMsg("Ejecutando...");
      setTimeout(() => setSaveMsg(""), 3000);
    } catch (err) {
      setSaveMsg(`Error: ${err}`);
      setTimeout(() => setSaveMsg(""), 4000);
    }
  }, [save, nodes, meta, filename, baseUrl]);

  const onYamlChange = useCallback(
    (content: string) => {
      yamlSourceRef.current = true;
      try {
        const result = parseToFlow(content);
        setNodes(result.nodes);
        setEdges(result.edges);
        setMeta(result.workflowMeta);
        setYamlContent(content);
        setYamlError("");
      } catch (err) {
        setYamlContent(content);
        setYamlError(String(err));
      }
    },
    [setNodes, setEdges]
  );

  // ─── Inject availableAgents into agent nodes ───────────────────────────

  const nodesWithAgents = nodes.map((n) =>
    n.type === "agent"
      ? { ...n, data: { ...n.data, availableAgents } }
      : n
  );

  // ─── Render ─────────────────────────────────────────────────────────────

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: CANVAS_BG_COLOR }}>
      {/* Toolbar */}
      <div style={toolbarStyle}>
        <button style={toolbarBtnStyle} onClick={() => {
          if (hasUnsavedChanges) {
            if (confirm("Tienes cambios sin guardar. ¿Descartar y salir?")) onClose();
          } else {
            onClose();
          }
        }}>
          &larr; Volver
        </button>

        <input
          style={nameInputStyle}
          value={meta.name}
          readOnly={isExecutionMode}
          onChange={(e) => setMeta((m) => ({ ...m, name: e.target.value }))}
          placeholder="Nombre del workflow"
        />

        <div style={{ flex: 1 }} />

        {!isExecutionMode && (
          <>
            {/* Add node dropdown */}
            <div style={{ position: "relative" }}>
              <button
                style={toolbarBtnStyle}
                onClick={() => setAddDropdownOpen((o) => !o)}
              >
                +
              </button>
              {addDropdownOpen && (
                <div style={dropdownStyle}>
                  <div style={dropdownItemStyle} onClick={() => addNode("agent")}>
                    &#x1F916; Agent Step
                  </div>
                  <div style={dropdownItemStyle} onClick={() => addNode("action")}>
                    &#x26A1; Action Step
                  </div>
                  <div style={dropdownItemStyle} onClick={() => addNode("gate")}>
                    &#x1F6A6; Gate
                  </div>
                  <div style={dropdownItemStyle} onClick={() => addNode("data")}>
                    &#x1F4E6; Datos
                  </div>
                  <div style={dropdownItemStyle} onClick={() => addNode("http-request")}>
                    &#x26A1; HTTP Request
                  </div>
                </div>
              )}
            </div>

            <button style={toolbarBtnStyle} onClick={save} disabled={saving}>
              {saving ? "Guardando..." : "Guardar"}
            </button>
            <button
              style={{ ...toolbarBtnStyle, background: NODE_COLORS.green, borderColor: NODE_COLORS.green }}
              onClick={execute}
            >
              Ejecutar
            </button>
          </>
        )}

        {isExecutionMode && (
          <button style={toolbarBtnStyle} onClick={() => setIsExecutionMode(false)}>
            Volver a editar
          </button>
        )}

        <button
          style={{
            ...toolbarBtnStyle,
            ...(showYaml ? { background: NODE_COLORS.cyan + "33", borderColor: NODE_COLORS.cyan } : {}),
          }}
          onClick={() => setShowYaml((v) => !v)}
        >
          YAML
        </button>

        {saveMsg && (
          <span style={{ fontSize: "var(--font-size-xs)", color: NODE_COLORS.cyan, marginLeft: 8 }}>
            {saveMsg}
          </span>
        )}
      </div>

      {/* Canvas area */}
      <div style={{ flex: 1, display: "flex", overflow: "hidden" }}>
        <div style={{ flex: 1 }}>
          <ReactFlow
            nodes={nodesWithAgents}
            edges={edges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            isValidConnection={isValidConnection}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            snapToGrid
            snapGrid={[20, 20]}
            fitView
            nodesDraggable={!isExecutionMode}
            nodesConnectable={!isExecutionMode}
            style={{ width: "100%", height: "100%" }}
          >
            <Background variant={BackgroundVariant.Dots} color={CANVAS_DOT_COLOR} gap={20} size={1} />
            <MiniMap
              style={{ background: NODE_COLORS.bg, border: `1px solid ${NODE_COLORS.border}` }}
              maskColor="rgba(0,0,0,0.4)"
              nodeColor={(n) => {
                if (n.type === "agent") return NODE_COLORS.cyan;
                if (n.type === "action") return NODE_COLORS.accent;
                if (n.type === "gate") return NODE_COLORS.gold;
                if (n.type === "data") return NODE_COLORS.green;
                if (n.type === "http-request") return NODE_COLORS.accent;
                return NODE_COLORS.text;
              }}
            />
            <Controls
              style={{ background: NODE_COLORS.bg, border: `1px solid ${NODE_COLORS.border}`, borderRadius: 4 }}
            />
          </ReactFlow>
        </div>

        {showYaml && (
          <div style={{ width: 360, flexShrink: 0 }}>
            <WorkflowYamlPanel
              yamlContent={yamlContent}
              onChange={onYamlChange}
              error={yamlError || undefined}
            />
          </div>
        )}
      </div>
    </div>
  );
}
