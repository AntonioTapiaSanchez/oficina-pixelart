#!/usr/bin/env node
/**
 * Generate TMX files for editing in Tiled:
 * - template-medium.tmx (14x14 isometric, Kenney sketch-town)
 * - template-large.tmx (18x18 isometric, Kenney sketch-town)
 * - interior-office.tmx (orthogonal, roguelike indoor)
 * - interior-lobby.tmx (orthogonal, roguelike indoor)
 */

const fs = require("fs");
const path = require("path");

const outDir = path.join(__dirname, "src/pixi/data");

// ─── Helpers ────────────────────────────────────────────

function csvRow(width, fill = 0) {
  return new Array(width).fill(fill).join(",");
}

function csvGrid(width, height, fill = 0) {
  const rows = [];
  for (let r = 0; r < height; r++) {
    rows.push(csvRow(width, fill));
  }
  return rows.join(",\n");
}

// Isometric screen position from grid coords
function isoToScreen(col, row, tw, th) {
  return {
    x: (col - row) * (tw / 2),
    y: (col + row) * (th / 2),
  };
}

// ─── Isometric city map TMX ─────────────────────────────

function generateCityTMX(opts) {
  const { width, height, filename, slots } = opts;
  const tw = 232, th = 110;

  // Build building_slots objectgroup
  let objectsXml = "";
  slots.forEach((slot, i) => {
    const screen = isoToScreen(slot.col, slot.row, tw, th);
    objectsXml += `  <object id="${i + 1}" name="${slot.id}" type="building_slot" x="${screen.x.toFixed(1)}" y="${screen.y.toFixed(1)}" width="${tw}" height="${th}">
   <properties>
    <property name="label" value="${slot.label || ""}"/>
    <property name="roof" value="${slot.roof}"/>
    <property name="style" value="${slot.style}"/>
   </properties>
  </object>\n`;
  });

  const nextLayerId = 8;
  const nextObjId = slots.length + 1;

  return `<?xml version="1.0" encoding="UTF-8"?>
<map version="1.10" tiledversion="1.12.0" orientation="isometric" renderorder="right-down" width="${width}" height="${height}" tilewidth="${tw}" tileheight="${th}" infinite="0" nextlayerid="${nextLayerId}" nextobjectid="${nextObjId}">
 <tileset firstgid="1" source="../../../../../../Downloads/kenney_sketch-town/Map/map_tiles.tsx"/>
 <layer id="1" name="base" width="${width}" height="${height}">
  <data encoding="csv">
${csvGrid(width, height)}
</data>
 </layer>
 <layer id="2" name="surface" width="${width}" height="${height}">
  <data encoding="csv">
${csvGrid(width, height)}
</data>
 </layer>
 <layer id="7" name="subidas" width="${width}" height="${height}">
  <data encoding="csv">
${csvGrid(width, height)}
</data>
 </layer>
 <layer id="3" name="decoration" width="${width}" height="${height}" offsetx="0" offsety="-116">
  <data encoding="csv">
${csvGrid(width, height)}
</data>
 </layer>
 <layer id="4" name="buildings" width="${width}" height="${height}" offsetx="0" offsety="-116">
  <data encoding="csv">
${csvGrid(width, height)}
</data>
 </layer>
 <layer id="5" name="roofs" width="${width}" height="${height}" offsetx="0" offsety="-232">
  <data encoding="csv">
${csvGrid(width, height)}
</data>
 </layer>
 <objectgroup id="6" name="building_slots">
${objectsXml} </objectgroup>
</map>
`;
}

// ─── Orthogonal interior TMX ────────────────────────────

function generateInteriorTMX(opts) {
  const { width, height, filename, tileSize, tilesetSrc, tilesetCols, tilesetRows, objects, objectGroupName } = opts;

  const imgW = tilesetCols * tileSize;
  const imgH = tilesetRows * tileSize;
  const tileCount = tilesetCols * tilesetRows;

  let objectsXml = "";
  if (objects && objects.length > 0) {
    objectsXml = ` <objectgroup id="5" name="${objectGroupName || "objects"}">\n`;
    objects.forEach((obj, i) => {
      objectsXml += `  <object id="${i + 1}" name="${obj.name}" type="${obj.type}" x="${obj.x}" y="${obj.y}" width="${tileSize}" height="${tileSize}">`;
      if (obj.properties) {
        objectsXml += "\n   <properties>\n";
        for (const [k, v] of Object.entries(obj.properties)) {
          objectsXml += `    <property name="${k}" value="${v}"/>\n`;
        }
        objectsXml += "   </properties>\n  ";
      }
      objectsXml += `</object>\n`;
    });
    objectsXml += ` </objectgroup>\n`;
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<map version="1.10" tiledversion="1.12.0" orientation="orthogonal" renderorder="right-down" width="${width}" height="${height}" tilewidth="${tileSize}" tileheight="${tileSize}" infinite="0" nextlayerid="6" nextobjectid="${(objects?.length || 0) + 1}">
 <tileset firstgid="1" name="roguelikeIndoor" tilewidth="${tileSize}" tileheight="${tileSize}" tilecount="${tileCount}" columns="${tilesetCols}">
  <image source="${tilesetSrc}" width="${imgW}" height="${imgH}"/>
 </tileset>
 <layer id="1" name="floor" width="${width}" height="${height}">
  <data encoding="csv">
${csvGrid(width, height)}
</data>
 </layer>
 <layer id="2" name="walls" width="${width}" height="${height}">
  <data encoding="csv">
${csvGrid(width, height)}
</data>
 </layer>
 <layer id="3" name="furniture" width="${width}" height="${height}">
  <data encoding="csv">
${csvGrid(width, height)}
</data>
 </layer>
${objectsXml}</map>
`;
}

// ============================================================
// Generate all TMX files
// ============================================================

// --- MEDIUM (14x14) ---
const mediumSlots = [
  { id: "lobby",  col: 7,  row: 10, label: "Lobby", style: "building_doorWindowsBeige_S", roof: "roof_gablePurple_N" },
  { id: "slot-0", col: 3,  row: 2,  label: "", style: "building_doorWindows_S",      roof: "roof_pointPurple_S" },
  { id: "slot-1", col: 9,  row: 2,  label: "", style: "building_door_N",             roof: "roof_gableBeige_N" },
  { id: "slot-2", col: 2,  row: 6,  label: "", style: "building_doorBeige_S",        roof: "roof_pointBrown_S" },
  { id: "slot-3", col: 10, row: 6,  label: "", style: "building_doorWindowsBeige_E", roof: "roof_churchPurple_E" },
  { id: "slot-4", col: 5,  row: 8,  label: "", style: "building_windowBeige_S",      roof: "roof_roundedBrown_S" },
];

fs.writeFileSync(
  path.join(outDir, "template-medium.tmx"),
  generateCityTMX({ width: 14, height: 14, filename: "template-medium", slots: mediumSlots })
);
console.log("✓ template-medium.tmx (14x14, 6 slots)");

// --- LARGE (18x18) ---
const largeSlots = [
  { id: "lobby",  col: 9,  row: 13, label: "Lobby", style: "building_doorWindowsBeige_S", roof: "roof_gablePurple_N" },
  { id: "slot-0", col: 3,  row: 3,  label: "", style: "building_doorWindows_S",      roof: "roof_pointPurple_S" },
  { id: "slot-1", col: 13, row: 3,  label: "", style: "building_door_N",             roof: "roof_gableBeige_N" },
  { id: "slot-2", col: 3,  row: 7,  label: "", style: "building_doorBeige_S",        roof: "roof_pointBrown_S" },
  { id: "slot-3", col: 13, row: 7,  label: "", style: "building_doorWindowsBeige_E", roof: "roof_churchPurple_E" },
  { id: "slot-4", col: 6,  row: 5,  label: "", style: "building_windowBeige_S",      roof: "roof_roundedBrown_S" },
  { id: "slot-5", col: 12, row: 5,  label: "", style: "building_windows_S",          roof: "roof_roundedPurple_S" },
  { id: "slot-6", col: 5,  row: 10, label: "", style: "building_doorWindows_S",      roof: "roof_pointGreen_S" },
  { id: "slot-7", col: 13, row: 10, label: "", style: "building_windowsBeige_S",     roof: "roof_gableGreen_S" },
];

fs.writeFileSync(
  path.join(outDir, "template-large.tmx"),
  generateCityTMX({ width: 18, height: 18, filename: "template-large", slots: largeSlots })
);
console.log("✓ template-large.tmx (18x18, 9 slots)");

// --- INTERIOR: Office room (16x12) ---
const deskObjects = [
  { name: "desk-0", type: "desk", x: 64,  y: 64,  properties: { facing: "up" } },
  { name: "desk-1", type: "desk", x: 128, y: 64,  properties: { facing: "up" } },
  { name: "desk-2", type: "desk", x: 192, y: 64,  properties: { facing: "up" } },
  { name: "desk-3", type: "desk", x: 64,  y: 128, properties: { facing: "up" } },
  { name: "desk-4", type: "desk", x: 128, y: 128, properties: { facing: "up" } },
  { name: "desk-5", type: "desk", x: 192, y: 128, properties: { facing: "up" } },
];

fs.writeFileSync(
  path.join(outDir, "interior-office.tmx"),
  generateInteriorTMX({
    width: 16, height: 12, filename: "interior-office",
    tileSize: 16,
    tilesetSrc: "../../../../public/sprites/indoors/roguelikeIndoor_transparent.png",
    tilesetCols: 27, tilesetRows: 18,
    objects: deskObjects,
    objectGroupName: "desks",
  })
);
console.log("✓ interior-office.tmx (16x12, 6 desks)");

// --- INTERIOR: Lobby (20x14) ---
const waypointObjects = [
  { name: "sofa-1",       type: "waypoint", x: 64,  y: 80 },
  { name: "sofa-2",       type: "waypoint", x: 64,  y: 176 },
  { name: "coffee",       type: "waypoint", x: 160, y: 128 },
  { name: "arcade",       type: "waypoint", x: 256, y: 80 },
  { name: "water-cooler", type: "waypoint", x: 256, y: 176 },
  { name: "tv",           type: "waypoint", x: 160, y: 48 },
  { name: "door",         type: "waypoint", x: 160, y: 208 },
];

fs.writeFileSync(
  path.join(outDir, "interior-lobby.tmx"),
  generateInteriorTMX({
    width: 20, height: 14, filename: "interior-lobby",
    tileSize: 16,
    tilesetSrc: "../../../../public/sprites/indoors/roguelikeIndoor_transparent.png",
    tilesetCols: 27, tilesetRows: 18,
    objects: waypointObjects,
    objectGroupName: "waypoints",
  })
);
console.log("✓ interior-lobby.tmx (20x14, 7 waypoints)");

console.log("\nDone! Open these files in Tiled to edit.");
console.log("Tileset paths may need adjustment depending on your Tiled project location.");
