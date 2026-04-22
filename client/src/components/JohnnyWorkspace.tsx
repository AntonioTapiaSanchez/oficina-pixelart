import { useEffect, useState } from "react";
import type {
  JohnnyNote,
  JohnnyReminder,
  JohnnyDecision,
  JohnnyList,
} from "@oficina/shared";
import { SimpleMarkdown } from "./SimpleMarkdown";

type WorkspaceTab = "notas" | "recordatorios" | "decisiones" | "listas";

export function JohnnyWorkspace() {
  const [tab, setTab] = useState<WorkspaceTab>("notas");
  const [notes, setNotes] = useState<JohnnyNote[]>([]);
  const [reminders, setReminders] = useState<JohnnyReminder[]>([]);
  const [decisions, setDecisions] = useState<JohnnyDecision[]>([]);
  const [lists, setLists] = useState<JohnnyList[]>([]);

  useEffect(() => {
    const safeFetch = (url: string) => fetch(url).then(r => r.ok ? r.json() : null).catch(() => null);
    safeFetch("/api/desk/notes").then(d => d?.notes && setNotes(d.notes));
    safeFetch("/api/desk/reminders?active=true").then(d => d?.reminders && setReminders(d.reminders));
    safeFetch("/api/desk/decisions").then(d => d?.decisions && setDecisions(d.decisions));
    safeFetch("/api/desk/lists").then(d => d?.lists && setLists(d.lists));
  }, []);

  const allEmpty = notes.length === 0 && reminders.length === 0 && decisions.length === 0 && lists.length === 0;

  if (allEmpty) {
    return (
      <div style={emptyStyle}>
        Escritorio vacio. Johnny anotara aqui cuando trabaje.
      </div>
    );
  }

  return (
    <div style={containerStyle}>
      <div style={innerTabBarStyle}>
        {(["notas", "recordatorios", "decisiones", "listas"] as WorkspaceTab[]).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            style={{
              ...innerTabBtnStyle,
              background: tab === t ? "rgba(139,69,19,0.3)" : "transparent",
            }}
          >
            {tabLabels[t]}
          </button>
        ))}
      </div>
      <div style={contentStyle}>
        {tab === "notas" && <NotesView notes={notes} />}
        {tab === "recordatorios" && <RemindersView reminders={reminders} />}
        {tab === "decisiones" && <DecisionsView decisions={decisions} />}
        {tab === "listas" && <ListsView lists={lists} />}
      </div>
    </div>
  );
}

const tabLabels: Record<WorkspaceTab, string> = {
  notas: "Notas",
  recordatorios: "Recordatorios",
  decisiones: "Decisiones",
  listas: "Listas",
};

function SourceBadge({ source }: { source: "auto" | "user" }) {
  const label = source === "auto" ? "auto" : "usuario";
  const bg = source === "auto" ? "var(--color-accent)" : "var(--color-info)";
  return (
    <span style={{ ...sourceBadgeStyle, background: bg }}>{label}</span>
  );
}

function NotesView({ notes }: { notes: JohnnyNote[] }) {
  if (notes.length === 0) return <div style={sectionEmptyStyle}>Sin notas</div>;
  return (
    <div style={listStyle}>
      {notes.map((n) => (
        <div key={n.id} style={itemStyle}>
          <div style={itemHeaderStyle}>
            <SourceBadge source={n.source} />
            <span style={tsStyle}>{formatDate(n.ts)}</span>
          </div>
          <SimpleMarkdown text={n.text} style={itemTextStyle} />
        </div>
      ))}
    </div>
  );
}

function RemindersView({ reminders }: { reminders: JohnnyReminder[] }) {
  if (reminders.length === 0) return <div style={sectionEmptyStyle}>Sin recordatorios</div>;
  const now = new Date();
  return (
    <div style={listStyle}>
      {reminders.map((r) => {
        const isPast = new Date(r.triggerAt) < now;
        return (
          <div
            key={r.id}
            style={{
              ...itemStyle,
              borderLeft: isPast ? "3px solid var(--color-danger)" : "3px solid transparent",
            }}
          >
            <div style={itemHeaderStyle}>
              <SourceBadge source={r.source} />
              <span style={tsStyle}>
                {isPast ? "VENCIDO" : formatDate(r.triggerAt)}
              </span>
            </div>
            <SimpleMarkdown text={r.text} style={itemTextStyle} />
          </div>
        );
      })}
    </div>
  );
}

function DecisionsView({ decisions }: { decisions: JohnnyDecision[] }) {
  if (decisions.length === 0) return <div style={sectionEmptyStyle}>Sin decisiones pendientes</div>;
  const now = Date.now();
  return (
    <div style={listStyle}>
      {decisions.map((d) => {
        const daysOpen = Math.floor((now - new Date(d.ts).getTime()) / 86400000);
        return (
          <div key={d.id} style={itemStyle}>
            <div style={itemHeaderStyle}>
              <span style={daysStyle}>{daysOpen}d abierta</span>
            </div>
            <SimpleMarkdown text={d.text} style={itemTextStyle} />
            {d.context && (
              <SimpleMarkdown text={d.context} style={contextStyle} />
            )}
          </div>
        );
      })}
    </div>
  );
}

function ListsView({ lists }: { lists: JohnnyList[] }) {
  if (lists.length === 0) return <div style={sectionEmptyStyle}>Sin listas</div>;
  return (
    <div style={listStyle}>
      {lists.map((l) => (
        <div key={l.id} style={itemStyle}>
          <div style={{ ...itemTextStyle, fontWeight: 600, marginBottom: 4 }}>{l.title}</div>
          {l.items.map((item, i) => (
            <div key={i} style={{ ...checkItemStyle, opacity: item.done ? 0.5 : 1 }}>
              <span style={checkboxStyle}>{item.done ? "✓" : "○"}</span>
              <SimpleMarkdown text={item.text} style={{ flex: 1 }} />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

function formatDate(ts: string): string {
  try {
    return new Date(ts).toLocaleString("es", {
      hour: "2-digit",
      minute: "2-digit",
      day: "2-digit",
      month: "short",
      hour12: false,
    });
  } catch {
    return ts;
  }
}

// ─── Styles ──────────────────────────

const containerStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  height: "100%",
};

const emptyStyle: React.CSSProperties = {
  padding: 24,
  textAlign: "center",
  color: "var(--color-text-secondary)",
  fontSize: "var(--font-size-sm)",
  fontFamily: "var(--font-family)",
};

const innerTabBarStyle: React.CSSProperties = {
  display: "flex",
  gap: 2,
  padding: "4px 8px",
  borderBottom: "1px solid rgba(255,255,255,0.06)",
  flexShrink: 0,
};

const innerTabBtnStyle: React.CSSProperties = {
  padding: "4px 8px",
  border: "none",
  cursor: "pointer",
  fontSize: "var(--font-size-xs)",
  color: "var(--color-text-primary)",
  borderRadius: 4,
  fontFamily: "var(--font-family)",
};

const contentStyle: React.CSSProperties = {
  flex: 1,
  overflowY: "auto",
};

const listStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 6,
  padding: 10,
};

const itemStyle: React.CSSProperties = {
  background: "rgba(255,255,255,0.03)",
  borderRadius: 6,
  padding: "8px 10px",
};

const itemHeaderStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 6,
  marginBottom: 4,
};

const itemTextStyle: React.CSSProperties = {
  color: "var(--color-text-primary)",
  fontSize: "var(--font-size-xs)",
  fontFamily: "var(--font-family)",
  lineHeight: 1.4,
};

const sourceBadgeStyle: React.CSSProperties = {
  borderRadius: 6,
  padding: "1px 5px",
  fontSize: 10,
  color: "#fff",
  flexShrink: 0,
};

const tsStyle: React.CSSProperties = {
  color: "var(--color-text-secondary)",
  fontSize: 10,
};

const daysStyle: React.CSSProperties = {
  color: "var(--color-warning)",
  fontSize: 10,
  fontWeight: 600,
};

const contextStyle: React.CSSProperties = {
  color: "var(--color-text-secondary)",
  fontSize: 10,
  marginTop: 4,
  fontStyle: "italic",
};

const sectionEmptyStyle: React.CSSProperties = {
  padding: 16,
  textAlign: "center",
  color: "var(--color-text-secondary)",
  fontSize: "var(--font-size-xs)",
};

const checkItemStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "flex-start",
  gap: 6,
  fontSize: "var(--font-size-xs)",
  color: "var(--color-text-primary)",
  fontFamily: "var(--font-family)",
  paddingLeft: 8,
  lineHeight: 1.6,
};

const checkboxStyle: React.CSSProperties = {
  flexShrink: 0,
  width: 14,
  fontSize: 11,
  color: "var(--color-text-muted)",
  marginTop: 2,
};
