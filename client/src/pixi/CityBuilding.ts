import { Container, Graphics, Text, TextStyle } from "pixi.js";
import type { BuildingGroup } from "../store";
import type { BuildingSlot } from "./TilemapRenderer";

const LABEL_STYLE = new TextStyle({
  fontFamily: "Press Start 2P, monospace",
  fontSize: 14,
  fill: "#fff5e0",
  align: "center",
});

const BADGE_STYLE = new TextStyle({
  fontFamily: "Press Start 2P, monospace",
  fontSize: 10,
  fill: "#d4c4a0",
  align: "center",
});

export class CityBuilding extends Container {
  private hitbox: Graphics;
  private labelText: Text;
  private badge: Text;
  private labelBg: Graphics;
  private labelContainer: Container;
  private glowGraphic: Graphics;
  private slot: BuildingSlot;
  private group: BuildingGroup | null = null;
  private glowPhase = 0;
  private closed = false;
  private tileScale: number;

  constructor(slot: BuildingSlot, tileScale: number) {
    super();
    this.slot = slot;
    this.tileScale = tileScale;

    const pixelW = slot.w * 8 * tileScale;
    const pixelH = slot.h * 8 * tileScale;
    const pixelX = slot.x * 8 * tileScale;
    const pixelY = slot.y * 8 * tileScale;

    this.x = pixelX;
    this.y = pixelY;

    // Glow overlay (behind hitbox)
    this.glowGraphic = new Graphics();
    this.glowGraphic.visible = false;
    this.addChild(this.glowGraphic);

    // Invisible hitbox for click detection
    this.hitbox = new Graphics();
    this.hitbox.rect(0, 0, pixelW, pixelH);
    this.hitbox.fill({ color: 0xffffff, alpha: 0.001 });
    this.addChild(this.hitbox);

    // Label container (background + text + badge)
    const lx = slot.labelOffset.x * 8 * tileScale;
    const ly = slot.labelOffset.y * 8 * tileScale;

    this.labelContainer = new Container();
    this.labelContainer.x = lx;
    this.labelContainer.y = ly;
    this.addChild(this.labelContainer);

    this.labelBg = new Graphics();
    this.labelContainer.addChild(this.labelBg);

    this.labelText = new Text({ text: "", style: LABEL_STYLE });
    this.labelText.anchor.set(0.5, 0);
    this.labelText.x = 0;
    this.labelText.y = 0;
    this.labelContainer.addChild(this.labelText);

    this.badge = new Text({ text: "", style: BADGE_STYLE });
    this.badge.anchor.set(0.5, 0);
    this.badge.x = 0;
    this.badge.y = 0;
    this.labelContainer.addChild(this.badge);

    // Interactive
    this.eventMode = "static";
    this.cursor = "pointer";
    this.on("pointerover", () => { this.alpha = 0.9; });
    this.on("pointerout", () => { this.alpha = 1; });
  }

  assignGroup(group: BuildingGroup | null): void {
    this.group = group;
    this.closed = group === null;

    if (group) {
      this.labelText.text = group.name;
      this.badge.text = `${group.agentIds.length} agentes`;
      this.badge.visible = group.agentIds.length > 0;
      this.labelContainer.visible = true;
      this.eventMode = "static";
      this.cursor = "pointer";
      this.redrawLabelBg(group.accentColor);
    } else {
      this.labelText.text = "";
      this.badge.visible = false;
      this.labelContainer.visible = false;
      this.eventMode = "none";
      this.cursor = "default";
    }
  }

  private redrawLabelBg(accentColor: number): void {
    this.labelBg.clear();

    const gap = 4;
    this.badge.y = this.labelText.height + gap;

    const totalH = this.labelText.height + (this.badge.visible ? gap + this.badge.height : 0);
    const maxW = Math.max(this.labelText.width, this.badge.visible ? this.badge.width : 0);
    const padX = 14;
    const padY = 8;
    const w = maxW + padX * 2;
    const h = totalH + padY * 2;

    // Dark panel background
    this.labelBg.roundRect(-w / 2, -padY, w, h, 6);
    this.labelBg.fill({ color: 0x1a1008, alpha: 0.85 });

    // Accent stripe at top
    this.labelBg.roundRect(-w / 2, -padY, w, 3, 1);
    this.labelBg.fill({ color: accentColor, alpha: 0.9 });

    // Anchor container so it sits above (bottom-center)
    this.labelContainer.pivot.set(0, totalH + padY);
  }

  setActivityState(dominantState: string | null): void {
    this.glowGraphic.clear();
    if (!dominantState || dominantState === "idle" || this.closed) {
      this.glowGraphic.visible = false;
      return;
    }

    const pixelW = this.slot.w * 8 * this.tileScale;
    const pixelH = this.slot.h * 8 * this.tileScale;
    const colors: Record<string, number> = {
      working: 0x53d8fb,
      done: 0x4ade80,
      failed: 0xff6b6b,
    };
    const color = colors[dominantState] || 0x53d8fb;

    this.glowGraphic.rect(0, 0, pixelW, pixelH);
    this.glowGraphic.fill({ color, alpha: 0.15 });
    this.glowGraphic.visible = true;
  }

  tick(delta: number): void {
    if (this.glowGraphic.visible) {
      this.glowPhase += delta * 0.03;
      this.glowGraphic.alpha = 0.5 + Math.sin(this.glowPhase) * 0.3;
    }
  }

  getSlot(): BuildingSlot { return this.slot; }
  getGroup(): BuildingGroup | null { return this.group; }
}
