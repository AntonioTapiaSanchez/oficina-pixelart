import fs from 'fs';

const COLS = 26;
const ROWS = 18;

function createGrid(fill = -1) {
    return Array(COLS * ROWS).fill(fill);
}

function set(grid, c, r, tile) {
    if (c >= 0 && c < COLS && r >= 0 && r < ROWS) {
        grid[r * COLS + c] = tile;
    }
}

// Tileset indices (27 cols wide)
const W_TL=0, W_T=1, W_TR=2, W_L=27, W_R=29, W_BL=30, W_B=31, W_BR=32;
const F_W1=54, F_W2=55, F_W3=56; // wood

const DK_TL=270, DK_TM=271, DK_TR=272, DK_BL=297, DK_BM=298, DK_BR=299;
const CHAIR=324, BK_TL=162, BK_TR=163, BK_BL=189, BK_BR=190;
const SF_TL=216, SF_TR=217, SF_BL=243, SF_BR=244;

const asciiLayout = [
    "                          ",
    "  +---------+             ",
    "  |.........|             ",
    "  |.........|             ",
    "  |.........|             ",
    "  |.........+-------+     ",
    "  |.................|     ",
    "  |.................|     ",
    "  |.................|     ",
    "  |.................|     ",
    "  |.................|     ",
    "  |.................|     ",
    "  |.................|     ",
    "  +---------+-------+     ",
    "                          ",
    "                          ",
    "                          ",
    "                          "
];

function buildRoomBase() {
    const floor = createGrid(-1);
    const walls = createGrid(-1);

    for (let r = 0; r < ROWS; r++) {
        let rowStr = asciiLayout[r];
        if (!rowStr) continue;
        for (let c = 0; c < COLS; c++) {
            let ch = rowStr[c];
            if (ch === '.') {
                floor[r * COLS + c] = [F_W1, F_W2, F_W3][(r + c) % 3];
            } else if (ch === '-') {
                walls[r * COLS + c] = (r < 7) ? W_T : W_B;
            } else if (ch === '|') {
                walls[r * COLS + c] = (c < 12) ? W_L : W_R;
            } else if (ch === '+') {
                if (r === 1 && c === 2) walls[r * COLS + c] = W_TL;
                if (r === 1 && c === 12) walls[r * COLS + c] = W_TR;
                if (r === 13 && c === 2) walls[r * COLS + c] = W_BL;
                if (r === 13 && c === 20) walls[r * COLS + c] = W_BR;
                if (r === 5 && c === 20) walls[r * COLS + c] = W_TR;
                if (r === 5 && c === 12) walls[r * COLS + c] = W_T; // inner corner, use top wall
                if (r === 13 && c === 12) walls[r * COLS + c] = W_B;
            }
        }
    }
    return { floor, walls };
}

function generateOffice() {
    const { floor, walls } = buildRoomBase();
    const furniture = createGrid(-1);
    const desks = [];

    function placeDesk(c, r, facing="down") {
        set(furniture, c, r, DK_TL); set(furniture, c+1, r, DK_TM); set(furniture, c+2, r, DK_TR);
        set(furniture, c, r+1, DK_BL); set(furniture, c+1, r+1, DK_BM); set(furniture, c+2, r+1, DK_BR);
        if (facing === "down") {
            set(furniture, c+1, r-1, CHAIR);
            desks.push({ x: (c+1.5)*16, y: (r-0.5)*16, facing });
        } else {
            set(furniture, c+1, r+2, CHAIR);
            desks.push({ x: (c+1.5)*16, y: (r+2.5)*16, facing });
        }
    }

    // Left Wing Desks
    placeDesk(4, 3, "down");
    placeDesk(4, 8, "down");
    
    // Right Wing Desks
    placeDesk(14, 7, "down");
    placeDesk(14, 11, "up");

    const data = {
        version: "1.0",
        cols: COLS, rows: ROWS, tileSize: 16,
        tilesets: {
            "indoors": { "src": "/sprites/indoors/roguelikeIndoor_transparent.png", "tileSize": 16, "cols": 27, "rows": 18 }
        },
        layers: [
            { name: "floor", tileset: "indoors", data: floor },
            { name: "walls", tileset: "indoors", data: walls },
            { name: "furniture", tileset: "indoors", data: furniture }
        ],
        desks
    };
    fs.writeFileSync("./client/src/pixi/data/office-template.json", JSON.stringify(data, null, 2));
}

function generateLobby() {
    const { floor, walls } = buildRoomBase();
    const furniture = createGrid(-1);
    const waypoints = [];

    // Right Wing: Long dining table (like the reference picture)
    for(let c=14; c<=17; c++) {
        set(furniture, c, 8, DK_TM);
        set(furniture, c, 9, DK_BM);
    }
    set(furniture, 13, 8, DK_TL); set(furniture, 18, 8, DK_TR);
    set(furniture, 13, 9, DK_BL); set(furniture, 18, 9, DK_BR);
    
    // Chairs around table
    set(furniture, 14, 7, CHAIR); set(furniture, 15, 7, CHAIR); set(furniture, 17, 7, CHAIR);
    set(furniture, 14, 10, CHAIR); set(furniture, 15, 10, CHAIR); set(furniture, 17, 10, CHAIR);
    
    // Left Wing: Sofas (like the left area in the reference)
    set(furniture, 4, 11, SF_TL); set(furniture, 5, 11, SF_TR);
    set(furniture, 4, 12, SF_BL); set(furniture, 5, 12, SF_BR);
    waypoints.push({ id: "sofa", x: 5.5*16, y: 12.5*16 });

    set(furniture, 4, 3, BK_TL); set(furniture, 5, 3, BK_TR);
    set(furniture, 4, 4, BK_BL); set(furniture, 5, 4, BK_BR);
    waypoints.push({ id: "books", x: 5.5*16, y: 5*16 });
    waypoints.push({ id: "lobby-center", x: 14*16, y: 11*16 });
    
    const data = {
        version: "1.0",
        cols: COLS, rows: ROWS, tileSize: 16,
        tilesets: {
            "indoors": { "src": "/sprites/indoors/roguelikeIndoor_transparent.png", "tileSize": 16, "cols": 27, "rows": 18 }
        },
        layers: [
            { name: "floor", tileset: "indoors", data: floor },
            { name: "walls", tileset: "indoors", data: walls },
            { name: "furniture", tileset: "indoors", data: furniture }
        ],
        waypoints
    };
    fs.writeFileSync("./client/src/pixi/data/lobby-template.json", JSON.stringify(data, null, 2));
}

generateOffice();
generateLobby();
