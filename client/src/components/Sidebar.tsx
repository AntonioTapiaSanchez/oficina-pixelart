import { useOfficeStore, type SidebarSection } from "../store";
import {
  FolderOpen,
  GitBranch,
  Activity,
  Zap,
  Globe,
  TerminalSquare,
  ClipboardList,
  type LucideIcon,
} from "lucide-react";
import "./rpg-chat.css";

interface SidebarItem {
  id: SidebarSection;
  Icon: LucideIcon;
  label: string;
  shortcut: string;
}

const ITEMS: SidebarItem[] = [
  { id: "proyecto", Icon: FolderOpen, label: "Proyecto", shortcut: "Ctrl+1" },
  { id: "git", Icon: GitBranch, label: "Git", shortcut: "Ctrl+2" },
  { id: "monitor", Icon: Activity, label: "Monitor", shortcut: "Ctrl+3" },
  { id: "workflows", Icon: Zap, label: "Workflows", shortcut: "Ctrl+4" },
  { id: "api", Icon: Globe, label: "API", shortcut: "Ctrl+5" },
  { id: "terminal", Icon: TerminalSquare, label: "Terminal", shortcut: "Ctrl+6" },
  { id: "asana", Icon: ClipboardList, label: "Asana", shortcut: "Ctrl+7" },
];

export function Sidebar() {
  const active = useOfficeStore((s) => s.activeSidebarSection);
  const setSection = useOfficeStore((s) => s.setActiveSidebarSection);
  const pendingLearnings = useOfficeStore((s) => s.pendingLearnings);

  const getBadge = (id: SidebarSection): string | null => {
    if (id === "monitor" && pendingLearnings.length > 0) return String(pendingLearnings.length);
    return null;
  };

  return (
    <div style={sidebarStyle}>
      {ITEMS.map((item) => {
        const isActive = active === item.id;
        const badge = getBadge(item.id);
        return (
          <button
            key={item.id}
            onClick={() => setSection(isActive ? null : item.id)}
            title={`${item.label} (${item.shortcut})`}
            style={{
              ...iconBtnStyle,
              background: isActive ? "var(--color-bg-element-hover)" : "transparent",
              borderLeft: isActive ? "2px solid var(--color-accent)" : "2px solid transparent",
            }}
          >
            <item.Icon
              size={20}
              strokeWidth={1.5}
              style={{
                color: isActive ? "var(--color-accent)" : "var(--color-text-secondary)",
                transition: "color 0.15s",
              }}
            />
            {badge && <span style={badgeStyle}>{badge}</span>}
          </button>
        );
      })}
    </div>
  );
}

const sidebarStyle: React.CSSProperties = {
  width: 48,
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  paddingTop: 8,
  gap: 4,
  borderRight: "1px solid var(--color-border-subtle)",
  background: "var(--sidebar-bg)",
  flexShrink: 0,
};

const iconBtnStyle: React.CSSProperties = {
  width: 44,
  height: 40,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  border: "none",
  cursor: "pointer",
  borderRadius: 4,
  position: "relative",
  transition: "background 0.15s",
};

const badgeStyle: React.CSSProperties = {
  position: "absolute",
  top: 2,
  right: 2,
  fontSize: "var(--font-size-xs)",
  background: "var(--color-error)",
  color: "#fff",
  borderRadius: 6,
  padding: "1px 4px",
  minWidth: 12,
  textAlign: "center",
  lineHeight: "12px",
  fontFamily: "var(--font-family)",
};
