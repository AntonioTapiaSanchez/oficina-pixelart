import fs from 'fs';

// ─── Helper ──────────────────────────────────────────────

function createTemplate(cols, rows) {
  const layers = [
    { name: "base", z: 0, data: Array(cols * rows).fill(null) },
    { name: "surface", z: 0, data: Array(cols * rows).fill(null) },
    { name: "decoration", z: 1, data: Array(cols * rows).fill(null) },
    { name: "buildings", z: 1, data: Array(cols * rows).fill(null) },
    { name: "roofs", z: 2, data: Array(cols * rows).fill(null) },
  ];

  const L = (n) => layers.find(l => l.name === n);

  function set(layerName, c, r, tile) {
    if (c < 0 || c >= cols || r < 0 || r >= rows) return;
    L(layerName).data[r * cols + c] = tile;
  }

  function get(layerName, c, r) {
    if (c < 0 || c >= cols || r < 0 || r >= rows) return null;
    return L(layerName).data[r * cols + c];
  }

  return { cols, rows, layers, set, get, buildingSlots: [] };
}

// ─── Island shape (diamond) ──────────────────────────────

function fillIsland(t, margin) {
  const { cols, rows, set } = t;
  const cx = (cols - 1) / 2;
  const cy = (rows - 1) / 2;
  const radius = cx - margin;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const manhattan = Math.abs(c - cx) + Math.abs(r - cy);
      if (manhattan > radius) continue;

      set("base", c, r, "structure_arch_S");

      // Edge detection
      const isEdge =
        Math.abs(c - 1 - cx) + Math.abs(r - cy) > radius ||
        Math.abs(c + 1 - cx) + Math.abs(r - cy) > radius ||
        Math.abs(c - cx) + Math.abs(r - 1 - cy) > radius ||
        Math.abs(c - cx) + Math.abs(r + 1 - cy) > radius;

      set("surface", c, r, isEdge ? "grass_slope_S" : "grass_center_S");
    }
  }
}

// ─── River ───────────────────────────────────────────────

function addRiver(t, path) {
  for (const [c, r] of path) {
    t.set("surface", c, r, "grass_river_S");
  }
}

// ─── Paths ───────────────────────────────────────────────

function addPath(t, path) {
  for (const [c, r] of path) {
    if (t.get("surface", c, r) === "grass_center_S") {
      t.set("surface", c, r, "grass_path_S");
    }
  }
}

// ─── Castle walls ────────────────────────────────────────

function addCastleWalls(t, positions) {
  for (const [c, r, tile] of positions) {
    t.set("decoration", c, r, tile);
  }
}

// ─── Trees ───────────────────────────────────────────────

function addTrees(t, occupied) {
  const { cols, rows, get, set } = t;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const key = `${c},${r}`;
      if (occupied.has(key)) continue;
      if (get("surface", c, r) !== "grass_center_S") continue;
      if (get("decoration", c, r)) continue;

      // Deterministic sparse scatter
      const hash = ((r * 7 + c * 13 + r * c * 3) % 11);
      if (hash === 0) set("decoration", c, r, "tree_single_S");
      else if (hash === 5) set("decoration", c, r, "tree_multiple_S");
    }
  }
}

// ─── Building placement ──────────────────────────────────

function addBuilding(t, slot) {
  const bl = slot.z >= 1 ? "roofs" : "buildings";
  const rl = slot.z >= 1 ? "roofs" : "roofs"; // roof always on roofs layer
  t.set("buildings", slot.col, slot.row, slot.style);
  t.set("roofs", slot.col, slot.row, slot.roof);
  t.buildingSlots.push(slot);
}

// ═══════════════════════════════════════════════════════════
// TEMPLATE: SMALL (10x10) — 3 building slots + lobby
// ═══════════════════════════════════════════════════════════

function generateSmall() {
  const t = createTemplate(10, 10);
  fillIsland(t, 1.5);

  // River (diagonal from top to left)
  addRiver(t, [[5,0],[5,1],[4,1],[4,2],[3,2],[3,3]]);

  // Paths
  addPath(t, [[5,5],[5,6],[5,7],[4,7],[6,5],[7,5],[7,4]]);

  // Castle corner (top-left hill)
  addCastleWalls(t, [
    [1, 1, "castle_tower_S"],
    [2, 1, "castle_wall_S"],
    [1, 2, "castle_wall_S"],
  ]);

  // Buildings
  addBuilding(t, { id: "lobby", col: 5, row: 7, z: 0, label: "Lobby",
    style: "building_doorWindowsBeige_S", roof: "roof_churchBeige_S" });
  addBuilding(t, { id: "slot-0", col: 7, row: 4, z: 0, label: "",
    style: "building_door_S", roof: "roof_pointPurple_S" });
  addBuilding(t, { id: "slot-1", col: 3, row: 4, z: 0, label: "",
    style: "building_doorWindows_S", roof: "roof_pointGreen_S" });
  addBuilding(t, { id: "slot-2", col: 5, row: 3, z: 0, label: "",
    style: "building_doorBeige_S", roof: "roof_pointBrown_S" });

  // Occupied zones (buildings + 2-tile buffer)
  const occupied = new Set();
  for (const s of t.buildingSlots) {
    for (let dr = -2; dr <= 2; dr++)
      for (let dc = -2; dc <= 2; dc++)
        occupied.add(`${s.col + dc},${s.row + dr}`);
  }
  // Castle zone
  for (let r = 0; r <= 3; r++) for (let c = 0; c <= 3; c++) occupied.add(`${c},${r}`);

  addTrees(t, occupied);

  return { cols: t.cols, rows: t.rows, layers: t.layers, buildingSlots: t.buildingSlots };
}

// ═══════════════════════════════════════════════════════════
// TEMPLATE: MEDIUM (14x14) — 5 building slots + lobby
// ═══════════════════════════════════════════════════════════

function generateMedium() {
  const t = createTemplate(14, 14);
  fillIsland(t, 1.5);

  // River (flows from top-right toward bottom-left)
  addRiver(t, [
    [9,1],[9,2],[8,2],[8,3],[7,3],[7,4],[6,4],[6,5],[5,5],[5,6],[4,6],[4,7]
  ]);

  // Main path (vertical through center)
  addPath(t, [
    [7,4],[7,5],[7,6],[7,7],[7,8],[7,9],[7,10],[7,11],
    // Branch left
    [6,8],[5,8],[4,8],[3,8],
    // Branch right
    [8,6],[9,6],[10,6],
  ]);

  // Castle walls (top edge)
  addCastleWalls(t, [
    [5, 1, "castle_towerPurple_S"],
    [6, 1, "castle_wall_S"],
    [7, 1, "castle_wall_S"],
    [8, 1, "castle_towerPurple_S"],
    [6, 2, "castle_window_S"],
    [7, 2, "castle_window_S"],
  ]);

  // Buildings — well spread across the island
  addBuilding(t, { id: "lobby", col: 7, row: 10, z: 0, label: "Lobby",
    style: "building_doorWindowsBeige_S", roof: "roof_churchBeige_S" });
  addBuilding(t, { id: "slot-0", col: 4, row: 4, z: 0, label: "",
    style: "building_door_S", roof: "roof_pointPurple_S" });
  addBuilding(t, { id: "slot-1", col: 10, row: 5, z: 0, label: "",
    style: "building_doorWindows_S", roof: "roof_pointGreen_S" });
  addBuilding(t, { id: "slot-2", col: 4, row: 9, z: 0, label: "",
    style: "building_doorBeige_S", roof: "roof_pointBrown_S" });
  addBuilding(t, { id: "slot-3", col: 10, row: 8, z: 0, label: "",
    style: "building_windowBeige_S", roof: "roof_pointBeige_S" });
  addBuilding(t, { id: "slot-4", col: 7, row: 6, z: 0, label: "",
    style: "building_doorWindowsBeige_S", roof: "roof_roundedPurple_S" });

  const occupied = new Set();
  for (const s of t.buildingSlots) {
    for (let dr = -2; dr <= 2; dr++)
      for (let dc = -2; dc <= 2; dc++)
        occupied.add(`${s.col + dc},${s.row + dr}`);
  }
  // Castle + river zones
  for (let r = 0; r <= 3; r++) for (let c = 4; c <= 9; c++) occupied.add(`${c},${r}`);
  for (const [c, r] of [[9,1],[9,2],[8,2],[8,3],[7,3],[7,4],[6,4],[6,5],[5,5],[5,6],[4,6],[4,7]])
    occupied.add(`${c},${r}`);

  addTrees(t, occupied);

  return { cols: t.cols, rows: t.rows, layers: t.layers, buildingSlots: t.buildingSlots };
}

// ═══════════════════════════════════════════════════════════
// TEMPLATE: LARGE (18x18) — 8 building slots + lobby
// ═══════════════════════════════════════════════════════════

function generateLarge() {
  const t = createTemplate(18, 18);
  fillIsland(t, 1.5);

  // River (serpentine from top to bottom-left)
  addRiver(t, [
    [12,2],[12,3],[11,3],[11,4],[10,4],[10,5],[9,5],[9,6],
    [8,6],[8,7],[7,7],[7,8],[6,8],[6,9],[5,9],[5,10]
  ]);

  // Main path network
  addPath(t, [
    // Vertical spine
    [9,5],[9,6],[9,7],[9,8],[9,9],[9,10],[9,11],[9,12],[9,13],[9,14],
    // West branch
    [8,9],[7,9],[6,9],[5,9],[4,9],
    // East branch
    [10,7],[11,7],[12,7],[13,7],
    // South branch
    [8,12],[7,12],[6,12],
    [10,12],[11,12],[12,12],
  ]);

  // Castle walls (top-back area)
  addCastleWalls(t, [
    [7, 2, "castle_towerPurple_S"],
    [8, 2, "castle_wall_S"],
    [9, 2, "castle_wall_S"],
    [10, 2, "castle_towerPurple_S"],
    [7, 3, "castle_wall_S"],
    [10, 3, "castle_wall_S"],
    [8, 3, "castle_window_S"],
    [9, 3, "castle_window_S"],
    [7, 4, "castle_wall_S"],
    [10, 4, "castle_wall_S"],
  ]);

  // Buildings — spread across 4 quadrants + center
  addBuilding(t, { id: "lobby", col: 9, row: 13, z: 0, label: "Lobby",
    style: "building_doorWindowsBeige_S", roof: "roof_churchBeige_S" });
  addBuilding(t, { id: "slot-0", col: 5, row: 5, z: 0, label: "",
    style: "building_door_S", roof: "roof_pointPurple_S" });
  addBuilding(t, { id: "slot-1", col: 13, row: 5, z: 0, label: "",
    style: "building_doorWindows_S", roof: "roof_pointGreen_S" });
  addBuilding(t, { id: "slot-2", col: 5, row: 11, z: 0, label: "",
    style: "building_doorBeige_S", roof: "roof_pointBrown_S" });
  addBuilding(t, { id: "slot-3", col: 13, row: 11, z: 0, label: "",
    style: "building_windowBeige_S", roof: "roof_pointBeige_S" });
  addBuilding(t, { id: "slot-4", col: 9, row: 7, z: 0, label: "",
    style: "building_doorWindowsBeige_S", roof: "roof_roundedPurple_S" });
  addBuilding(t, { id: "slot-5", col: 5, row: 8, z: 0, label: "",
    style: "building_windows_S", roof: "roof_gablePurple_S" });
  addBuilding(t, { id: "slot-6", col: 13, row: 8, z: 0, label: "",
    style: "building_windowsBeige_S", roof: "roof_gableGreen_S" });
  addBuilding(t, { id: "slot-7", col: 9, row: 10, z: 0, label: "",
    style: "building_doorWindows_S", roof: "roof_roundedBrown_S" });

  const occupied = new Set();
  for (const s of t.buildingSlots) {
    for (let dr = -2; dr <= 2; dr++)
      for (let dc = -2; dc <= 2; dc++)
        occupied.add(`${s.col + dc},${s.row + dr}`);
  }
  // Castle + river zones
  for (let r = 1; r <= 5; r++) for (let c = 6; c <= 11; c++) occupied.add(`${c},${r}`);

  addTrees(t, occupied);

  return { cols: t.cols, rows: t.rows, layers: t.layers, buildingSlots: t.buildingSlots };
}

// ═══════════════════════════════════════════════════════════
// Generate all templates
// ═══════════════════════════════════════════════════════════

const dir = './client/src/pixi/data';

fs.writeFileSync(`${dir}/template-small.json`, JSON.stringify(generateSmall(), null, 2));
console.log("✓ template-small.json (10x10, 3 slots + lobby)");

fs.writeFileSync(`${dir}/template-medium.json`, JSON.stringify(generateMedium(), null, 2));
console.log("✓ template-medium.json (14x14, 5 slots + lobby)");

fs.writeFileSync(`${dir}/template-large.json`, JSON.stringify(generateLarge(), null, 2));
console.log("✓ template-large.json (18x18, 8 slots + lobby)");
