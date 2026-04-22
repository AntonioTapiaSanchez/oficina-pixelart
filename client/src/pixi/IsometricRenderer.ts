import { Container, Sprite, Assets, Texture } from "pixi.js";

// Kenney Sketch Town isometric tile dimensions
const TILE_BASE_W = 232; // map grid cell width
const TILE_BASE_H = 110; // map grid cell height
export const HALF_W = TILE_BASE_W / 2; // 116
export const HALF_H = TILE_BASE_H / 2; // 55

// Tileset-level offset defined in map_tiles.tsx <tileoffset x="-12" y="6"/>
// Tiled applies this to every tile when rendering
const TILE_OFFSET_X = -12;
const TILE_OFFSET_Y = 6;

export interface IsoCellDef {
  /** Tile filename without .png, e.g. "grass_center_S" */
  tile: string;
}

export interface IsoLayerDef {
  name: string;
  /** Altitude level: 0 = ground, 1 = elevated, 2 = roof height */
  z?: number;
  /** Row-major flat array, null = empty */
  data: (string | null)[];
}

export interface IsoBuildingSlotDef {
  id: string;
  col: number;
  row: number;
  z?: number;
  label: string;
  style?: string;
  roof?: string;
}

export interface IsoMapDef {
  cols: number;
  rows: number;
  layers: IsoLayerDef[];
  buildingSlots?: IsoBuildingSlotDef[];
}

// ─── Texture cache ──────────────────────────────────────

const isoTextureCache = new Map<string, Texture>();

async function loadIsoTexture(tileDir: string, name: string): Promise<Texture> {
  if (isoTextureCache.has(name)) return isoTextureCache.get(name)!;
  const tex = await Assets.load(`${tileDir}/${name}.png`);
  isoTextureCache.set(name, tex);
  return tex;
}

// ─── Coordinate conversion ──────────────────────────────

export function isoToScreen(col: number, row: number): { x: number; y: number } {
  return {
    x: (col - row) * HALF_W,
    y: (col + row) * HALF_H,
  };
}

export function screenToIso(sx: number, sy: number): { col: number; row: number } {
  return {
    col: (sx / HALF_W + sy / HALF_H) / 2,
    row: (sy / HALF_H - sx / HALF_W) / 2,
  };
}

// ─── Renderer ───────────────────────────────────────────

export async function renderIsometricMap(
  mapDef: IsoMapDef,
  tileDir: string,
  scale: number,
): Promise<Container> {
  const root = new Container();

  // Collect all unique tile names
  const tileNames = new Set<string>();
  for (const layer of mapDef.layers) {
    for (const name of layer.data) {
      if (name) tileNames.add(name);
    }
  }

  // Preload all textures in parallel
  const loadPromises: Promise<void>[] = [];
  for (const name of tileNames) {
    loadPromises.push(loadIsoTexture(tileDir, name).then(() => {}));
  }
  await Promise.all(loadPromises);

  const mapContainer = new Container();

  // Shift map right so the left-most tile (row=rows-1, col=0) lands at x=0
  const offsetX = (mapDef.rows - 1) * HALF_W * scale;
  mapContainer.x = offsetX;

  // Render LAYER BY LAYER, just like Tiled does.
  // Each layer is drawn completely (back-to-front row order) before the next.
  // This ensures higher layers (buildings, roofs) always render on top of lower ones.
  for (let lIndex = 0; lIndex < mapDef.layers.length; lIndex++) {
    const layer = mapDef.layers[lIndex];
    const layerZ = layer.z !== undefined ? layer.z : lIndex;

    for (let r = 0; r < mapDef.rows; r++) {
      for (let c = 0; c < mapDef.cols; c++) {
        const tileName = layer.data[r * mapDef.cols + c];
        if (!tileName) continue;

        const tex = isoTextureCache.get(tileName);
        if (!tex) continue;

        const sprite = new Sprite(tex);
        sprite.anchor.set(0.5, 1);

        const screen = isoToScreen(c, r);
        // Apply tileset offset + layer altitude (z * 116px per level)
        sprite.x = (screen.x + TILE_OFFSET_X) * scale;
        sprite.y = (screen.y + HALF_H + TILE_OFFSET_Y - layerZ * 116) * scale;
        sprite.scale.set(scale);

        mapContainer.addChild(sprite);
      }
    }
  }

  root.addChild(mapContainer);

  return root;
}

/**
 * Compute the bounding box of the rendered isometric map in scaled pixels.
 */
export function getIsoMapSize(
  cols: number, rows: number, scale: number,
): { w: number; h: number; offsetX: number } {
  // The map spans from top-left tile to bottom-right tile
  // Top corner: isoToScreen(0, 0) → (0, 0)
  // Right corner: isoToScreen(cols-1, 0) → ((cols-1)*HALF_W, (cols-1)*HALF_H)
  // Bottom corner: isoToScreen(cols-1, rows-1)
  // Left corner: isoToScreen(0, rows-1) → (-(rows-1)*HALF_W, (rows-1)*HALF_H)

  const totalW = (cols + rows - 1) * HALF_W * scale;
  // Height includes the tile image height above the diamond
  // 352px = tile image height; top tiles with z layers extend above the diamond
  const totalH = ((cols + rows) * HALF_H + 352) * scale;
  const offsetX = (rows - 1) * HALF_W * scale; // shift so left corner is at x=0

  return { w: totalW, h: totalH, offsetX };
}
