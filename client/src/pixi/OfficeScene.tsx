import { useEffect, useRef, useCallback } from "react";
import { Application } from "pixi.js";
import { useOfficeStore } from "../store";
import { SceneManager } from "./SceneManager";
import type { Agent } from "@oficina/shared";

export function OfficeScene() {
  const containerRef = useRef<HTMLDivElement>(null);
  const appRef = useRef<Application | null>(null);
  const sceneManagerRef = useRef<SceneManager | null>(null);
  const readyRef = useRef(false);

  const agents = useOfficeStore((s) => s.agents);
  const agentProcesses = useOfficeStore((s) => s.agentProcesses);
  const selectedAgentId = useOfficeStore((s) => s.selectedAgentId);

  const syncAgents = useCallback((agentRecord: Record<string, Agent>) => {
    const manager = sceneManagerRef.current;
    if (!manager || !readyRef.current) return;
    manager.updateAgents(agentRecord);
  }, []);

  // Init Pixi
  useEffect(() => {
    const container = containerRef.current;
    if (!container || appRef.current) return;

    const app = new Application();
    appRef.current = app;

    const width = container.clientWidth || 800;
    const height = container.clientHeight || 550;

    app.init({
      width,
      height,
      background: 0x0a0a1a,
      antialias: false,
      autoDensity: true,
      resolution: window.devicePixelRatio || 1,
      preference: "webgl",
    }).then(async () => {
      container.appendChild(app.canvas);
      app.canvas.style.width = "100%";
      app.canvas.style.height = "100%";
      app.canvas.style.imageRendering = "pixelated";

      // Create and init SceneManager
      const manager = new SceneManager(width, height);
      sceneManagerRef.current = manager;
      app.stage.addChild(manager);

      await manager.init();

      // Ticker
      app.ticker.add((ticker) => {
        manager.tick(ticker.deltaTime);
      });

      readyRef.current = true;

      // Initial sync
      const currentAgents = useOfficeStore.getState().agents;
      if (Object.keys(currentAgents).length > 0) {
        syncAgents(currentAgents);
      }
    });

    // ESC key handler
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        sceneManagerRef.current?.handleExitRequest();
      }
    };
    // Custom event from Toolbar "← Ciudad" button (bridges React → Pixi)
    const handleExitEvent = () => {
      sceneManagerRef.current?.handleExitRequest();
    };
    // Debug: force map size
    const handleForceMap = (e: Event) => {
      const size = (e as CustomEvent).detail as string;
      sceneManagerRef.current?.forceMapSize(size as "small" | "medium" | "large");
    };
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("oficina:exit-to-city", handleExitEvent);
    window.addEventListener("oficina:force-map", handleForceMap);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("oficina:exit-to-city", handleExitEvent);
      window.removeEventListener("oficina:force-map", handleForceMap);
    };
  }, [syncAgents]);

  // Sync on agent or process changes
  useEffect(() => {
    syncAgents(agents);
  }, [agents, agentProcesses, syncAgents]);

  // Selection highlight
  useEffect(() => {
    sceneManagerRef.current?.setAgentSelected(selectedAgentId);
  }, [selectedAgentId]);

  return <div ref={containerRef} style={{ width: "100%", height: "100%" }} />;
}
