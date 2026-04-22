import type { DeskPosition, Waypoint } from "./TilemapRenderer";

export interface InteriorPositions {
  type: "office" | "lobby";
  deskPositions: DeskPosition[];
  waypoints: Waypoint[];
  scale: number;
}

export function getInteriorPositions(
  buildingId: string,
  officeTemplate: { deskPositions?: DeskPosition[] },
  lobbyTemplate: { waypoints?: Waypoint[] },
  scale: number,
): InteriorPositions {
  if (buildingId === "lobby") {
    return {
      type: "lobby",
      deskPositions: [],
      waypoints: (lobbyTemplate.waypoints || []).map((wp) => ({
        ...wp,
        x: wp.x * scale,
        y: wp.y * scale,
      })),
      scale,
    };
  }

  return {
    type: "office",
    deskPositions: (officeTemplate.deskPositions || []).map((dp) => ({
      ...dp,
      x: dp.x * scale,
      y: dp.y * scale,
    })),
    waypoints: [],
    scale,
  };
}
