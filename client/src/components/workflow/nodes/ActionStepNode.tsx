import { Handle, Position, type NodeProps, type Node } from "@xyflow/react";
import type { DataPort } from "../../../../../shared/src/workflow-types";
import {
  baseNodeStyle,
  nodeHeaderStyle,
  nodeTitleStyle,
  nodeFieldStyle,
  nodeLabelStyle,
  nodeInputStyle,
  nodeSelectStyle,
  handleStyle,
  portLabelStyle,
  NODE_ICONS,
  NODE_COLORS,
  STATUS_COLORS,
} from "../workflowStyles";

export interface ActionStepData extends Record<string, unknown> {
  label: string;
  action: string;
  command: string;
  inputs: DataPort[];
  outputs: DataPort[];
  status?: string;
  outputData?: Record<string, string>;
  readOnly?: boolean;
}

const ACTION_OPTIONS = ["run-command", "git-commit", "git-branch"] as const;

function dispatch(id: string, field: string, value: unknown) {
  window.dispatchEvent(
    new CustomEvent("workflow:node-update", { detail: { id, field, value } })
  );
}

export function ActionStepNode({ id, data }: NodeProps<Node<ActionStepData, "actionStep">>) {
  const status = data.status ?? "pending";
  const statusColor = STATUS_COLORS[status] ?? STATUS_COLORS.pending;
  const isRunning = status === "running";
  const inputs = data.inputs ?? [];
  const outputs = data.outputs ?? [];

  const borderColor = isRunning ? NODE_COLORS.cyan : statusColor;

  const nodeBorderStyle = {
    ...baseNodeStyle,
    border: `1px solid ${borderColor}`,
    boxShadow: isRunning ? `0 0 8px ${NODE_COLORS.cyan}55` : undefined,
  };

  return (
    <div style={nodeBorderStyle}>
      {/* Default dependency handles */}
      <Handle type="target" position={Position.Left} id="dep-in" style={{ ...handleStyle("left"), top: "50%" }} />
      <Handle type="source" position={Position.Right} id="dep-out" style={{ ...handleStyle("right"), top: "50%" }} />

      {/* Named input handles */}
      {inputs.map((port, i) => (
        <Handle
          key={`in-${port.name}`}
          type="target"
          position={Position.Left}
          id={`in-${port.name}`}
          style={{ ...handleStyle("left"), top: 100 + i * 20 }}
        />
      ))}

      {/* Named output handles */}
      {outputs.map((port, i) => (
        <Handle
          key={`out-${port.name}`}
          type="source"
          position={Position.Right}
          id={port.name}
          style={{ ...handleStyle("right"), top: 80 + i * 20 }}
        />
      ))}

      {/* Header */}
      <div style={nodeHeaderStyle}>
        <span style={{ fontSize: "var(--font-size-md)" }}>{NODE_ICONS.action}</span>
        <input
          style={{ ...nodeTitleStyle, background: "transparent", border: "none", outline: "none", width: "100%", fontFamily: "inherit" }}
          value={data.label}
          readOnly={data.readOnly}
          onChange={(e) => dispatch(id, "label", e.target.value)}
        />
        {isRunning && (
          <span
            style={{
              width: 8,
              height: 8,
              borderRadius: "50%",
              background: NODE_COLORS.cyan,
              animation: "pulse 1s infinite",
              flexShrink: 0,
            }}
          />
        )}
        <span
          style={{
            width: 8,
            height: 8,
            borderRadius: "50%",
            background: statusColor,
            flexShrink: 0,
          }}
        />
      </div>

      {/* Action selector */}
      <div style={nodeFieldStyle}>
        <span style={nodeLabelStyle}>Acción</span>
        <select
          style={nodeSelectStyle}
          value={data.action}
          disabled={data.readOnly}
          onChange={(e) => dispatch(id, "action", e.target.value)}
        >
          <option value="">— seleccionar —</option>
          {ACTION_OPTIONS.map((a) => (
            <option key={a} value={a}>{a}</option>
          ))}
        </select>
      </div>

      {/* Command */}
      <div style={nodeFieldStyle}>
        <span style={nodeLabelStyle}>Comando</span>
        <input
          style={nodeInputStyle}
          type="text"
          value={data.command}
          readOnly={data.readOnly}
          onChange={(e) => dispatch(id, "command", e.target.value)}
        />
      </div>

      {/* Port labels */}
      {inputs.length > 0 && (
        <div style={{ marginBottom: 4 }}>
          <span style={nodeLabelStyle}>Entradas</span>
          {inputs.map((port, i) => (
            <div key={port.name} style={{ ...portLabelStyle, position: "absolute", left: 14, top: 80 + i * 20 - 4 }}>
              {port.name}
            </div>
          ))}
        </div>
      )}

      {outputs.length > 0 && (
        <div>
          <span style={nodeLabelStyle}>Salidas</span>
          {outputs.map((port, i) => (
            <div key={port.name} style={{ ...portLabelStyle, position: "absolute", right: 14, top: 80 + i * 20 - 4, textAlign: "right" }}>
              {port.name}
            </div>
          ))}
        </div>
      )}

      {/* Output data display */}
      {data.outputData && Object.keys(data.outputData).length > 0 && (
        <div style={{ marginTop: 6, padding: "4px 6px", background: "rgba(0,0,0,0.4)", borderRadius: 3 }}>
          <span style={nodeLabelStyle}>Output</span>
          {Object.entries(data.outputData).map(([k, v]) => (
            <div key={k} style={{ fontSize: "var(--font-size-xs)", color: NODE_COLORS.textSecondary, fontFamily: "monospace" }}>
              {k}: {v}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
