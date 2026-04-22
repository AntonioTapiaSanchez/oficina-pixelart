const fs = require('fs');
const { createCanvas, loadImage } = require('canvas');

async function render() {
  const mapData = JSON.parse(fs.readFileSync('./src/pixi/data/city-map.json', 'utf-8'));
  const tileset = await loadImage('./public/sprites/city/tilemap.png');
  
  const ctx = createCanvas(mapData.cols * 8, mapData.rows * 8).getContext('2d');
  
  for (const layer of mapData.layers) {
    for (let i = 0; i < layer.data.length; i++) {
        const tileId = layer.data[i];
        if (tileId === -1) continue;
        
        const tx = (tileId % 24) * 8;
        const ty = Math.floor(tileId / 24) * 8;
        
        const dx = (i % mapData.cols) * 8;
        const dy = Math.floor(i / mapData.cols) * 8;
        
        ctx.drawImage(tileset, tx, ty, 8, 8, dx, dy, 8, 8);
    }
  }
  
  const buffer = ctx.canvas.toBuffer('image/png');
  fs.writeFileSync('preview.png', buffer);
  console.log('Saved preview.png');
}
// Try to require canvas, if missing install it
try {
  require.resolve('canvas');
  render();
} catch (e) {
  console.log('Canvas not found, run npm install canvas');
}
