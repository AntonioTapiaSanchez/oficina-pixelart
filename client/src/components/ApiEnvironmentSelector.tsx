import { useState } from "react";
import { useOfficeStore } from "../store";
import "./rpg-chat.css";

export function ApiEnvironmentSelector() {
  const theme = useOfficeStore((s) => s.theme);
  const environments = useOfficeStore((s) => s.apiEnvironments);
  const setEnvironments = useOfficeStore((s) => s.setApiEnvironments);
  const selectedEnvId = useOfficeStore((s) => s.apiSelectedEnvId);
  const setSelectedEnvId = useOfficeStore((s) => s.setApiSelectedEnvId);
  const localOverrides = useOfficeStore((s) => s.apiLocalOverrides);
  const setLocalOverrides = useOfficeStore((s) => s.setApiLocalOverrides);

  const [loading, setLoading] = useState(false);

  const inputStyle: React.CSSProperties = {
    background: "var(--input-bg)",
    border: "1px solid var(--input-border)",
    color: "var(--color-text-primary)",
    padding: "4px 8px",
    fontSize: "var(--font-size-xs)",
    borderRadius: theme === "pixelart" ? 0 : "var(--radius-sm)",
    fontFamily: "'JetBrains Mono', monospace",
    outline: "none",
  };

  const selectEnv = async (envId: string) => {
    if (!envId) {
      setSelectedEnvId(null);
      return;
    }
    setSelectedEnvId(envId);
    setLoading(true);
    try {
      const res = await fetch(`/api/postman/environments/${envId}`);
      const data = await res.json();
      if (data.environment) {
        // Update environment values in store
        const updated = environments.map((e: any) =>
          (e.uid || e.id) === envId
            ? { ...e, values: (data.environment.values || []).map((v: any) => ({
                key: v.key || "", value: v.value || "", enabled: v.enabled !== false,
              })) }
            : e
        );
        setEnvironments(updated);

        // Auto-fill localOverrides with env values for variables that exist but are empty
        const envValues: Record<string, string> = {};
        for (const v of data.environment.values || []) {
          if (v.enabled && v.key && v.value) envValues[v.key] = v.value;
        }
        const merged = { ...localOverrides };
        for (const [k, v] of Object.entries(envValues)) {
          if (k in merged && !merged[k]) merged[k] = v;
        }
        setLocalOverrides(merged);
      }
    } catch (err) {
      console.error("[api-env] fetch env", err);
    }
    setLoading(false);
  };

  const selectedEnv = environments.find((e: any) => (e.uid || e.id) === selectedEnvId);

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
      <span style={{ fontSize: "var(--font-size-xs)", color: "var(--color-text-muted)", fontWeight: 600, flexShrink: 0 }}>
        Entorno:
      </span>
      <select
        value={selectedEnvId || ""}
        onChange={(e) => selectEnv(e.target.value)}
        style={{ ...inputStyle, minWidth: 120 }}
        disabled={loading}
      >
        <option value="">Ninguno</option>
        {environments.map((env: any) => (
          <option key={env.uid || env.id} value={env.uid || env.id}>
            {env.name}
          </option>
        ))}
      </select>
      {loading && <span style={{ fontSize: "var(--font-size-xs)", color: "var(--color-text-muted)" }}>Cargando...</span>}
      {selectedEnv && (
        <span style={{ fontSize: "var(--font-size-xs)", color: "var(--color-success)" }}>
          ✓ {selectedEnv.values?.filter((v: any) => v.enabled).length || 0} variables
        </span>
      )}
    </div>
  );
}
