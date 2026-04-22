import { useState, useEffect } from "react";
import { useOfficeStore } from "../store";
import "./rpg-chat.css";
import { StashManager } from "./StashManager";

interface BranchInfo {
  name: string;
  current: boolean;
  upstream?: string;
}

export function BranchManager() {
  const [branches, setBranches] = useState<BranchInfo[]>([]);
  const [currentBranch, setCurrentBranch] = useState("");
  const [newBranchName, setNewBranchName] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const theme = useOfficeStore(s => s.theme);

  const refresh = async () => {
    try {
      const res = await fetch(`/api/git/branches`);
      const data = await res.json();
      setBranches(data.branches || []);
      setCurrentBranch(data.current || "");
      useOfficeStore.getState().setCurrentBranch(data.current || null);
    } catch {
      setError("Error cargando branches");
    }
  };

  useEffect(() => {
    refresh();
  }, []);

  const createBranch = async () => {
    const name = newBranchName.trim();
    if (!name) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/git/branch`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      if (!res.ok) {
        const d = await res.json();
        setError(d.error || "Error creando branch");
      } else {
        setNewBranchName("");
        await refresh();
      }
    } catch {
      setError("Error de red");
    }
    setLoading(false);
  };

  const switchBranch = async (name: string) => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/git/branch`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, checkout: true }),
      });
      if (!res.ok) {
        const d = await res.json();
        setError(d.error || "Error cambiando branch");
      } else {
        await refresh();
      }
    } catch {
      setError("Error de red");
    }
    setLoading(false);
  };

  const mergeBranch = async (name: string) => {
    if (!confirm(`Merge '${name}' en '${currentBranch}'?`)) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/git/merge`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ branch: name }),
      });
      if (!res.ok) {
        const d = await res.json();
        setError(d.error || "Error en merge");
      } else {
        await refresh();
      }
    } catch {
      setError("Error de red");
    }
    setLoading(false);
  };

  const deleteBranch = async (name: string) => {
    if (!confirm(`Eliminar branch '${name}'?`)) return;
    setLoading(true); setError("");
    try {
      const res = await fetch(`/api/git/branch`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, action: "delete" }),
      });
      if (!res.ok) { const d = await res.json(); setError(d.error || "Error eliminando branch"); }
      else { await refresh(); }
    } catch { setError("Error de red"); }
    setLoading(false);
  };

  return (
    <div style={containerStyle}>
      {/* Current branch */}
      <div style={sectionStyle}>
        <div style={sectionHeaderStyle}>BRANCH ACTUAL</div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ color: "var(--color-success)", fontSize: "var(--font-size-sm)" }}>⎇</span>
          <span style={{ color: "var(--color-accent)", fontSize: "var(--font-size-base)" }}>{currentBranch || "—"}</span>
          <button onClick={refresh} className={theme === 'pixelart' ? 'rpg-btn-beige' : 'dm-btn'} style={microBtnStyle}>
            ↻
          </button>
        </div>
      </div>

      {/* Error */}
      {error && (
        <div style={{ color: "var(--color-error)", fontSize: "var(--font-size-xs)", padding: "4px 8px", background: "rgba(139,58,58,0.15)", borderRadius: 2, marginBottom: 6 }}>
          {error}
        </div>
      )}

      {/* Create branch */}
      <div style={sectionStyle}>
        <div style={sectionHeaderStyle}>CREAR BRANCH</div>
        <div style={{ display: "flex", gap: 6 }}>
          <div className={theme === 'pixelart' ? 'rpg-input-wrapper' : 'dm-input-wrapper'} style={{ flex: 1 }}>
            <input
              value={newBranchName}
              onChange={(e) => setNewBranchName(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") createBranch(); }}
              placeholder="nombre-del-branch..."
              style={inputStyle}
            />
          </div>
          <button
            onClick={createBranch}
            disabled={!newBranchName.trim() || loading}
            className={theme === 'pixelart' ? 'rpg-btn-brown' : 'dm-btn-primary'}
            style={btnStyle}
          >
            CREAR
          </button>
        </div>
      </div>

      {/* Branch list */}
      <div style={sectionStyle}>
        <div style={sectionHeaderStyle}>BRANCHES ({branches.length})</div>
        <div style={{ maxHeight: 180, overflowY: "auto" }}>
          {branches.length === 0 ? (
            <span style={mutedStyle}>Sin branches</span>
          ) : (
            branches.map((b) => (
              <div
                key={b.name}
                style={{
                  ...branchRowStyle,
                  background: b.current ? "rgba(74, 222, 128, 0.1)" : "transparent",
                  borderLeft: b.current ? "3px solid var(--color-success)" : "3px solid transparent",
                }}
              >
                <span style={{ color: b.current ? "var(--color-success)" : "var(--color-text-secondary)", fontSize: "var(--font-size-sm)", flex: 1, wordBreak: "break-all" }}>
                  {b.name}
                </span>
                {b.current ? (
                  <span style={{ color: "var(--color-success)", fontSize: "var(--font-size-xs)", letterSpacing: 1, border: "1px solid var(--color-success)", padding: "1px 4px", borderRadius: 2, whiteSpace: "nowrap" }}>
                    ACTUAL
                  </span>
                ) : (
                  <>
                    <button
                      onClick={() => switchBranch(b.name)}
                      disabled={loading}
                      className={theme === 'pixelart' ? 'rpg-btn-beige' : 'dm-btn'}
                      style={microBtnStyle}
                    >
                      CAMBIAR
                    </button>
                    <button
                      onClick={() => mergeBranch(b.name)}
                      disabled={loading}
                      className={theme === 'pixelart' ? 'rpg-btn-brown' : 'dm-btn-primary'}
                      style={microBtnStyle}
                    >
                      MERGE
                    </button>
                    <button
                      onClick={() => deleteBranch(b.name)}
                      disabled={loading}
                      style={{ ...microBtnStyle, background: "rgba(139,58,58,0.3)", color: "var(--color-error)", border: "1px solid var(--color-error)" }}
                    >
                      ✕
                    </button>
                  </>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      <StashManager />
    </div>
  );
}

const containerStyle: React.CSSProperties = {
  padding: "8px",
  
  display: "flex",
  flexDirection: "column",
  gap: 4,
};

const sectionStyle: React.CSSProperties = {
  marginBottom: 10,
};

const sectionHeaderStyle: React.CSSProperties = {
  color: "var(--color-text-muted)",
  fontSize: "var(--font-size-sm)",
  letterSpacing: 2,
  marginBottom: 6,
  borderBottom: "1px solid var(--color-border-subtle)",
  paddingBottom: 3,
};

const branchRowStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  padding: "6px 8px",
  borderRadius: 3,
  marginBottom: 2,
};

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "4px 8px",
  background: "transparent",
  border: "none",
  color: "var(--color-text-primary)",
  fontSize: "var(--font-size-sm)",
  outline: "none",
};

const btnStyle: React.CSSProperties = {
  fontSize: "var(--font-size-sm)",
  padding: "3px 8px",
  cursor: "pointer",
  whiteSpace: "nowrap",
};

const microBtnStyle: React.CSSProperties = {
  fontSize: "var(--font-size-xs)",
  padding: "2px 6px",
  cursor: "pointer",
  whiteSpace: "nowrap",
};

const mutedStyle: React.CSSProperties = {
  color: "var(--color-text-muted)",
  fontSize: "var(--font-size-sm)",
};
