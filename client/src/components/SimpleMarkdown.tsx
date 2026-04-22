import React from "react";

/**
 * Lightweight markdown renderer for notes and comments.
 * Handles: headers (##), bold (**), lists (- / 1.), separators (---), line breaks.
 */
export function SimpleMarkdown({ text, style }: { text: string; style?: React.CSSProperties }) {
  const lines = text.split("\n");
  const elements: React.ReactNode[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    // Empty line → spacer
    if (!trimmed) {
      elements.push(<div key={i} style={{ height: 6 }} />);
      continue;
    }

    // Separator ---
    if (/^-{3,}$/.test(trimmed) || /^={3,}$/.test(trimmed)) {
      elements.push(<hr key={i} style={hrStyle} />);
      continue;
    }

    // Headers
    if (trimmed.startsWith("### ")) {
      elements.push(<div key={i} style={h3Style}>{inlineFormat(trimmed.slice(4))}</div>);
      continue;
    }
    if (trimmed.startsWith("## ")) {
      elements.push(<div key={i} style={h2Style}>{inlineFormat(trimmed.slice(3))}</div>);
      continue;
    }
    if (trimmed.startsWith("# ")) {
      elements.push(<div key={i} style={h1Style}>{inlineFormat(trimmed.slice(2))}</div>);
      continue;
    }

    // Unordered list item
    if (/^[-*] /.test(trimmed)) {
      const indent = line.length - line.trimStart().length;
      const level = Math.floor(indent / 2);
      elements.push(
        <div key={i} style={{ ...listItemStyle, paddingLeft: 12 + level * 12 }}>
          <span style={bulletStyle}>•</span>
          <span>{inlineFormat(trimmed.slice(2))}</span>
        </div>
      );
      continue;
    }

    // Ordered list item
    const olMatch = trimmed.match(/^(\d+)\.\s+(.*)$/);
    if (olMatch) {
      const indent = line.length - line.trimStart().length;
      const level = Math.floor(indent / 2);
      elements.push(
        <div key={i} style={{ ...listItemStyle, paddingLeft: 12 + level * 12 }}>
          <span style={olNumStyle}>{olMatch[1]}.</span>
          <span>{inlineFormat(olMatch[2])}</span>
        </div>
      );
      continue;
    }

    // Table row (| col | col | ...)
    if (trimmed.startsWith("|") && trimmed.endsWith("|")) {
      // Check if this is a separator row (|---|---|)
      if (/^\|[\s\-:]+\|/.test(trimmed) && !trimmed.replace(/[\s|:\-]/g, "").length) {
        continue; // Skip separator rows
      }

      // Collect all consecutive table rows
      const tableRows: string[][] = [];
      let isHeader = true;

      // Check if previous element was already a table — if so, skip (already processed)
      // Instead, look ahead and collect all rows from current position
      let j = i;
      while (j < lines.length) {
        const tLine = lines[j].trim();
        if (!tLine.startsWith("|") || !tLine.endsWith("|")) break;

        // Skip separator rows
        if (/^\|[\s\-:]+\|/.test(tLine) && !tLine.replace(/[\s|:\-]/g, "").length) {
          isHeader = false; // Separator means previous row was header
          j++;
          continue;
        }

        const cells = tLine.slice(1, -1).split("|").map(c => c.trim());
        tableRows.push(cells);
        j++;
      }

      if (tableRows.length > 0) {
        const headerRow = isHeader ? undefined : tableRows[0];
        const bodyRows = isHeader ? tableRows : tableRows.slice(1);

        elements.push(
          <div key={i} style={tableWrapperStyle}>
            <table style={tableStyle}>
              {headerRow && (
                <thead>
                  <tr>
                    {headerRow.map((cell, ci) => (
                      <th key={ci} style={thStyle}>{inlineFormat(cell)}</th>
                    ))}
                  </tr>
                </thead>
              )}
              <tbody>
                {bodyRows.map((row, ri) => (
                  <tr key={ri}>
                    {row.map((cell, ci) => (
                      <td key={ci} style={tdStyle}>{inlineFormat(cell)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );

        i = j - 1; // Skip processed lines
        continue;
      }
    }

    // Blockquote
    if (trimmed.startsWith("> ")) {
      elements.push(
        <div key={i} style={blockquoteStyle}>{inlineFormat(trimmed.slice(2))}</div>
      );
      continue;
    }

    // Regular paragraph
    elements.push(<div key={i} style={paraStyle}>{inlineFormat(trimmed)}</div>);
  }

  return <div style={style}>{elements}</div>;
}

/** Inline formatting: **bold**, *italic*, `code` */
function inlineFormat(text: string): React.ReactNode {
  // Split by **bold**, *italic*, `code`
  const parts: React.ReactNode[] = [];
  const regex = /(\*\*(.+?)\*\*|\*(.+?)\*|`(.+?)`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }

    if (match[2]) {
      // **bold**
      parts.push(<strong key={match.index} style={{ fontWeight: 700, color: "var(--color-text-primary)" }}>{match[2]}</strong>);
    } else if (match[3]) {
      // *italic*
      parts.push(<em key={match.index}>{match[3]}</em>);
    } else if (match[4]) {
      // `code`
      parts.push(<code key={match.index} style={codeStyle}>{match[4]}</code>);
    }

    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }

  return parts.length === 1 ? parts[0] : <>{parts}</>;
}

// ─── Styles ──────────────────────────

const h1Style: React.CSSProperties = {
  fontSize: "var(--font-size-base)",
  fontWeight: 700,
  color: "var(--color-text-primary)",
  marginTop: 8,
  marginBottom: 4,
};

const h2Style: React.CSSProperties = {
  fontSize: "var(--font-size-sm)",
  fontWeight: 700,
  color: "var(--color-text-primary)",
  marginTop: 8,
  marginBottom: 4,
};

const h3Style: React.CSSProperties = {
  fontSize: "var(--font-size-xs)",
  fontWeight: 700,
  color: "var(--color-text-secondary)",
  textTransform: "uppercase",
  letterSpacing: "0.3px",
  marginTop: 6,
  marginBottom: 2,
};

const paraStyle: React.CSSProperties = {
  lineHeight: 1.5,
  marginBottom: 2,
};

const listItemStyle: React.CSSProperties = {
  display: "flex",
  gap: 6,
  lineHeight: 1.5,
  marginBottom: 1,
};

const bulletStyle: React.CSSProperties = {
  color: "var(--color-text-muted)",
  flexShrink: 0,
  width: 10,
};

const olNumStyle: React.CSSProperties = {
  color: "var(--color-text-muted)",
  flexShrink: 0,
  minWidth: 16,
  textAlign: "right",
};

const hrStyle: React.CSSProperties = {
  border: "none",
  borderTop: "1px solid rgba(255,255,255,0.08)",
  margin: "6px 0",
};

const codeStyle: React.CSSProperties = {
  background: "rgba(255,255,255,0.08)",
  padding: "1px 4px",
  borderRadius: 3,
  fontSize: "0.9em",
};

const tableWrapperStyle: React.CSSProperties = {
  overflowX: "auto",
  margin: "6px 0",
};

const tableStyle: React.CSSProperties = {
  width: "100%",
  borderCollapse: "collapse",
  fontSize: "var(--font-size-xs, 11px)",
  lineHeight: 1.4,
};

const thStyle: React.CSSProperties = {
  textAlign: "left",
  padding: "4px 8px",
  fontWeight: 700,
  color: "var(--color-text-primary)",
  borderBottom: "1px solid var(--color-border-subtle)",
  whiteSpace: "nowrap",
};

const tdStyle: React.CSSProperties = {
  padding: "3px 8px",
  color: "var(--color-text-secondary)",
  borderBottom: "1px solid rgba(255,255,255,0.04)",
};

const blockquoteStyle: React.CSSProperties = {
  paddingLeft: 10,
  borderLeft: "2px solid var(--color-accent)",
  color: "var(--color-text-muted)",
  fontStyle: "italic",
  marginBottom: 4,
};
