import type { CSSProperties, ReactNode } from "react";
import { SimpleMarkdown } from "./SimpleMarkdown";

// ─── Types ───────────────────────────────────────────────

interface WorkspaceArtifact {
  fileName: string;
  title: string;
  type: string;
  date: string;
  agent: string;
  session?: string;
  trigger?: string;
  content: string;
}

// ─── Styles (CSS-in-JS using CSS variables) ──────────────

const styles = {
  card: {
    background: "var(--color-bg-element)",
    border: "1px solid var(--color-border-subtle)",
    borderRadius: 6,
    padding: 16,
    fontFamily: "inherit",
    color: "var(--color-text-primary)",
    lineHeight: "var(--line-height-normal, 1.5)",
    fontSize: "var(--font-size-sm, 12px)",
    overflow: "hidden",
  } satisfies CSSProperties,

  headerRow: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    marginBottom: 4,
  } satisfies CSSProperties,

  headerIcon: {
    fontSize: "var(--font-size-lg, 16px)",
    flexShrink: 0,
  } satisfies CSSProperties,

  headerTitle: {
    fontSize: "var(--font-size-md, 14px)",
    fontWeight: "var(--font-weight-semibold, 600)" as never,
    color: "var(--color-text-primary)",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap" as const,
    flex: 1,
  } satisfies CSSProperties,

  metaRow: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    flexWrap: "wrap" as const,
    marginBottom: 12,
  } satisfies CSSProperties,

  metaText: {
    fontSize: "var(--font-size-xs, 11px)",
    color: "var(--color-text-muted)",
  } satisfies CSSProperties,

  badge: (bg: string, fg: string): CSSProperties => ({
    display: "inline-block",
    fontSize: "var(--font-size-xs, 11px)",
    padding: "2px 8px",
    borderRadius: 4,
    background: bg,
    color: fg,
    fontWeight: "var(--font-weight-medium, 500)" as never,
    whiteSpace: "nowrap",
  }),

  separator: {
    border: "none",
    borderTop: "1px solid var(--color-border-subtle)",
    margin: "10px 0",
  } satisfies CSSProperties,

  contentPre: {
    whiteSpace: "pre-wrap" as const,
    wordBreak: "break-word" as const,
    fontFamily: "inherit",
    fontSize: "var(--font-size-sm, 12px)",
    color: "var(--color-text-secondary)",
    margin: 0,
    lineHeight: 1.6,
  } satisfies CSSProperties,

  section: {
    marginBottom: 10,
  } satisfies CSSProperties,

  sectionLabel: {
    fontSize: "var(--font-size-xs, 11px)",
    fontWeight: "var(--font-weight-semibold, 600)" as never,
    color: "var(--color-text-muted)",
    textTransform: "uppercase" as const,
    letterSpacing: "0.05em",
    marginBottom: 4,
  } satisfies CSSProperties,
} as const;

// ─── Utility helpers ─────────────────────────────────────

const TYPE_META: Record<string, { icon: string; color: string }> = {
  report: { icon: "\uD83D\uDCCA", color: "var(--color-success)" },
  flow: { icon: "\uD83D\uDD04", color: "var(--color-info)" },
  incident: { icon: "\uD83D\uDC1B", color: "var(--color-error)" },
  reference: { icon: "\uD83D\uDCDA", color: "var(--color-accent)" },
  note: { icon: "\uD83D\uDCDD", color: "var(--color-text-muted)" },
  pattern: { icon: "\uD83D\uDD27", color: "var(--color-warning)" },
  artifact: { icon: "\uD83D\uDCE6", color: "var(--color-text-muted)" },
};

function getMeta(type: string) {
  return TYPE_META[type] ?? { icon: "\uD83D\uDCC4", color: "var(--color-text-muted)" };
}

function formatDate(date: string): string {
  try {
    const d = new Date(date);
    return d.toLocaleDateString("es-CO", {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return date;
  }
}

/** Highlight file paths within text */
function highlightFiles(text: string): ReactNode[] {
  const fileRegex = /(\S+\.(?:tsx?|jsx?|json|css|html|md|yaml|yml|toml|py|rs|go))/g;
  const parts: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = fileRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    parts.push(
      <span
        key={match.index}
        style={{
          color: "var(--color-accent)",
          fontWeight: "var(--font-weight-medium, 500)" as never,
        }}
      >
        {match[1]}
      </span>,
    );
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts.length ? parts : [text];
}

// ─── Shared Header ───────────────────────────────────────

function ArtifactHeader({
  icon,
  title,
  date,
  agent,
  type,
}: {
  icon: string;
  title: string;
  date: string;
  agent: string;
  type: string;
}) {
  const meta = getMeta(type);
  return (
    <>
      <div style={styles.headerRow}>
        <span style={styles.headerIcon}>{icon}</span>
        <span style={styles.headerTitle}>{title}</span>
      </div>
      <div style={styles.metaRow}>
        <span style={styles.metaText}>{formatDate(date)}</span>
        <span
          style={styles.badge(
            "rgba(45, 212, 191, 0.12)",
            "var(--color-accent)",
          )}
        >
          {agent}
        </span>
        <span
          style={styles.badge(
            `color-mix(in srgb, ${meta.color} 15%, transparent)`,
            meta.color,
          )}
        >
          {type}
        </span>
      </div>
      <hr style={styles.separator} />
    </>
  );
}

// ─── ReportView ──────────────────────────────────────────

interface TestResult {
  passed: number;
  failed: number;
  skipped: number;
  total: number;
}

function parseTestResults(content: string): TestResult | null {
  const lines = content.split("\n");
  let passed = 0;
  let failed = 0;
  let skipped = 0;

  // Look for explicit pass/fail counts: "Tests: 5 passed, 2 failed"
  for (const line of lines) {
    const countMatch = line.match(
      /(\d+)\s*(?:passed|pass|ok|✓).*?(\d+)\s*(?:failed|fail|✗)/i,
    );
    if (countMatch) {
      return {
        passed: parseInt(countMatch[1], 10),
        failed: parseInt(countMatch[2], 10),
        skipped: 0,
        total: parseInt(countMatch[1], 10) + parseInt(countMatch[2], 10),
      };
    }
  }

  // Count individual ✓/✗ lines
  for (const line of lines) {
    if (/^\s*[✓✔√⦿]\s|^\s*pass/i.test(line)) passed++;
    if (/^\s*[✗✘×⦻]\s|^\s*fail/i.test(line)) failed++;
    if (/^\s*[-○]\s*skip/i.test(line)) skipped++;
  }

  const total = passed + failed + skipped;
  if (total === 0) return null;
  return { passed, failed, skipped, total };
}

function ReportView({ artifact }: { artifact: WorkspaceArtifact }) {
  const { icon } = getMeta("report");
  const results = parseTestResults(artifact.content);

  return (
    <div style={styles.card}>
      <ArtifactHeader
        icon={icon}
        title={artifact.title}
        date={artifact.date}
        agent={artifact.agent}
        type={artifact.type}
      />

      {results && (
        <div
          style={{
            display: "flex",
            gap: 12,
            marginBottom: 12,
            padding: "8px 12px",
            background: "var(--color-bg-subtle)",
            borderRadius: 4,
            border: "1px solid var(--color-border-subtle)",
          }}
        >
          <StatPill label="Passed" value={results.passed} color="var(--color-success)" />
          <StatPill label="Failed" value={results.failed} color="var(--color-error)" />
          {results.skipped > 0 && (
            <StatPill label="Skipped" value={results.skipped} color="var(--color-warning)" />
          )}
          <StatPill label="Total" value={results.total} color="var(--color-text-secondary)" />
          <div style={{ flex: 1 }} />
          <span
            style={{
              alignSelf: "center",
              fontSize: "var(--font-size-xs, 11px)",
              fontWeight: "var(--font-weight-semibold, 600)" as never,
              color: results.failed > 0 ? "var(--color-error)" : "var(--color-success)",
            }}
          >
            {results.failed > 0 ? "FAIL" : "PASS"}
          </span>
        </div>
      )}

      <SimpleMarkdown text={artifact.content} style={{ fontSize: "var(--font-size-sm, 12px)" }} />
    </div>
  );
}

function StatPill({
  label,
  value,
  color,
}: {
  label: string;
  value: number;
  color: string;
}) {
  return (
    <div style={{ textAlign: "center" as const }}>
      <div
        style={{
          fontSize: "var(--font-size-lg, 16px)",
          fontWeight: "var(--font-weight-semibold, 600)" as never,
          color,
        }}
      >
        {value}
      </div>
      <div
        style={{
          fontSize: "var(--font-size-xs, 11px)",
          color: "var(--color-text-muted)",
          textTransform: "uppercase" as const,
          letterSpacing: "0.04em",
        }}
      >
        {label}
      </div>
    </div>
  );
}

// ─── FlowView ────────────────────────────────────────────

interface FlowStep {
  number: number;
  text: string;
}

function parseFlowSteps(content: string): FlowStep[] {
  const lines = content.split("\n");
  const steps: FlowStep[] = [];
  for (const line of lines) {
    const m = line.match(/^\s*(\d+)\.\s+(.+)/);
    if (m) {
      steps.push({ number: parseInt(m[1], 10), text: m[2].trim() });
    }
  }
  return steps;
}

function countFileMentions(content: string): string[] {
  const fileRegex = /\S+\.(?:tsx?|jsx?|json|css|html|md|yaml|yml|toml|py|rs|go)/g;
  const matches = content.match(fileRegex);
  if (!matches) return [];
  return [...new Set(matches)];
}

function FlowView({ artifact }: { artifact: WorkspaceArtifact }) {
  const { icon } = getMeta("flow");
  const steps = parseFlowSteps(artifact.content);
  const files = countFileMentions(artifact.content);
  const hasSteps = steps.length > 0;

  return (
    <div style={styles.card}>
      <ArtifactHeader
        icon={icon}
        title={artifact.title}
        date={artifact.date}
        agent={artifact.agent}
        type={artifact.type}
      />

      {hasSteps ? (
        <div style={{ position: "relative", paddingLeft: 24 }}>
          {/* Vertical connector line */}
          <div
            style={{
              position: "absolute",
              left: 8,
              top: 4,
              bottom: 4,
              width: 2,
              background: "var(--color-border-default, var(--color-border-subtle))",
              borderRadius: 1,
            }}
          />

          {steps.map((step, i) => (
            <div
              key={i}
              style={{
                position: "relative",
                marginBottom: i < steps.length - 1 ? 12 : 0,
                paddingBottom: i < steps.length - 1 ? 4 : 0,
              }}
            >
              {/* Step dot */}
              <div
                style={{
                  position: "absolute",
                  left: -20,
                  top: 3,
                  width: 10,
                  height: 10,
                  borderRadius: "50%",
                  background: "var(--color-info)",
                  border: "2px solid var(--color-bg-element)",
                }}
              />
              <div
                style={{
                  fontSize: "var(--font-size-xs, 11px)",
                  color: "var(--color-info)",
                  fontWeight: "var(--font-weight-semibold, 600)" as never,
                  marginBottom: 2,
                }}
              >
                Paso {step.number}
              </div>
              <div
                style={{
                  fontSize: "var(--font-size-sm, 12px)",
                  color: "var(--color-text-secondary)",
                }}
              >
                {highlightFiles(step.text)}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <SimpleMarkdown text={artifact.content} style={{ fontSize: "var(--font-size-sm, 12px)" }} />
      )}

      {/* Footer */}
      {(hasSteps || files.length > 0) && (
        <>
          <hr style={styles.separator} />
          <div
            style={{
              display: "flex",
              gap: 16,
              fontSize: "var(--font-size-xs, 11px)",
              color: "var(--color-text-muted)",
            }}
          >
            {hasSteps && <span>{steps.length} pasos</span>}
            {files.length > 0 && (
              <span style={{ color: "var(--color-accent)" }}>
                {files.length} archivo{files.length !== 1 ? "s" : ""}
              </span>
            )}
          </div>
        </>
      )}
    </div>
  );
}

// ─── IncidentView ────────────────────────────────────────

interface IncidentSections {
  file: string | null;
  cause: string | null;
  fix: string | null;
  status: "resolved" | "open";
  rest: string;
}

function parseIncidentSections(content: string): IncidentSections {
  const lines = content.split("\n");
  let file: string | null = null;
  let cause: string | null = null;
  let fix: string | null = null;
  let status: "resolved" | "open" = "open";

  let currentSection: "file" | "cause" | "fix" | "status" | null = null;
  const currentLines: string[] = [];
  const restLines: string[] = [];

  const flushSection = () => {
    const text = currentLines.join("\n").trim();
    if (!text) return;
    switch (currentSection) {
      case "file":
        file = text;
        break;
      case "cause":
        cause = text;
        break;
      case "fix":
        fix = text;
        break;
      case "status":
        status = /resuelto|resolved|fixed|cerrado|closed/i.test(text)
          ? "resolved"
          : "open";
        break;
    }
    currentLines.length = 0;
  };

  for (const line of lines) {
    const sectionMatch = line.match(
      /^#+\s*(ARCHIVO|FILE|CAUSA|CAUSE|FIX|SOLUCI[ÓO]N|ESTADO|STATUS)\s*:?\s*/i,
    );
    const boldMatch = line.match(
      /^\*{0,2}(ARCHIVO|FILE|CAUSA|CAUSE|FIX|SOLUCI[ÓO]N|ESTADO|STATUS)\*{0,2}\s*:?\s*(.*)/i,
    );

    const match = sectionMatch || boldMatch;
    if (match) {
      flushSection();
      const key = match[1].toUpperCase();
      if (key === "ARCHIVO" || key === "FILE") currentSection = "file";
      else if (key === "CAUSA" || key === "CAUSE") currentSection = "cause";
      else if (key === "FIX" || key.startsWith("SOLUCI")) currentSection = "fix";
      else if (key === "ESTADO" || key === "STATUS") currentSection = "status";

      // Inline value after the label
      const tail = (sectionMatch ? "" : match[2] ?? "").trim();
      if (tail) currentLines.push(tail);
    } else if (currentSection) {
      currentLines.push(line);
    } else {
      restLines.push(line);
    }
  }
  flushSection();

  return { file, cause, fix, status, rest: restLines.join("\n").trim() };
}

function IncidentView({ artifact }: { artifact: WorkspaceArtifact }) {
  const { icon } = getMeta("incident");
  const sections = parseIncidentSections(artifact.content);

  return (
    <div style={styles.card}>
      <ArtifactHeader
        icon={icon}
        title={artifact.title}
        date={artifact.date}
        agent={artifact.agent}
        type={artifact.type}
      />

      {/* Status badge */}
      <div style={{ marginBottom: 12 }}>
        {sections.status === "resolved" ? (
          <span
            style={styles.badge(
              "rgba(74, 222, 128, 0.15)",
              "var(--color-success)",
            )}
          >
            ✓ Resuelto
          </span>
        ) : (
          <span
            style={styles.badge(
              "rgba(251, 191, 36, 0.15)",
              "var(--color-warning)",
            )}
          >
            ○ Abierto
          </span>
        )}
      </div>

      {/* File reference */}
      {sections.file && (
        <div style={styles.section}>
          <div style={styles.sectionLabel}>Archivo</div>
          <div
            style={{
              padding: "6px 10px",
              background: "var(--color-bg-subtle)",
              borderRadius: 4,
              border: "1px solid var(--color-border-subtle)",
              color: "var(--color-accent)",
              fontFamily: "inherit",
              fontSize: "var(--font-size-sm, 12px)",
              fontWeight: "var(--font-weight-medium, 500)" as never,
            }}
          >
            {sections.file}
          </div>
        </div>
      )}

      {/* Cause */}
      {sections.cause && (
        <div style={styles.section}>
          <div style={styles.sectionLabel}>Causa</div>
          <div
            style={{
              ...styles.contentPre,
              padding: "6px 10px",
              background: "rgba(248, 113, 113, 0.06)",
              borderLeft: "3px solid var(--color-error)",
              borderRadius: "0 4px 4px 0",
            }}
          >
            {sections.cause}
          </div>
        </div>
      )}

      {/* Fix — shown as diff-style green lines */}
      {sections.fix && (
        <div style={styles.section}>
          <div style={styles.sectionLabel}>Fix</div>
          <div
            style={{
              padding: "6px 10px",
              background: "rgba(74, 222, 128, 0.06)",
              borderLeft: "3px solid var(--color-success)",
              borderRadius: "0 4px 4px 0",
              fontFamily: "inherit",
              fontSize: "var(--font-size-sm, 12px)",
              whiteSpace: "pre-wrap" as const,
              wordBreak: "break-word" as const,
              lineHeight: 1.6,
            }}
          >
            {sections.fix.split("\n").map((line, i) => (
              <div
                key={i}
                style={{
                  color: line.startsWith("+")
                    ? "var(--color-success)"
                    : line.startsWith("-")
                      ? "var(--color-error)"
                      : "var(--color-text-secondary)",
                }}
              >
                {highlightFiles(line)}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Remaining content */}
      {sections.rest && (
        <div style={styles.section}>
          <SimpleMarkdown text={sections.rest} style={{ fontSize: "var(--font-size-sm, 12px)" }} />
        </div>
      )}
    </div>
  );
}

// ─── GenericView ─────────────────────────────────────────

function GenericView({ artifact }: { artifact: WorkspaceArtifact }) {
  const { icon } = getMeta(artifact.type);

  return (
    <div style={styles.card}>
      <ArtifactHeader
        icon={icon}
        title={artifact.title}
        date={artifact.date}
        agent={artifact.agent}
        type={artifact.type}
      />
      <SimpleMarkdown text={artifact.content} style={{ fontSize: "var(--font-size-sm, 12px)" }} />
    </div>
  );
}

// ─── Main dispatcher ─────────────────────────────────────

export function ArtifactViewer({
  artifact,
}: {
  artifact: WorkspaceArtifact;
}) {
  switch (artifact.type) {
    case "report":
      return <ReportView artifact={artifact} />;
    case "flow":
      return <FlowView artifact={artifact} />;
    case "incident":
      return <IncidentView artifact={artifact} />;
    default:
      return <GenericView artifact={artifact} />;
  }
}

// Named exports for individual views
export { ReportView, FlowView, IncidentView, GenericView, ArtifactHeader };
export type { WorkspaceArtifact };
