import { useState, useEffect, useRef } from "react";
import { NODE_COLORS } from "./workflowStyles";

interface WorkflowYamlPanelProps {
  yamlContent: string;
  onChange: (content: string) => void;
  error?: string;
}

export function WorkflowYamlPanel({
  yamlContent,
  onChange,
  error,
}: WorkflowYamlPanelProps) {
  const [localContent, setLocalContent] = useState(yamlContent);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Sync from external changes (e.g., canvas edits)
  useEffect(() => {
    setLocalContent(yamlContent);
  }, [yamlContent]);

  function handleChange(value: string) {
    setLocalContent(value);

    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
    }
    debounceRef.current = setTimeout(() => {
      onChange(value);
    }, 500);
  }

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        background: NODE_COLORS.bg,
        borderLeft: `1px solid ${NODE_COLORS.border}`,
        overflow: "hidden",
      }}
    >
      {/* Header */}
      <div
        style={{
          padding: "8px 12px",
          borderBottom: `1px solid ${NODE_COLORS.border}`,
          fontFamily: "monospace",
          fontSize: "var(--font-size-sm)",
          color: NODE_COLORS.textMuted,
          letterSpacing: 2,
          textTransform: "uppercase",
          flexShrink: 0,
        }}
      >
        YAML
      </div>

      {/* Editor */}
      <textarea
        value={localContent}
        onChange={(e) => handleChange(e.target.value)}
        spellCheck={false}
        style={{
          flex: 1,
          resize: "none",
          background: "transparent",
          border: "none",
          outline: "none",
          padding: "12px",
          fontFamily: "monospace",
          fontSize: "var(--font-size-base)",
          color: NODE_COLORS.text,
          lineHeight: 1.6,
          tabSize: 2,
          overflowY: "auto",
        }}
      />

      {/* Error bar */}
      {error && (
        <div
          style={{
            padding: "6px 12px",
            background: NODE_COLORS.red,
            borderTop: `1px solid ${NODE_COLORS.red}`,
            fontFamily: "monospace",
            fontSize: "var(--font-size-sm)",
            color: NODE_COLORS.text,
            flexShrink: 0,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
          title={error}
        >
          {error}
        </div>
      )}
    </div>
  );
}
