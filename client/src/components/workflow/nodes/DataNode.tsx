import { Handle, Position, type NodeProps, type Node } from "@xyflow/react";
import {
  baseNodeStyle,
  nodeHeaderStyle,
  nodeTitleStyle,
  nodeFieldStyle,
  nodeLabelStyle,
  nodeInputStyle,
  handleStyle,
  NODE_ICONS,
  NODE_COLORS,
} from "../workflowStyles";

export interface DataField {
  key: string;
  value: string;
}

export interface DataNodeData extends Record<string, unknown> {
  label: string;
  fields: DataField[];
  readOnly?: boolean;
}

function dispatch(id: string, field: string, value: unknown) {
  window.dispatchEvent(
    new CustomEvent("workflow:node-update", { detail: { id, field, value } })
  );
}

export function DataNode({ id, data }: NodeProps<Node<DataNodeData, "data">>) {
  const fields = data.fields ?? [];

  const nodeBorderStyle = {
    ...baseNodeStyle,
    border: `1px solid ${NODE_COLORS.cyan}`,
  };

  function updateField(index: number, key: string, value: string) {
    const updated = fields.map((f, i) =>
      i === index ? { ...f, [key]: value } : f
    );
    dispatch(id, "fields", updated);
  }

  function addField() {
    dispatch(id, "fields", [...fields, { key: "", value: "" }]);
  }

  function removeField(index: number) {
    dispatch(id, "fields", fields.filter((_, i) => i !== index));
  }

  return (
    <div style={nodeBorderStyle}>
      {/* Default dependency handle — for depends_on edges */}
      <Handle type="source" position={Position.Right} id="dep-out" style={{ ...handleStyle("right"), top: "50%" }} />

      {/* Named output handles — one per field */}
      {fields.map((field, i) => (
        <Handle
          key={`out-${field.key || i}`}
          type="source"
          position={Position.Right}
          id={`out-${field.key || `field-${i}`}`}
          style={{ ...handleStyle("right"), top: 120 + i * 20 }}
        />
      ))}

      {/* Header */}
      <div style={nodeHeaderStyle}>
        <span style={{ fontSize: "var(--font-size-md)" }}>{NODE_ICONS.data}</span>
        <input
          style={{ ...nodeTitleStyle, background: "transparent", border: "none", outline: "none", width: "100%", fontFamily: "inherit" }}
          value={data.label}
          readOnly={data.readOnly}
          onChange={(e) => dispatch(id, "label", e.target.value)}
        />
      </div>

      {/* Fields */}
      <div style={nodeFieldStyle}>
        <span style={nodeLabelStyle}>Variables</span>
        {fields.map((field, i) => (
          <div key={i} style={{ display: "flex", gap: 4, alignItems: "center", marginBottom: 4 }}>
            <input
              style={{ ...nodeInputStyle, flex: 1, fontSize: "var(--font-size-xs)" }}
              type="text"
              placeholder="clave"
              value={field.key}
              readOnly={data.readOnly}
              onChange={(e) => updateField(i, "key", e.target.value)}
            />
            <span style={{ color: NODE_COLORS.textMuted, fontSize: "var(--font-size-xs)" }}>=</span>
            <input
              style={{ ...nodeInputStyle, flex: 2, fontSize: "var(--font-size-xs)" }}
              type="text"
              placeholder="valor"
              value={field.value}
              readOnly={data.readOnly}
              onChange={(e) => updateField(i, "value", e.target.value)}
            />
            {!data.readOnly && (
              <button
                onClick={() => removeField(i)}
                style={{
                  background: "none",
                  border: "none",
                  color: NODE_COLORS.textMuted,
                  cursor: "pointer",
                  fontSize: "var(--font-size-sm)",
                  padding: "0 2px",
                  lineHeight: 1,
                }}
                title="Eliminar campo"
              >
                ×
              </button>
            )}
          </div>
        ))}
      </div>

      {/* Add field button */}
      {!data.readOnly && (
        <button
          onClick={addField}
          style={{
            width: "100%",
            padding: "3px 0",
            background: "rgba(83,216,251,0.08)",
            border: `1px dashed ${NODE_COLORS.cyan}66`,
            borderRadius: 3,
            color: NODE_COLORS.cyan,
            fontSize: "var(--font-size-xs)",
            cursor: "pointer",
            marginTop: 2,
          }}
        >
          + campo
        </button>
      )}
    </div>
  );
}
