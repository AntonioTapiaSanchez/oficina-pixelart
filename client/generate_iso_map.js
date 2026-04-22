import fs from 'fs';

const cols = 10;
const rows = 10;

function generateMap() {
    const layers = [
        { name: "base", z: 0, data: Array(cols * rows).fill(null) },
        { name: "surface", z: 0, data: Array(cols * rows).fill(null) },
        { name: "hills", z: 1, data: Array(cols * rows).fill(null) },
        { name: "buildings", z: 1, data: Array(cols * rows).fill(null) },
        { name: "roofs", z: 2, data: Array(cols * rows).fill(null) },
        { name: "tops", z: 3, data: Array(cols * rows).fill(null) }
    ];

    const getL = (n) => layers.find(l => l.name === n);

    function set(layer, c, r, tile) {
        if (c < 0 || c >= cols || r < 0 || r >= rows) return;
        getL(layer).data[r * cols + c] = tile;
    }

    // Islet shape
    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
            if ((r+c < 3) || (r+c > 15)) continue;
            set("base", c, r, "structure_arch_S");
            set("surface", c, r, "grass_center_S");
        }
    }

    // River
    [[4,0],[4,1],[3,1],[3,2],[2,2],[2,3],[1,3],[1,4]].forEach(([c,r], i) => {
        set("surface", c, r, "grass_river_S");
        if(i === 7) set("base", c, r, "water_fall_W");
    });

    // Path
    [[5,9],[5,8],[4,8],[4,7],[3,7],[3,6],[2,6],[1,6]].forEach(([c,r]) => {
        set("surface", c, r, "grass_path_S");
    });

    // Elevated corner (Castle)
    [[0,0],[1,0],[0,1]].forEach(([c,r]) => {
        set("surface", c, r, "grass_slope_S");
        set("hills", c, r, "grass_center_S");
    });
    set("buildings", 0, 0, "castle_towerPurple_S");

    // Important: slot IDs must match what the store expects (slot-N or lobby)
    const buildingSlots = [
        { id: "lobby", col: 8, row: 2, z: 0, label: "Lobby", style: "building_doorWindowsBeige_S", roof: "roof_pointBeige_S" },
        { id: "slot-0", col: 3, row: 4, z: 0, label: "Testing", style: "building_door_S", roof: "roof_pointPurple_S" },
        { id: "slot-1", col: 1, row: 2, z: 1, label: "Desarrollo", style: "building_windowBeige_S", roof: "roof_pointGreen_S" },
        { id: "slot-2", col: 2, row: 7, z: 0, label: "Debugging", style: "building_door_S", roof: "roof_pointBrown_S" }
    ];

    buildingSlots.forEach(s => {
        const bl = s.z === 0 ? "buildings" : "roofs";
        const rl = s.z === 0 ? "roofs" : "tops";
        set(bl, s.col, s.row, s.style);
        set(rl, s.col, s.row, s.roof);
    });

    return { cols, rows, layers, buildingSlots };
}

fs.writeFileSync('./client/src/pixi/data/iso-city.json', JSON.stringify(generateMap(), null, 2));
console.log("Isometric map reconstructed with standard slot IDs.");
