#!/usr/bin/env node
/**
 * Convert a Tiled TMX (isometric, Kenney sketch-town) to our JSON format.
 * Usage: node convert_tmx_to_json.cjs <input.tmx> <output.json>
 */

const fs = require("fs");
const path = require("path");

// ─── GID → tile name mapping (from map_tiles.tsx, firstgid=1) ───
const GID_TO_NAME = {
  21: "building_door_N",
  22: "building_door_E",
  23: "building_door_S",
  24: "building_door_W",
  25: "building_doorBeige_N",
  26: "building_doorBeige_E",
  27: "building_doorBeige_S",
  28: "building_doorBeige_W",
  29: "building_doorWindows_N",
  30: "building_doorWindows_E",
  31: "building_doorWindows_S",
  32: "building_doorWindows_W",
  33: "building_doorWindowsBeige_N",
  34: "building_doorWindowsBeige_E",
  35: "building_doorWindowsBeige_S",
  36: "building_doorWindowsBeige_W",
  37: "building_window_N",
  38: "building_window_E",
  39: "building_window_S",
  40: "building_window_W",
  41: "building_windowBeige_N",
  42: "building_windowBeige_E",
  43: "building_windowBeige_S",
  44: "building_windowBeige_W",
  45: "building_windows_N",
  46: "building_windows_E",
  47: "building_windows_S",
  48: "building_windows_W",
  49: "building_windowsBeige_N",
  50: "building_windowsBeige_E",
  51: "building_windowsBeige_S",
  52: "building_windowsBeige_W",
  // building_center, building_corner (1-20)
  1: "building_center_N",
  2: "building_center_E",
  3: "building_center_S",
  4: "building_center_W",
  5: "building_centerBeige_N",
  6: "building_centerBeige_E",
  7: "building_centerBeige_S",
  8: "building_centerBeige_W",
  9: "building_corner_N",
  10: "building_corner_E",
  11: "building_corner_S",
  12: "building_corner_W",
  13: "building_cornerBeige_N",
  14: "building_cornerBeige_E",
  15: "building_cornerBeige_S",
  16: "building_cornerBeige_W",
  17: "bridge_N",
  18: "bridge_E",
  19: "bridge_S",
  20: "bridge_W",
  // castle 53-84
  53: "castle_bend_N",
  54: "castle_bend_E",
  55: "castle_bend_S",
  56: "castle_bend_W",
  57: "castle_center_N",
  58: "castle_center_E",
  59: "castle_center_S",
  60: "castle_center_W",
  61: "castle_corner_N",
  62: "castle_corner_E",
  63: "castle_corner_S",
  64: "castle_corner_W",
  65: "castle_gate_N",
  66: "castle_gate_E",
  67: "castle_gate_S",
  68: "castle_gate_W",
  69: "castle_gateOpen_N",
  70: "castle_gateOpen_E",
  71: "castle_gateOpen_S",
  72: "castle_gateOpen_W",
  73: "castle_slope_N",
  74: "castle_slope_E",
  75: "castle_slope_S",
  76: "castle_slope_W",
  77: "castle_tower_N",
  78: "castle_tower_E",
  79: "castle_tower_S",
  80: "castle_tower_W",
  81: "castle_towerBeige_N",
  82: "castle_towerBeige_E",
  83: "castle_towerBeige_S",
  84: "castle_towerBeige_W",
  85: "castle_towerBrown_N",
  86: "castle_towerBrown_E",
  87: "castle_towerBrown_S",
  88: "castle_towerBrown_W",
  89: "castle_towerGreen_N",
  90: "castle_towerGreen_E",
  91: "castle_towerGreen_S",
  92: "castle_towerGreen_W",
  93: "castle_towerPurple_N",
  94: "castle_towerPurple_E",
  95: "castle_towerPurple_S",
  96: "castle_towerPurple_W",
  97: "castle_wall_N",
  98: "castle_wall_E",
  99: "castle_wall_S",
  100: "castle_wall_W",
  101: "castle_window_N",
  102: "castle_window_E",
  103: "castle_window_S",
  104: "castle_window_W",
  // dirt 105-112
  105: "dirt_center_N",
  106: "dirt_center_E",
  107: "dirt_center_S",
  108: "dirt_center_W",
  109: "dirt_low_N",
  110: "dirt_low_E",
  111: "dirt_low_S",
  112: "dirt_low_W",
  // grass_center 113-116
  113: "grass_center_N",
  114: "grass_center_E",
  115: "grass_center_S",
  116: "grass_center_W",
  // grass_corner 117-120
  117: "grass_corner_N",
  118: "grass_corner_E",
  119: "grass_corner_S",
  120: "grass_corner_W",
  // grass_path 121-124
  121: "grass_path_N",
  122: "grass_path_E",
  123: "grass_path_S",
  124: "grass_path_W",
  // grass_pathBend 125-128
  125: "grass_pathBend_N",
  126: "grass_pathBend_E",
  127: "grass_pathBend_S",
  128: "grass_pathBend_W",
  // grass_pathCorner 129-132
  129: "grass_pathCorner_N",
  130: "grass_pathCorner_E",
  131: "grass_pathCorner_S",
  132: "grass_pathCorner_W",
  // grass_pathCrossing 133-136
  133: "grass_pathCrossing_N",
  134: "grass_pathCrossing_E",
  135: "grass_pathCrossing_S",
  136: "grass_pathCrossing_W",
  // grass_pathEnd 137-140
  137: "grass_pathEnd_N",
  138: "grass_pathEnd_E",
  139: "grass_pathEnd_S",
  140: "grass_pathEnd_W",
  // grass_pathEndSquare 141-144
  141: "grass_pathEndSquare_N",
  142: "grass_pathEndSquare_E",
  143: "grass_pathEndSquare_S",
  144: "grass_pathEndSquare_W",
  // grass_pathSlope 145-148
  145: "grass_pathSlope_N",
  146: "grass_pathSlope_E",
  147: "grass_pathSlope_S",
  148: "grass_pathSlope_W",
  // grass_pathSplit 149-152
  149: "grass_pathSplit_N",
  150: "grass_pathSplit_E",
  151: "grass_pathSplit_S",
  152: "grass_pathSplit_W",
  // grass_river 153-156
  153: "grass_river_N",
  154: "grass_river_E",
  155: "grass_river_S",
  156: "grass_river_W",
  // grass_riverBend 157-160
  157: "grass_riverBend_N",
  158: "grass_riverBend_E",
  159: "grass_riverBend_S",
  160: "grass_riverBend_W",
  // grass_riverBridge 161-164
  161: "grass_riverBridge_N",
  162: "grass_riverBridge_E",
  163: "grass_riverBridge_S",
  164: "grass_riverBridge_W",
  // grass_riverCorner 165-168
  165: "grass_riverCorner_N",
  166: "grass_riverCorner_E",
  167: "grass_riverCorner_S",
  168: "grass_riverCorner_W",
  // grass_riverCrossing 169-172
  169: "grass_riverCrossing_N",
  170: "grass_riverCrossing_E",
  171: "grass_riverCrossing_S",
  172: "grass_riverCrossing_W",
  // grass_riverEnd 173-176
  173: "grass_riverEnd_N",
  174: "grass_riverEnd_E",
  175: "grass_riverEnd_S",
  176: "grass_riverEnd_W",
  // grass_riverEndSquare 177-180
  177: "grass_riverEndSquare_N",
  178: "grass_riverEndSquare_E",
  179: "grass_riverEndSquare_S",
  180: "grass_riverEndSquare_W",
  // grass_riverSlope 181-184
  181: "grass_riverSlope_N",
  182: "grass_riverSlope_E",
  183: "grass_riverSlope_S",
  184: "grass_riverSlope_W",
  // grass_riverSplit 185-188
  185: "grass_riverSplit_N",
  186: "grass_riverSplit_E",
  187: "grass_riverSplit_S",
  188: "grass_riverSplit_W",
  // grass_slope 189-192
  189: "grass_slope_N",
  190: "grass_slope_E",
  191: "grass_slope_S",
  192: "grass_slope_W",
  // grass_slopeConcave 193-196
  193: "grass_slopeConcave_N",
  194: "grass_slopeConcave_E",
  195: "grass_slopeConcave_S",
  196: "grass_slopeConcave_W",
  // grass_slopeConvex 197-200
  197: "grass_slopeConvex_N",
  198: "grass_slopeConvex_E",
  199: "grass_slopeConvex_S",
  200: "grass_slopeConvex_W",
  // grass_water 201-204
  201: "grass_water_N",
  202: "grass_water_E",
  203: "grass_water_S",
  204: "grass_water_W",
  // grass_waterConcave 205-208
  205: "grass_waterConcave_N",
  206: "grass_waterConcave_E",
  207: "grass_waterConcave_S",
  208: "grass_waterConcave_W",
  // grass_waterConvex 209-212
  209: "grass_waterConvex_N",
  210: "grass_waterConvex_E",
  211: "grass_waterConvex_S",
  212: "grass_waterConvex_W",
  // grass_waterRiver 213-216
  213: "grass_waterRiver_N",
  214: "grass_waterRiver_E",
  215: "grass_waterRiver_S",
  216: "grass_waterRiver_W",
  // rocks_dirt 217-220
  217: "rocks_dirt_N",
  218: "rocks_dirt_E",
  219: "rocks_dirt_S",
  220: "rocks_dirt_W",
  // rocks_grass 221-224
  221: "rocks_grass_N",
  222: "rocks_grass_E",
  223: "rocks_grass_S",
  224: "rocks_grass_W",
  // roof_churchBeige 225-228
  225: "roof_churchBeige_N",
  226: "roof_churchBeige_E",
  227: "roof_churchBeige_S",
  228: "roof_churchBeige_W",
  // roof_churchBrown 229-232
  229: "roof_churchBrown_N",
  230: "roof_churchBrown_E",
  231: "roof_churchBrown_S",
  232: "roof_churchBrown_W",
  // roof_churchGreen 233-236
  233: "roof_churchGreen_N",
  234: "roof_churchGreen_E",
  235: "roof_churchGreen_S",
  236: "roof_churchGreen_W",
  // roof_churchPurple 237-240
  237: "roof_churchPurple_N",
  238: "roof_churchPurple_E",
  239: "roof_churchPurple_S",
  240: "roof_churchPurple_W",
  // roof_gableBeige 241-244
  241: "roof_gableBeige_N",
  242: "roof_gableBeige_E",
  243: "roof_gableBeige_S",
  244: "roof_gableBeige_W",
  // roof_gableBrown 245-248
  245: "roof_gableBrown_N",
  246: "roof_gableBrown_E",
  247: "roof_gableBrown_S",
  248: "roof_gableBrown_W",
  // roof_gableGreen 249-252
  249: "roof_gableGreen_N",
  250: "roof_gableGreen_E",
  251: "roof_gableGreen_S",
  252: "roof_gableGreen_W",
  // roof_gablePurple 253-256
  253: "roof_gablePurple_N",
  254: "roof_gablePurple_E",
  255: "roof_gablePurple_S",
  256: "roof_gablePurple_W",
  // roof_pointBeige 257-260
  257: "roof_pointBeige_N",
  258: "roof_pointBeige_E",
  259: "roof_pointBeige_S",
  260: "roof_pointBeige_W",
  // roof_pointBrown 261-264
  261: "roof_pointBrown_N",
  262: "roof_pointBrown_E",
  263: "roof_pointBrown_S",
  264: "roof_pointBrown_W",
  // roof_pointGreen 265-268
  265: "roof_pointGreen_N",
  266: "roof_pointGreen_E",
  267: "roof_pointGreen_S",
  268: "roof_pointGreen_W",
  // roof_pointPurple 269-272
  269: "roof_pointPurple_N",
  270: "roof_pointPurple_E",
  271: "roof_pointPurple_S",
  272: "roof_pointPurple_W",
  // roof_roundBeige 273-276
  273: "roof_roundBeige_N",
  274: "roof_roundBeige_E",
  275: "roof_roundBeige_S",
  276: "roof_roundBeige_W",
  // roof_roundBrown 277-280
  277: "roof_roundBrown_N",
  278: "roof_roundBrown_E",
  279: "roof_roundBrown_S",
  280: "roof_roundBrown_W",
  // roof_roundGreen 281-284
  281: "roof_roundGreen_N",
  282: "roof_roundGreen_E",
  283: "roof_roundGreen_S",
  284: "roof_roundGreen_W",
  // roof_roundPurple 285-288
  285: "roof_roundPurple_N",
  286: "roof_roundPurple_E",
  287: "roof_roundPurple_S",
  288: "roof_roundPurple_W",
  // roof_roundedBeige 289-292
  289: "roof_roundedBeige_N",
  290: "roof_roundedBeige_E",
  291: "roof_roundedBeige_S",
  292: "roof_roundedBeige_W",
  // roof_roundedBrown 293-296
  293: "roof_roundedBrown_N",
  294: "roof_roundedBrown_E",
  295: "roof_roundedBrown_S",
  296: "roof_roundedBrown_W",
  // roof_roundedGreen 297-300
  297: "roof_roundedGreen_N",
  298: "roof_roundedGreen_E",
  299: "roof_roundedGreen_S",
  300: "roof_roundedGreen_W",
  // roof_roundedPurple 301-304
  301: "roof_roundedPurple_N",
  302: "roof_roundedPurple_E",
  303: "roof_roundedPurple_S",
  304: "roof_roundedPurple_W",
  // roof_slantBeige 305-308
  305: "roof_slantBeige_N",
  306: "roof_slantBeige_E",
  307: "roof_slantBeige_S",
  308: "roof_slantBeige_W",
  // roof_slantBrown 309-312
  309: "roof_slantBrown_N",
  310: "roof_slantBrown_E",
  311: "roof_slantBrown_S",
  312: "roof_slantBrown_W",
  // roof_slantGreen 313-316
  313: "roof_slantGreen_N",
  314: "roof_slantGreen_E",
  315: "roof_slantGreen_S",
  316: "roof_slantGreen_W",
  // roof_slantPurple 317-320
  317: "roof_slantPurple_N",
  318: "roof_slantPurple_E",
  319: "roof_slantPurple_S",
  320: "roof_slantPurple_W",
  // structure_arch 321-324
  321: "structure_arch_N",
  322: "structure_arch_E",
  323: "structure_arch_S",
  324: "structure_arch_W",
  // structure_high 325-328
  325: "structure_high_N",
  326: "structure_high_E",
  327: "structure_high_S",
  328: "structure_high_W",
  // structure_low 329-332
  329: "structure_low_N",
  330: "structure_low_E",
  331: "structure_low_S",
  332: "structure_low_W",
  // tree_multiple 333-336
  333: "tree_multiple_N",
  334: "tree_multiple_E",
  335: "tree_multiple_S",
  336: "tree_multiple_W",
  // tree_single 337-340
  337: "tree_single_N",
  338: "tree_single_E",
  339: "tree_single_S",
  340: "tree_single_W",
  // water_center 341-344
  341: "water_center_N",
  342: "water_center_E",
  343: "water_center_S",
  344: "water_center_W",
  // water_fall 345-348
  345: "water_fall_N",
  346: "water_fall_E",
  347: "water_fall_S",
  348: "water_fall_W",
};

// ─── TMX parser (minimal, CSV only) ────────────────────

function parseTMX(tmxContent) {
  const map = {};

  // Map attributes
  const mapMatch = tmxContent.match(/<map[^>]*>/);
  if (mapMatch) {
    const attrs = parseAttrs(mapMatch[0]);
    map.width = parseInt(attrs.width);
    map.height = parseInt(attrs.height);
    map.tilewidth = parseInt(attrs.tilewidth);
    map.tileheight = parseInt(attrs.tileheight);
  }

  // Layers
  map.layers = [];
  const layerRegex = /<layer[^>]*>[\s\S]*?<\/layer>/g;
  let layerMatch;
  while ((layerMatch = layerRegex.exec(tmxContent)) !== null) {
    const layerXml = layerMatch[0];
    const attrs = parseAttrs(layerXml.match(/<layer[^>]*/)[0]);
    const csvMatch = layerXml.match(/<data[^>]*>([\s\S]*?)<\/data>/);
    const csvData = csvMatch[1].trim();
    const gids = csvData.split(/[,\s]+/).filter(Boolean).map(Number);

    map.layers.push({
      name: attrs.name,
      offsetx: parseInt(attrs.offsetx || "0"),
      offsety: parseInt(attrs.offsety || "0"),
      gids,
    });
  }

  // Object groups
  map.objectgroups = [];
  const ogRegex = /<objectgroup[^>]*>[\s\S]*?<\/objectgroup>/g;
  let ogMatch;
  while ((ogMatch = ogRegex.exec(tmxContent)) !== null) {
    const ogXml = ogMatch[0];
    const ogAttrs = parseAttrs(ogXml.match(/<objectgroup[^>]*/)[0]);
    const objects = [];

    const objRegex = /<object[^>]*>[\s\S]*?<\/object>|<object[^/]*\/>/g;
    let objMatch;
    while ((objMatch = objRegex.exec(ogXml)) !== null) {
      const objXml = objMatch[0];
      const objAttrs = parseAttrs(objXml.match(/<object[^>]*/)[0]);

      // Parse properties
      const props = {};
      const propRegex = /<property\s+name="([^"]+)"\s+value="([^"]*)"/g;
      let propMatch;
      while ((propMatch = propRegex.exec(objXml)) !== null) {
        props[propMatch[1]] = propMatch[2];
      }

      objects.push({
        name: objAttrs.name,
        type: objAttrs.type,
        x: parseFloat(objAttrs.x || "0"),
        y: parseFloat(objAttrs.y || "0"),
        properties: props,
      });
    }

    map.objectgroups.push({ name: ogAttrs.name, objects });
  }

  return map;
}

function parseAttrs(tag) {
  const attrs = {};
  const regex = /(\w+)="([^"]*)"/g;
  let m;
  while ((m = regex.exec(tag)) !== null) {
    attrs[m[1]] = m[2];
  }
  return attrs;
}

// ─── Convert ────────────────────────────────────────────

function stripFlipFlags(rawGid) {
  // Tiled uses the top 3 bits for flip flags
  return rawGid & 0x1FFFFFFF;
}

function gidToName(rawGid) {
  if (rawGid === 0) return null;
  const gid = stripFlipFlags(rawGid);
  if (gid === 0) return null;
  const name = GID_TO_NAME[gid];
  if (!name) {
    console.warn(`  WARNING: Unknown GID ${gid} (raw: ${rawGid})`);
    return null;
  }
  return name;
}

function offsetToZ(offsety) {
  // -116 per z-level
  if (offsety === 0) return 0;
  return Math.round(Math.abs(offsety) / 116);
}

function convertTmxToJson(tmx) {
  const cols = tmx.width;
  const rows = tmx.height;

  const layers = tmx.layers.map((layer) => {
    const z = offsetToZ(layer.offsety);
    const data = layer.gids.map(gidToName);
    return { name: layer.name, z, data };
  });

  // Building slots from objectgroup
  const slotsOg = tmx.objectgroups.find((og) => og.name === "building_slots");
  let buildingSlots = [];

  if (slotsOg) {
    const tw = tmx.tilewidth; // 232
    const th = tmx.tileheight; // 110
    const halfW = tw / 2; // 116
    const halfH = th / 2; // 55

    buildingSlots = slotsOg.objects.map((obj) => {
      // Prefer explicit col/row properties (set in Tiled) over coordinate conversion
      let col, row;
      if (obj.properties.col !== undefined && obj.properties.row !== undefined) {
        col = parseInt(obj.properties.col);
        row = parseInt(obj.properties.row);
      } else {
        // Fallback: convert Tiled screen x,y to grid col,row (may be inaccurate)
        const sx = obj.x;
        const sy = obj.y;
        col = Math.round((sx / halfW + sy / halfH) / 2);
        row = Math.round((sy / halfH - sx / halfW) / 2);
        console.warn(`  NOTE: ${obj.name} has no col/row properties, using coordinate conversion: col=${col}, row=${row}`);
      }

      return {
        id: obj.name,
        label: obj.properties.label || "",
        style: obj.properties.style || "",
        roof: obj.properties.roof || "",
        col,
        row,
        z: obj.name === "lobby" ? 1 : 0,
      };
    });
  }

  return { cols, rows, layers, buildingSlots };
}

// ─── Main ───────────────────────────────────────────────

const args = process.argv.slice(2);
if (args.length < 1) {
  console.log("Usage: node convert_tmx_to_json.cjs <input.tmx> [output.json]");
  process.exit(1);
}

const inputFile = args[0];
const outputFile = args[1] || inputFile.replace(".tmx", ".json");

console.log(`Converting: ${inputFile} → ${outputFile}`);

const tmxContent = fs.readFileSync(inputFile, "utf-8");
const tmx = parseTMX(tmxContent);
const json = convertTmxToJson(tmx);

// Stats
console.log(`  Grid: ${json.cols}x${json.rows}`);
for (const layer of json.layers) {
  const nonNull = layer.data.filter(Boolean).length;
  console.log(`  Layer "${layer.name}" (z=${layer.z}): ${nonNull} tiles`);
}
console.log(`  Building slots: ${json.buildingSlots.length}`);
for (const s of json.buildingSlots) {
  console.log(`    ${s.id}: col=${s.col}, row=${s.row}, style=${s.style}`);
}

fs.writeFileSync(outputFile, JSON.stringify(json, null, 2) + "\n");
console.log(`\n✓ Written to ${outputFile}`);
