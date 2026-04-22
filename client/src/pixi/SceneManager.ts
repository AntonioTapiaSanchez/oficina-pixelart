import { Container, Graphics } from "pixi.js";
import { CityScene } from "./CityScene";
import { InteriorScene } from "./InteriorScene";
import { useOfficeStore } from "../store";
import { computeBuildingGroups } from "./buildingAssignment";
import type { MapSize } from "./MapGenerator";
import type { Agent } from "@oficina/shared";

const TRANSITION_DURATION = 700; // ms
const ZOOM_TARGET = 4;

export class SceneManager extends Container {
  private cityScene: CityScene;
  private interiorScene: InteriorScene;
  private fadeOverlay: Graphics;
  private interiorBg: Graphics;
  private transitioning = false;
  private canvasW: number;
  private canvasH: number;

  constructor(canvasW: number, canvasH: number) {
    super();
    this.canvasW = canvasW;
    this.canvasH = canvasH;

    this.cityScene = new CityScene();

    // Solid background behind interior (hides city completely)
    this.interiorBg = new Graphics();
    this.interiorBg.rect(0, 0, canvasW, canvasH);
    this.interiorBg.fill(0x000000);
    this.interiorBg.visible = false;

    this.interiorScene = new InteriorScene();
    this.interiorScene.visible = false;

    // Fade overlay for transitions
    this.fadeOverlay = new Graphics();
    this.fadeOverlay.rect(0, 0, canvasW, canvasH);
    this.fadeOverlay.fill(0x000000);
    this.fadeOverlay.alpha = 0;
    this.fadeOverlay.visible = false;

    this.addChild(this.cityScene);
    this.addChild(this.interiorBg);
    this.addChild(this.interiorScene);
    this.addChild(this.fadeOverlay); // always on top

    // Scale city to fit canvas
    this.scaleCityToFit();
  }

  async init(): Promise<void> {
    // Compute building groups first so the map generates dynamically
    const agents = useOfficeStore.getState().agents;
    const groups = computeBuildingGroups(agents);
    useOfficeStore.getState().setBuildingGroups(groups);

    await this.cityScene.init(groups);
    this.scaleCityToFit();

    // Set up building click handler
    this.cityScene.onBuildingClick((buildingId) => {
      if (!this.transitioning) {
        this.enterBuilding(buildingId);
      }
    });

    // Set up agent click handler
    this.interiorScene.setOnAgentClick((agentId) => {
      useOfficeStore.getState().selectAgent(agentId);
    });

    // Initial building group sync
    this.cityScene.updateBuildingGroups(groups);
    this.cityScene.updateActivityStates(agents, groups);
  }

  private scaleCityToFit(): void {
    // Spec requires minimum canvas size 600x400. Below this, city does not render.
    if (this.canvasW < 600 || this.canvasH < 400) {
      this.cityScene.visible = false;
      return;
    }
    this.cityScene.visible = true;
    const mapSize = this.cityScene.getMapPixelSize();
    const scaleX = this.canvasW / mapSize.w;
    const scaleY = this.canvasH / mapSize.h;
    const fitScale = Math.min(scaleX, scaleY);
    this.cityScene.scale.set(fitScale);

    // Center
    this.cityScene.x = (this.canvasW - mapSize.w * fitScale) / 2;
    this.cityScene.y = (this.canvasH - mapSize.h * fitScale) / 2;
  }

  async syncBuildingGroups(agents: Record<string, Agent>): Promise<void> {
    const states = Object.entries(agents).map(([id, a]) => `${id}:${a.state}`);
    console.log(`[scene] syncBuildingGroups`, states);
    const groups = computeBuildingGroups(agents);
    useOfficeStore.getState().setBuildingGroups(groups);

    // Rebuild the map if the template needs to change (e.g., more agents arrived)
    const rebuilt = await this.cityScene.rebuildIfNeeded(groups);
    if (rebuilt) {
      this.scaleCityToFit();
    }

    this.cityScene.updateBuildingGroups(groups);
    this.cityScene.updateActivityStates(agents, groups);
  }

  async enterBuilding(buildingId: string): Promise<void> {
    if (this.transitioning) return;
    this.transitioning = true;

    const store = useOfficeStore.getState();
    const group = store.buildingGroups.find((g) => g.id === buildingId);
    if (!group) { this.transitioning = false; return; }

    // Get building position for zoom target
    const pos = this.cityScene.getBuildingWorldPosition(buildingId);

    // Phase 1: Zoom in on city (animate scale + pivot)
    await this.animateZoomIn(pos);

    // Phase 2: Fade to black
    await this.animateFade(0, 1, 200);

    // Phase 3: Switch scenes
    this.cityScene.visible = false;
    this.interiorBg.visible = true;
    this.cityScene.scale.set(1);
    this.cityScene.pivot.set(0, 0);
    this.scaleCityToFit(); // reset for when we come back

    // Load interior — pass processes so office scenes can show per-session sprites
    await this.interiorScene.loadInterior(
      buildingId,
      store.agents,
      group.agentIds,
      store.agentProcesses,
    );

    // Center interior in canvas (no zoom — rooms are sized to fill via INTERIOR_SCALE)
    const intSize = this.interiorScene.getScenePixelSize();
    this.interiorScene.x = (this.canvasW - intSize.w) / 2;
    this.interiorScene.y = (this.canvasH - intSize.h) / 2;
    this.interiorScene.visible = true;

    // Phase 4: Fade in
    await this.animateFade(1, 0, 200);

    store.enterBuilding(buildingId);
    this.transitioning = false;
  }

  async exitToCity(): Promise<void> {
    if (this.transitioning) return;
    this.transitioning = true;

    // Phase 1: Fade out interior
    await this.animateFade(0, 1, 200);

    // Phase 2: Switch scenes
    this.interiorScene.visible = false;
    this.interiorBg.visible = false;
    this.interiorScene.cleanup();

    this.scaleCityToFit();
    this.cityScene.visible = true;

    // Refresh building states
    const agents = useOfficeStore.getState().agents;
    this.syncBuildingGroups(agents);

    // Phase 3: Fade in city
    await this.animateFade(1, 0, 200);

    useOfficeStore.getState().exitToCity();
    this.transitioning = false;
  }

  private animateZoomIn(pos: { x: number; y: number; w: number; h: number } | null): Promise<void> {
    return new Promise((resolve) => {
      if (!pos) { resolve(); return; }

      const cityScale = this.cityScene.scale.x;
      const centerX = (pos.x + pos.w / 2) * cityScale + this.cityScene.x;
      const centerY = (pos.y + pos.h / 2) * cityScale + this.cityScene.y;

      const startScale = cityScale;
      const targetScale = cityScale * ZOOM_TARGET;
      const duration = TRANSITION_DURATION - 400; // leave room for fades
      const startTime = Date.now();

      const animate = () => {
        const elapsed = Date.now() - startTime;
        const t = Math.min(elapsed / duration, 1);
        const eased = 1 - Math.pow(1 - t, 3); // ease-out cubic

        const currentScale = startScale + (targetScale - startScale) * eased;
        this.cityScene.scale.set(currentScale);

        // Keep building center fixed on screen.
        // Pixi renders container at: screenPos = position - pivot * scale
        // So to keep centerX on screen: position = centerX + pivot * scale... but
        // we want to zoom toward the building center so pivot = building center in local coords.
        const pivotX = centerX / currentScale;
        const pivotY = centerY / currentScale;
        this.cityScene.pivot.set(pivotX, pivotY);
        // Position such that pivot lands at screen center
        this.cityScene.x = this.canvasW / 2;
        this.cityScene.y = this.canvasH / 2;

        if (t < 1) requestAnimationFrame(animate);
        else resolve();
      };
      requestAnimationFrame(animate);
    });
  }

  private animateFade(fromAlpha: number, toAlpha: number, duration: number): Promise<void> {
    return new Promise((resolve) => {
      this.fadeOverlay.visible = true;
      this.fadeOverlay.alpha = fromAlpha;
      const startTime = Date.now();

      const animate = () => {
        const elapsed = Date.now() - startTime;
        const t = Math.min(elapsed / duration, 1);
        this.fadeOverlay.alpha = fromAlpha + (toAlpha - fromAlpha) * t;

        if (t < 1) {
          requestAnimationFrame(animate);
        } else {
          if (toAlpha === 0) this.fadeOverlay.visible = false;
          resolve();
        }
      };
      requestAnimationFrame(animate);
    });
  }

  tick(delta: number): void {
    const currentScene = useOfficeStore.getState().currentScene;
    if (currentScene === "city") {
      this.cityScene.tick(delta);
    } else {
      this.interiorScene.tick(delta);
    }
  }

  updateAgents(agents: Record<string, Agent>): void {
    const store = useOfficeStore.getState();
    if (store.currentScene === "city") {
      this.syncBuildingGroups(agents);
    } else {
      this.interiorScene.updateAgents(agents);
      // Also sync process-based sprites in office scenes
      this.interiorScene.updateWithProcesses(store.agentProcesses);
    }
  }

  setAgentSelected(agentId: string | null): void {
    this.interiorScene.setAgentSelected(agentId);
  }

  handleExitRequest(): void {
    const currentScene = useOfficeStore.getState().currentScene;
    if (currentScene === "interior" && !this.transitioning) {
      this.exitToCity();
    }
  }

  async forceMapSize(size: MapSize): Promise<void> {
    const agents = useOfficeStore.getState().agents;
    const groups = computeBuildingGroups(agents);
    await this.cityScene.forceMapSize(size, groups);
    this.scaleCityToFit();
    this.cityScene.updateBuildingGroups(groups);
    this.cityScene.updateActivityStates(agents, groups);
  }
}
