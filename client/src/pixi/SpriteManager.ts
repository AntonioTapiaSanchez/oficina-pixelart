import { Texture, Rectangle, Assets } from "pixi.js";
import { getPersonality } from "@oficina/shared";

// RPG Maker characters: 3 columns x 4 rows spritesheet
// Row 0: facing down, Row 1: facing left, Row 2: facing right, Row 3: facing up
// Walk cycle per direction: col 0 → col 1 → col 2 → col 1 (looped)
// Idle: col 1 of row 0 (facing down, center frame)
// Frame size derived dynamically from texture dimensions (÷3 cols, ÷4 rows)
const SHEET_COLS = 3;
const SHEET_ROWS = 4;

// ─── Character Key Resolution ────────────────────────────

/**
 * Resolve the character spritesheet key for an agent via the personality engine.
 */
export function getCharacterKey(agentId: string): string {
  // Use same args as server (id as name, empty role) for consistent hash
  return getPersonality(agentId, agentId, '').characterKey;
}

// ─── Sprite Path Resolution ──────────────────────────────

const CYBERPUNK_CHARS = new Set([
  'jackiewelles', 'johnnysilverhand', 'judycasual', 'judyscuba',
  'panamcasual', 'panamcasualalt', 'panamjacket', 'riverwardcasual',
  'riverwardjacket', 'rogue', 'roguejacket', 'takemuracasual',
  'takemurajacket', 'tbug', 'davidmartinez', 'dorio', 'faraday',
  'kiwi', 'lucy', 'maine', 'rebecca',
]);

function getSpritePath(characterKey: string): string {
  if (CYBERPUNK_CHARS.has(characterKey)) {
    return `/sprites/characters/cyberpunk/${characterKey}.png`;
  }
  return `/sprites/characters/matrix/${characterKey}.png`;
}

// ─── Frame Extraction ────────────────────────────────────

export interface CharFrames {
  idle: Texture[];
  walkDown: Texture[];
  walkRight: Texture[];
  walkLeft: Texture[];
  walkUp: Texture[];
  frameW: number;
  frameH: number;
}

const cache = new Map<string, CharFrames>();

/**
 * Load and extract animation frames from an RPG Maker format spritesheet.
 * Frame size is derived from the actual texture dimensions (÷3 cols, ÷4 rows).
 * Returns null if the spritesheet fails to load.
 */
export async function loadCharacterFrames(characterKey: string): Promise<CharFrames | null> {
  if (cache.has(characterKey)) return cache.get(characterKey)!;

  const path = getSpritePath(characterKey);

  let sheetTex: Texture;
  try {
    sheetTex = await Assets.load(path);
  } catch (e) {
    console.error(`Failed to load spritesheet for "${characterKey}" at ${path}:`, e);
    return null;
  }

  const source = sheetTex.source;
  const frameW = Math.floor(source.width / SHEET_COLS);
  const frameH = Math.floor(source.height / SHEET_ROWS);

  // Extract 3 frames per row
  // Row 0: down, Row 1: left, Row 2: right, Row 3: up
  const walkDown = extractRow(source, 0, frameW, frameH);
  const walkLeft = extractRow(source, 1, frameW, frameH);
  const walkRight = extractRow(source, 2, frameW, frameH);
  const walkUp = extractRow(source, 3, frameW, frameH);

  // Idle: single frame — center column (col 1) of facing-down row (row 0)
  const idleFrame = new Texture({
    source,
    frame: new Rectangle(1 * frameW, 0 * frameH, frameW, frameH),
  });
  const idle = [idleFrame];

  const frames: CharFrames = { idle, walkDown, walkRight, walkLeft, walkUp, frameW, frameH };
  cache.set(characterKey, frames);
  return frames;
}

/**
 * Extract 3 walk frames from a row of the RPG Maker spritesheet.
 */
function extractRow(source: Texture["source"], row: number, frameW: number, frameH: number): Texture[] {
  const frames: Texture[] = [];
  for (let col = 0; col < SHEET_COLS; col++) {
    frames.push(new Texture({
      source,
      frame: new Rectangle(col * frameW, row * frameH, frameW, frameH),
    }));
  }
  return frames;
}

// ─── Tileset Loading ────────────────────────────────────

let cityTilesetTexture: Texture | null = null;
let indoorsTilesetTexture: Texture | null = null;

export async function loadCityTileset(): Promise<Texture> {
  if (cityTilesetTexture) return cityTilesetTexture;
  const tex: Texture = await Assets.load('/sprites/city/tilemap.png');
  cityTilesetTexture = tex;
  return tex;
}

export async function loadIndoorsTileset(): Promise<Texture> {
  if (indoorsTilesetTexture) return indoorsTilesetTexture;
  const tex: Texture = await Assets.load('/sprites/indoors/roguelikeIndoor_transparent.png');
  indoorsTilesetTexture = tex;
  return tex;
}

export function extractTile(
  sheetTexture: Texture,
  tileIndex: number,
  tileSize: number,
  sheetCols: number,
  margin: number = 1,
): Texture {
  const col = tileIndex % sheetCols;
  const row = Math.floor(tileIndex / sheetCols);
  const x = col * (tileSize + margin);
  const y = row * (tileSize + margin);
  return new Texture({
    source: sheetTexture.source,
    frame: new Rectangle(x, y, tileSize, tileSize),
  });
}
