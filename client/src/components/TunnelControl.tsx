import { useState, useEffect } from "react";
import { useOfficeStore } from "../store";
import { Radio, Loader } from "lucide-react";
import { RemoteAccessPanel } from "./RemoteAccessPanel";
export function TunnelControl() {
  const theme = useOfficeStore((s) => s.theme);
  const btnClass = theme === "pixelart" ? "rpg-btn-grey" : "dm-btn";
  const [active, setActive] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/tunnel/status`)
      .then((r) => r.json())
      .then((data) => { setActive(data.active); setUrl(data.url); })
      .catch(() => {});
  }, []);

  const toggle = async () => {
    setError(null);
    setLoading(true);
    try {
      if (active) {
        await fetch(`/api/tunnel/stop`, { method: "POST" });
        setActive(false); setUrl(null);
      } else {
        const res = await fetch(`/api/tunnel/start`, { method: "POST" });
        const data = await res.json();
        if (res.ok) { setActive(true); setUrl(data.url); }
        else { setError(data.error); }
      }
    } catch (err) { setError((err as Error).message); }
    setLoading(false);
  };

  return (
    <>
      <button className={btnClass} onClick={toggle} disabled={loading}
        title={active ? `Remote: ${url}` : "Activar acceso remoto"}
        style={{ position: "relative" }}>
        {loading ? <Loader size={14} /> : <Radio size={14} />}
        {active && <span style={{ position: "absolute", top: -2, right: -2, width: 6, height: 6, borderRadius: "50%", background: "#22c55e" }} />}
      </button>

      {active && url && (
        <button className={btnClass} onClick={() => setShowQr(!showQr)} title="Acceso remoto & QR">QR</button>
      )}

      {showQr && url && (
        <div style={{
          position: "fixed", top: 0, left: 0, right: 0, bottom: 0,
          background: "rgba(0,0,0,0.7)", display: "flex", alignItems: "center",
          justifyContent: "center", zIndex: 10000,
        }} onClick={() => setShowQr(false)}>
          <div style={{ background: "var(--bg-secondary, #fff)", padding: 24, borderRadius: 12, textAlign: "center", color: "var(--text-primary, #000)", maxWidth: 420, width: "90%", maxHeight: "90vh", overflowY: "auto" }}
               onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: "0 0 12px" }}>Acceso Remoto</h3>

            {/* Code + Sessions */}
            <RemoteAccessPanel tunnelUrl={url} />

            {/* QR */}
            <div style={{ borderTop: "1px solid var(--border-primary, #ddd)", marginTop: 12, paddingTop: 12 }}>
              <p style={{ margin: "0 0 8px", fontSize: 13, color: "var(--text-secondary, #666)" }}>Escanear para conectar</p>
              <img src={`/api/tunnel/qr`} alt="QR Code" width={200} height={200} />
              <p style={{ margin: "8px 0 0", fontSize: 11, color: "var(--text-secondary, #666)", wordBreak: "break-all" }}>{url}</p>
              <button onClick={() => { navigator.clipboard.writeText(url); }}
                style={{ marginTop: 8, padding: "4px 12px", cursor: "pointer", fontSize: 12 }}>Copiar URL</button>
            </div>
          </div>
        </div>
      )}

      {error && <span style={{ color: "var(--color-error)", fontSize: 11, marginLeft: 4 }}>{error}</span>}
    </>
  );
}
