import { Handle, Position, type NodeProps, type Node } from "@xyflow/react";
import {
  baseNodeStyle,
  nodeHeaderStyle,
  nodeTitleStyle,
  nodeFieldStyle,
  nodeLabelStyle,
  nodeInputStyle,
  nodeSelectStyle,
  handleStyle,
  NODE_ICONS,
  NODE_COLORS,
  STATUS_COLORS,
} from "../workflowStyles";

export interface GateNodeData extends Record<string, unknown> {
  label: string;
  gateType: string;
  message: string;
  status?: string;
  readOnly?: boolean;
  onApprove?: () => void;
  onReject?: () => void;
}

const GATE_OPTIONS = ["approval", "test-pass", "auto"] as const;

function dispatch(id: string, field: string, value: unknown) {
  window.dispatchEvent(
    new CustomEvent("workflow:node-update", { detail: { id, field, value } })
  );
}

export function GateNode({ id, data }: NodeProps<Node<GateNodeData, "gate">>) {
  const status = data.status ?? "pending";
  const isWaiting = status === "gate-waiting";
  const statusColor = STATUS_COLORS[status] ?? STATUS_COLORS.pending;

  const borderColor = isWaiting ? NODE_COLORS.gold : statusColor;

  const nodeBorderStyle = {
    ...baseNodeStyle,
    border: `1px solid ${borderColor}`,
    boxShadow: isWaiting ? `0 0 10px ${NODE_COLORS.gold}66` : undefined,
  };

  return (
    <div style={nodeBorderStyle}>
      {/* Default dependency handles */}
      <Handle type="target" position={Position.Left} id="dep-in" style={handleStyle("left")} />
      <Handle type="source" position={Position.Right} id="dep-out" style={handleStyle("right")} />

      {/* Header */}
      <div style={nodeHeaderStyle}>
        <span style={{ fontSize: "var(--font-size-md)" }}>{NODE_ICONS.gate}</span>
        <input
          style={{ ...nodeTitleStyle, background: "transparent", border: "none", outline: "none", width: "100%", fontFamily: "inherit" }}
          value={data.label}
          readOnly={data.readOnly}
          onChange={(e) => dispatch(id, "label", e.target.value)}
        />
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

      {/* Gate type */}
      <div style={nodeFieldStyle}>
        <span style={nodeLabelStyle}>Tipo de Gate</span>
        <select
          style={nodeSelectStyle}
          value={data.gateType}
          disabled={data.readOnly}
          onChange={(e) => dispatch(id, "gateType", e.target.value)}
        >
          <option value="">— seleccionar —</option>
          {GATE_OPTIONS.map((g) => (
            <option key={g} value={g}>{g}</option>
          ))}
        </select>
      </div>

      {/* Message */}
      <div style={nodeFieldStyle}>
        <span style={nodeLabelStyle}>Mensaje</span>
        <input
          style={nodeInputStyle}
          type="text"
          value={data.message}
          readOnly={data.readOnly}
          onChange={(e) => dispatch(id, "message", e.target.value)}
        />
      </div>

      {/* Approve / Reject buttons when gate is waiting */}
      {isWaiting && (
        <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
          <button
            onClick={() => data.onApprove?.()}
            style={{
              flex: 1,
              padding: "4px 8px",
              background: "rgba(0,0,0,0.3)",
              border: `1px solid ${NODE_COLORS.green}`,
              borderRadius: 3,
              color: NODE_COLORS.green,
              fontSize: "var(--font-size-xs)",
              cursor: "pointer",
            }}
          >
            Aprobar
          </button>
          <button
            onClick={() => data.onReject?.()}
            style={{
              flex: 1,
              padding: "4px 8px",
              background: "rgba(0,0,0,0.3)",
              border: `1px solid ${NODE_COLORS.red}`,
              borderRadius: 3,
              color: NODE_COLORS.red,
              fontSize: "var(--font-size-xs)",
              cursor: "pointer",
            }}
          >
            Rechazar
          </button>
        </div>
      )}
    </div>
  );
}
