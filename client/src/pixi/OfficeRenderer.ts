import { Container, Sprite, Texture, Assets } from "pixi.js";

// ─── Layout Types ────────────────────────────────────────

export interface FloorColor {
  h: number;
  s: number;
  b: number;
  c: number;
}

export interface FurnitureItem {
  uid: string;
  type: string;
  col: number;
  row: number;
}

export interface OfficeLayout {
  cols: number;
  rows: number;
  tiles: number[];
  tileColors: (FloorColor | null)[];
  furniture: FurnitureItem[];
  desks?: { col: number; row: number; facing: "up" | "down" }[];
  waypoints?: { id: string; col: number; row: number }[];
}

// ─── Manifest Types ──────────────────────────────────────

interface AssetMember {
  type: "asset";
  id: string;
  file: string;
  width: number;
  height: number;
  footprintW: number;
  footprintH: number;
  orientation?: string;
  mirrorSide?: boolean;
  frame?: number;
  state?: string;
}

interface GroupMember {
  type: "group";
  groupType: string;
  orientation?: string;
  state?: string;
  members: ManifestMember[];
}

type ManifestMember = AssetMember | GroupMember;

interface FurnitureManifest {
  id: string;
  name: string;
  category: string;
  type: "asset" | "group";
  width?: number;
  height?: number;
  footprintW?: number;
  footprintH?: number;
  file?: string;
  members?: ManifestMember[];
  backgroundTiles?: number;
}

// ─── Constants ───────────────────────────────────────────

const TILE_SIZE = 16;
const WALL_SHEET_COLS = 4;
const WALL_TILE_W = 16;
const WALL_TILE_H = 32;
const FLOOR_PATTERN_COUNT = 9;
const SPRITE_BASE = "/sprites/office";

// Wall bitmask: N=1 E=2 S=4 W=8 → index into 4x4 sheet (16 variants)
// The wall tileset is 64x128 = 4cols x 4rows of 16x32 pieces.
// Bitmask order maps: 0..15 → col = idx % 4, row = floor(idx / 4)
const WALL_BITMASK_MAP: number[] = [
  // idx 0: isolated, 1: N, 2: E, 3: NE, 4: S, 5: NS, 6: SE, 7: NSE,
  // 8: W, 9: NW, 10: EW, 11: NEW, 12: SW, 13: NSW, 14: SEW, 15: NSEW
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15,
];

// ─── Colorize Cache ──────────────────────────────────────

const colorizedCache = new Map<string, Texture>();

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  h = ((h % 360) + 360) % 360;
  s = Math.max(0, Math.min(1, s));
  l = Math.max(0, Math.min(1, l));

  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;

  let r1 = 0, g1 = 0, b1 = 0;
  if (h < 60) { r1 = c; g1 = x; }
  else if (h < 120) { r1 = x; g1 = c; }
  else if (h < 180) { g1 = c; b1 = x; }
  else if (h < 240) { g1 = x; b1 = c; }
  else if (h < 300) { r1 = x; b1 = c; }
  else { r1 = c; b1 = x; }

  return [
    Math.round((r1 + m) * 255),
    Math.round((g1 + m) * 255),
    Math.round((b1 + m) * 255),
  ];
}

function colorizePattern(
  sourceImage: HTMLImageElement | HTMLCanvasElement | ImageBitmap,
  color: FloorColor,
): HTMLCanvasElement {
  const w = TILE_SIZE;
  const h = TILE_SIZE;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;

  // Draw original grayscale pattern
  ctx.drawImage(sourceImage, 0, 0, w, h);
  const imageData = ctx.getImageData(0, 0, w, h);
  const data = imageData.data;

  // HSB values from layout: h is hue (0-360), s is saturation (-100 to 100),
  // b is brightness shift (-100 to 100), c is contrast (-100 to 100)
  const hue = color.h;
  const sat = Math.max(0, Math.min(100, color.s)) / 100; // normalize to 0..1
  const brightnessShift = color.b / 100; // -1..1
  const contrastFactor = color.c / 100;  // -1..1

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const a = data[i + 3];
    if (a === 0) continue;

    // Get luminance 0..1
    let lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;

    // Apply contrast around 0.5 midpoint
    lum = 0.5 + (lum - 0.5) * (1 + contrastFactor);
    lum = Math.max(0, Math.min(1, lum));

    // Apply brightness shift
    lum = Math.max(0, Math.min(1, lum + brightnessShift));

    // Create HSL: use hue and sat from tile color, lightness from luminance
    const [nr, ng, nb] = hslToRgb(hue, sat, lum);
    data[i] = nr;
    data[i + 1] = ng;
    data[i + 2] = nb;
  }

  ctx.putImageData(imageData, 0, 0);
  return canvas;
}

function getColorizedTexture(
  floorImages: Map<number, HTMLImageElement>,
  pattern: number,
  color: FloorColor,
): Texture {
  const key = `floor-${pattern}-${color.h}-${color.s}-${color.b}-${color.c}`;
  if (colorizedCache.has(key)) return colorizedCache.get(key)!;

  const sourceImg = floorImages.get(pattern);
  if (!sourceImg) {
    // Fallback: return empty texture
    return Texture.EMPTY;
  }

  const canvas = colorizePattern(sourceImg, color);
  const tex = Texture.from({ resource: canvas, resolution: 1 });
  colorizedCache.set(key, tex);
  return tex;
}

function getWallTexture(
  wallImage: HTMLImageElement,
  bitmask: number,
  color: FloorColor | null,
): Texture {
  const idx = WALL_BITMASK_MAP[bitmask] ?? 0;
  const col = idx % WALL_SHEET_COLS;
  const row = Math.floor(idx / WALL_SHEET_COLS);

  // Extract wall tile to a canvas
  const canvas = document.createElement("canvas");
  canvas.width = WALL_TILE_W;
  canvas.height = WALL_TILE_H;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(
    wallImage,
    col * WALL_TILE_W, row * WALL_TILE_H,
    WALL_TILE_W, WALL_TILE_H,
    0, 0,
    WALL_TILE_W, WALL_TILE_H,
  );

  // Colorize if color provided
  if (color) {
    const imageData = ctx.getImageData(0, 0, WALL_TILE_W, WALL_TILE_H);
    const data = imageData.data;
    const hue = color.h;
    const sat = Math.max(0, Math.min(100, color.s)) / 100;
    const brightnessShift = color.b / 100;
    const contrastFactor = color.c / 100;

    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const a = data[i + 3];
      if (a === 0) continue;

      let lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      lum = 0.5 + (lum - 0.5) * (1 + contrastFactor);
      lum = Math.max(0, Math.min(1, lum));
      lum = Math.max(0, Math.min(1, lum + brightnessShift));

      const [nr, ng, nb] = hslToRgb(hue, sat, lum);
      data[i] = nr;
      data[i + 1] = ng;
      data[i + 2] = nb;
    }
    ctx.putImageData(imageData, 0, 0);
  }

  const cacheKey = `wall-${bitmask}-${color?.h ?? "x"}-${color?.s ?? "x"}-${color?.b ?? "x"}-${color?.c ?? "x"}`;
  if (colorizedCache.has(cacheKey)) return colorizedCache.get(cacheKey)!;

  const tex = Texture.from({ resource: canvas, resolution: 1 });
  colorizedCache.set(cacheKey, tex);
  return tex;
}

// ─── Asset resolution helpers ────────────────────────────

/** Recursively find the first asset member matching an ID within a manifest */
function findAssetInManifest(
  manifest: FurnitureManifest,
  assetId: string,
): AssetMember | null {
  // Simple asset-type manifest
  if (manifest.type === "asset") {
    if (manifest.id === assetId) {
      return {
        type: "asset",
        id: manifest.id,
        file: `${manifest.id}.png`,
        width: manifest.width ?? TILE_SIZE,
        height: manifest.height ?? TILE_SIZE,
        footprintW: manifest.footprintW ?? 1,
        footprintH: manifest.footprintH ?? 1,
      };
    }
    return null;
  }

  // Group-type manifest — search members recursively
  if (manifest.members) {
    for (const member of manifest.members) {
      const found = findAssetInMembers(member, assetId);
      if (found) return found;
    }
  }
  return null;
}

function findAssetInMembers(
  member: ManifestMember,
  assetId: string,
): AssetMember | null {
  if (member.type === "asset") {
    return member.id === assetId ? member : null;
  }
  if (member.type === "group" && member.members) {
    for (const sub of member.members) {
      const found = findAssetInMembers(sub, assetId);
      if (found) return found;
    }
  }
  return null;
}

// ─── Main Renderer ───────────────────────────────────────

export interface OfficeRenderResult {
  container: Container;
  pixelWidth: number;
  pixelHeight: number;
}

export async function renderOfficeLayout(
  layout: OfficeLayout,
  scale: number,
): Promise<OfficeRenderResult> {
  const container = new Container();
  container.label = "office-layout";

  // ── Load floor pattern images as raw HTMLImageElements ──
  const floorImages = new Map<number, HTMLImageElement>();
  const usedPatterns = new Set<number>();
  for (const tile of layout.tiles) {
    if (tile >= 1 && tile <= FLOOR_PATTERN_COUNT) {
      usedPatterns.add(tile);
    }
  }

  const floorLoadPromises = Array.from(usedPatterns).map(async (pattern) => {
    const idx = pattern - 1; // tiles 1..9 map to floor_0..floor_8
    const url = `${SPRITE_BASE}/floors/floor_${idx}.png`;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.src = url;
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error(`Failed to load ${url}`));
    });
    floorImages.set(pattern, img);
  });

  // ── Load wall image ──
  let wallImage: HTMLImageElement | null = null;
  const hasWalls = layout.tiles.includes(0);
  const wallLoadPromise = hasWalls
    ? (async () => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.src = `${SPRITE_BASE}/walls/wall_0.png`;
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = () => reject(new Error("Failed to load wall_0.png"));
        });
        wallImage = img;
      })()
    : Promise.resolve();

  await Promise.all([...floorLoadPromises, wallLoadPromise]);

  // ── Render floor layer ──
  const floorContainer = new Container();
  floorContainer.label = "floors";

  for (let row = 0; row < layout.rows; row++) {
    for (let col = 0; col < layout.cols; col++) {
      const idx = row * layout.cols + col;
      const tile = layout.tiles[idx];
      if (tile === 255 || tile === undefined) continue; // VOID
      if (tile === 0) continue; // WALL handled separately

      const color = layout.tileColors[idx];
      if (!color) continue;

      const tex = getColorizedTexture(floorImages, tile, color);
      const sprite = new Sprite(tex);
      sprite.x = col * TILE_SIZE * scale;
      sprite.y = row * TILE_SIZE * scale;
      sprite.scale.set(scale);
      floorContainer.addChild(sprite);
    }
  }
  container.addChild(floorContainer);

  // ── Render wall layer ──
  // Collect all wall sprites into a sortable array for later z-merge
  const wallSprites: { sprite: Sprite; sortY: number }[] = [];

  if (wallImage) {
    for (let row = 0; row < layout.rows; row++) {
      for (let col = 0; col < layout.cols; col++) {
        const idx = row * layout.cols + col;
        const tile = layout.tiles[idx];
        if (tile !== 0) continue;

        // Compute bitmask from cardinal neighbors
        let bitmask = 0;
        if (row > 0 && layout.tiles[(row - 1) * layout.cols + col] === 0) bitmask |= 1; // N
        if (col < layout.cols - 1 && layout.tiles[row * layout.cols + col + 1] === 0) bitmask |= 2; // E
        if (row < layout.rows - 1 && layout.tiles[(row + 1) * layout.cols + col] === 0) bitmask |= 4; // S
        if (col > 0 && layout.tiles[row * layout.cols + col - 1] === 0) bitmask |= 8; // W

        const color = layout.tileColors[idx] ?? null;
        const tex = getWallTexture(wallImage!, bitmask, color);
        const sprite = new Sprite(tex);
        // Walls are 16x32, they extend 16px above the tile position
        sprite.x = col * TILE_SIZE * scale;
        sprite.y = (row * TILE_SIZE - TILE_SIZE) * scale;
        sprite.scale.set(scale);

        wallSprites.push({
          sprite,
          sortY: (row + 1) * TILE_SIZE * scale, // bottom of wall for z-sorting
        });
      }
    }
  }

  // ── Load furniture ──
  const furnitureSprites: { sprite: Sprite; sortY: number }[] = [];
  const manifestCache = new Map<string, FurnitureManifest>();

  // Determine unique furniture group IDs (e.g. "DESK" from "DESK_FRONT")
  const furnitureGroupIds = new Set<string>();
  for (const item of layout.furniture) {
    const baseType = item.type.replace(/:left$/, "");
    const groupId = getGroupId(baseType);
    furnitureGroupIds.add(groupId);
  }

  // Load all needed manifests
  const manifestPromises = Array.from(furnitureGroupIds).map(async (groupId) => {
    const url = `${SPRITE_BASE}/furniture/${groupId}/manifest.json`;
    try {
      const resp = await fetch(url);
      if (!resp.ok) return;
      const manifest = (await resp.json()) as FurnitureManifest;
      manifestCache.set(groupId, manifest);
    } catch {
      // skip missing manifests
    }
  });
  await Promise.all(manifestPromises);

  // Load and place each furniture item
  for (const item of layout.furniture) {
    const isLeft = item.type.endsWith(":left");
    const baseType = item.type.replace(/:left$/, "");
    const groupId = getGroupId(baseType);
    const manifest = manifestCache.get(groupId);
    if (!manifest) continue;

    const asset = findAssetInManifest(manifest, baseType);
    if (!asset) continue;

    const pngFile = asset.file ?? `${baseType}.png`;
    const pngUrl = `${SPRITE_BASE}/furniture/${groupId}/${pngFile}`;

    let tex: Texture;
    try {
      tex = await Assets.load(pngUrl);
    } catch {
      continue; // skip missing assets
    }

    const sprite = new Sprite(tex);
    sprite.x = item.col * TILE_SIZE * scale;
    // Furniture images may be taller than their footprint, align bottom to
    // (row + footprintH) * TILE_SIZE
    const bottomY = (item.row + asset.footprintH) * TILE_SIZE * scale;
    sprite.y = bottomY - asset.height * scale;
    sprite.scale.set(scale);

    if (isLeft) {
      sprite.anchor.set(1, 0);
      sprite.scale.x = -scale;
    }

    furnitureSprites.push({
      sprite,
      sortY: bottomY,
    });
  }

  // ── Z-sort walls + furniture and add to container ──
  const sortedItems = [...wallSprites, ...furnitureSprites];
  sortedItems.sort((a, b) => a.sortY - b.sortY);

  const objectContainer = new Container();
  objectContainer.label = "objects";
  for (const item of sortedItems) {
    objectContainer.addChild(item.sprite);
  }
  container.addChild(objectContainer);

  // Total size includes the extra row above for wall overhang
  const pixelWidth = layout.cols * TILE_SIZE * scale;
  const pixelHeight = layout.rows * TILE_SIZE * scale;

  return { container, pixelWidth, pixelHeight };
}

// ─── Helpers ─────────────────────────────────────────────

/**
 * Given an asset ID like "DESK_FRONT" or "PC_SIDE", derive the furniture
 * group folder name. We look for known multi-word prefixes first, then
 * fall back to taking everything before the last underscore-separated
 * orientation keyword.
 */
const ORIENTATION_SUFFIXES = new Set([
  "FRONT", "BACK", "SIDE", "ON", "OFF",
  "ON_1", "ON_2", "ON_3",
]);

function getGroupId(assetId: string): string {
  // Try progressively shorter prefixes
  const parts = assetId.split("_");
  // Walk from the end, stripping known suffixes
  for (let i = parts.length - 1; i >= 1; i--) {
    const suffix = parts.slice(i).join("_");
    if (ORIENTATION_SUFFIXES.has(suffix)) {
      return parts.slice(0, i).join("_");
    }
  }
  // No orientation suffix found — the assetId IS the group id
  return assetId;
}
