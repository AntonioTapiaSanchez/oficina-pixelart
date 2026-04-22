import fs from 'fs';

// Tiled uses 1-based GIDs. Our tileset .tsx has tiles 0-347.
// Tiled GID = tile_id + firstgid (1). GID 0 = empty.
const tileNameToId = {};
const tsxContent = fs.readFileSync('/Users/danielsantiagogiraldogomez/Downloads/kenney_sketch-town/Map/map_tiles.tsx', 'utf8');
const tileRegex = /<tile id="(\d+)">\s*<image[^>]*source="[^"]*\/([^"]+)\.png"/g;
let match;
while ((match = tileRegex.exec(tsxContent)) !== null) {
  const id = parseInt(match[1]);
  const name = match[2];
  tileNameToId[name] = id + 1; // +1 for Tiled GID (firstgid=1)
}

console.log(`Loaded ${Object.keys(tileNameToId).length} tile mappings`);

function jsonToTmx(jsonPath, outputPath) {
  const map = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  const { cols, rows, layers } = map;

  let layersXml = '';
  for (let i = 0; i < layers.length; i++) {
    const layer = layers[i];
    const csvRows = [];
    for (let r = 0; r < rows; r++) {
      const row = [];
      for (let c = 0; c < cols; c++) {
        const tileName = layer.data[r * cols + c];
        const gid = tileName ? (tileNameToId[tileName] || 0) : 0;
        row.push(gid);
      }
      csvRows.push(row.join(','));
    }
    layersXml += `
 <layer id="${i + 1}" name="${layer.name}" width="${cols}" height="${rows}" offsety="${-(layer.z || 0) * 116}">
  <data encoding="csv">
${csvRows.join(',\n')}
  </data>
 </layer>`;
  }

  // Object layer for building slots
  let objectsXml = '';
  if (map.buildingSlots?.length) {
    objectsXml = `
 <objectgroup id="${layers.length + 1}" name="building_slots">`;
    for (let i = 0; i < map.buildingSlots.length; i++) {
      const s = map.buildingSlots[i];
      // Tiled iso object coords: pixel position
      const px = s.col * 232 / 2; // approximate
      const py = s.row * 110 / 2;
      objectsXml += `
  <object id="${i + 1}" name="${s.id}" type="building_slot" x="${px}" y="${py}" width="232" height="110">
   <properties>
    <property name="label" value="${s.label || ''}"/>
    <property name="style" value="${s.style || ''}"/>
    <property name="roof" value="${s.roof || ''}"/>
   </properties>
  </object>`;
    }
    objectsXml += `
 </objectgroup>`;
  }

  const tmx = `<?xml version="1.0" encoding="UTF-8"?>
<map version="1.4" tiledversion="1.4.3" orientation="isometric" renderorder="right-down" width="${cols}" height="${rows}" tilewidth="232" tileheight="110" infinite="0" nextlayerid="${layers.length + 2}" nextobjectid="${(map.buildingSlots?.length || 0) + 1}">
 <tileset firstgid="1" source="/Users/danielsantiagogiraldogomez/Downloads/kenney_sketch-town/Map/map_tiles.tsx"/>
${layersXml}
${objectsXml}
</map>`;

  fs.writeFileSync(outputPath, tmx);
  console.log(`✓ ${outputPath}`);
}

const dataDir = './client/src/pixi/data';
jsonToTmx(`${dataDir}/template-small.json`, `${dataDir}/template-small.tmx`);
jsonToTmx(`${dataDir}/template-medium.json`, `${dataDir}/template-medium.tmx`);
jsonToTmx(`${dataDir}/template-large.json`, `${dataDir}/template-large.tmx`);
