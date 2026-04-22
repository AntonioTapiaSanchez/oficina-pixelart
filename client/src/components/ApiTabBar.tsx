import { useOfficeStore } from "../store";
import { X } from "lucide-react";

const METHOD_COLORS: Record<string, string> = {
  GET: "var(--color-method-get)",
  POST: "var(--color-method-post)",
  PUT: "var(--color-method-put)",
  PATCH: "var(--color-method-patch)",
  DELETE: "var(--color-method-delete)",
  OPTIONS: "var(--color-method-options)",
  HEAD: "var(--color-method-head)",
};

export function ApiTabBar() {
  const tabs = useOfficeStore((s) => s.apiTabs);
  const activeTabId = useOfficeStore((s) => s.apiActiveTabId);
  const setActiveTab = useOfficeStore((s) => s.setActiveApiTab);
  const removeTab = useOfficeStore((s) => s.removeApiTab);
  const theme = useOfficeStore((s) => s.theme);

  if (tabs.length === 0) return null;

  return (
    <div
      style={{
        display: "flex",
        gap: 2,
        overflowX: "auto",
        flexShrink: 0,
        borderBottom: "1px solid var(--color-border-default)",
        padding: "0 8px",
        scrollbarWidth: "thin",
      }}
    >
      {tabs.map((tab) => {
        const isActive = tab.id === activeTabId;
        const method = tab.request.method.toUpperCase();
        const color = METHOD_COLORS[method] || "var(--color-method-head)";
        return (
          <div
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              padding: "6px 10px",
              cursor: "pointer",
              fontSize: "var(--font-size-xs)",
              borderBottom: isActive ? "2px solid var(--color-accent)" : "2px solid transparent",
              opacity: isActive ? 1 : 0.6,
              whiteSpace: "nowrap",
              maxWidth: 200,
              flexShrink: 0,
            }}
            className="api-tree-item"
          >
            <span style={{ color, fontWeight: 700, fontSize: 9 }}>{method}</span>
            <span
              style={{
                color: "var(--color-text-primary)",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {tab.request.name}
            </span>
            {tab.dirty && (
              <span style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--color-warning)", flexShrink: 0 }} />
            )}
            <button
              onClick={(e) => { e.stopPropagation(); removeTab(tab.id); }}
              style={{
                background: "none",
                border: "none",
                color: "var(--color-text-muted)",
                cursor: "pointer",
                padding: 0,
                display: "flex",
                flexShrink: 0,
              }}
              title="Cerrar pestana"
            >
              <X size={12} />
            </button>
          </div>
        );
      })}
      {tabs.length >= 8 && (
        <span style={{ color: "var(--color-warning)", fontSize: 10, alignSelf: "center", padding: "0 8px", flexShrink: 0 }}>
          {tabs.length}/10
        </span>
      )}
    </div>
  );
}
