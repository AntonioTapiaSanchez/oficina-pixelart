import { join } from "path";
import { homedir } from "os";
import { mkdirSync, existsSync } from "fs";

/**
 * All persistent user data lives under ~/.oficina-pixelart/data/
 * so it survives app updates and Tauri rebuilds.
 */
const OFICINA_HOME = join(homedir(), ".oficina-pixelart", "data");

// Ensure base dir exists on import
if (!existsSync(OFICINA_HOME)) mkdirSync(OFICINA_HOME, { recursive: true });

export const DATA_DIR_JOHNNY   = join(OFICINA_HOME, "johnny");
export const DATA_DIR_ACTIVITY = join(OFICINA_HOME, "activity");
export const ASANA_CACHE_PATH  = join(OFICINA_HOME, "asana-cache.json");
