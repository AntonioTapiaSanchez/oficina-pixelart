import { useState } from "react";
import { useOfficeStore } from "../store";
import type { LearningProposal } from "@oficina/shared";

// ─── LearningReview ──────────────────────────────────────

export function LearningReview() {
  const pendingLearnings = useOfficeStore((s) => s.pendingLearnings);
  const removePendingLearning = useOfficeStore((s) => s.removePendingLearning);
  const setPendingLearnings = useOfficeStore((s) => s.setPendingLearnings);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState("");
  const [processing, setProcessing] = useState<Set<string>>(new Set());

  const handleAction = async (
    proposal: LearningProposal,
    action: "approve" | "discard" | "edit",
    content?: string
  ) => {
    setProcessing((prev) => new Set(prev).add(proposal.id));
    try {
      const res = await fetch(
        `/api/memory/pending/${proposal.id}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action, content }),
        }
      );
      if (res.ok) {
        removePendingLearning(proposal.id);
        if (editingId === proposal.id) setEditingId(null);
      }
    } catch {
      // Ignore errors silently
    } finally {
      setProcessing((prev) => {
        const next = new Set(prev);
        next.delete(proposal.id);
        return next;
      });
    }
  };

  const handleApproveAll = async () => {
    for (const proposal of pendingLearnings) {
      await handleAction(proposal, "approve");
    }
  };

  const handleStartEdit = (proposal: LearningProposal) => {
    setEditingId(proposal.id);
    setEditContent(proposal.content);
  };

  const handleSaveEdit = (proposal: LearningProposal) => {
    handleAction(proposal, "edit", editContent);
  };

  const handleCancelEdit = () => {
    setEditingId(null);
  };

  if (pendingLearnings.length === 0) {
    return (
      <div style={emptyState}>
        <p>No hay aprendizajes pendientes.</p>
        <p style={{ fontSize: "var(--font-size-sm)", marginTop: 8 }}>
          Los agentes propondran cambios a la memoria del proyecto tras completar tareas.
        </p>
      </div>
    );
  }

  return (
    <div style={reviewRoot}>
      {/* Header with approve-all */}
      <div style={reviewHeader}>
        <span style={reviewTitle}>
          {pendingLearnings.length} aprendizaje(s) pendiente(s)
        </span>
        <button onClick={handleApproveAll} style={btnApproveAll}>
          Aprobar todos
        </button>
      </div>

      {/* Cards */}
      <div style={cardList}>
        {pendingLearnings.map((proposal) => {
          const isEditing = editingId === proposal.id;
          const isProcessing = processing.has(proposal.id);

          return (
            <div key={proposal.id} style={card}>
              {/* Card header */}
              <div style={cardHeader}>
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <span style={agentBadge}>{proposal.agentName}</span>
                  <span style={catBadge}>{proposal.category}</span>
                  <span style={fileBadge}>{proposal.targetFile}</span>
                </div>
                <span style={timestampLabel}>
                  {new Date(proposal.createdAt).toLocaleTimeString("es", {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
              </div>

              {/* Content or edit textarea */}
              {isEditing ? (
                <textarea
                  value={editContent}
                  onChange={(e) => setEditContent(e.target.value)}
                  style={editTextarea}
                  rows={6}
                  spellCheck={false}
                  autoFocus
                />
              ) : (
                <pre style={proposalContent}>{proposal.content}</pre>
              )}

              {/* Context snippet */}
              {proposal.sessionPrompt && (
                <div style={contextSnippet}>
                  <span style={contextLabel}>Contexto: </span>
                  {proposal.sessionPrompt.length > 120
                    ? proposal.sessionPrompt.slice(0, 120) + "..."
                    : proposal.sessionPrompt}
                </div>
              )}

              {/* Action buttons */}
              <div style={cardActions}>
                {isEditing ? (
                  <>
                    <button
                      onClick={() => handleSaveEdit(proposal)}
                      disabled={isProcessing}
                      style={btnGreen}
                    >
                      {isProcessing ? "Guardando..." : "Guardar"}
                    </button>
                    <button onClick={handleCancelEdit} style={btnGray}>
                      Cancelar
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      onClick={() => handleAction(proposal, "approve")}
                      disabled={isProcessing}
                      style={btnGreen}
                    >
                      {isProcessing ? "..." : "Aprobar"}
                    </button>
                    <button
                      onClick={() => handleStartEdit(proposal)}
                      disabled={isProcessing}
                      style={btnGray}
                    >
                      Editar
                    </button>
                    <button
                      onClick={() => handleAction(proposal, "discard")}
                      disabled={isProcessing}
                      style={btnRed}
                    >
                      Descartar
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── Styles ──────────────────────────────────────────────

const C = {
  bg: "var(--color-bg-base)",
  surface: "var(--color-bg-subtle)",
  border: "var(--color-border-subtle)",
  text: "var(--color-text-primary)",
  muted: "var(--color-text-muted)",
  accent: "var(--color-accent)",
  green: "var(--color-info)",
  greenHover: "#3a8a5a",
  red: "var(--color-error)",
  gray: "var(--color-bg-element)",
};

const reviewRoot: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  height: "100%",
  overflow: "hidden",
};

const reviewHeader: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  padding: "8px 14px",
  borderBottom: `1px solid ${C.border}`,
  background: C.surface,
  flexShrink: 0,
};

const reviewTitle: React.CSSProperties = {
  color: C.muted,
  fontSize: "var(--font-size-sm)",
  letterSpacing: 1,
};

const cardList: React.CSSProperties = {
  flex: 1,
  overflowY: "auto",
  padding: "10px 14px",
  display: "flex",
  flexDirection: "column",
  gap: 10,
};

const card: React.CSSProperties = {
  background: C.surface,
  border: `1px solid ${C.border}`,
  borderRadius: 3,
  overflow: "hidden",
};

const cardHeader: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  padding: "6px 10px",
  borderBottom: `1px solid ${C.border}`,
  background: "rgba(0,0,0,0.15)",
  flexWrap: "wrap",
  gap: 4,
};

const agentBadge: React.CSSProperties = {
  fontSize: "var(--font-size-sm)",
  color: C.accent,
  fontWeight: "bold",
};

const catBadge: React.CSSProperties = {
  fontSize: "var(--font-size-xs)",
  color: C.muted,
  background: "rgba(139,115,85,0.13)",
  padding: "1px 5px",
  borderRadius: 2,
};

const fileBadge: React.CSSProperties = {
  fontSize: "var(--font-size-xs)",
  color: "#8bbccc",
  fontFamily: "monospace",
};

const timestampLabel: React.CSSProperties = {
  fontSize: "var(--font-size-xs)",
  color: C.muted,
};

const proposalContent: React.CSSProperties = {
  margin: 0,
  padding: "8px 10px",
  fontSize: "var(--font-size-sm)",
  lineHeight: 1.7,
  color: C.text,
  fontFamily: "monospace",
  whiteSpace: "pre-wrap",
  wordBreak: "break-word",
  maxHeight: 180,
  overflowY: "auto",
};

const editTextarea: React.CSSProperties = {
  display: "block",
  width: "100%",
  resize: "none",
  background: C.bg,
  border: "none",
  borderTop: `1px solid ${C.border}`,
  borderBottom: `1px solid ${C.border}`,
  color: C.text,
  fontFamily: "monospace",
  fontSize: "var(--font-size-sm)",
  lineHeight: 1.7,
  padding: "8px 10px",
  outline: "none",
  boxSizing: "border-box",
};

const contextSnippet: React.CSSProperties = {
  padding: "5px 10px",
  fontSize: "var(--font-size-xs)",
  color: C.muted,
  borderTop: `1px solid ${C.border}`,
  lineHeight: 1.5,
  background: "rgba(0,0,0,0.1)",
};

const contextLabel: React.CSSProperties = {
  color: C.accent,
  fontWeight: "bold",
};

const cardActions: React.CSSProperties = {
  display: "flex",
  gap: 6,
  padding: "6px 10px",
  borderTop: `1px solid ${C.border}`,
  background: "rgba(0,0,0,0.15)",
};

const emptyState: React.CSSProperties = {
  flex: 1,
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  color: C.muted,
  fontSize: "var(--font-size-base)",
  padding: 20,
  textAlign: "center",
};

function btnBase(): React.CSSProperties {
  return {
    border: "none",
    fontFamily: "inherit",
    fontSize: "var(--font-size-sm)",
    padding: "3px 10px",
    cursor: "pointer",
    borderRadius: 2,
  };
}

const btnApproveAll: React.CSSProperties = {
  ...btnBase(),
  background: C.green,
  color: C.text,
  fontSize: "var(--font-size-sm)",
  padding: "4px 12px",
};

const btnGreen: React.CSSProperties = {
  ...btnBase(),
  background: C.green,
  color: C.text,
};

const btnGray: React.CSSProperties = {
  ...btnBase(),
  background: C.gray,
  color: C.text,
};

const btnRed: React.CSSProperties = {
  ...btnBase(),
  background: C.red,
  color: C.text,
};
