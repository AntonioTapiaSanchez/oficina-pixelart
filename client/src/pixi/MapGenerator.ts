import type { IsoMapDef } from "./IsometricRenderer";
import type { BuildingGroup } from "../store";

import templateSmall from "./data/template-small.json";
import templateMedium from "./data/template-medium.json";
import templateLarge from "./data/template-large.json";

// ─── Template selection ──────────────────────────────────

const templates = [
  { maxGroups: 4, data: templateSmall as IsoMapDef },
  { maxGroups: 5, data: templateMedium as IsoMapDef },
  { maxGroups: 8, data: templateLarge as IsoMapDef },
];

function selectTemplate(workGroupCount: number): IsoMapDef {
  for (const t of templates) {
    if (workGroupCount <= t.maxGroups) return t.data;
  }
  return templateLarge as IsoMapDef;
}

// ─── Dynamic slot assignment ─────────────────────────────

export type MapSize = "small" | "medium" | "large";

const templatesBySize: Record<MapSize, IsoMapDef> = {
  small: templateSmall as IsoMapDef,
  medium: templateMedium as IsoMapDef,
  large: templateLarge as IsoMapDef,
};

export function getTemplateBySize(size: MapSize): IsoMapDef {
  return JSON.parse(JSON.stringify(templatesBySize[size]));
}

export function generateCityMap(groups: BuildingGroup[], forceSize?: MapSize): IsoMapDef {
  const workGroups = groups.filter((g) => g.id !== "lobby");
  const template = forceSize ? templatesBySize[forceSize] : selectTemplate(workGroups.length);

  // Deep clone to avoid mutating the imported template
  const mapDef: IsoMapDef = JSON.parse(JSON.stringify(template));

  if (!mapDef.buildingSlots) return mapDef;

  // Assign group labels to building slots dynamically
  for (const slot of mapDef.buildingSlots) {
    if (slot.id === "lobby") {
      slot.label = "Lobby";
      continue;
    }

    const slotIndex = parseInt(slot.id.replace("slot-", ""), 10);
    const group = workGroups[slotIndex];
    if (group) {
      slot.label = group.name;
    }
    // Slots without a matching group stay with empty label (unused)
  }

  return mapDef;
}
