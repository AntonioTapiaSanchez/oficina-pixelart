import { useState, useEffect } from "react";

import { useOfficeStore } from "../store";
import "./rpg-chat.css";

interface ConflictResolverProps {
  file: string;
  status: string; // UU, AA, DD, etc.
  onResolved: () => void;
  onResolveWithAI: (file: string) => void;
}

export function ConflictResolver({ file, status, onResolved, onResolveWithAI }: ConflictResolverProps) {
  const theme = useOfficeStore(s => s.theme);
  const [loading, setLoading] = useState<string | null>(null); // which strategy is loading
  const [error, setError] = useState("");

  // Auto-dismiss error after 8 seconds
  useEffect(() => {
    if (!error) return;
    const timer = setTimeout(() => setError(""), 8000);
    return () => clearTimeout(timer);
  }, [error]);

  const resolve = async (strategy: "ours" | "theirs" | "both") => {
    setLoading(strategy);
    setError("");
    try {
      const res = await fetch(`/api/git/resolve-conflict`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ file, strategy }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `Error ${res.status}`);
      }
      onResolved();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Error resolviendo conflicto");
    }
    setLoading(null);
  };

  const fileName = file.split("/").pop() ?? file;
  const isLoading = loading !== null;

  return (
    <div style={containerStyle}>
      {/* File header */}
      <div style={headerStyle}>
        <span style={{ color: "var(--color-text-muted)", fontSize: "var(--font-size-sm)", marginRight: 4 }}>⚡</span>
        <span style={fileNameStyle} title={file}>{fileName}</span>
        <span style={statusBadgeStyle}>{status}</span>
      </div>

      {/* Action buttons */}
      <div style={buttonRowStyle}>
        <button
          onClick={() => resolve("ours")}
          disabled={isLoading}
          className={theme === 'pixelart' ? 'rpg-btn-beige' : 'dm-btn'}
          style={btnStyle}
        >
          {loading === "ours" ? "..." : "Aceptar actual"}
        </button>
        <button
          onClick={() => resolve("theirs")}
          disabled={isLoading}
          className={theme === 'pixelart' ? 'rpg-btn-beige' : 'dm-btn'}
          style={btnStyle}
        >
          {loading === "theirs" ? "..." : "Aceptar entrante"}
        </button>
      </div>
      <div style={buttonRowStyle}>
        <button
          onClick={() => resolve("both")}
          disabled={isLoading}
          className={theme === 'pixelart' ? 'rpg-btn-beige' : 'dm-btn'}
          style={btnStyle}
        >
          {loading === "both" ? "..." : "Aceptar ambos"}
        </button>
        <button
          onClick={() => onResolveWithAI(file)}
          disabled={isLoading}
          className={theme === 'pixelart' ? 'rpg-btn-brown' : 'dm-btn-primary'}
          style={btnStyle}
        >
          Resolver con IA
        </button>
      </div>

      {/* Error message */}
      {error && (
        <div style={errorStyle}>
          {error}
        </div>
      )}
    </div>
  );
}

const containerStyle: React.CSSProperties = {
  padding: "8px 10px",
  
  background: "rgba(0,0,0,0.15)",
  borderLeft: "3px solid rgba(198,123,92,0.3)",
  display: "flex",
  flexDirection: "column",
  gap: 6,
};

const headerStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 4,
  marginBottom: 2,
};

const fileNameStyle: React.CSSProperties = {
  color: "var(--color-accent)",
  fontSize: "var(--font-size-sm)",
  flex: 1,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};

const statusBadgeStyle: React.CSSProperties = {
  color: "var(--color-text-muted)",
  fontSize: "var(--font-size-xs)",
  border: "1px solid rgba(139,115,85,0.4)",
  padding: "1px 5px",
  borderRadius: 2,
  letterSpacing: 1,
  whiteSpace: "nowrap",
  flexShrink: 0,
};

const buttonRowStyle: React.CSSProperties = {
  display: "flex",
  gap: 6,
};

const btnStyle: React.CSSProperties = {
  fontSize: "var(--font-size-xs)",
  padding: "3px 8px",
  cursor: "pointer",
  whiteSpace: "nowrap",
  flex: 1,
};

const errorStyle: React.CSSProperties = {
  color: "var(--color-error)",
  fontSize: "var(--font-size-xs)",
  padding: "4px 6px",
  background: "rgba(139,58,58,0.15)",
  borderRadius: 2,
  marginTop: 2,
  lineHeight: 1.6,
};
