import { useEffect, useState } from "react";
import { useOfficeStore } from "./store";
import { Toolbar } from "./components/Toolbar";
import { ConnectDialog } from "./components/ConnectDialog";
import { OnboardingWizard } from "./components/OnboardingWizard";
import { MainPanel } from "./components/MainPanel";
import { StatusBar } from "./components/StatusBar";
import { OfficeScene } from "./pixi/OfficeScene";
import { AudioPlayer } from "./components/AudioPlayer";
import { unlockAudioContext } from "./audio/audio-queue";
import RemoteLoginScreen from "./components/RemoteLoginScreen";

export function App() {
  const theme = useOfficeStore((s) => s.theme);
  const projectName = useOfficeStore((s) => s.projectName);
  const projectPath = useOfficeStore((s) => s.projectPath);
  const agentCount = useOfficeStore((s) => Object.keys(s.agents).length);
  const reconnect = useOfficeStore((s) => s.reconnect);
  const showCity = useOfficeStore((s) => s.showCity);
  const isRemote = useOfficeStore((s) => s.isRemote);
  const isAuthenticated = useOfficeStore((s) => s.isAuthenticated);
  const ownerName = useOfficeStore((s) => s.ownerName);
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const [onboardingDone, setOnboardingDone] = useState(false);

  // Remote devices: hide city (no Pixi canvas on mobile/tablet)
  useEffect(() => {
    if (isRemote) {
      useOfficeStore.setState({ showCity: false });
    }
  }, [isRemote]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    if (isRemote) {
      fetch("/auth/status", { credentials: "include" })
        .then((r) => r.json())
        .then((data) => {
          if (data.isAuthenticated) {
            useOfficeStore.setState({ isAuthenticated: true });
          }
        })
        .catch(() => {});
    } else {
      // Local access — always authenticated
      useOfficeStore.setState({ isAuthenticated: true });
    }
  }, [isRemote]);

  useEffect(() => {
    if (projectPath && agentCount === 0 && !onboardingDone) {
      reconnect().then(() => {
        // Check after reconnect if we still have 0 agents
        const currentCount = Object.keys(useOfficeStore.getState().agents).length;
        if (currentCount === 0) {
          setNeedsOnboarding(true);
        }
      });
    }
  }, [projectPath, agentCount, reconnect, onboardingDone]);

  const handleLogout = async () => {
    await fetch("/auth/logout", { method: "POST", credentials: "include" });
    useOfficeStore.getState().clearSession();
  };

  // Remote access — require authentication
  if (isRemote && !isAuthenticated) {
    return <RemoteLoginScreen />;
  }

  // Not connected — show ConnectDialog (project picker with file browser + auto-discovery)
  if (!projectName || !projectPath) {
    return <ConnectDialog />
  }

  // Needs onboarding (no agents found)
  if (needsOnboarding && !onboardingDone) {
    return (
      <OnboardingWizard
        projectPath={projectPath}
        onComplete={() => {
          setNeedsOnboarding(false);
          setOnboardingDone(true);
          reconnect(); // Re-scan for new agents
        }}
        onSkip={() => {
          setNeedsOnboarding(false);
          setOnboardingDone(true);
        }}
      />
    );
  }

  const isMobile = typeof window !== "undefined" && window.innerWidth < 768;

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100dvh", overflow: "hidden", maxWidth: "100vw" }}
      onClick={unlockAudioContext} onTouchStart={unlockAudioContext}>
      {isRemote && isAuthenticated && (
        <div className="remote-session-banner">
          Sesion remota — conectado al equipo de {ownerName || "desconocido"}
          <button onClick={handleLogout} className="remote-logout-btn">
            Cerrar sesion
          </button>
        </div>
      )}
      {!isMobile && <Toolbar />}
      <div style={{ display: "flex", flex: 1, overflow: "hidden", minHeight: 0 }}>
        {showCity && !isMobile && (
          <div style={{ width: "55%", minWidth: 400, borderRight: "1px solid var(--color-border-subtle)" }}>
            <OfficeScene />
          </div>
        )}
        <MainPanel />
      </div>
      <StatusBar />
      <AudioPlayer />
    </div>
  );
}
