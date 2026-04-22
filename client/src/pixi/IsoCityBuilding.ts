import { Container, Graphics, Text, TextStyle } from "pixi.js";
import type { BuildingGroup } from "../store";
import { isoToScreen } from "./IsometricRenderer";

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

export interface IsoBuildingSlot {
  id: string;
  col: number;
  row: number;
  z?: number;
  label: string;
}

export class IsoCityBuilding extends Container {
  private hitbox: Graphics;
  private labelText: Text;
  private badge: Text;
  private labelBg: Graphics;
  private labelContainer: Container;
  private glowGraphic: Graphics;
  private slot: IsoBuildingSlot;
  private group: BuildingGroup | null = null;
  private glowPhase = 0;
  private closed = false;
  private activityState: string | null = null;

  constructor(slot: IsoBuildingSlot, scale: number, offsetX = 0) {
    super();
    this.slot = slot;

    // Convert grid position to screen position, incorporating Z altitude subtraction
    const screen = isoToScreen(slot.col, slot.row);
    const zOffset = (slot.z || 0) * 116;

    // Apply same tileset offset as IsometricRenderer (-12, +6)
    this.x = (screen.x - 12) * scale + offsetX;
    this.y = (screen.y + 55 + 6 - zOffset) * scale;

    const hitW = 180 * scale;
    const hitH = 120 * scale;

    // Glow overlay
    this.glowGraphic = new Graphics();
    this.glowGraphic.visible = false;
    this.addChild(this.glowGraphic);

    // Diamond-shaped hitbox for isometric tile
    this.hitbox = new Graphics();
    this.hitbox.rect(-hitW / 2, -hitH, hitW, hitH);
    this.hitbox.fill({ color: 0xffffff, alpha: 0.001 });
    this.addChild(this.hitbox);

    // Label container (background + text + badge)
    this.labelContainer = new Container();
    this.labelContainer.x = 0;
    this.labelContainer.y = -hitH - 14 * scale;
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
    this.on("pointerover", () => { this.alpha = 0.85; });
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

    // Position badge below label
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

    // Anchor the container so it sits above the building (bottom-center)
    this.labelContainer.pivot.set(0, totalH + padY);
  }

  setActivityState(dominantState: string | null): void {
    this.activityState = dominantState;

    if (!dominantState || dominantState === "idle" || this.closed) {
      // Reset label to default look
      if (this.group) this.redrawLabelBg(this.group.accentColor);
      return;
    }

    const colors: Record<string, number> = {
      working: 0x53d8fb,
      done: 0x4ade80,
      failed: 0xff6b6b,
      waiting_input: 0xffaa00,
    };
    const color = colors[dominantState] || 0x53d8fb;

    // Redraw label with activity color as background
    this.redrawLabelBgWithActivity(color);
  }

  private redrawLabelBgWithActivity(color: number): void {
    this.labelBg.clear();

    const gap = 4;
    this.badge.y = this.labelText.height + gap;
    const totalH = this.labelText.height + (this.badge.visible ? gap + this.badge.height : 0);
    const maxW = Math.max(this.labelText.width, this.badge.visible ? this.badge.width : 0);
    const padX = 20;
    const padY = 12;
    const w = maxW + padX * 2;
    const h = totalH + padY * 2;

    // Colored background — bigger and bolder
    this.labelBg.roundRect(-w / 2, -padY, w, h, 6);
    this.labelBg.fill({ color, alpha: 0.95 });

    // Border for extra visibility
    this.labelBg.roundRect(-w / 2, -padY, w, h, 6);
    this.labelBg.stroke({ color: 0xffffff, width: 2, alpha: 0.6 });

    this.labelContainer.pivot.set(0, totalH + padY);
  }

  tick(delta: number): void {
    if (this.activityState && this.activityState !== "idle" && !this.closed) {
      this.glowPhase += delta * (this.activityState === "waiting_input" ? 0.12 : 0.04);
      // waiting_input: scale pulse for more attention
      if (this.activityState === "waiting_input") {
        const s = 1.0 + Math.sin(this.glowPhase) * 0.15;
        this.labelContainer.scale.set(s);
        this.labelContainer.alpha = 0.8 + Math.sin(this.glowPhase * 2) * 0.2;
      } else {
        this.labelContainer.alpha = 0.7 + Math.sin(this.glowPhase) * 0.3;
        this.labelContainer.scale.set(1);
      }
    } else {
      this.labelContainer.alpha = 1;
      this.labelContainer.scale.set(1);
    }
  }

  getSlot(): IsoBuildingSlot { return this.slot; }
  getGroup(): BuildingGroup | null { return this.group; }
}
