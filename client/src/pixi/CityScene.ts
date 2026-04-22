import { Container } from "pixi.js";
import { renderIsometricMap, getIsoMapSize, HALF_W } from "./IsometricRenderer";
import type { IsoMapDef } from "./IsometricRenderer";
import { IsoCityBuilding } from "./IsoCityBuilding";
import type { BuildingGroup } from "../store";
import { generateCityMap } from "./MapGenerator";
import type { MapSize } from "./MapGenerator";

const ISO_SCALE = 0.5;

export class CityScene extends Container {
  private tilemapContainer: Container | null = null;
  private buildings: IsoCityBuilding[] = [];
  private ready = false;
  private currentMapDef: IsoMapDef | null = null;
  private currentSlotCount = 0;
  private clickCallback: ((buildingId: string) => void) | null = null;
  private forcedSize: MapSize | undefined = undefined;

  async init(groups: BuildingGroup[]): Promise<void> {
    await this.buildMap(groups);
  }

  private async buildMap(groups: BuildingGroup[]): Promise<void> {
    // Clean up previous scene if rebuilding
    if (this.tilemapContainer) {
      this.removeChild(this.tilemapContainer);
      this.tilemapContainer.destroy({ children: true });
      this.tilemapContainer = null;
    }
    for (const b of this.buildings) {
      this.removeChild(b);
      b.destroy({ children: true });
    }
    this.buildings = [];
    this.ready = false;

    // Generate map dynamically from building groups
    const mapDef = generateCityMap(groups, this.forcedSize);
    this.currentMapDef = mapDef;
    this.currentSlotCount = mapDef.buildingSlots?.length ?? 0;
    const tileDir = "/sprites/sketch-town";

    this.tilemapContainer = await renderIsometricMap(mapDef, tileDir, ISO_SCALE);
    this.addChild(this.tilemapContainer);

    // Buildings need the same X offset the tilemap container applies
    const offsetX = (mapDef.rows - 1) * HALF_W * ISO_SCALE;

    if (mapDef.buildingSlots) {
      for (const slot of mapDef.buildingSlots) {
        const building = new IsoCityBuilding(slot, ISO_SCALE, offsetX);
        this.buildings.push(building);
        this.addChild(building);
      }
    }

    // Re-attach click handler if previously set
    if (this.clickCallback) {
      this.attachClickHandler(this.clickCallback);
    }

    this.ready = true;
  }

  /** Returns true if the map was rebuilt (template changed) */
  async rebuildIfNeeded(groups: BuildingGroup[]): Promise<boolean> {
    const needed = generateCityMap(groups);
    const neededSlots = needed.buildingSlots?.length ?? 0;
    if (neededSlots !== this.currentSlotCount) {
      await this.buildMap(groups);
      return true;
    }
    return false;
  }

  updateBuildingGroups(groups: BuildingGroup[]): void {
    for (const building of this.buildings) {
      const slot = building.getSlot();
      const group = groups.find((g) => {
        if (slot.id === "lobby") return g.id === "lobby";
        return g.slotIndex === parseInt(slot.id.replace("slot-", ""), 10);
      });
      building.assignGroup(group || null);
    }
  }

  updateActivityStates(agents: Record<string, { state: string }>, groups: BuildingGroup[]): void {
    for (const building of this.buildings) {
      const group = building.getGroup();
      const slot = building.getSlot();
      if (!group) {
        building.setActivityState(null);
        continue;
      }
      const states = group.agentIds.map((id) => agents[id]?.state).filter(Boolean);
      let dominant: string | null = null;
      if (states.includes("waiting_input")) dominant = "waiting_input";
      else if (states.includes("failed")) dominant = "failed";
      else if (states.includes("working")) dominant = "working";
      else if (states.includes("done")) dominant = "done";
      if (dominant) {
        console.log(`[city] slot=${slot.id} group=${group.id} agents=${group.agentIds} states=${states} → ${dominant}`);
      }
      building.setActivityState(dominant);
    }
  }

  onBuildingClick(callback: (buildingId: string) => void): void {
    this.clickCallback = callback;
    this.attachClickHandler(callback);
  }

  private attachClickHandler(callback: (buildingId: string) => void): void {
    for (const building of this.buildings) {
      building.removeAllListeners("pointertap");
      building.on("pointertap", () => {
        const group = building.getGroup();
        if (group) {
          callback(group.id);
        }
      });
    }
  }

  tick(delta: number): void {
    if (!this.ready) return;
    for (const building of this.buildings) building.tick(delta);
  }

  getMapPixelSize(): { w: number; h: number } {
    const mapDef = this.currentMapDef;
    if (!mapDef) return { w: 800, h: 600 };
    const size = getIsoMapSize(mapDef.cols, mapDef.rows, ISO_SCALE);
    return { w: size.w, h: size.h };
  }

  async forceMapSize(size: MapSize, groups: BuildingGroup[]): Promise<void> {
    this.forcedSize = size;
    await this.buildMap(groups);
  }

  getBuildingWorldPosition(buildingId: string): { x: number; y: number; w: number; h: number } | null {
    for (const building of this.buildings) {
      const group = building.getGroup();
      if (group?.id === buildingId) {
        return { x: building.x / ISO_SCALE, y: building.y / ISO_SCALE, w: 100, h: 100 };
      }
    }
    return null;
  }
}
