import { Sprite, Texture, Rectangle } from "pixi.js";
import type { CarPath } from "./TilemapRenderer";

// Car tile indices from Pico-8 City (0-indexed)
// These are common car tiles — adjust based on actual tileset inspection
const CAR_TILES = [
  { index: 275, flipX: false }, // car right
  { index: 276, flipX: false }, // car pair 1
  { index: 301, flipX: false }, // car pair 2
  { index: 323, flipX: false }, // car down
];

export class CarSprite extends Sprite {
  private path: CarPath;
  private progress = 0; // 0..1 along the path
  private segmentIndex = 0;
  private carSpeed: number;

  constructor(
    sheetTexture: Texture,
    path: CarPath,
    tileSize: number,
    sheetCols: number,
    scale: number,
    carIndex: number,
  ) {
    // Pick a car tile
    const car = CAR_TILES[carIndex % CAR_TILES.length];
    const col = car.index % sheetCols;
    const row = Math.floor(car.index / sheetCols);
    const margin = 1;
    const frame = new Rectangle(
      col * (tileSize + margin),
      row * (tileSize + margin),
      tileSize,
      tileSize,
    );
    const tex = new Texture({ source: sheetTexture.source, frame });

    super(tex);
    this.anchor.set(0.5, 0.5);
    this.scale.set(scale);
    if (car.flipX) this.scale.x *= -1;

    this.path = path;
    this.carSpeed = path.speed;
    // Path coordinates are in city tilemap pixel space (pre-CITY_SCALE).
    // The CityScene container applies CITY_SCALE, so car x/y must be raw path coords.
    this.x = path.points[0].x;
    this.y = path.points[0].y;
  }

  tick(delta: number): void {
    const pts = this.path.points;
    if (pts.length < 2) return;

    const from = pts[this.segmentIndex];
    const to = pts[(this.segmentIndex + 1) % pts.length];
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const segLen = Math.sqrt(dx * dx + dy * dy);

    this.progress += (this.carSpeed * delta) / segLen;

    if (this.progress >= 1) {
      this.progress = 0;
      this.segmentIndex = (this.segmentIndex + 1) % pts.length;
      // If looped back to start, reset to first point
      if (this.segmentIndex === 0) {
        this.x = pts[0].x;
        this.y = pts[0].y;
        return;
      }
    }

    // Use raw path coords — parent CityScene container applies CITY_SCALE
    this.x = from.x + dx * this.progress;
    this.y = from.y + dy * this.progress;
  }
}
