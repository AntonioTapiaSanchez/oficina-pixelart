# RPG Message Renderer

**Date:** 2026-03-18
**Status:** Approved

## Problem

Agent messages render as raw `<pre>` text. Markdown tables, code blocks, ASCII art, and headers look ugly and inconsistent with the RPG pixel-art theme.

## Solution

Replace `<pre>` with a `RpgMessageRenderer` component that uses `react-markdown` + `remark-gfm` to parse markdown and map each element to RPG-styled components.

## Scope

### In Scope
- Markdown tables → RPG-styled `<table>`
- Code blocks → `rpg-inset-beige` panel
- ASCII art (╔═╗║) → `rpg-inset-beige` panel with monospace font
- Headers → `rpg-role-label` style
- Lists, bold, italic, inline code
- Integration in AgentTab and ChatPanel

### Out of Scope
- Images, links, blockquotes (pass through unstyled)
- Server-side changes (none needed)

## Detailed Design

### Component: `RpgMessageRenderer`

**File:** `client/src/components/RpgMessageRenderer.tsx`

**Props:**
```typescript
interface RpgMessageRendererProps {
  content: string;
}
```

**Logic:**
1. Check if content contains ASCII box-drawing characters (╔║╗╚╝═┌│┐└┘─┬┴┼├┤). If yes, render the entire content in an ASCII art panel (don't pass through markdown parser — it would mangle the formatting).
2. Otherwise, render with `react-markdown` + `remark-gfm`, mapping elements to RPG components.

**Custom component mapping for react-markdown:**

```tsx
const components = {
  table: ({ children }) => <div className="rpg-table-wrapper"><table className="rpg-table">{children}</table></div>,
  thead: ({ children }) => <thead className="rpg-table-head">{children}</thead>,
  tbody: ({ children }) => <tbody>{children}</tbody>,
  tr: ({ children }) => <tr className="rpg-table-row">{children}</tr>,
  th: ({ children }) => <th className="rpg-table-th">{children}</th>,
  td: ({ children }) => <td className="rpg-table-td">{children}</td>,
  code: ({ inline, className, children }) => {
    if (inline) return <code className="rpg-inline-code">{children}</code>;
    const lang = className?.replace("language-", "") || "";
    return (
      <div className="rpg-code-block">
        {lang && <span className="rpg-code-lang">{lang}</span>}
        <pre className="rpg-code-pre"><code>{children}</code></pre>
      </div>
    );
  },
  h1: ({ children }) => <div className="rpg-heading rpg-h1">{children}</div>,
  h2: ({ children }) => <div className="rpg-heading rpg-h2">{children}</div>,
  h3: ({ children }) => <div className="rpg-heading rpg-h3">{children}</div>,
  p: ({ children }) => <p className="rpg-paragraph">{children}</p>,
  ul: ({ children }) => <ul className="rpg-list">{children}</ul>,
  ol: ({ children }) => <ol className="rpg-list rpg-list-ordered">{children}</ol>,
  li: ({ children }) => <li className="rpg-list-item">{children}</li>,
  strong: ({ children }) => <strong className="rpg-bold">{children}</strong>,
  em: ({ children }) => <em className="rpg-italic">{children}</em>,
};
```

### CSS Classes (added to `rpg-chat.css`)

```css
/* Tables */
.rpg-table-wrapper { overflow-x: auto; margin: 6px 0; }
.rpg-table {
  width: 100%;
  border-collapse: separate;
  border-spacing: 0;
  font-size: 9px;
  font-family: "Press Start 2P", monospace;
}
.rpg-table-head { /* rpg-inset-brown style for header */ }
.rpg-table-th {
  padding: 6px 8px;
  text-align: left;
  color: #6b2a00;
  font-weight: bold;
  background: rgba(139, 69, 19, 0.15);
  border-bottom: 2px solid #c4a882;
}
.rpg-table-td {
  padding: 4px 8px;
  color: #1a1008;
  border-bottom: 1px solid rgba(196, 168, 130, 0.3);
}
.rpg-table-row:hover .rpg-table-td {
  background: rgba(139, 69, 19, 0.05);
}

/* Code blocks */
.rpg-code-block {
  border: 12px solid transparent;
  border-image: url("/sprites/ui/panelInset_beige.png") 12 fill stretch;
  image-rendering: pixelated;
  margin: 6px 0;
  position: relative;
}
.rpg-code-lang {
  position: absolute;
  top: -2px;
  right: 4px;
  font-size: 8px;
  color: #8b7355;
  font-family: "Press Start 2P", monospace;
  letter-spacing: 1px;
}
.rpg-code-pre {
  margin: 0;
  padding: 6px 8px;
  font-family: "Press Start 2P", monospace;
  font-size: 10px;
  line-height: 1.8;
  color: #1a1008;
  white-space: pre-wrap;
  word-break: break-word;
}

/* Inline code */
.rpg-inline-code {
  background: rgba(139, 69, 19, 0.1);
  padding: 1px 4px;
  font-size: 10px;
  color: #6b2a00;
}

/* ASCII art panel */
.rpg-ascii-block {
  border: 12px solid transparent;
  border-image: url("/sprites/ui/panelInset_beige.png") 12 fill stretch;
  image-rendering: pixelated;
  margin: 6px 0;
  padding: 6px 8px;
  font-family: "Press Start 2P", monospace;
  font-size: 9px;
  line-height: 1.6;
  color: #1a1008;
  white-space: pre;
  overflow-x: auto;
}

/* Headings */
.rpg-heading {
  font-family: "Press Start 2P", monospace;
  font-weight: bold;
  color: #6b2a00;
  letter-spacing: 1px;
  margin: 8px 0 4px;
}
.rpg-h1 { font-size: 13px; }
.rpg-h2 { font-size: 11px; }
.rpg-h3 { font-size: 10px; }

/* Paragraphs & text */
.rpg-paragraph {
  margin: 4px 0;
  font-size: 11px;
  line-height: 1.8;
  color: #1a1008;
}

/* Lists */
.rpg-list {
  margin: 4px 0;
  padding-left: 16px;
  font-size: 11px;
  line-height: 1.8;
  color: #1a1008;
}
.rpg-list-item { margin: 2px 0; }

/* Bold & italic */
.rpg-bold { color: #3a1a00; }
.rpg-italic { font-style: italic; color: #5c4033; }
```

### Integration

**AgentTab.tsx** — Replace the `<pre>` inside assistant messages:
```tsx
// Before:
<pre>{msg.content}</pre>

// After:
<RpgMessageRenderer content={msg.content} />
```

**ChatPanel.tsx** — Same replacement.

### ASCII Art Detection

Simple heuristic: if the content contains 3+ box-drawing characters, treat the whole message as ASCII art:

```typescript
const BOX_CHARS = /[╔╗╚╝═║┌┐└┘─│┬┴┼├┤┃━┏┓┗┛]/;
function isAsciiArt(text: string): boolean {
  const matches = text.match(new RegExp(BOX_CHARS.source, 'g'));
  return (matches?.length || 0) >= 3;
}
```

## Dependencies

```bash
npm install react-markdown remark-gfm -w client
```

## Success Criteria

- Markdown tables render as RPG-styled HTML tables
- Code blocks render in `rpg-inset-beige` panels
- ASCII art renders in monospace panel preserving format
- Headers, lists, bold/italic render with RPG typography
- No regression in plain text messages
- Consistent look with existing RPG UI (brown/beige theme, Press Start 2P font)
