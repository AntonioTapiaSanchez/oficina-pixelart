import { Container, Sprite, Texture, Rectangle } from "pixi.js";

// ─── Tilemap Types ──────────────────────────────────────

export interface TilemapLayer {
  name: string;
  data: number[];    // flat row-major, -1 = empty
}

export interface BuildingSlot {
  id: string;
  x: number; y: number;
  w: number; h: number;
  labelOffset: { x: number; y: number };
}

export interface Waypoint {
  id: string;
  x: number; y: number;
}

export interface DeskPosition {
  x: number; y: number;
  facing: "up" | "down";
}

export interface CarPath {
  points: { x: number; y: number }[];
  speed: number;
}

export interface TilemapData {
  tileSize: number;
  cols: number;
  rows: number;
  spritesheet: string;
  sheetCols: number;
  margin?: number;
  layers: TilemapLayer[];
  buildingSlots?: BuildingSlot[];
  waypoints?: Waypoint[];
  deskPositions?: DeskPosition[];
  carPaths?: CarPath[];
}

// ─── Tile texture cache ─────────────────────────────────

const tileCache = new Map<string, Texture>();

function getTileTexture(
  sheetTexture: Texture,
  tileIndex: number,
  tileSize: number,
  sheetCols: number,
  margin: number,
): Texture {
  // Include tileSize + sheetCols + margin in key to avoid collisions across different tilesets
  const key = `${sheetTexture.uid}-${tileIndex}-${tileSize}-${sheetCols}-${margin}`;
  if (tileCache.has(key)) return tileCache.get(key)!;

  const col = tileIndex % sheetCols;
  const row = Math.floor(tileIndex / sheetCols);
  const x = col * (tileSize + margin);
  const y = row * (tileSize + margin);
  const tex = new Texture({
    source: sheetTexture.source,
    frame: new Rectangle(x, y, tileSize, tileSize),
  });
  tileCache.set(key, tex);
  return tex;
}

// ─── Renderer ───────────────────────────────────────────

export function renderTilemapLayer(
  sheetTexture: Texture,
  layer: TilemapLayer,
  cols: number,
  rows: number,
  tileSize: number,
  sheetCols: number,
  scale: number,
  margin: number = 1,
): Container {
  const container = new Container();

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      const tileIndex = layer.data[idx];
      if (tileIndex < 0) continue; // empty

      const tex = getTileTexture(sheetTexture, tileIndex, tileSize, sheetCols, margin);
      const sprite = new Sprite(tex);
      sprite.x = c * tileSize * scale;
      sprite.y = r * tileSize * scale;
      sprite.scale.set(scale);
      container.addChild(sprite);
    }
  }

  return container;
}

export function renderAllLayers(
  sheetTexture: Texture,
  data: TilemapData,
  scale: number,
): Container {
  const container = new Container();
  const margin = data.margin ?? 1;

  for (const layer of data.layers) {
    const layerContainer = renderTilemapLayer(
      sheetTexture, layer, data.cols, data.rows,
      data.tileSize, data.sheetCols, scale, margin,
    );
    layerContainer.label = layer.name;
    container.addChild(layerContainer);
  }

  return container;
}
