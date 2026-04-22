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

export interface HttpRequestNodeData extends Record<string, unknown> {
  label: string;
  method: string;
  url: string;
  headers: string;
  body: string;
  inputs: DataPort[];
  outputs: DataPort[];
  status?: string;
  outputData?: Record<string, string>;
  readOnly?: boolean;
}

const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"] as const;
const BODY_METHODS = new Set(["POST", "PUT", "PATCH"]);

function dispatch(id: string, field: string, value: unknown) {
  window.dispatchEvent(
    new CustomEvent("workflow:node-update", { detail: { id, field, value } })
  );
}

export function HttpRequestNode({ id, data }: NodeProps<Node<HttpRequestNodeData, "httpRequest">>) {
  const status = data.status ?? "pending";
  const statusColor = STATUS_COLORS[status] ?? STATUS_COLORS.pending;
  const isRunning = status === "running";
  const inputs = data.inputs ?? [];
  const outputs = data.outputs ?? [];
  const method = data.method ?? "GET";

  const borderColor = isRunning ? NODE_COLORS.cyan : statusColor;

  const nodeBorderStyle = {
    ...baseNodeStyle,
    border: `1px solid ${borderColor}`,
    boxShadow: isRunning ? `0 0 8px ${NODE_COLORS.cyan}55` : undefined,
  };

  const textareaStyle: React.CSSProperties = {
    ...nodeInputStyle,
    resize: "vertical" as const,
    minHeight: 40,
    fontFamily: "monospace",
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
        <span style={{ fontSize: "var(--font-size-md)" }}>{NODE_ICONS["http-request"]}</span>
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

      {/* Method selector */}
      <div style={nodeFieldStyle}>
        <span style={nodeLabelStyle}>Método</span>
        <select
          style={nodeSelectStyle}
          value={method}
          disabled={data.readOnly}
          onChange={(e) => dispatch(id, "method", e.target.value)}
        >
          {HTTP_METHODS.map((m) => (
            <option key={m} value={m}>{m}</option>
          ))}
        </select>
      </div>

      {/* URL */}
      <div style={nodeFieldStyle}>
        <span style={nodeLabelStyle}>URL</span>
        <input
          style={nodeInputStyle}
          type="text"
          placeholder="https://api.example.com/{{variable}}"
          value={data.url ?? ""}
          readOnly={data.readOnly}
          onChange={(e) => dispatch(id, "url", e.target.value)}
        />
      </div>

      {/* Headers */}
      <div style={nodeFieldStyle}>
        <span style={nodeLabelStyle}>Headers</span>
        <textarea
          style={textareaStyle}
          placeholder={"Content-Type: application/json\nAuthorization: Bearer {{token}}"}
          value={data.headers ?? ""}
          readOnly={data.readOnly}
          onChange={(e) => dispatch(id, "headers", e.target.value)}
          rows={2}
        />
      </div>

      {/* Body (only for methods that support it) */}
      {BODY_METHODS.has(method) && (
        <div style={nodeFieldStyle}>
          <span style={nodeLabelStyle}>Body</span>
          <textarea
            style={textareaStyle}
            placeholder={'{"key": "{{value}}"}'}
            value={data.body ?? ""}
            readOnly={data.readOnly}
            onChange={(e) => dispatch(id, "body", e.target.value)}
            rows={3}
          />
        </div>
      )}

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
