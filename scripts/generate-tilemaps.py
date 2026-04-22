#!/usr/bin/env python3
"""Generate city-map.json, lobby-template.json, office-template.json
using ONLY proven tile indices from the working originals."""
import json, os

E = -1  # empty

# ─── PROVEN TILE INDICES ──────────────────────────────────────────────

# City tileset (24 cols, 8px tiles, 1px margin)
# Terrain
PAVE = 44       # purple-gray base pavement
PAVE2 = 43      # slightly different pavement (building area)
WATER = 39      # blue water (r1c15)

# Roads (3 tiles per axis)
RD_V_L = 288    # vertical road left edge
RD_V_C = 289    # vertical road center
RD_V_R = 290    # vertical road right edge
RD_H_T = 265    # horizontal road top
RD_H_C = 289    # horizontal road center (same as V center)
RD_H_B = 313    # horizontal road bottom
RD_X = 296      # intersection

# Building Type A (dark roof)
A_R = [96, 97, 99]        # roof: TL, mid, TR
A_W = [120, 121, 123]     # wall
A_L = [168, 169, 171]     # lower
A_B = [192, 193, 195]     # base

# Building Type B (different roof)
B_R = [101, 102, 104]
B_W = [125, 126, 128]
B_L = [149, 150, 152]
B_B = [192, 193, 195]     # same base

# Building Type C (large/wide, used for lobby)
C_R = [106, 107, 109]
C_W = [130, 131, 133]
C_L = [154, 155, 157]
C_B = [192, 193, 195]

# Decorations
TREE_T = [277, 278]   # tree top (2 wide)
TREE_B = [301, 302]   # tree bottom (2 wide)
LAMP_T = 263           # lamppost top
LAMP_B = 287           # lamppost bottom

# Indoor tileset (27 cols, 16px tiles)
W_TL=0; W_T=1; W_TR=2; W_L=27; W_R=29; W_BL=30; W_B=31; W_BR=32
F_W1=54; F_W2=55; F_W3=56       # wood floor
F_S1=81; F_S2=82; F_S3=83       # stone floor
BK_TL=162; BK_TR=163; BK_BL=189; BK_BR=190  # bookshelf
SF_TL=216; SF_TR=217; SF_BL=243; SF_BR=244  # sofa
DK_TL=270; DK_TM=271; DK_TR=272             # desk top
DK_BL=297; DK_BM=298; DK_BR=299             # desk bottom
CHAIR=324
CT_TL=351; CT_TR=352; CT_BL=378; CT_BR=379  # coffee table

# ─── Helpers ──────────────────────────────────────────────────────────

def grid(c, r, fill=E):
    return [[fill]*c for _ in range(r)]

def put(g, r, c, val):
    if 0 <= r < len(g) and 0 <= c < len(g[0]):
        g[r][c] = val

def flat(g):
    return [t for row in g for t in row]

def build_row(tl, mid, tr, width):
    """Generate a building row: [TL, mid, mid, ..., TR]"""
    return [tl] + [mid] * (width - 2) + [tr]

def place_building(g, r, c, btype, width, wall_repeats=2):
    """Place a 5-row building (roof, wall*N, lower, base)."""
    R, W, L, B = btype
    rows = [build_row(*R, width)]
    for _ in range(wall_repeats):
        rows.append(build_row(*W, width))
    rows.append(build_row(*L, width))
    rows.append(build_row(*B, width))
    for dr, row in enumerate(rows):
        for dc, t in enumerate(row):
            put(g, r+dr, c+dc, t)
    return len(rows)

def place_hroad(g, r, c_start, c_end):
    """3-row horizontal road from c_start to c_end."""
    for c in range(c_start, c_end):
        put(g, r, c, RD_H_T)
        put(g, r+1, c, RD_H_C)
        put(g, r+2, c, RD_H_B)

def place_vroad(g, r_start, r_end, c):
    """3-col vertical road from r_start to r_end."""
    for r in range(r_start, r_end):
        put(g, r, c, RD_V_L)
        put(g, r, c+1, RD_V_C)
        put(g, r, c+2, RD_V_R)

def place_intersection(g, r, c):
    """3x3 intersection."""
    for dr in range(3):
        for dc in range(3):
            put(g, r+dr, c+dc, RD_X)

def place_tree(g, r, c):
    put(g, r, c, TREE_T[0]); put(g, r, c+1, TREE_T[1])
    put(g, r+1, c, TREE_B[0]); put(g, r+1, c+1, TREE_B[1])

def place_lamp(g, r, c):
    put(g, r, c, LAMP_T); put(g, r+1, c, LAMP_B)


# ═══════════════════════════════════════════════════════════════════════
# CITY MAP (40 cols x 30 rows) — reference: Kenney top-down city
# ═══════════════════════════════════════════════════════════════════════
#
# Layout grid (V=vertical road, H=horizontal road):
#
#   0         1         2         3
#   0123456789012345678901234567890123456789
# 0 ....AAAA......BBBB......AAAA..........
# 1 ....AAAA......BBBB......AAAA..........
# 5 ....AAAA..VVV.BBBB..VVV.AAAA..........
# 7 HHHHHHHHHHHXHHHHHHHHHXHHHHHHHHHHHHHHHH  <- H road rows 7-9
# 10....BBBB......CCCCCCCC....BBBB.........
# 15....BBBB......CCCCCCCC....BBBB.........
# 16HHHHHHHHHHHXHHHHHHHHHXHHHHHHHHHHHHHHHH  <- H road rows 16-18
# 19....AAAA......BBBB......AAAA..........
# 22~~~~~~~~~~~~~~~~~~~~~~~~~~~~WWWWWWWWWW  <- water rows 24-29
# 24WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW
#

COLS, ROWS = 40, 30

def gen_city_terrain():
    g = grid(COLS, ROWS, PAVE)
    # Grass-like areas using PAVE2 (darker) around buildings
    for block in [(2,1,10,6), (14,1,8,6), (24,1,8,6),    # top row
                  (2,10,10,6), (14,10,10,6), (24,10,8,6), # mid row
                  (2,19,10,4), (14,19,8,4), (24,19,8,4)]: # bottom row
        r0, c0, w, h = block[1], block[0], block[2], block[3]
        for r in range(r0, min(r0+h, ROWS)):
            for c in range(c0, min(c0+w, COLS)):
                g[r][c] = PAVE2

    # Water area at bottom (rows 24-29)
    for r in range(24, ROWS):
        for c in range(COLS):
            g[r][c] = WATER

    # Sand/transition row 23 — use alternating pavement as beach
    for c in range(COLS):
        g[23][c] = PAVE2 if c % 2 == 0 else PAVE

    return flat(g)


def gen_city_roads():
    g = grid(COLS, ROWS, E)

    # 2 horizontal roads
    place_hroad(g, 7, 0, COLS)   # road 1: rows 7-9
    place_hroad(g, 16, 0, COLS)  # road 2: rows 16-18

    # 2 vertical roads
    place_vroad(g, 0, 24, 11)    # road at cols 11-13
    place_vroad(g, 0, 24, 25)    # road at cols 25-27

    # Intersections (where H and V cross)
    for hr in [7, 16]:
        for vc in [11, 25]:
            place_intersection(g, hr, vc)

    # Bridge over water (vertical roads extend)
    place_vroad(g, 24, ROWS, 11)
    place_vroad(g, 24, ROWS, 25)

    return flat(g)


def gen_city_buildings():
    g = grid(COLS, ROWS, E)

    # ─── Top row (rows 1-6) ───
    # Building A at (3,1), width 8
    place_building(g, 1, 3, (A_R, A_W, A_L, A_B), 8, wall_repeats=2)
    # Building B at (14,1), width 8
    place_building(g, 1, 14, (B_R, B_W, B_L, B_B), 8, wall_repeats=2)
    # Building A at (28,1), width 8
    place_building(g, 1, 28, (A_R, A_W, A_L, A_B), 8, wall_repeats=2)

    # ─── Middle row (rows 10-15) ───
    # Building B at (3,10), width 8
    place_building(g, 10, 3, (B_R, B_W, B_L, B_B), 8, wall_repeats=2)
    # Building C (large) at (14,10), width 10
    place_building(g, 10, 14, (C_R, C_W, C_L, C_B), 10, wall_repeats=2)
    # Building A at (28,10), width 8
    place_building(g, 10, 28, (A_R, A_W, A_L, A_B), 8, wall_repeats=2)

    # ─── Bottom row (rows 19-23) — before water ───
    # Building A at (3,19), width 7
    place_building(g, 19, 3, (A_R, A_W, A_L, A_B), 7, wall_repeats=1)
    # Lobby building C at (14,19), wide
    place_building(g, 19, 14, (C_R, C_W, C_L, C_B), 10, wall_repeats=1)
    # Building B at (28,19), width 8
    place_building(g, 19, 28, (B_R, B_W, B_L, B_B), 8, wall_repeats=1)

    return flat(g)


def gen_city_decorations():
    g = grid(COLS, ROWS, E)

    # ─── Trees in open areas ───
    # Top-left park
    place_tree(g, 1, 0); place_tree(g, 3, 0)
    # Between top buildings
    place_tree(g, 2, 12); place_tree(g, 4, 12)
    place_tree(g, 2, 23); place_tree(g, 4, 23)
    # Top-right
    place_tree(g, 1, 37); place_tree(g, 3, 37)

    # Middle section trees
    place_tree(g, 10, 0); place_tree(g, 12, 0)
    place_tree(g, 10, 37); place_tree(g, 12, 37)

    # Bottom area trees
    place_tree(g, 19, 0); place_tree(g, 21, 0)
    place_tree(g, 19, 37); place_tree(g, 21, 37)

    # ─── Lampposts along roads ───
    # Along horizontal road 1 (row 7)
    for c in [2, 9, 18, 23, 33, 38]:
        place_lamp(g, 5, c)  # above road

    # Along horizontal road 2 (row 16)
    for c in [2, 9, 18, 23, 33, 38]:
        place_lamp(g, 14, c)

    # Along vertical roads
    for r in [1, 4, 10, 13, 19, 22]:
        place_lamp(g, r, 10)   # left of vroad 1
        place_lamp(g, r, 24)   # left of vroad 2

    return flat(g)


def gen_city():
    return {
        "version": "1.0",
        "cols": COLS, "rows": ROWS, "tileSize": 8,
        "tilesets": {
            "city": {"src": "/sprites/city/tilemap.png", "tileSize": 8, "cols": 24, "rows": 15}
        },
        "layers": [
            {"name": "terrain", "tileset": "city", "data": gen_city_terrain()},
            {"name": "roads", "tileset": "city", "data": gen_city_roads()},
            {"name": "buildings", "tileset": "city", "data": gen_city_buildings()},
            {"name": "decoration", "tileset": "city", "data": gen_city_decorations()}
        ],
        "buildingSlots": [
            # Top row
            {"id": "slot-0", "x": 3, "y": 1, "w": 8, "h": 5, "labelOffset": {"x": 4, "y": -1}},
            {"id": "slot-1", "x": 14, "y": 1, "w": 8, "h": 5, "labelOffset": {"x": 4, "y": -1}},
            {"id": "slot-2", "x": 28, "y": 1, "w": 8, "h": 5, "labelOffset": {"x": 4, "y": -1}},
            # Middle row
            {"id": "slot-3", "x": 3, "y": 10, "w": 8, "h": 5, "labelOffset": {"x": 4, "y": -1}},
            {"id": "slot-4", "x": 14, "y": 10, "w": 10, "h": 5, "labelOffset": {"x": 5, "y": -1}},
            {"id": "slot-5", "x": 28, "y": 10, "w": 8, "h": 5, "labelOffset": {"x": 4, "y": -1}},
            # Bottom row
            {"id": "slot-6", "x": 3, "y": 19, "w": 7, "h": 4, "labelOffset": {"x": 3, "y": -1}},
            {"id": "lobby", "x": 14, "y": 19, "w": 10, "h": 4, "labelOffset": {"x": 5, "y": -1}},
            {"id": "slot-7", "x": 28, "y": 19, "w": 8, "h": 4, "labelOffset": {"x": 4, "y": -1}}
        ],
        "carPaths": [
            # Horizontal car on road 1
            {"points": [{"x":0,"y":8},{"x":11,"y":8},{"x":28,"y":8},{"x":40,"y":8}], "speed": 0.4},
            # Horizontal car on road 2 (reverse)
            {"points": [{"x":40,"y":17},{"x":28,"y":17},{"x":11,"y":17},{"x":0,"y":17}], "speed": 0.35},
            # Vertical car on road 1
            {"points": [{"x":12.5,"y":0},{"x":12.5,"y":7},{"x":12.5,"y":16},{"x":12.5,"y":24}], "speed": 0.3},
            # Vertical car on road 2 (reverse)
            {"points": [{"x":26.5,"y":24},{"x":26.5,"y":16},{"x":26.5,"y":7},{"x":26.5,"y":0}], "speed": 0.45}
        ]
    }


# ═══════════════════════════════════════════════════════════════════════
# LOBBY (22 cols x 16 rows) — reference: Kenney interior with bar
# ═══════════════════════════════════════════════════════════════════════

LC, LR = 22, 16

def gen_lobby_floor():
    g = grid(LC, LR)
    for r in range(LR):
        for c in range(LC):
            # Left half: stone floor, right half: wood floor
            if c < 11:
                g[r][c] = [F_S1, F_S2, F_S3][(r+c)%3]
            else:
                g[r][c] = [F_W1, F_W2, F_W3][(r+c)%3]
    return flat(g)

def gen_lobby_walls():
    g = grid(LC, LR, E)
    # Outer walls
    g[0][0] = W_TL
    for c in range(1, LC-1): g[0][c] = W_T
    g[0][LC-1] = W_TR
    for r in range(1, LR-1):
        g[r][0] = W_L
        g[r][LC-1] = W_R
    g[LR-1][0] = W_BL
    for c in range(1, LC-1): g[LR-1][c] = W_B
    g[LR-1][LC-1] = W_BR
    return flat(g)

def gen_lobby_furniture():
    g = grid(LC, LR, E)

    # ─── Left side: Lounge area ───

    # Bookshelves against top-left wall
    for c in [1, 3]:
        g[1][c] = BK_TL; g[1][c+1] = BK_TR
        g[2][c] = BK_BL; g[2][c+1] = BK_BR

    # Sofa pair with coffee table (left)
    g[4][1] = SF_TL; g[4][2] = SF_TR
    g[5][1] = SF_BL; g[5][2] = SF_BR
    g[4][4] = CT_TL; g[4][5] = CT_TR
    g[5][4] = CT_BL; g[5][5] = CT_BR
    g[4][7] = SF_TL; g[4][8] = SF_TR
    g[5][7] = SF_BL; g[5][8] = SF_BR

    # Another sofa group lower left
    g[8][1] = SF_TL; g[8][2] = SF_TR
    g[9][1] = SF_BL; g[9][2] = SF_BR
    g[8][4] = CT_TL; g[8][5] = CT_TR
    g[9][4] = CT_BL; g[9][5] = CT_BR
    g[8][7] = SF_TL; g[8][8] = SF_TR
    g[9][7] = SF_BL; g[9][8] = SF_BR

    # ─── Center: Large dining table ───

    # Big table (6 wide)
    g[7][8] = DK_TL; g[7][9] = DK_TM; g[7][10] = DK_TM; g[7][11] = DK_TM; g[7][12] = DK_TM; g[7][13] = DK_TR
    g[8][8] = DK_BL; g[8][9] = DK_BM; g[8][10] = DK_BM; g[8][11] = DK_BM; g[8][12] = DK_BM; g[8][13] = DK_BR

    # Chairs around table
    g[6][9] = CHAIR; g[6][11] = CHAIR; g[6][13] = CHAIR
    g[9][9] = CHAIR; g[9][11] = CHAIR; g[9][13] = CHAIR

    # ─── Right side: Bar counter area ───

    # Bar counter (vertical arrangement)
    g[1][15] = DK_TL; g[1][16] = DK_TM; g[1][17] = DK_TM; g[1][18] = DK_TM; g[1][19] = DK_TM; g[1][20] = DK_TR
    g[2][15] = DK_BL; g[2][16] = DK_BM; g[2][17] = DK_BM; g[2][18] = DK_BM; g[2][19] = DK_BM; g[2][20] = DK_BR

    # Stools at bar
    g[3][15] = CHAIR; g[3][17] = CHAIR; g[3][19] = CHAIR

    # Bookshelves behind bar (against right wall)
    g[5][19] = BK_TL; g[5][20] = BK_TR
    g[6][19] = BK_BL; g[6][20] = BK_BR
    g[8][19] = BK_TL; g[8][20] = BK_TR
    g[9][19] = BK_BL; g[9][20] = BK_BR

    # ─── Bottom: Reception/entrance ───

    # Reception desk
    g[12][8] = DK_TL; g[12][9] = DK_TM; g[12][10] = DK_TM; g[12][11] = DK_TR
    g[13][8] = DK_BL; g[13][9] = DK_BM; g[13][10] = DK_BM; g[13][11] = DK_BR

    # Additional seating at bottom
    g[12][15] = SF_TL; g[12][16] = SF_TR
    g[13][15] = SF_BL; g[13][16] = SF_BR
    g[12][18] = CT_TL; g[12][19] = CT_TR
    g[13][18] = CT_BL; g[13][19] = CT_BR

    # Bookshelves bottom-left
    g[11][1] = BK_TL; g[11][2] = BK_TR
    g[12][1] = BK_BL; g[12][2] = BK_BR

    return flat(g)


def gen_lobby():
    return {
        "version": "1.0",
        "cols": LC, "rows": LR, "tileSize": 16,
        "tilesets": {
            "indoors": {"src": "/sprites/indoors/roguelikeIndoor_transparent.png", "tileSize": 16, "cols": 27, "rows": 18}
        },
        "layers": [
            {"name": "floor", "tileset": "indoors", "data": gen_lobby_floor()},
            {"name": "walls", "tileset": "indoors", "data": gen_lobby_walls()},
            {"name": "furniture", "tileset": "indoors", "data": gen_lobby_furniture()}
        ],
        "waypoints": [
            {"id": "sofa-1", "x": 48, "y": 80},
            {"id": "sofa-2", "x": 48, "y": 144},
            {"id": "bar", "x": 272, "y": 48},
            {"id": "dining", "x": 176, "y": 112},
            {"id": "lounge", "x": 128, "y": 80},
            {"id": "reception", "x": 160, "y": 208},
            {"id": "bookshelf", "x": 304, "y": 112},
            {"id": "entrance", "x": 176, "y": 224},
            {"id": "seating-r", "x": 256, "y": 208}
        ]
    }


# ═══════════════════════════════════════════════════════════════════════
# OFFICE (18 cols x 12 rows) — enhanced with more furniture
# ═══════════════════════════════════════════════════════════════════════

OC, OR = 18, 12

def gen_office_floor():
    g = grid(OC, OR)
    for r in range(OR):
        for c in range(OC):
            g[r][c] = [F_W1, F_W2, F_W3][(r+c)%3]
    return flat(g)

def gen_office_walls():
    g = grid(OC, OR, E)
    g[0][0] = W_TL
    for c in range(1, OC-1): g[0][c] = W_T
    g[0][OC-1] = W_TR
    for r in range(1, OR-1):
        g[r][0] = W_L; g[r][OC-1] = W_R
    g[OR-1][0] = W_BL
    for c in range(1, OC-1): g[OR-1][c] = W_B
    g[OR-1][OC-1] = W_BR
    return flat(g)

def gen_office_furniture():
    g = grid(OC, OR, E)

    # Bookshelves top wall
    g[1][1] = BK_TL; g[1][2] = BK_TR
    g[2][1] = BK_BL; g[2][2] = BK_BR
    g[1][4] = BK_TL; g[1][5] = BK_TR
    g[2][4] = BK_BL; g[2][5] = BK_BR

    # 6 desks in 2 rows of 3
    for ci, c in enumerate([2, 7, 12]):
        # Top row (rows 3-4)
        g[3][c] = DK_TL; g[3][c+1] = DK_TM; g[3][c+2] = DK_TR
        g[4][c] = DK_BL; g[4][c+1] = DK_BM; g[4][c+2] = DK_BR
        g[5][c+1] = CHAIR
        # Bottom row (rows 7-8)
        g[7][c] = DK_TL; g[7][c+1] = DK_TM; g[7][c+2] = DK_TR
        g[8][c] = DK_BL; g[8][c+1] = DK_BM; g[8][c+2] = DK_BR
        g[9][c+1] = CHAIR

    # Coffee table on side
    g[3][15] = CT_TL; g[3][16] = CT_TR
    g[4][15] = CT_BL; g[4][16] = CT_BR

    return flat(g)


def gen_office():
    return {
        "version": "1.0",
        "cols": OC, "rows": OR, "tileSize": 16,
        "tilesets": {
            "indoors": {"src": "/sprites/indoors/roguelikeIndoor_transparent.png", "tileSize": 16, "cols": 27, "rows": 18}
        },
        "layers": [
            {"name": "floor", "tileset": "indoors", "data": gen_office_floor()},
            {"name": "walls", "tileset": "indoors", "data": gen_office_walls()},
            {"name": "furniture", "tileset": "indoors", "data": gen_office_furniture()}
        ],
        "desks": [
            {"x": 48, "y": 64, "facing": "up"},
            {"x": 128, "y": 64, "facing": "up"},
            {"x": 208, "y": 64, "facing": "up"},
            {"x": 48, "y": 128, "facing": "up"},
            {"x": 128, "y": 128, "facing": "up"},
            {"x": 208, "y": 128, "facing": "up"}
        ]
    }


# ═══════════════════════════════════════════════════════════════════════

if __name__ == "__main__":
    out = os.path.join(os.path.dirname(__file__), "..", "client", "src", "pixi", "data")

    for name, gen in [("city-map", gen_city), ("lobby-template", gen_lobby), ("office-template", gen_office)]:
        data = gen()
        with open(os.path.join(out, f"{name}.json"), "w") as f:
            json.dump(data, f, indent=2)
        print(f"OK {name}.json ({data['cols']}x{data['rows']})")

    print("Done!")
