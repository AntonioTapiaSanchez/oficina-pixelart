#!/usr/bin/env node
/**
 * Generate organic medium and large maps following the style of template-small.json
 *
 * Small map (12x12) characteristics:
 * - Base: grass_center_E/N with structure_arch/low at elevated edges
 * - Surface: paths connecting buildings, river, slopes, building doors
 * - Subidas: bridges, elevated terrain, trees on hills
 * - Decoration: trees, rocks, roof accents
 * - Buildings: building tiles at slot positions
 * - Roofs: roof tiles above buildings
 */

const fs = require("fs");
const path = require("path");

// Helper to create a grid filled with nulls
function nullGrid(cols, rows) {
  return new Array(cols * rows).fill(null);
}

// Set tile at (col, row) in a flat array
function set(grid, cols, col, row, tile) {
  if (col >= 0 && col < cols && row >= 0 && row < cols) {
    grid[row * cols + col] = tile;
  }
}

// Get tile at (col, row)
function get(grid, cols, col, row) {
  if (col >= 0 && col < cols && row >= 0 && row < cols) {
    return grid[row * cols + col];
  }
  return null;
}

// Random pick from array
function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

// Seeded random for reproducibility
let seed = 42;
function seededRandom() {
  seed = (seed * 16807 + 0) % 2147483647;
  return (seed - 1) / 2147483646;
}
function sPick(arr) {
  return arr[Math.floor(seededRandom() * arr.length)];
}

// ============================================================
// MEDIUM MAP (14x14) - 6 building slots (lobby + 5)
// ============================================================
function generateMedium() {
  const C = 14, R = 14;

  // Building slot positions (col, row) — placed organically
  const slots = [
    { id: "lobby",  col: 7,  row: 10, style: "building_doorWindowsBeige_S", roof: "roof_gablePurple_N" },
    { id: "slot-0", col: 3,  row: 2,  style: "building_doorWindows_S",      roof: "roof_pointPurple_S" },
    { id: "slot-1", col: 9,  row: 2,  style: "building_door_N",             roof: "roof_gableBeige_N" },
    { id: "slot-2", col: 2,  row: 6,  style: "building_doorBeige_S",        roof: "roof_pointBrown_S" },
    { id: "slot-3", col: 10, row: 6,  style: "building_doorWindowsBeige_E", roof: "roof_churchPurple_E" },
    { id: "slot-4", col: 5,  row: 8,  style: "building_windowBeige_S",      roof: "roof_roundedBrown_S" },
  ];

  // --- BASE LAYER ---
  const base = nullGrid(C, R);
  // Fill main area with grass
  const grassVariants = ["grass_center_E", "grass_center_E", "grass_center_E", "grass_center_N"];

  // Create an organic island shape — elevated edges
  for (let r = 0; r < R; r++) {
    for (let c = 0; c < C; c++) {
      // Distance from center
      const cx = C / 2, cy = R / 2;
      const dx = (c - cx) / cx;
      const dy = (r - cy) / cy;
      const dist = Math.sqrt(dx * dx + dy * dy);

      if (dist < 0.85) {
        set(base, C, c, r, sPick(grassVariants));
      } else if (dist < 1.0) {
        // Edge: structure tiles for elevation
        const edgeTiles = ["structure_arch_E", "structure_arch_S", "structure_arch_N", "structure_low_E", "structure_low_W"];
        set(base, C, c, r, sPick(edgeTiles));
      }
      // Beyond 1.0 stays null
    }
  }

  // Add some structure_arch along a ridge (right side)
  for (let r = 1; r < 8; r++) {
    set(base, C, 11, r, "structure_arch_S");
    if (r < 6) set(base, C, 12, r, sPick(["structure_low_E", "structure_arch_N"]));
  }

  // --- SURFACE LAYER ---
  const surface = nullGrid(C, R);

  // River: flows from top-right area downward through center
  const riverPath = [
    [9, 0], [9, 1], [8, 2], [8, 3], [7, 4], [7, 5], [6, 6], [6, 7], [5, 8], [5, 9], [4, 10], [4, 11]
  ];
  for (const [rc, rr] of riverPath) {
    set(surface, C, rc, rr, "grass_river_E");
  }
  // River bends
  set(surface, C, 8, 2, "grass_riverBend_E");
  set(surface, C, 7, 4, "grass_riverBend_S");
  set(surface, C, 5, 8, "grass_riverBend_W");

  // Main path: from lobby (7,10) northward, branching to buildings
  const pathTiles = [
    // Vertical main path
    [7, 11], [7, 10], [7, 9], [7, 8], [7, 7], [7, 6], [7, 5], [7, 4], [7, 3],
    // Branch to slot-0 (3,2)
    [6, 3], [5, 3], [4, 3], [3, 3],
    // Branch to slot-1 (9,2)
    [8, 3], [9, 3],
    // Branch to slot-2 (2,6)
    [6, 6], [5, 6], [4, 6], [3, 6],
    // Branch to slot-3 (10,6)
    [8, 6], [9, 6], [10, 6],
    // Branch to slot-4 (5,8)
    [6, 8], [5, 8],
    // Path south from lobby
    [7, 12],
  ];
  for (const [pc, pr] of pathTiles) {
    // Don't overwrite river
    if (!get(surface, C, pc, pr) || !get(surface, C, pc, pr).includes("river")) {
      set(surface, C, pc, pr, "grass_path_W");
    }
  }
  // Path corners and ends
  set(surface, C, 7, 12, "grass_pathEnd_N");
  set(surface, C, 3, 3, "grass_pathEnd_N");
  set(surface, C, 9, 3, "grass_pathEnd_N");
  set(surface, C, 3, 6, "grass_pathEnd_N");
  set(surface, C, 5, 8, "grass_pathEnd_N");

  // Bridge over river
  set(surface, C, 7, 4, "grass_riverBridge_W");
  set(surface, C, 7, 5, "grass_path_W");

  // Slopes near river
  set(surface, C, 10, 0, "grass_slope_N");
  set(surface, C, 10, 1, "grass_slope_E");

  // Fill some grass surface around paths
  const surfGrass = ["grass_center_N", "grass_center_N", "grass_center_E"];
  for (let r = 0; r < R; r++) {
    for (let c = 0; c < C; c++) {
      if (!get(surface, C, c, r) && get(base, C, c, r) && seededRandom() < 0.25) {
        set(surface, C, c, r, sPick(surfGrass));
      }
    }
  }

  // Building door tiles on surface
  set(surface, C, slots[0].col, slots[0].row, "building_doorWindowsBeige_N");
  set(surface, C, slots[2].col, slots[2].row, "building_doorBeige_S");

  // --- SUBIDAS LAYER ---
  const subidas = nullGrid(C, R);
  // Elevated elements: trees on hills, river features
  set(subidas, C, 9, 0, "grass_river_E");
  set(subidas, C, 8, 1, "grass_riverSlope_E");
  // Slope accents
  set(subidas, C, 11, 0, "grass_slope_E");
  set(subidas, C, 11, 1, "grass_slopeConcave_N");
  // Trees on elevated terrain
  set(subidas, C, 12, 3, "tree_multiple_E");
  set(subidas, C, 12, 4, "tree_multiple_E");
  set(subidas, C, 0, 3, "tree_multiple_N");
  set(subidas, C, 0, 4, "tree_multiple_E");
  // Bridge features
  set(subidas, C, 6, 6, "grass_riverBridge_W");
  set(subidas, C, 6, 7, "grass_path_N");
  set(subidas, C, 6, 5, "grass_pathSlope_N");

  // --- DECORATION LAYER ---
  const decoration = nullGrid(C, R);
  // Trees scattered organically
  const treePositions = [
    [1, 0, "tree_multiple_W"], [2, 0, "tree_multiple_N"],
    [0, 1, "tree_single_W"],
    [5, 0, "tree_multiple_N"], [6, 0, "tree_single_W"],
    [0, 7, "tree_multiple_W"], [1, 8, "tree_multiple_N"],
    [11, 8, "tree_single_W"], [12, 7, "tree_multiple_E"],
    [0, 11, "tree_multiple_S"], [1, 12, "tree_multiple_N"],
    [11, 11, "tree_single_W"], [12, 10, "tree_multiple_E"],
    [4, 1, "tree_single_W"],
    [10, 9, "tree_multiple_S"],
    [2, 10, "tree_multiple_N"],
  ];
  for (const [tc, tr, tile] of treePositions) {
    set(decoration, C, tc, tr, tile);
  }
  // Rocks
  set(decoration, C, 3, 0, "rocks_grass_W");
  set(decoration, C, 11, 4, "rocks_grass_E");
  set(decoration, C, 1, 5, "rocks_grass_W");
  set(decoration, C, 10, 11, "rocks_grass_E");
  // Roof accents on buildings (visible from above)
  set(decoration, C, 3, 1, "roof_slantBrown_W");
  set(decoration, C, 9, 1, "roof_slantBrown_N");

  // --- BUILDINGS LAYER ---
  const buildings = nullGrid(C, R);
  for (const s of slots) {
    set(buildings, C, s.col, s.row, s.style);
  }

  // --- ROOFS LAYER ---
  const roofs = nullGrid(C, R);
  for (const s of slots) {
    // Roofs go one row above the building
    set(roofs, C, s.col, s.row, s.roof);
  }

  return {
    cols: C,
    rows: R,
    layers: [
      { name: "base", z: 0, data: base },
      { name: "surface", z: 0, data: surface },
      { name: "subidas", z: 0, data: subidas },
      { name: "decoration", z: 1, data: decoration },
      { name: "buildings", z: 1, data: buildings },
      { name: "roofs", z: 2, data: roofs },
    ],
    buildingSlots: slots.map(s => ({
      id: s.id,
      label: s.id === "lobby" ? "Lobby" : "",
      style: s.style,
      roof: s.roof,
      col: s.col,
      row: s.row,
      z: s.id === "lobby" ? 1 : 0,
    })),
  };
}

// ============================================================
// LARGE MAP (18x18) - 9 building slots (lobby + 8)
// ============================================================
function generateLarge() {
  const C = 18, R = 18;

  const slots = [
    { id: "lobby",  col: 9,  row: 13, style: "building_doorWindowsBeige_S", roof: "roof_gablePurple_N" },
    { id: "slot-0", col: 3,  row: 3,  style: "building_doorWindows_S",      roof: "roof_pointPurple_S" },
    { id: "slot-1", col: 13, row: 3,  style: "building_door_N",             roof: "roof_gableBeige_N" },
    { id: "slot-2", col: 3,  row: 7,  style: "building_doorBeige_S",        roof: "roof_pointBrown_S" },
    { id: "slot-3", col: 13, row: 7,  style: "building_doorWindowsBeige_E", roof: "roof_churchPurple_E" },
    { id: "slot-4", col: 6,  row: 5,  style: "building_windowBeige_S",      roof: "roof_roundedBrown_S" },
    { id: "slot-5", col: 12, row: 5,  style: "building_windows_S",          roof: "roof_roundedPurple_S" },
    { id: "slot-6", col: 5,  row: 10, style: "building_doorWindows_S",      roof: "roof_pointGreen_S" },
    { id: "slot-7", col: 13, row: 10, style: "building_windowsBeige_S",     roof: "roof_gableGreen_S" },
  ];

  // --- BASE LAYER ---
  const base = nullGrid(C, R);
  seed = 77; // different seed for variety
  const grassVariants = ["grass_center_E", "grass_center_E", "grass_center_E", "grass_center_N"];

  for (let r = 0; r < R; r++) {
    for (let c = 0; c < C; c++) {
      const cx = C / 2, cy = R / 2;
      const dx = (c - cx) / cx;
      const dy = (r - cy) / cy;
      const dist = Math.sqrt(dx * dx + dy * dy);

      if (dist < 0.82) {
        set(base, C, c, r, sPick(grassVariants));
      } else if (dist < 0.95) {
        const edgeTiles = ["structure_arch_E", "structure_arch_S", "structure_arch_N", "structure_low_E", "structure_low_W", "structure_low_N"];
        set(base, C, c, r, sPick(edgeTiles));
      }
    }
  }

  // Ridge along right side
  for (let r = 1; r < 10; r++) {
    set(base, C, 15, r, "structure_arch_S");
    if (r < 8) set(base, C, 16, r, sPick(["structure_low_E", "structure_arch_N"]));
  }
  // Ridge along left
  for (let r = 2; r < 9; r++) {
    set(base, C, 1, r, sPick(["structure_arch_E", "structure_low_W"]));
  }

  // --- SURFACE LAYER ---
  const surface = nullGrid(C, R);

  // River: from top-right area, curves down through map
  const riverPath = [
    [12, 0], [12, 1], [11, 2], [11, 3], [10, 4], [10, 5],
    [9, 6], [9, 7], [8, 8], [8, 9], [7, 10], [7, 11], [6, 12], [6, 13], [5, 14]
  ];
  for (const [rc, rr] of riverPath) {
    set(surface, C, rc, rr, "grass_river_E");
  }
  // River bends
  set(surface, C, 11, 2, "grass_riverBend_E");
  set(surface, C, 10, 4, "grass_riverBend_S");
  set(surface, C, 8, 8, "grass_riverBend_W");
  set(surface, C, 6, 12, "grass_riverBend_E");

  // River edges
  set(surface, C, 13, 0, "grass_riverSlope_E");
  set(surface, C, 5, 14, "grass_riverEnd_S");

  // Main path network
  // Vertical main path through center
  const mainPath = [];
  for (let r = 1; r <= 15; r++) mainPath.push([9, r]);
  // Horizontal branches
  // To slot-0 (3,3)
  for (let c = 4; c <= 8; c++) mainPath.push([c, 3]);
  // To slot-1 (13,3)
  for (let c = 10; c <= 13; c++) mainPath.push([c, 3]);
  // To slot-2 (3,7)
  for (let c = 4; c <= 8; c++) mainPath.push([c, 7]);
  // To slot-3 (13,7)
  for (let c = 10; c <= 13; c++) mainPath.push([c, 7]);
  // To slot-4 (6,5)
  for (let c = 7; c <= 8; c++) mainPath.push([c, 5]);
  mainPath.push([6, 5]);
  // To slot-5 (12,5)
  for (let c = 10; c <= 12; c++) mainPath.push([c, 5]);
  // To slot-6 (5,10)
  for (let c = 6; c <= 8; c++) mainPath.push([c, 10]);
  mainPath.push([5, 10]);
  // To slot-7 (13,10)
  for (let c = 10; c <= 13; c++) mainPath.push([c, 10]);
  // Path to lobby (9,13)
  mainPath.push([9, 14], [9, 15]);

  for (const [pc, pr] of mainPath) {
    if (!get(surface, C, pc, pr) || !String(get(surface, C, pc, pr)).includes("river")) {
      set(surface, C, pc, pr, "grass_path_W");
    }
  }

  // Bridges over river
  set(surface, C, 9, 6, "grass_riverBridge_W");
  set(surface, C, 9, 7, "grass_path_W");

  // Path ends
  set(surface, C, 3, 3, "grass_pathEnd_N");
  set(surface, C, 13, 3, "grass_pathEnd_N");
  set(surface, C, 3, 7, "grass_pathEnd_N");
  set(surface, C, 6, 5, "grass_pathEnd_N");
  set(surface, C, 5, 10, "grass_pathEnd_N");
  set(surface, C, 9, 15, "grass_pathEnd_N");

  // Path crossings/corners
  set(surface, C, 9, 3, "grass_pathCrossing_S");
  set(surface, C, 9, 7, "grass_pathCrossing_S");
  set(surface, C, 9, 5, "grass_pathSplit_W");
  set(surface, C, 9, 10, "grass_pathCrossing_S");

  // Slopes near edges
  set(surface, C, 14, 0, "grass_slope_N");
  set(surface, C, 14, 1, "grass_slope_E");
  set(surface, C, 2, 1, "grass_slope_N");

  // Sparse grass surface
  for (let r = 0; r < R; r++) {
    for (let c = 0; c < C; c++) {
      if (!get(surface, C, c, r) && get(base, C, c, r) && seededRandom() < 0.2) {
        set(surface, C, c, r, sPick(["grass_center_N", "grass_center_N", "grass_center_E"]));
      }
    }
  }

  // --- SUBIDAS LAYER ---
  const subidas = nullGrid(C, R);
  set(subidas, C, 12, 0, "grass_river_E");
  set(subidas, C, 11, 1, "grass_riverSlope_E");
  set(subidas, C, 15, 0, "grass_slope_E");
  set(subidas, C, 15, 1, "grass_slopeConcave_N");
  set(subidas, C, 16, 3, "tree_multiple_E");
  set(subidas, C, 16, 5, "tree_multiple_E");
  set(subidas, C, 1, 3, "tree_multiple_N");
  set(subidas, C, 1, 5, "tree_multiple_E");
  set(subidas, C, 1, 7, "tree_multiple_N");
  // Bridge supports
  set(subidas, C, 8, 8, "grass_riverBridge_W");
  set(subidas, C, 8, 7, "grass_pathSlope_N");
  // Elevated path section
  set(subidas, C, 10, 4, "grass_pathSlope_N");
  // More elevated trees
  set(subidas, C, 16, 8, "tree_multiple_E");
  set(subidas, C, 0, 10, "tree_multiple_N");
  set(subidas, C, 1, 11, "tree_multiple_E");

  // --- DECORATION LAYER ---
  const decoration = nullGrid(C, R);
  const treeDeco = [
    [2, 0, "tree_multiple_W"], [3, 0, "tree_multiple_N"], [4, 0, "tree_single_W"],
    [7, 0, "tree_multiple_N"], [8, 0, "tree_single_W"],
    [0, 2, "tree_multiple_W"], [0, 6, "tree_multiple_S"],
    [15, 2, "tree_multiple_E"], [16, 6, "tree_single_W"],
    [2, 9, "tree_multiple_N"], [3, 11, "tree_single_W"],
    [14, 9, "tree_multiple_E"], [15, 11, "tree_multiple_S"],
    [2, 13, "tree_multiple_W"], [3, 14, "tree_multiple_N"],
    [14, 13, "tree_single_W"], [15, 12, "tree_multiple_E"],
    [7, 15, "tree_multiple_N"], [11, 15, "tree_single_W"],
    [5, 1, "tree_single_W"],
    [13, 12, "tree_multiple_S"],
    [4, 12, "tree_multiple_N"],
    [8, 1, "tree_multiple_N"],
  ];
  for (const [tc, tr, tile] of treeDeco) {
    set(decoration, C, tc, tr, tile);
  }
  // Rocks
  set(decoration, C, 6, 0, "rocks_grass_W");
  set(decoration, C, 15, 4, "rocks_grass_E");
  set(decoration, C, 2, 5, "rocks_grass_W");
  set(decoration, C, 14, 14, "rocks_grass_E");
  set(decoration, C, 1, 9, "rocks_grass_W");
  set(decoration, C, 10, 15, "rocks_grass_E");
  // Roof accents
  set(decoration, C, 3, 2, "roof_slantBrown_W");
  set(decoration, C, 13, 2, "roof_slantBrown_N");
  set(decoration, C, 6, 4, "roof_slantPurple_W");

  // --- BUILDINGS LAYER ---
  const buildings = nullGrid(C, R);
  for (const s of slots) {
    set(buildings, C, s.col, s.row, s.style);
  }

  // --- ROOFS LAYER ---
  const roofs = nullGrid(C, R);
  for (const s of slots) {
    set(roofs, C, s.col, s.row, s.roof);
  }

  return {
    cols: C,
    rows: R,
    layers: [
      { name: "base", z: 0, data: base },
      { name: "surface", z: 0, data: surface },
      { name: "subidas", z: 0, data: subidas },
      { name: "decoration", z: 1, data: decoration },
      { name: "buildings", z: 1, data: buildings },
      { name: "roofs", z: 2, data: roofs },
    ],
    buildingSlots: slots.map(s => ({
      id: s.id,
      label: s.id === "lobby" ? "Lobby" : "",
      style: s.style,
      roof: s.roof,
      col: s.col,
      row: s.row,
      z: s.id === "lobby" ? 1 : 0,
    })),
  };
}

// ============================================================
// Generate and write
// ============================================================
const outDir = path.join(__dirname, "src/pixi/data");

const medium = generateMedium();
fs.writeFileSync(
  path.join(outDir, "template-medium.json"),
  JSON.stringify(medium, null, 2) + "\n"
);
console.log(`✓ template-medium.json (${medium.cols}x${medium.rows}, ${medium.buildingSlots.length} slots, ${medium.layers.length} layers)`);

const large = generateLarge();
fs.writeFileSync(
  path.join(outDir, "template-large.json"),
  JSON.stringify(large, null, 2) + "\n"
);
console.log(`✓ template-large.json (${large.cols}x${large.rows}, ${large.buildingSlots.length} slots, ${large.layers.length} layers)`);

console.log("\nDone! Both maps generated with organic style matching template-small.json");
