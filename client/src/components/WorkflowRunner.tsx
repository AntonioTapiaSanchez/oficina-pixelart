import { useState } from "react";
import type { WorkflowExecution, StepExecution, StepStatus, WorkflowStatus } from "@oficina/shared";
import { useOfficeStore } from "../store";
import { insetBeigeLightStyle, insetStyle, buttonSquareBrownStyle, buttonSquareBeigeStyle, type ThemeId } from "../styles/themeStyles";

interface WorkflowRunnerViewProps {
  execution: WorkflowExecution;
  onUpdate: () => void;
}

export function WorkflowRunnerView({ execution, onUpdate }: WorkflowRunnerViewProps) {
  const [cancelling, setCancelling] = useState(false);
  const [gateLoading, setGateLoading] = useState<string | null>(null);
  const theme = useOfficeStore((s) => s.theme) as ThemeId;

  const handleCancel = async () => {
    setCancelling(true);
    try {
      await fetch(`/api/workflows/${execution.id}/cancel`, {
        method: "POST",
      });
      onUpdate();
    } catch {
      // ignore
    } finally {
      setCancelling(false);
    }
  };

  const handleGate = async (stepId: string, approved: boolean) => {
    setGateLoading(stepId);
    try {
      await fetch(`/api/workflows/gate/${execution.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stepId, approved }),
      });
      onUpdate();
    } catch {
      // ignore
    } finally {
      setGateLoading(null);
    }
  };

  const isActive = execution.status === "running" || execution.status === "paused";

  return (
    <div style={runnerCardFn(theme)}>
      {/* Header */}
      <div style={runnerHeader}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flex: 1 }}>
          <span style={{ color: workflowStatusColor(execution.status), fontSize: "var(--font-size-md)" }}>
            {workflowStatusIcon(execution.status)}
          </span>
          <div>
            <div style={{ color: "var(--color-text-primary)", fontSize: "var(--font-size-base)", fontWeight: "bold" }}>{execution.workflowName}</div>
            <div style={{ color: "var(--color-text-muted)", fontSize: "var(--font-size-sm)" }}>
              {new Date(execution.startedAt).toLocaleTimeString("es", { timeStyle: "short" })}
              {" · "}
              <span style={{ color: workflowStatusColor(execution.status) }}>{execution.status}</span>
            </div>
          </div>
        </div>
        {isActive && (
          <button
            style={{ ...cancelBtnFn(theme), opacity: cancelling ? 0.6 : 1 }}
            onClick={handleCancel}
            disabled={cancelling}
            title="Cancelar workflow"
          >
            {cancelling ? "..." : "✗ Cancelar"}
          </button>
        )}
      </div>

      {/* Steps pipeline */}
      <div style={{ display: "flex", flexDirection: "column", paddingLeft: 12 }}>
        {execution.steps.map((step, idx) => (
          <StepRow
            key={step.stepId}
            step={step}
            isLast={idx === execution.steps.length - 1}
            executionId={execution.id}
            onGate={handleGate}
            gateLoading={gateLoading}
            theme={theme}
            variables={execution.variables}
          />
        ))}
      </div>
    </div>
  );
}

// ─── Step Row ─────────────────────────────────────────────

interface StepRowProps {
  step: StepExecution;
  isLast: boolean;
  executionId: string;
  onGate: (stepId: string, approved: boolean) => void;
  gateLoading: string | null;
  theme: ThemeId;
  variables?: Record<string, string>;
}

function StepRow({ step, isLast, onGate, gateLoading, theme, variables }: StepRowProps) {
  return (
    <div style={{ display: "flex", gap: 0 }}>
      {/* Connector + Icon column */}
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", width: 24, flexShrink: 0 }}>
        <span style={{ color: stepStatusColor(step.status), fontSize: "var(--font-size-base)", lineHeight: "24px" }}>
          {stepStatusIcon(step.status)}
        </span>
        {!isLast && (
          <div
            style={{
              width: 1,
              flex: 1,
              minHeight: 12,
              background: step.status === "completed" ? "var(--color-success)" : "rgba(107,91,58,0.3)",
            }}
          />
        )}
      </div>

      {/* Content column */}
      <div style={{ flex: 1, paddingLeft: 8, paddingBottom: isLast ? 4 : 10, minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 2 }}>
          <span
            style={{
              color: stepStatusColor(step.status),
              fontSize: "var(--font-size-base)",
              fontFamily: "inherit",
            }}
          >
            {step.stepId}
          </span>
          {step.startedAt && (
            <span style={{ color: "var(--color-text-muted)", fontSize: "var(--font-size-xs)" }}>
              {new Date(step.startedAt).toLocaleTimeString("es", { timeStyle: "short" })}
            </span>
          )}
        </div>

        {/* Error message */}
        {step.error && (
          <p style={{ color: "var(--color-error)", fontSize: "var(--font-size-sm)", lineHeight: 1.5, marginBottom: 4 }}>
            {step.error}
          </p>
        )}

        {/* Failed step output (HTTP response body, etc.) */}
        {step.status === "failed" && step.output && (
          <div style={{
            background: "rgba(139,58,58,0.15)", borderRadius: 4, padding: "8px 10px",
            marginTop: 4, marginBottom: 4, fontSize: "var(--font-size-xs)",
            maxHeight: 300, overflowY: "auto", overflowX: "hidden",
            fontFamily: "'JetBrains Mono', 'Fira Code', monospace",
            whiteSpace: "pre-wrap", wordBreak: "break-word",
            color: "var(--color-text-primary)", lineHeight: 1.4,
            border: "1px solid rgba(139,58,58,0.3)",
          }}>
            {step.output.slice(0, 5000)}
          </div>
        )}

        {/* Step output (HTTP response, agent result, etc.) */}
        {step.status === "completed" && step.output && step.output !== "approved" && step.output !== "auto-passed" && (
          <div style={{
            background: "rgba(0,0,0,0.25)", borderRadius: 4, padding: "8px 10px",
            marginTop: 4, marginBottom: 4, fontSize: "var(--font-size-xs)",
            maxHeight: 300, overflowY: "auto", overflowX: "hidden",
            fontFamily: "'JetBrains Mono', 'Fira Code', monospace",
            whiteSpace: "pre-wrap", wordBreak: "break-word",
            color: "var(--color-text-primary)", lineHeight: 1.4,
            border: "1px solid var(--color-border-default)",
          }}>
            {step.output.slice(0, 5000)}
          </div>
        )}

        {/* Gate approval card */}
        {step.status === "gate-waiting" && (
          <div style={gateCardFn(theme)}>
            <p style={{ color: "var(--color-text-secondary)", fontSize: "var(--font-size-sm)", marginBottom: 6, fontWeight: 600 }}>
              {step.gateMessage || "Aprobacion manual requerida"}
            </p>
            {/* Show workflow variables for review */}
            {variables && Object.keys(variables).length > 0 && (
              <div style={{
                background: "rgba(0,0,0,0.2)", borderRadius: 4, padding: "6px 8px",
                marginBottom: 8, fontSize: "var(--font-size-xs)",
              }}>
                {Object.entries(variables).map(([k, v]) => (
                  <div key={k} style={{ display: "flex", gap: 8, padding: "2px 0" }}>
                    <span style={{ color: "var(--color-accent-text)", minWidth: 80 }}>{k}:</span>
                    <span style={{
                      color: "var(--color-text-primary)",
                      overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
                      maxWidth: 300,
                    }}>{String(v)}</span>
                  </div>
                ))}
              </div>
            )}
            <div style={{ display: "flex", gap: 6 }}>
              <button
                style={{ ...gateApproveBtnFn(theme), opacity: gateLoading === step.stepId ? 0.6 : 1 }}
                onClick={() => onGate(step.stepId, true)}
                disabled={gateLoading === step.stepId}
              >
                ✓ Aprobar
              </button>
              <button
                style={{ ...gateRejectBtnFn(theme), opacity: gateLoading === step.stepId ? 0.6 : 1 }}
                onClick={() => onGate(step.stepId, false)}
                disabled={gateLoading === step.stepId}
              >
                ✗ Rechazar
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Helpers ─────────────────────────────────────────────

function stepStatusIcon(status: StepStatus): string {
  if (status === "pending") return "○";
  if (status === "running") return "◑";
  if (status === "gate-waiting") return "□";
  if (status === "completed") return "✓";
  if (status === "failed") return "✗";
  if (status === "skipped") return "–";
  return "○";
}

function stepStatusColor(status: StepStatus): string {
  if (status === "pending") return "var(--color-text-muted)";
  if (status === "running") return "#53d8fb";
  if (status === "gate-waiting") return "#b8860b";
  if (status === "completed") return "var(--color-success)";
  if (status === "failed") return "var(--color-error)";
  if (status === "skipped") return "var(--color-text-muted)";
  return "var(--color-text-muted)";
}

function workflowStatusIcon(status: WorkflowStatus): string {
  if (status === "running") return "◑";
  if (status === "paused") return "□";
  if (status === "completed") return "✓";
  if (status === "failed") return "✗";
  if (status === "cancelled") return "⊘";
  return "○";
}

function workflowStatusColor(status: WorkflowStatus): string {
  if (status === "running") return "#53d8fb";
  if (status === "paused") return "#b8860b";
  if (status === "completed") return "var(--color-success)";
  if (status === "failed") return "var(--color-error)";
  if (status === "cancelled") return "var(--color-text-muted)";
  return "var(--color-text-muted)";
}

// ─── Styles ──────────────────────────────────────────────

function runnerCardFn(theme: ThemeId): React.CSSProperties {
  return {
    padding: "10px 12px",
    background: "none",
    ...insetBeigeLightStyle(theme),
  };
}

const runnerHeader: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  marginBottom: 10,
  paddingBottom: 8,
  borderBottom: "1px solid rgba(107,91,58,0.3)",
};

function cancelBtnFn(theme: ThemeId): React.CSSProperties {
  return {
    background: "none",
    ...buttonSquareBeigeStyle(theme),
    color: "var(--color-error)",
    fontFamily: "inherit",
    fontSize: "var(--font-size-xs)",
    cursor: "pointer",
    padding: "1px 6px",
    whiteSpace: "nowrap",
    flexShrink: 0,
  };
}

function gateCardFn(theme: ThemeId): React.CSSProperties {
  return {
    padding: "8px 10px",
    marginTop: 4,
    background: "none",
    ...insetStyle(theme),
  };
}

function gateApproveBtnFn(theme: ThemeId): React.CSSProperties {
  return {
    background: "none",
    ...buttonSquareBrownStyle(theme),
    color: "var(--color-success)",
    fontFamily: "inherit",
    fontSize: "var(--font-size-sm)",
    cursor: "pointer",
    padding: "2px 10px",
  };
}

function gateRejectBtnFn(theme: ThemeId): React.CSSProperties {
  return {
    background: "none",
    ...buttonSquareBeigeStyle(theme),
    color: "var(--color-error)",
    fontFamily: "inherit",
    fontSize: "var(--font-size-sm)",
    cursor: "pointer",
    padding: "2px 10px",
  };
}
