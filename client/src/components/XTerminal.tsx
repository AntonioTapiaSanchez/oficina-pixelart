import { useEffect, useRef } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebLinksAddon } from "@xterm/addon-web-links";
import "@xterm/xterm/css/xterm.css";
import { useOfficeStore } from "../store";

const THEME_PIXELART = {
  background: "#2a1f1a",
  foreground: "#e8d5b0",
  cursor: "#c4956a",
  selectionBackground: "rgba(196,149,106,0.3)",
  black: "#1a1410", red: "#c75050", green: "#6aaa64",
  yellow: "#c4956a", blue: "#5b8fb9", magenta: "#a06090",
  cyan: "#5baaaa", white: "#e8d5b0",
  brightBlack: "#4a3a2a", brightRed: "#e57373", brightGreen: "#81c784",
  brightYellow: "#e8c170", brightBlue: "#7bb5d4", brightMagenta: "#c080b0",
  brightCyan: "#80cccc", brightWhite: "#f5ead0",
};

const THEME_MINIMAL = {
  background: "#0d1117",
  foreground: "#c9d1d9",
  cursor: "#58a6ff",
  selectionBackground: "rgba(88,166,255,0.2)",
  black: "#0d1117", red: "#ff7b72", green: "#7ee787",
  yellow: "#d29922", blue: "#58a6ff", magenta: "#bc8cff",
  cyan: "#39c5cf", white: "#c9d1d9",
  brightBlack: "#484f58", brightRed: "#ffa198", brightGreen: "#aff5b4",
  brightYellow: "#e3b341", brightBlue: "#79c0ff", brightMagenta: "#d2a8ff",
  brightCyan: "#56d4dd", brightWhite: "#f0f6fc",
};

interface XTerminalProps {
  terminalId: string;
  active: boolean;
}

export function XTerminal({ terminalId, active }: XTerminalProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const theme = useOfficeStore((s) => s.theme);

  useEffect(() => {
    if (!containerRef.current) return;

    const term = new Terminal({
      cursorBlink: true,
      fontSize: 13,
      fontFamily: "'JetBrains Mono', 'Fira Code', 'Cascadia Code', monospace",
      theme: theme === "pixelart" ? THEME_PIXELART : THEME_MINIMAL,
      scrollback: 5000,
      convertEol: true,
    });

    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.loadAddon(new WebLinksAddon());

    term.open(containerRef.current);
    fitAddon.fit();

    termRef.current = term;
    fitRef.current = fitAddon;

    // Helper: get current WS (handles reconnection)
    const getWs = () => (window as any).__oficina_ws as WebSocket | undefined;

    // Send input to server via WebSocket
    term.onData((data) => {
      const ws = getWs();
      if (ws?.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "terminal:input", terminalId, data }));
      }
    });

    // Listen for output from server — re-attaches on reconnection
    const handler = (ev: MessageEvent) => {
      if (typeof ev.data !== "string") return;
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === "terminal:data" && msg.terminalId === terminalId) {
          term.write(msg.data);
        }
      } catch { /* binary or unparseable */ }
    };

    // Attach listener and handle reconnection via polling
    let currentWs: WebSocket | null = null;
    const attachWsListener = () => {
      const ws = getWs();
      if (ws && ws !== currentWs) {
        currentWs?.removeEventListener("message", handler);
        ws.addEventListener("message", handler);
        currentWs = ws;
      }
    };
    attachWsListener();
    const wsCheckInterval = setInterval(attachWsListener, 1000);

    // Fetch scrollback for reconnection
    fetch(`/api/terminal/${terminalId}/scrollback`)
      .then((r) => r.json())
      .then((d) => { if (d.data) term.write(d.data); })
      .catch(() => {});

    // Resize handling
    const resizeObserver = new ResizeObserver(() => {
      fitAddon.fit();
      const ws = getWs();
      if (ws?.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({
          type: "terminal:resize", terminalId,
          cols: term.cols, rows: term.rows,
        }));
      }
    });
    resizeObserver.observe(containerRef.current);

    return () => {
      clearInterval(wsCheckInterval);
      resizeObserver.disconnect();
      currentWs?.removeEventListener("message", handler);
      term.dispose();
    };
  }, [terminalId]);

  // Update theme without remounting
  useEffect(() => {
    if (termRef.current) {
      termRef.current.options.theme = theme === "pixelart" ? THEME_PIXELART : THEME_MINIMAL;
    }
  }, [theme]);

  // Re-fit when tab becomes active
  useEffect(() => {
    if (active) {
      setTimeout(() => {
        fitRef.current?.fit();
        termRef.current?.focus();
      }, 50);
    }
  }, [active]);

  return (
    <div
      ref={containerRef}
      style={{ width: "100%", height: "100%", overflow: "hidden" }}
    />
  );
}
