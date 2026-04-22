import { useState } from "react";
import "./rpg-chat.css";
import { useOfficeStore } from "../store";
import { panelStyle } from "../styles/themeStyles";
import { CapabilitiesPanel } from "./CapabilitiesPanel";
import { VoiceToggleGlobal } from "./VoiceToggle";
import { TunnelControl } from "./TunnelControl";
import { ArrowLeft, Eye, EyeOff, LayoutGrid, HelpCircle, Sun, Moon, LogOut } from "lucide-react";

// Remote access: not localhost = device connecting via tunnel
const isRemote = (() => {
  const h = window.location.hostname;
  return h !== "localhost" && h !== "127.0.0.1" && h !== "0.0.0.0";
})();

export function Toolbar() {
  const projectName = useOfficeStore((s) => s.projectName);
  const disconnect = useOfficeStore((s) => s.disconnect);
  const showCity = useOfficeStore((s) => s.showCity);
  const toggleCity = useOfficeStore((s) => s.toggleCity);
  const currentScene = useOfficeStore((s) => s.currentScene);
  const projectPath = useOfficeStore((s) => s.projectPath);
  const theme = useOfficeStore((s) => s.theme);
  const setTheme = useOfficeStore((s) => s.setTheme);
  const [showCapabilities, setShowCapabilities] = useState(false);

  const btnCls = theme === 'pixelart' ? 'rpg-btn-beige' : 'dm-btn';
  const btnClsGrey = theme === 'pixelart' ? 'rpg-btn-grey' : 'dm-btn';

  const handleExitToCity = () => {
    window.dispatchEvent(new CustomEvent('oficina:exit-to-city'));
  };

  const forceMap = (size: string) => {
    window.dispatchEvent(new CustomEvent('oficina:force-map', { detail: size }));
  };

  return (
    <div style={{ ...toolbar, ...panelStyle(theme) }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <span style={{ color: "var(--color-accent)", fontSize: "var(--font-size-base)" }}>OFICINA</span>
        <span style={{ color: "var(--color-success)" }}>{projectName}</span>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        {/* Local-only controls: map debug, city toggle, theme, tunnel, disconnect */}
        {!isRemote && (
          <>
            <span style={{ color: "var(--color-text-muted)", fontSize: "var(--font-size-xs)" }}>MAP:</span>
            <button onClick={() => forceMap("small")} className={btnCls} style={btnDebug}>S</button>
            <button onClick={() => forceMap("medium")} className={btnCls} style={btnDebug}>M</button>
            <button onClick={() => forceMap("large")} className={btnCls} style={btnDebug}>L</button>
            <span style={{ borderLeft: "1px solid var(--color-border-default)", height: 16 }} />
            {currentScene === 'interior' && (
              <button onClick={handleExitToCity} className={btnCls} style={{ ...btnOverride, display: "flex", alignItems: "center", gap: 4 }} title="Volver a la ciudad">
                <ArrowLeft size={14} /> Ciudad
              </button>
            )}
            <button onClick={toggleCity} className={btnCls} style={{ ...btnOverride, display: "flex", alignItems: "center", gap: 4 }} title={showCity ? "Ocultar ciudad" : "Mostrar ciudad"}>
              {showCity ? <><EyeOff size={14} /> Ocultar</> : <><Eye size={14} /> Mostrar</>}
            </button>
            {projectPath && (
              <button onClick={disconnect} className={btnCls} style={{ ...btnOverride, display: "flex", alignItems: "center", gap: 4 }} title="Volver al dashboard de proyectos">
                <LayoutGrid size={14} /> Proyectos
              </button>
            )}
          </>
        )}
        <button onClick={() => setShowCapabilities(true)} className={btnCls} style={{ ...btnOverride, display: "flex", alignItems: "center" }} title="Capacidades de la plataforma">
          <HelpCircle size={14} />
        </button>
        <VoiceToggleGlobal />
        {!isRemote && <TunnelControl />}
        <button
          className={theme === 'pixelart' ? 'rpg-btn-beige' : 'dm-btn'}
          style={btnOverride}
          onClick={() => setTheme(theme === 'pixelart' ? 'dark-minimal' : 'pixelart')}
          title="Cambiar tema"
        >
          {theme === 'pixelart' ? <Sun size={14} /> : <Moon size={14} />}
        </button>
        <button onClick={disconnect} className={btnClsGrey} style={{ ...btnOverride, display: "flex", alignItems: "center", gap: 4 }}>
          <LogOut size={14} />
        </button>
      </div>
      {showCapabilities && <CapabilitiesPanel onClose={() => setShowCapabilities(false)} />}
    </div>
  );
}

const toolbar: React.CSSProperties = {
  height: 40, display: "flex", alignItems: "center",
  padding: "0 16px", justifyContent: "space-between",
};

const btnOverride: React.CSSProperties = {
  fontSize: "var(--font-size-sm)", padding: "2px 10px",
};

const btnDebug: React.CSSProperties = {
  fontSize: "var(--font-size-xs)", padding: "1px 6px", minWidth: 20,
};
