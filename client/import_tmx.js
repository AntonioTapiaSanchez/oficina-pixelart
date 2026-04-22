import fs from 'fs';

// ─── Build GID → tile name mapping from .tsx ─────────────
const tsxPath = '/Users/danielsantiagogiraldogomez/Downloads/kenney_sketch-town/Map/map_tiles.tsx';
const tsxContent = fs.readFileSync(tsxPath, 'utf8');
const gidToName = {};
const tileRegex = /<tile id="(\d+)">\s*<image[^>]*source="[^"]*\/([^"]+)\.png"/g;
let match;
while ((match = tileRegex.exec(tsxContent)) !== null) {
  gidToName[parseInt(match[1]) + 1] = match[2];
}
console.log(`Loaded ${Object.keys(gidToName).length} tile mappings`);

// ─── Parse TMX layers ────────────────────────────────────
function parseTmxLayers(tmxPath) {
  const tmx = fs.readFileSync(tmxPath, 'utf8');

  const mapMatch = tmx.match(/width="(\d+)"\s+height="(\d+)"/);
  const cols = parseInt(mapMatch[1]);
  const rows = parseInt(mapMatch[2]);

  const layers = [];
  const layerBlocks = [...tmx.matchAll(/<layer\s+([^>]*)>\s*<data encoding="csv">\s*([\s\S]*?)\s*<\/data>\s*<\/layer>/g)];

  for (const block of layerBlocks) {
    const attrs = block[1];
    const csvText = block[2];

    const name = attrs.match(/name="([^"]*)"/)?.[1] || '';
    const offsetY = parseInt(attrs.match(/offsety="([^"]*)"/)?.[1] || '0');
    // z level derived purely from Tiled's offsetY: -116 per level
    const z = offsetY === 0 ? 0 : Math.round(Math.abs(offsetY) / 116);

    const gids = csvText.split(/[,\s]+/).filter(s => s.length > 0).map(Number);
    const data = gids.map(gid => gidToName[gid] || null);

    console.log(`  Layer "${name}": z=${z}, tiles=${data.filter(Boolean).length}`);
    layers.push({ name, z, data });
  }

  // Parse building slots from object layer
  const buildingSlots = [];
  const objBlocks = [...tmx.matchAll(/<object\s+([^>]*)>\s*<properties>([\s\S]*?)<\/properties>\s*<\/object>/g)];

  for (const block of objBlocks) {
    const attrs = block[1];
    const propsText = block[2];
    const type = attrs.match(/type="([^"]*)"/)?.[1] || '';
    if (type !== 'building_slot') continue;

    const id = attrs.match(/name="([^"]*)"/)?.[1] || '';
    const getProp = (n) => propsText.match(new RegExp(`name="${n}"\\s+value="([^"]*)"`))  ?.[1] || '';

    buildingSlots.push({
      id, label: getProp('label'),
      style: getProp('style'), roof: getProp('roof'),
      col: -1, row: -1, z: 0,
    });
  }

  return { cols, rows, layers, buildingSlots };
}

// ─── Scan all layers for building tile positions ─────────
function findBuildingPositions(layers, cols, rows) {
  const roofsLayer = layers.find(l => l.name === 'roofs');
  const seen = new Set();
  const positions = [];

  // Scan buildings layer first, then subidas, then others
  const priority = ['buildings', 'subidas', 'surface', 'decoration'];
  const sorted = [...layers].sort((a, b) => {
    const ai = priority.indexOf(a.name);
    const bi = priority.indexOf(b.name);
    return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
  });

  for (const layer of sorted) {
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const tile = layer.data[r * cols + c];
        if (!tile || !tile.startsWith('building_')) continue;
        const key = `${c},${r}`;
        if (seen.has(key)) continue;
        seen.add(key);

        const roof = roofsLayer?.data[r * cols + c] || null;
        positions.push({ col: c, row: r, z: layer.z, style: tile, roof });
      }
    }
  }

  return positions;
}

// ─── Match slots to positions ────────────────────────────
function matchSlotsToPositions(slots, positions) {
  const used = new Set();

  // Match by style similarity
  for (const slot of slots) {
    let best = null;
    // Try exact style match first
    for (const pos of positions) {
      if (used.has(pos)) continue;
      if (pos.style === slot.style) { best = pos; break; }
    }
    // Fallback: any unmatched position
    if (!best) {
      for (const pos of positions) {
        if (!used.has(pos)) { best = pos; break; }
      }
    }
    if (best) {
      slot.col = best.col;
      slot.row = best.row;
      slot.z = best.z;
      slot.style = best.style;
      if (best.roof) slot.roof = best.roof;
      used.add(best);
    }
  }
}

// ─── Main ────────────────────────────────────────────────
function importTemplate(tmxPath, jsonPath) {
  console.log(`\nImporting ${tmxPath}...`);
  const { cols, rows, layers, buildingSlots } = parseTmxLayers(tmxPath);
  console.log(`  Map: ${cols}x${rows}, ${layers.length} layers, ${buildingSlots.length} slots`);

  const positions = findBuildingPositions(layers, cols, rows);
  console.log(`  Building positions in "buildings" layer: ${positions.length}`);
  positions.forEach(p => console.log(`    (${p.col},${p.row}) z=${p.z} ${p.style} / ${p.roof}`));

  // Sort slots: lobby first, then slot-0, slot-1...
  const lobby = buildingSlots.filter(s => s.id === 'lobby');
  const work = buildingSlots.filter(s => s.id !== 'lobby')
    .sort((a, b) => parseInt(a.id.replace('slot-','')) - parseInt(b.id.replace('slot-','')));
  const orderedSlots = [...lobby, ...work];

  matchSlotsToPositions(orderedSlots, positions);

  console.log(`  Final slots:`);
  orderedSlots.forEach(s =>
    console.log(`    ${s.id}: (${s.col},${s.row}) z=${s.z} "${s.label}" ${s.style} / ${s.roof}`)
  );

  const result = { cols, rows, layers, buildingSlots: orderedSlots };
  fs.writeFileSync(jsonPath, JSON.stringify(result, null, 2));
  console.log(`  ✓ ${jsonPath}`);
}

const dir = './client/src/pixi/data';
importTemplate(`${dir}/template-small.tmx`, `${dir}/template-small.json`);
