// positions.ts is now a thin wrapper.
// Actual position logic lives in InteriorLayout.ts and CityBuilding.ts.
// This file exists for backwards compatibility with any remaining imports.

export interface Position {
  x: number;
  y: number;
}
