import { useState } from "react";

export default function ToolOutput({ content }: { content: string }) {
  const [expanded, setExpanded] = useState(false);
  const lines = content.split("\n");

  return (
    <div style={{ marginTop: 3 }}>
      <button
        onClick={() => setExpanded(!expanded)}
        style={{
          background: "none",
          border: "none",
          cursor: "pointer",
          fontSize: "var(--font-size-xs)",
          color: "var(--color-text-muted)",
          padding: "2px 12px",
        }}
      >
        {expanded ? "\u25BC" : "\u25B6"} output ({lines.length} lineas)
      </button>
      {expanded && (
        <pre style={{
          fontSize: "var(--font-size-xs)",
          lineHeight: "1.6",
          color: "var(--color-text-secondary)",
          padding: "6px 12px",
          margin: "2px 12px",
          maxHeight: "200px",
          overflowY: "auto",
          whiteSpace: "pre-wrap",
          wordBreak: "break-word",
          background: "rgba(0,0,0,0.2)",
          borderRadius: "3px",
        }}>
          {content}
        </pre>
      )}
    </div>
  );
}
