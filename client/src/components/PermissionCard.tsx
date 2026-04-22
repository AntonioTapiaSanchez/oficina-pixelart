import { useState, useEffect } from "react";
import { useOfficeStore } from "../store";
import "./rpg-chat.css";

interface PermissionCardProps {
  requestId: string;
  toolName: string;
  input: Record<string, unknown>;
  onDecision: (requestId: string, decision: "allow" | "deny", toolName: string, allowAll: boolean) => void;
}

function getToolDetail(toolName: string, input: Record<string, unknown>): string {
  switch (toolName) {
    case "Edit":
    case "Write":
    case "Read":
      return (input.file_path as string) || "";
    case "Bash":
      return ((input.command as string) || "").slice(0, 120);
    case "Glob":
      return (input.pattern as string) || "";
    case "Grep":
      return `${input.pattern || ""} ${input.path || ""}`.trim();
    default:
      return toolName;
  }
}

export default function PermissionCard({ requestId, toolName, input, onDecision }: PermissionCardProps) {
  const [resolved, setResolved] = useState<"allow" | "deny" | "timeout" | null>(null);
  const theme = useOfficeStore((s) => s.theme);
  const detail = getToolDetail(toolName, input);

  // No timeout — user can take as long as they want

  const handleDecision = (decision: "allow" | "deny", allowAll: boolean) => {
    if (resolved) return;
    setResolved(decision);
    onDecision(requestId, decision, toolName, allowAll);
  };

  if (resolved) {
    const labels: Record<string, string> = { allow: "Permitido", deny: "Denegado", timeout: "Expirado" };
    const icons: Record<string, string> = { allow: "\u25b6", deny: "\u2717", timeout: "\u23f0" };
    const colors: Record<string, string> = { allow: "var(--color-success)", deny: "var(--color-error)", timeout: "var(--color-accent)" };
    return (
      <div style={{
        color: colors[resolved],
        fontSize: "var(--font-size-sm)",
        padding: "3px 12px",
        opacity: 0.8,
      }}>
        {icons[resolved]} {labels[resolved]}: {toolName} {detail}
      </div>
    );
  }

  return (
    <div className={theme === 'pixelart' ? 'rpg-inset-brown' : 'dm-panel-inset'} style={{ padding: "6px 10px", maxWidth: "90%", alignSelf: "flex-start" }}>
      <span style={{
        fontSize: "var(--font-size-xs)",
        display: "block",
        marginBottom: "4px",
        letterSpacing: "1px",
        fontWeight: "bold",
        color: "var(--color-accent)",
      }}>
        PERMISO
      </span>
      <div style={{
        fontSize: "var(--font-size-sm)",
        marginBottom: "6px",
        color: "var(--color-text-primary)",
        lineHeight: "1.8",
        wordBreak: "break-all",
      }}>
        {toolName}: {detail}
      </div>
      <div style={{ display: "flex", gap: "4px", flexWrap: "wrap" }}>
        <button className={theme === 'pixelart' ? 'rpg-btn-brown' : 'dm-btn-primary'} style={{ fontSize: "var(--font-size-xs)", padding: "3px 8px" }}
          onClick={() => handleDecision("allow", false)}>
          PERMITIR
        </button>
        <button className={theme === 'pixelart' ? 'rpg-btn-grey' : 'dm-btn'} style={{ fontSize: "var(--font-size-xs)", padding: "3px 8px" }}
          onClick={() => handleDecision("deny", false)}>
          DENEGAR
        </button>
        <button className={theme === 'pixelart' ? 'rpg-btn-beige' : 'dm-btn'} style={{ fontSize: "var(--font-size-xs)", padding: "3px 8px" }}
          onClick={() => handleDecision("allow", true)}>
          SIEMPRE
        </button>
      </div>
    </div>
  );
}
