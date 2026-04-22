import fs from 'fs';

const data = JSON.parse(fs.readFileSync('./src/pixi/data/city-map.json', 'utf8'));

const cols = data.cols || 40;
const rows = data.rows || 30;

// Helpers
function getLayer2D(name) {
    const layer = data.layers.find(l => l.name === name);
    if (!layer) return Array(rows).fill(0).map(() => Array(cols).fill(-1));
    const arr = [];
    for (let i = 0; i < rows; i++) {
        arr.push(layer.data.slice(i * cols, (i + 1) * cols));
    }
    return arr;
}

function setLayer2D(name, arr2d) {
    const layer = data.layers.find(l => l.name === name);
    if (!layer) {
        data.layers.push({ name, tileset: "city", data: arr2d.flat() });
        return;
    }
    layer.data = arr2d.flat();
}

let terrain = Array(rows).fill(0).map(() => Array(cols).fill(-1));
let roads = Array(rows).fill(0).map(() => Array(cols).fill(-1));
let buildings = Array(rows).fill(0).map(() => Array(cols).fill(-1));
let decoration = Array(rows).fill(0).map(() => Array(cols).fill(-1));

const centerX = 20;
const centerY = 15;
const radius = 12;

// 1. Build the base Terrain (Floating Isometric Island)
for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
        const dist = Math.abs(r - centerY) + Math.abs(c - centerX);
        if (dist <= radius) {
            terrain[r][c] = 44; // Green flat
            
            // Edges logic
            if (dist >= radius - 2 && r < centerY) {
                // Background hills
                terrain[r][c] = 43; // Elevated grass/hills
            } else if (dist === radius && r > centerY) {
                // Dirt/Stilts base at bottom
                terrain[r][c] = 39; 
                // Paint stilts descending down
                if (r + 1 < rows) terrain[r + 1][c] = 39;
                if (r + 2 < rows) terrain[r + 2][c] = 39;
            }
        }
    }
}

// 2. Draw River
// A river flowing from Top-Right (c+r=~35) to Bottom-Left
for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
        const dist = Math.abs(r - centerY) + Math.abs(c - centerX);
        if (dist <= radius) {
            if ((c + r >= 34) && (c + r <= 36)) {
                terrain[r][c] = 28; // Water
                // Remove hills inside the river path
                if (terrain[r][c - 1] === 43) terrain[r][c - 1] = 44;
            }
        }
    }
}

// 3. Draw Dirt Path
// Path cutting from Top-Left to Bottom-Right (c-r=~5)
for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
        const dist = Math.abs(r - centerY) + Math.abs(c - centerX);
        if (dist <= radius) {
            // Main Path
            if ((c - r >= 4) && (c - r <= 6)) {
                if (terrain[r][c] === 28) {
                    roads[r][c] = 44; // Little bridge crossing (grass bridge for now)
                } else {
                    roads[r][c] = 39; // Dirt path
                }
            }
            // Branch to Lobby area
            if (dist < radius && c > 20 && r > 20 && (14 - Math.abs(c - 22) - Math.abs(r - 20) > 0)) {
                if (Math.abs(c + r - 42) <= 1) roads[r][c] = 39;
            }
        }
    }
}

// 4. Create Back Castles/Walls
for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
        const dist = Math.abs(r - centerY) + Math.abs(c - centerX);
        if (dist === radius || dist === radius - 1) {
            if (r < centerY && c < centerX - 1) {
                buildings[r][c] = 121; // Grey wall
                
                // Add Towers spaced out
                if (c % 3 === 0 && dist === radius) {
                    buildings[r][c] = 118; // Blue roof top
                }
            }
        }
    }
}

// 5. Build Houses
function place_b(r, c, roof, wall, base) {
   buildings[r][c] = roof[0];   buildings[r][c+1] = roof[1];   buildings[r][c+2] = roof[2];
   buildings[r+1][c] = wall[0]; buildings[r+1][c+1] = wall[1]; buildings[r+1][c+2] = wall[2];
   buildings[r+2][c] = base[0]; buildings[r+2][c+1] = base[1]; buildings[r+2][c+2] = base[2];
}

const TYPE_A = { r: [96,97,99], w: [120,121,123], b: [192,193,195] }; // dark roof
const TYPE_B = { r: [101,102,104], w: [125,126,128], b: [192,193,195] }; // blue roof
const TYPE_C = { r: [106,107,109], w: [130,131,133], b: [192,193,195] }; // red roof (Lobby)

// Placements
place_b(9, 13, TYPE_B.r, TYPE_B.w, TYPE_B.b);
place_b(16, 12, TYPE_A.r, TYPE_A.w, TYPE_A.b);
place_b(8, 22, TYPE_A.r, TYPE_A.w, TYPE_A.b);
place_b(18, 23, TYPE_C.r, TYPE_C.w, TYPE_C.b);

// 6. Decorations (Pine Trees and Bushes)
for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
        const dist = Math.abs(r - centerY) + Math.abs(c - centerX);
        if (dist <= radius && terrain[r][c] === 44 && roads[r][c] === -1 && buildings[r][c] === -1) {
            if (Math.random() < 0.12) {
                decoration[r][c] = 287; // Pine tree
            } else if (Math.random() < 0.05) {
                decoration[r][c] = 311; // Smaller bush/tree variation if valid (guess it exists)
            }
        }
    }
}

// 7. Update Building Slots to exactly match our new house positions
// This allows agents to actually show up in our newly generated structures!
data.buildingSlots = [
  { "id": "slot-0", "x": 13, "y": 9, "w": 3, "h": 3, "labelOffset": { "x": 1, "y": -1 } },
  { "id": "slot-1", "x": 12, "y": 16, "w": 3, "h": 3, "labelOffset": { "x": 1, "y": -1 } },
  { "id": "slot-2", "x": 22, "y": 8, "w": 3, "h": 3, "labelOffset": { "x": 1, "y": -1 } },
  // Let Lobby be House 4
  { "id": "lobby", "x": 23, "y": 18, "w": 3, "h": 3, "labelOffset": { "x": 1, "y": -1 } }
];

// Write back to layers
setLayer2D('terrain', terrain);
setLayer2D('roads', roads);
setLayer2D('buildings', buildings);
setLayer2D('decoration', decoration);

fs.writeFileSync('./src/pixi/data/city-map.json', JSON.stringify(data, null, 2));
console.log("Isometric Diamond Map generated successfully!");

