import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Components } from "react-markdown";
import "./rpg-chat.css";

interface RpgMessageRendererProps {
  content: string;
}

const BOX_CHARS = /[╔╗╚╝═║┌┐└┘─│┬┴┼├┤┃━┏┓┗┛]/g;

function isAsciiArt(text: string): boolean {
  const matches = text.match(BOX_CHARS);
  return (matches?.length || 0) >= 3;
}

/** Extract table data from ASCII art with box-drawing characters */
function parseAsciiTable(text: string): { header: string[]; rows: string[][] } | null {
  const lines = text.split("\n");

  // Find lines that contain data cells (║ or │ separated content)
  const dataLines = lines.filter((l) => {
    const trimmed = l.trim();
    // Must contain cell separators (│ or ║) and NOT be only border chars
    return (trimmed.includes("│") || trimmed.includes("║")) &&
      !/^[╔╗╚╝═║┌┐└┘─│┬┴┼├┤┃━┏┓┗┛\s]+$/.test(trimmed);
  });

  if (dataLines.length < 2) return null;

  // Parse each data line by splitting on │ or ║
  const parsed = dataLines.map((line) => {
    return line
      .split(/[│║]/)
      .map((cell) => cell.trim())
      .filter((cell) => cell.length > 0);
  });

  // Filter out separator rows (all cells are dashes/borders)
  const contentRows = parsed.filter((row) =>
    !row.every((cell) => /^[─═\-\s]+$/.test(cell))
  );

  if (contentRows.length < 1) return null;

  // First row with actual text is the header, rest are data
  const [header, ...rows] = contentRows;

  // Normalize column count
  const maxCols = Math.max(header.length, ...rows.map((r) => r.length));
  const normalizedHeader = [...header, ...Array(Math.max(0, maxCols - header.length)).fill("")];
  const normalizedRows = rows.map((r) => [...r, ...Array(Math.max(0, maxCols - r.length)).fill("")]);

  return { header: normalizedHeader, rows: normalizedRows };
}

const components: Components = {
  table: ({ children }) => (
    <div className="rpg-table-wrapper">
      <table className="rpg-table">{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead>{children}</thead>,
  tbody: ({ children }) => <tbody>{children}</tbody>,
  tr: ({ children }) => <tr className="rpg-table-row">{children}</tr>,
  th: ({ children }) => <th className="rpg-table-th">{children}</th>,
  td: ({ children }) => <td className="rpg-table-td">{children}</td>,
  code: ({ className, children }) => {
    const text = String(children).replace(/\n$/, "");
    const match = /language-(\w+)/.exec(className || "");

    // Inline code (no className = not inside a fenced block)
    if (!match && !className) {
      return <code className="rpg-inline-code">{children}</code>;
    }

    // ASCII art inside code block — strip the box drawing and try to extract table data
    if (isAsciiArt(text)) {
      const table = parseAsciiTable(text);
      if (table) {
        return (
          <div className="rpg-table-wrapper">
            <table className="rpg-table">
              {table.header.length > 0 && (
                <thead>
                  <tr className="rpg-table-row">
                    {table.header.map((h, i) => <th key={i} className="rpg-table-th">{h}</th>)}
                  </tr>
                </thead>
              )}
              <tbody>
                {table.rows.map((row, i) => (
                  <tr key={i} className="rpg-table-row">
                    {row.map((cell, j) => <td key={j} className="rpg-table-td">{cell}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }
      // No table found — render as plain text without box panel
      return <pre className="rpg-code-pre" style={{ margin: "6px 0" }}><code>{text}</code></pre>;
    }

    // Regular code block
    const lang = match?.[1] || "";
    return (
      <div className="rpg-code-block">
        {lang && <span className="rpg-code-lang">{lang}</span>}
        <pre className="rpg-code-pre"><code>{text}</code></pre>
      </div>
    );
  },
  pre: ({ children }) => <>{children}</>,
  h1: ({ children }) => <div className="rpg-heading rpg-h1">{children}</div>,
  h2: ({ children }) => <div className="rpg-heading rpg-h2">{children}</div>,
  h3: ({ children }) => <div className="rpg-heading rpg-h3">{children}</div>,
  h4: ({ children }) => <div className="rpg-heading rpg-h3">{children}</div>,
  p: ({ children }) => <p className="rpg-paragraph">{children}</p>,
  ul: ({ children }) => <ul className="rpg-list">{children}</ul>,
  ol: ({ children }) => <ol className="rpg-list rpg-list-ordered">{children}</ol>,
  li: ({ children }) => <li className="rpg-list-item">{children}</li>,
  strong: ({ children }) => <strong className="rpg-bold">{children}</strong>,
  em: ({ children }) => <em className="rpg-italic">{children}</em>,
  hr: () => <hr className="rpg-hr" />,
};

export default function RpgMessageRenderer({ content }: RpgMessageRendererProps) {
  // Always use ReactMarkdown — ASCII art inside fenced code blocks
  // is already handled by the `code` component override above.
  // The old top-level isAsciiArt check was too aggressive: if ANY part
  // of the message had box-drawing chars (e.g. └── in a tree diagram),
  // the entire message was rendered as plain text, breaking all markdown.
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
      {content}
    </ReactMarkdown>
  );
}
