import { useState, useEffect, useRef, lazy, Suspense, useCallback } from "react";
import { useOfficeStore } from "../store";
import "../monaco-setup"; // Load local Monaco workers instead of CDN

const MonacoEditor = lazy(() =>
  import("@monaco-editor/react").then((m) => ({ default: m.Editor }))
);

interface FileData {
  content: string;
  language: string;
  mtime: number;
}

// Custom themes: vs-dark syntax colors + themed editor chrome
let themeRegistered = false;
function registerTheme(monaco: any) {
  if (themeRegistered) return;
  themeRegistered = true;
  monaco.editor.defineTheme("oficina-dark", {
    base: "vs-dark",
    inherit: true,
    rules: [],
    colors: {
      "editor.background": "#1e1e2e",
      "editor.foreground": "#cdd6f4",
      "editor.lineHighlightBackground": "#313244",
      "editor.selectionBackground": "rgba(203, 166, 247, 0.2)",
      "editor.inactiveSelectionBackground": "#313244",
      "editorCursor.foreground": "#cba6f7",
      "editorLineNumber.foreground": "#6c7086",
      "editorLineNumber.activeForeground": "#bac2de",
      "editorWidget.background": "#181825",
      "editorWidget.border": "#45475a",
      "editorSuggestWidget.background": "#181825",
      "editorSuggestWidget.border": "#45475a",
      "editorSuggestWidget.selectedBackground": "#45475a",
      "editorSuggestWidget.highlightForeground": "#cba6f7",
      "editorGhostText.foreground": "#6c7086",
      "list.hoverBackground": "#313244",
      "scrollbarSlider.background": "#45475a80",
      "scrollbarSlider.hoverBackground": "#585b70a0",
    },
  });
  monaco.editor.defineTheme("oficina-minimal", {
    base: "vs-dark",
    inherit: true,
    rules: [],
    colors: {
      "editor.background": "#19191B",
      "editor.lineHighlightBackground": "#222225",
      "editor.selectionBackground": "#35353A",
      "editor.inactiveSelectionBackground": "#2C2C30",
      "editorCursor.foreground": "#2DD4BF",
      "editorLineNumber.foreground": "#51515A",
      "editorLineNumber.activeForeground": "#B0B0BB",
      "editorWidget.background": "#19191B",
      "editorWidget.border": "#3E3E44",
      "editorSuggestWidget.background": "#19191B",
      "editorSuggestWidget.border": "#3E3E44",
      "editorSuggestWidget.selectedBackground": "#2C2C30",
      "editorSuggestWidget.highlightForeground": "#2DD4BF",
      "editorGhostText.foreground": "#63636E",
      "list.hoverBackground": "#222225",
      "scrollbarSlider.background": "#3E3E4480",
      "scrollbarSlider.hoverBackground": "#51515Aa0",
    },
  });
}

// ─── AI Inline Completion Provider ──────────────────────────
let completionDisposable: any = null;
let inlineEditDisposable: any = null;

function registerAIProviders(monaco: any, editorInstance: any, filePath: string, language: string) {
  // Clean up previous registrations
  if (completionDisposable) { completionDisposable.dispose(); completionDisposable = null; }
  if (inlineEditDisposable) { inlineEditDisposable.dispose(); inlineEditDisposable = null; }

  // Debounce helper
  let completionTimeout: ReturnType<typeof setTimeout> | null = null;
  let abortCtrl: AbortController | null = null;

  // Ghost text completions — register for all languages
  completionDisposable = monaco.languages.registerInlineCompletionsProvider("*", {
    provideInlineCompletions: async (model: any, position: any, _ctx: any, token: any) => {
      // Cancel any previous in-flight request
      if (abortCtrl) abortCtrl.abort();
      abortCtrl = new AbortController();

      // Debounce: wait 1s after last keystroke
      if (completionTimeout) clearTimeout(completionTimeout);

      return new Promise((resolve) => {
        completionTimeout = setTimeout(async () => {
          try {
            const textUntilPosition = model.getValueInRange({
              startLineNumber: 1,
              startColumn: 1,
              endLineNumber: position.lineNumber,
              endColumn: position.column,
            });
            const textAfterPosition = model.getValueInRange({
              startLineNumber: position.lineNumber,
              startColumn: position.column,
              endLineNumber: model.getLineCount(),
              endColumn: model.getLineMaxColumn(model.getLineCount()),
            });

            if (token.isCancellationRequested || abortCtrl?.signal.aborted) {
              resolve({ items: [] });
              return;
            }

            const res = await fetch(`/api/editor/complete`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                prefix: textUntilPosition,
                suffix: textAfterPosition,
                language,
                filePath,
              }),
              signal: abortCtrl!.signal,
            });

            if (!res.ok || token.isCancellationRequested) {
              resolve({ items: [] });
              return;
            }

            const data = await res.json();
            if (!data.completion || data.completion.trim() === "") {
              resolve({ items: [] });
              return;
            }

            resolve({
              items: [{
                insertText: data.completion,
                range: {
                  startLineNumber: position.lineNumber,
                  startColumn: position.column,
                  endLineNumber: position.lineNumber,
                  endColumn: position.column,
                },
              }],
            });
          } catch {
            resolve({ items: [] });
          }
        }, 150); // 150ms — minimal debounce, API latency is enough delay
      });
    },
    freeInlineCompletions: () => {},
  });

  // ─── Ctrl+I Inline Edit — triggers React state via custom event ─────
  inlineEditDisposable = editorInstance.addAction({
    id: "oficina-inline-edit",
    label: "IA: Editar codigo",
    keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyI],
    run: (_ed: any) => {
      window.dispatchEvent(new CustomEvent("oficina:inline-edit-request"));
    },
  });
}

export function CodeEditor({ filePath }: { filePath: string }) {
  const projectPath = useOfficeStore((s) => s.projectPath);
  const closeFile = useOfficeStore((s) => s.closeFile);
  const setActiveTab = useOfficeStore((s) => s.setActiveTab);
  const theme = useOfficeStore((s) => s.theme);

  const openFileDiffs = useOfficeStore((s) => s.openFileDiffs);
  const [fileData, setFileData] = useState<FileData | null>(null);
  const [modified, setModified] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [aiStatus, setAiStatus] = useState("");
  const [inlineEditOpen, setInlineEditOpen] = useState(false);
  const [inlineEditInput, setInlineEditInput] = useState("");
  const [inlineEditLoading, setInlineEditLoading] = useState(false);
  const inlineInputRef = useRef<HTMLInputElement>(null);
  const contentRef = useRef("");
  const mtimeRef = useRef(0);
  const editorRef = useRef<any>(null);
  const monacoRef = useRef<any>(null);

  const handleClose = () => {
    if (modified && !confirm("Tienes cambios sin guardar. Descartar?")) return;
    // Clean up AI providers
    if (completionDisposable) { completionDisposable.dispose(); completionDisposable = null; }
    if (inlineEditDisposable) { inlineEditDisposable.dispose(); inlineEditDisposable = null; }
    closeFile(filePath);
  };

  // Listen for Ctrl+I event from Monaco action
  useEffect(() => {
    const handler = () => {
      setInlineEditOpen(true);
      setInlineEditInput("");
      setTimeout(() => inlineInputRef.current?.focus(), 50);
    };
    window.addEventListener("oficina:inline-edit-request", handler);
    return () => window.removeEventListener("oficina:inline-edit-request", handler);
  }, []);

  const executeInlineEdit = async () => {
    if (!inlineEditInput.trim() || !editorRef.current) return;
    const ed = editorRef.current;
    const selection = ed.getSelection();
    const selectedText = selection ? ed.getModel().getValueInRange(selection) : "";
    const fullContent = ed.getModel().getValue();

    setInlineEditLoading(true);
    try {
      const res = await fetch(`/api/editor/inline-edit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          selectedCode: selectedText,
          instruction: inlineEditInput,
          fullFileContent: fullContent,
          language: fileData?.language || "plaintext",
          filePath,
        }),
      });

      if (!res.ok) return;
      const data = await res.json();
      if (!data.result) return;

      if (selectedText && selection) {
        ed.executeEdits("oficina-ai", [{ range: selection, text: data.result }]);
      } else {
        const fullRange = ed.getModel().getFullModelRange();
        ed.executeEdits("oficina-ai", [{ range: fullRange, text: data.result }]);
      }
    } catch {
      // ignore
    } finally {
      setInlineEditLoading(false);
      setInlineEditOpen(false);
      setInlineEditInput("");
      ed.focus();
    }
  };

  useEffect(() => {
    const draftKey = `oficina-draft:${projectPath}:${filePath}`;

    const load = async () => {
      try {
        const res = await fetch(
          `/api/editor/read?path=${encodeURIComponent(filePath)}&project=${encodeURIComponent(projectPath || "")}`
        );
        if (!res.ok) {
          const data = await res.json();
          setError(data.error || "Error al leer archivo");
          return;
        }
        const data = await res.json();

        // Check for unsaved draft in localStorage
        const draft = localStorage.getItem(draftKey);
        if (draft && draft !== data.content) {
          // There's a draft that differs from disk — restore it
          setFileData({ ...data, content: draft });
          contentRef.current = draft;
          mtimeRef.current = data.mtime;
          setModified(true);
          setError(null);
        } else {
          setFileData(data);
          contentRef.current = data.content;
          mtimeRef.current = data.mtime;
          setModified(false);
          setError(null);
          // Clean up draft if it matches disk
          if (draft) localStorage.removeItem(draftKey);
        }
      } catch {
        // Network error — try to load from draft
        const draft = localStorage.getItem(draftKey);
        if (draft) {
          setFileData({ content: draft, language: filePath.endsWith(".ts") || filePath.endsWith(".tsx") ? "typescript" : "plaintext", mtime: 0 });
          contentRef.current = draft;
          setModified(true);
          setError(null);
        } else {
          setError("Error de conexion");
        }
      }
    };
    load();
  }, [filePath, projectPath]);

  const save = useCallback(async () => {
    setSaving(true);
    try {
      const res = await fetch(`/api/editor/write?project=${encodeURIComponent(projectPath || "")}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: filePath, content: contentRef.current }),
      });
      if (res.ok) {
        const data = await res.json();
        mtimeRef.current = data.mtime;
        setModified(false);
        // Clear draft from localStorage on successful save
        localStorage.removeItem(`oficina-draft:${projectPath}:${filePath}`);
      }
    } finally {
      setSaving(false);
    }
  }, [filePath, projectPath]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "s") {
        e.preventDefault();
        if (modified) save();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [modified, save]);

  // Send to chat
  const sendToChat = () => {
    if (!editorRef.current) return;
    const editor = editorRef.current;
    const selection = editor.getSelection();
    const selectedText = selection ? editor.getModel().getValueInRange(selection) : "";
    const codeToSend = selectedText || editor.getModel().getValue();
    const label = selectedText ? "codigo seleccionado" : "archivo completo";

    useOfficeStore.getState().setChatDraft(
      `Mira este ${label} de \`${filePath}\`:\n\n\`\`\`${fileData?.language || ""}\n${codeToSend.slice(0, 3000)}\n\`\`\`\n\n`
    );
    setActiveTab("chat");
  };

  const handleEditorMount = (editor: any, monaco: any) => {
    editorRef.current = editor;
    monacoRef.current = monaco;

    // Disable all TypeScript/JS diagnostics — we don't have the project context
    monaco.languages.typescript?.typescriptDefaults?.setDiagnosticsOptions({
      noSemanticValidation: true,
      noSyntaxValidation: true,
    });
    monaco.languages.typescript?.javascriptDefaults?.setDiagnosticsOptions({
      noSemanticValidation: true,
      noSyntaxValidation: true,
    });
    // Enable JSX support
    monaco.languages.typescript?.typescriptDefaults?.setCompilerOptions({
      jsx: monaco.languages.typescript?.JsxEmit?.React ?? 2,
      allowJs: true,
      allowNonTsExtensions: true,
      target: monaco.languages.typescript?.ScriptTarget?.ESNext ?? 99,
      moduleResolution: monaco.languages.typescript?.ModuleResolutionKind?.NodeJs ?? 2,
    });

    if (fileData) {
      registerAIProviders(monaco, editor, filePath, fileData.language);
    }

    // Apply diff decorations if we have diff data
    const diff = useOfficeStore.getState().openFileDiffs[filePath];
    if (diff && diff.length > 0) {
      applyDiffDecorations(editor, monaco, diff);
    }
  };

  // ─── Diff gutter decorations + click to show inline diff ────
  const applyDiffDecorations = (editor: any, monaco: any, diff: Array<{ oldStart: number; oldLines: string[]; newStart: number; newLines: string[] }>) => {
    const decorations: any[] = [];

    for (const hunk of diff) {
      // Mark changed/added lines in the gutter
      for (let i = 0; i < hunk.newLines.length; i++) {
        const lineNum = hunk.newStart + i;
        const hasOld = hunk.oldLines.length > 0;
        decorations.push({
          range: new monaco.Range(lineNum, 1, lineNum, 1),
          options: {
            isWholeLine: true,
            linesDecorationsClassName: hasOld ? "oficina-diff-modified" : "oficina-diff-added",
            minimap: { color: hasOld ? "#6bb5d4" : "#4ade80", position: 1 },
            glyphMarginClassName: hasOld ? "oficina-diff-glyph-modified" : "oficina-diff-glyph-added",
          },
        });
      }
    }

    const decorationIds = editor.deltaDecorations([], decorations);

    // Click on gutter (glyph margin, line numbers, or line decoration) → show old lines
    let activeZoneId: string | null = null;
    editor.onMouseDown((e: any) => {
      // Types: 2=GUTTER_GLYPH_MARGIN, 3=GUTTER_LINE_NUMBERS, 4=GUTTER_LINE_DECORATIONS
      const gutterTypes = [2, 3, 4];
      if (!gutterTypes.includes(e.target?.type)) return;
      const lineNum = e.target.position?.lineNumber;
      if (!lineNum) return;

      // Find the hunk that contains this line
      const hunk = diff.find(
        (h) => lineNum >= h.newStart && lineNum < h.newStart + Math.max(h.newLines.length, 1)
      );
      if (!hunk || hunk.oldLines.length === 0) return;

      // Remove previous zone
      if (activeZoneId) {
        editor.changeViewZones((accessor: any) => {
          accessor.removeZone(activeZoneId);
          activeZoneId = null;
        });
        return; // toggle off
      }

      // Add a view zone showing old lines
      editor.changeViewZones((accessor: any) => {
        const domNode = document.createElement("div");
        domNode.style.background = "rgba(248,113,113,0.08)";
        domNode.style.borderLeft = "3px solid #f87171";
        domNode.style.padding = "4px 12px";
        domNode.style.fontFamily = '"Fira Code", "Cascadia Code", monospace';
        domNode.style.fontSize = "12px";
        domNode.style.lineHeight = "1.6";
        domNode.style.color = "#f87171";
        domNode.style.opacity = "0.8";

        for (const line of hunk.oldLines) {
          const lineEl = document.createElement("div");
          lineEl.textContent = `- ${line}`;
          domNode.appendChild(lineEl);
        }

        activeZoneId = accessor.addZone({
          afterLineNumber: hunk.newStart - 1,
          heightInLines: hunk.oldLines.length,
          domNode,
        });
      });
    });
  };

  if (error) {
    return (
      <div style={errorStyle}>
        <p>{error}</p>
        <button onClick={() => closeFile(filePath)} style={backBtnStyle}>← Volver al directorio</button>
      </div>
    );
  }

  if (!fileData) {
    return <div style={loadingStyle}>Cargando...</div>;
  }

  const fileName = filePath.split("/").pop() || filePath;

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      {/* Header */}
      <div style={headerStyle}>
        <button onClick={handleClose} style={backBtnStyle}>← Directorio</button>
        <span style={{ color: "var(--color-text-secondary)", fontSize: "var(--font-size-xs)" }}>
          {fileName} {modified && <span style={{ color: "var(--color-accent)" }}>●</span>}
        </span>
        <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
          <span id="oficina-editor-status" style={{ color: "var(--color-info)", fontSize: "var(--font-size-xs)" }}>{aiStatus}</span>
          <button onClick={sendToChat} className={theme === 'pixelart' ? 'rpg-btn-grey' : 'dm-btn'} style={rpgSmallBtn} title="Enviar al Chat">
            CHAT
          </button>
          <button onClick={save} disabled={!modified || saving} className={theme === 'pixelart' ? 'rpg-btn-grey' : 'dm-btn'} style={{ ...rpgSmallBtn, opacity: modified ? 1 : 0.4 }} title="Guardar (Ctrl+S)">
            {saving ? "..." : "SAVE"}
          </button>
          <button onClick={handleClose} className={theme === 'pixelart' ? 'rpg-btn-grey' : 'dm-btn'} style={rpgSmallBtn}>✕</button>
        </div>
      </div>

      {/* AI hints bar */}
      <div style={hintsBarStyle}>
        <span style={{ color: "var(--color-text-muted)" }}>Tab</span><span>aceptar IA</span>
        <span style={{ color: "var(--color-text-muted)" }}>|</span>
        <span style={{ color: "var(--color-text-muted)" }}>Ctrl+I</span><span>editar con IA</span>
        <span style={{ color: "var(--color-text-muted)" }}>|</span>
        <span style={{ color: "var(--color-text-muted)" }}>Ctrl+S</span><span>guardar</span>
      </div>

      {/* Inline Edit Panel (Ctrl+I) */}
      {inlineEditOpen && (
        <div style={inlineEditBarStyle}>
          <span style={{ color: "var(--color-accent)", fontSize: "var(--font-size-xs)", flexShrink: 0 }}>IA</span>
          <input
            ref={inlineInputRef}
            value={inlineEditInput}
            onChange={(e) => setInlineEditInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); executeInlineEdit(); }
              if (e.key === "Escape") { setInlineEditOpen(false); editorRef.current?.focus(); }
            }}
            placeholder={inlineEditLoading ? "IA procesando..." : "Que quieres que haga? (Enter para ejecutar, Esc para cancelar)"}
            disabled={inlineEditLoading}
            style={inlineEditInputStyle}
            autoFocus
          />
          <button
            onClick={executeInlineEdit}
            disabled={inlineEditLoading || !inlineEditInput.trim()}
            className={theme === 'pixelart' ? 'rpg-btn-grey' : 'dm-btn'}
            style={{ ...rpgSmallBtn, opacity: inlineEditInput.trim() ? 1 : 0.4 }}
          >
            {inlineEditLoading ? "..." : "OK"}
          </button>
          <button
            onClick={() => { setInlineEditOpen(false); editorRef.current?.focus(); }}
            className={theme === 'pixelart' ? 'rpg-btn-grey' : 'dm-btn'}
            style={rpgSmallBtn}
          >
            ✕
          </button>
        </div>
      )}

      {/* Monaco Editor */}
      <div style={{ flex: 1 }}>
        <Suspense fallback={<div style={loadingStyle}>Cargando editor...</div>}>
          <MonacoEditor
            height="100%"
            language={fileData.language}
            value={fileData.content}
            theme={theme === 'pixelart' ? 'oficina-dark' : 'oficina-minimal'}
            beforeMount={registerTheme}
            onMount={handleEditorMount}
            onChange={(value) => {
              contentRef.current = value || "";
              const isModified = value !== fileData.content;
              setModified(isModified);
              // Auto-save draft to localStorage
              const draftKey = `oficina-draft:${projectPath}:${filePath}`;
              if (isModified) {
                localStorage.setItem(draftKey, value || "");
              } else {
                localStorage.removeItem(draftKey);
              }
            }}
            options={{
              fontSize: 14,
              fontFamily: '"JetBrains Mono", "Fira Code", Consolas, monospace',
              minimap: { enabled: false },
              scrollBeyondLastLine: false,
              padding: { top: 8 },
              lineNumbers: "on",
              glyphMargin: true,
              renderWhitespace: "selection",
              wordWrap: "on",
              // Autocomplete
              quickSuggestions: { other: true, comments: false, strings: true },
              suggestOnTriggerCharacters: true,
              acceptSuggestionOnCommitCharacter: true,
              tabCompletion: "on",
              wordBasedSuggestions: "allDocuments",
              // Inline suggestions (ghost text)
              inlineSuggest: { enabled: true },
              // Bracket matching
              bracketPairColorization: { enabled: true },
              matchBrackets: "always",
              // Smooth editing
              smoothScrolling: true,
              cursorBlinking: "smooth",
              cursorSmoothCaretAnimation: "on",
              // Folding
              folding: true,
              foldingHighlight: true,
            }}
          />
        </Suspense>
      </div>

      {/* Footer */}
      <div style={footerStyle}>
        <span>{fileData.language}</span>
        <span>UTF-8</span>
      </div>
    </div>
  );
}

// ─── Styles ─────────────────────────────────────────────────

const headerStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  padding: "6px 12px",
  borderBottom: "1px solid var(--color-border-subtle)",
  flexShrink: 0,
  fontFamily: "var(--font-family)",
};

const backBtnStyle: React.CSSProperties = {
  background: "none",
  border: "none",
  color: "var(--color-accent)",
  cursor: "pointer",
  fontFamily: "var(--font-family)",
  fontSize: "var(--font-size-xs)",
  padding: "4px 8px",
};

const rpgSmallBtn: React.CSSProperties = {
  fontFamily: "var(--font-family)",
  fontSize: "var(--font-size-xs)",
  padding: "6px 10px",
  cursor: "pointer",
  minWidth: 0,
};

const inlineEditBarStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  padding: "6px 12px",
  background: "var(--color-bg-subtle)",
  borderBottom: "1px solid var(--color-border-default)",
  flexShrink: 0,
  fontFamily: "var(--font-family)",
};

const inlineEditInputStyle: React.CSSProperties = {
  flex: 1,
  background: "var(--color-bg-subtle)",
  border: "1px solid var(--color-border-default)",
  color: "var(--color-text-primary)",
  fontFamily: "var(--font-family)",
  fontSize: "var(--font-size-xs)",
  padding: "6px 10px",
  borderRadius: 4,
  outline: "none",
};

const hintsBarStyle: React.CSSProperties = {
  display: "flex",
  gap: 10,
  padding: "6px 12px",
  borderBottom: "1px solid var(--color-border-subtle)",
  fontSize: "var(--font-size-sm)",
  color: "var(--color-text-muted)",
  fontFamily: "var(--font-family)",
  flexShrink: 0,
};

const footerStyle: React.CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  padding: "4px 12px",
  borderTop: "1px solid var(--color-border-subtle)",
  fontSize: "var(--font-size-xs)",
  color: "var(--color-text-muted)",
  fontFamily: "var(--font-family)",
  flexShrink: 0,
};

const errorStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  height: "100%",
  gap: 16,
  color: "var(--color-error)",
  fontFamily: "var(--font-family)",
  fontSize: "var(--font-size-sm)",
};

const loadingStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  height: "100%",
  color: "var(--color-text-muted)",
  fontFamily: "var(--font-family)",
  fontSize: "var(--font-size-sm)",
};
