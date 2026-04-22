import { Container, AnimatedSprite, Text, TextStyle, Graphics, Texture } from "pixi.js";
import type { Agent, AgentPersonality } from "@oficina/shared";
import { getAgentPhrase } from "@oficina/shared";
import { loadCharacterFrames, getCharacterKey } from "./SpriteManager";
import { useOfficeStore } from "../store";

const DEFAULT_DISPLAY_SCALE = 1;
const BASE_CHAR_H = 96; // raw sprite height (RPG Maker 96x96 frames at 288x384 sheets)

const STATE_COLORS: Record<string, number> = {
  idle: 0x888888,
  walking: 0xffaa00,
  working: 0x53d8fb,
  done: 0x4ade80,
  failed: 0xff6b6b,
  waiting_input: 0xffaa00,
};


const NAME_STYLE = new TextStyle({
  fontFamily: "Press Start 2P, monospace",
  fontSize: 11,
  fill: "#ffffff",
  align: "center",
  dropShadow: { alpha: 1, color: "#000000", distance: 1, blur: 2 },
});

const BUBBLE_TEXT_STYLE = new TextStyle({
  fontFamily: "Press Start 2P, monospace",
  fontSize: 9,
  fill: "#111111",
  align: "center",
  wordWrap: true,
  wordWrapWidth: 120,
});

// ─── Thought helpers ─────────────────────────────────────

function getIdleThought(personality: AgentPersonality | undefined): string {
  if (!personality) return "...";
  const thoughts = ["hmm...", `${personality.title} en espera`, "...", "c[_] cafe", "pensando"];
  return thoughts[Math.floor(Math.random() * thoughts.length)];
}

function getWorkingThought(personality: AgentPersonality | undefined): string {
  if (!personality) return "trabajando...";
  const thoughts = ["trabajando...", `${personality.title} en accion`, "procesando", "en ello..."];
  return thoughts[Math.floor(Math.random() * thoughts.length)];
}

// ─── AgentSpriteContainer ────────────────────────────────

export class AgentSpriteContainer extends Container {
  private animSprite: AnimatedSprite | null = null;
  private nameLabel: Text;
  private stateIndicator: Graphics;
  private selectionBorder: Graphics;
  private bubbleContainer: Container;
  private bubbleText: Text;
  private bubbleBg: Graphics;
  private agent: Agent;
  private targetX: number;
  private targetY: number;
  private selected = false;
  private currentAnim = "";
  private loaded = false;
  private thoughtTimer = 0;
  private thoughtInterval: number;
  private lockedWalkAnim: string | null = null; // direction locked on setTarget
  private atTarget = false; // hysteresis: once arrived, ignore small nudges

  private idleFrames: Texture[] = [];
  private walkDownFrames: Texture[] = [];
  private walkLeftFrames: Texture[] = [];
  private walkRightFrames: Texture[] = [];
  private walkUpFrames: Texture[] = [];
  private displayScale: number;
  private charH: number;
  public moveSpeed = 1.0; // multiplier for movement speed

  // Personality-derived behavior
  private behaviorMoveSpeed = 1.0;
  private behaviorWaitMin = 480;
  private behaviorWaitMax = 960;

  // Voice speaking indicator
  private voiceBubbleContainer: Container;
  private voiceBubbleBg: Graphics;
  private voiceBubbleText: Text;
  private _voiceBubbleActive = false;
  private voicePulseTimer = 0;

  constructor(agent: Agent, x: number, y: number, displayScale?: number) {
    super();
    this.displayScale = displayScale ?? DEFAULT_DISPLAY_SCALE;
    this.charH = BASE_CHAR_H * this.displayScale;
    this.agent = agent;
    this.x = x;
    this.y = y;
    this.targetX = x;
    this.targetY = y;

    // Apply personality-based behavior
    const personality = useOfficeStore.getState().personalities[agent.id];
    if (personality) {
      this.behaviorMoveSpeed = personality.moveSpeed;
      this.behaviorWaitMin = personality.waitMin;
      this.behaviorWaitMax = personality.waitMax;
    }

    this.thoughtInterval = this.behaviorWaitMin + Math.random() * (this.behaviorWaitMax - this.behaviorWaitMin);

    // Selection border (behind everything)
    this.selectionBorder = new Graphics();
    this.selectionBorder.visible = false;
    this.addChild(this.selectionBorder);

    // State indicator dot
    this.stateIndicator = new Graphics();
    this.addChild(this.stateIndicator);

    // Name label (below feet)
    this.nameLabel = new Text({ text: agent.name, style: NAME_STYLE });
    this.nameLabel.anchor.set(0.5, 0);
    this.nameLabel.y = 4;
    this.addChild(this.nameLabel);

    // Speech bubble
    this.bubbleContainer = new Container();
    this.bubbleContainer.y = -this.charH - 18;
    this.bubbleBg = new Graphics();
    this.bubbleContainer.addChild(this.bubbleBg);
    this.bubbleText = new Text({ text: "", style: BUBBLE_TEXT_STYLE });
    this.bubbleText.anchor.set(0.5, 0.5);
    this.bubbleContainer.addChild(this.bubbleText);
    this.bubbleContainer.visible = false;
    this.addChild(this.bubbleContainer);

    // Voice speaking indicator (shown above name, distinct from the thought/alert bubble)
    this.voiceBubbleContainer = new Container();
    this.voiceBubbleContainer.x = 20;
    this.voiceBubbleContainer.y = -this.charH + 4;
    this.voiceBubbleBg = new Graphics();
    this.voiceBubbleContainer.addChild(this.voiceBubbleBg);
    this.voiceBubbleText = new Text({ text: "🔊", style: new TextStyle({ fontSize: 10, align: "center" }) });
    this.voiceBubbleText.anchor.set(0.5, 0.5);
    this.voiceBubbleContainer.addChild(this.voiceBubbleText);
    this.voiceBubbleContainer.visible = false;
    this.addChild(this.voiceBubbleContainer);

    // Interactive
    this.eventMode = "static";
    this.cursor = "pointer";
    this.hitArea = { contains: (px: number, py: number) => px > -20 && px < 20 && py > -this.charH && py < 15 };
    this.on("pointerover", () => { this.alpha = 0.85; });
    this.on("pointerout", () => { this.alpha = 1; });

    this.loadSprites();

    // If agent is already in waiting_input at creation time, show alert immediately
    if (agent.state === "waiting_input") {
      const phrase = getAgentPhrase(agent.id, "waiting_input");
      this.showAlertBubble(phrase);
    } else {
      this.showRandomThought();
    }
  }

  private async loadSprites(): Promise<void> {
    try {
      // Resolve character key from personality store, falling back to engine
      const personality = useOfficeStore.getState().personalities[this.agent.id];
      const charKey = personality?.characterKey || getCharacterKey(this.agent.id);
      const frames = await loadCharacterFrames(charKey);
      // Guard against async completion after scene cleanup/destroy
      if (this.destroyed) return;
      if (!frames) {
        console.warn(`No frames loaded for agent ${this.agent.id} (charKey: ${charKey})`);
        return;
      }
      this.idleFrames = frames.idle;
      this.walkDownFrames = frames.walkDown;
      this.walkLeftFrames = frames.walkLeft;
      this.walkRightFrames = frames.walkRight;
      this.walkUpFrames = frames.walkUp;
      this.loaded = true;
      this.playAnimation("idle");
      this.updateStateIndicator();
    } catch (e) {
      console.error(`Failed to load sprites for ${this.agent.id}:`, e);
    }
  }

  private playAnimation(name: string): void {
    if (!this.loaded || this.currentAnim === name) return;

    let frames: Texture[];
    switch (name) {
      case "walkDown": frames = this.walkDownFrames; break;
      case "walkLeft": frames = this.walkLeftFrames; break;
      case "walkRight": frames = this.walkRightFrames; break;
      case "walkUp": frames = this.walkUpFrames; break;
      default: frames = this.idleFrames; break;
    }
    if (frames.length === 0) return;

    if (this.animSprite) {
      // Swap textures in-place — no destroy/recreate, no visual gap
      this.animSprite.textures = frames;
      this.animSprite.animationSpeed = name === "idle" ? 0.08 : 0.10;
      this.animSprite.gotoAndPlay(0);
    } else {
      // First time — create the sprite
      this.animSprite = new AnimatedSprite(frames);
      this.animSprite.anchor.set(0.5, 1);
      this.animSprite.scale.set(this.displayScale);
      this.animSprite.animationSpeed = name === "idle" ? 0.08 : 0.10;
      this.animSprite.play();
      this.addChildAt(this.animSprite, 0);
    }
    this.currentAnim = name;
  }

  private showRandomThought(): void {
    const personality = useOfficeStore.getState().personalities[this.agent.id];
    const thought = this.agent.state === "working"
      ? getWorkingThought(personality)
      : getIdleThought(personality);

    this.bubbleText.text = thought;

    // Redraw bubble background to fit text
    const padding = 6;
    const tw = this.bubbleText.width + padding * 2;
    const th = this.bubbleText.height + padding * 2;

    this.bubbleBg.clear();
    // Bubble body
    this.bubbleBg.roundRect(-tw / 2, -th / 2, tw, th, 4);
    this.bubbleBg.fill({ color: 0xffffff, alpha: 0.92 });
    this.bubbleBg.stroke({ color: 0x888888, width: 0.5 });
    // Bubble tail (small triangle pointing down)
    this.bubbleBg.moveTo(-3, th / 2);
    this.bubbleBg.lineTo(0, th / 2 + 5);
    this.bubbleBg.lineTo(3, th / 2);
    this.bubbleBg.fill({ color: 0xffffff, alpha: 0.92 });

    this.bubbleText.x = 0;
    this.bubbleText.y = 0;
    this.bubbleContainer.visible = true;
  }

  private hideThought(): void {
    this.bubbleContainer.visible = false;
  }

  private updateStateIndicator(): void {
    this.stateIndicator.clear();
    const color = STATE_COLORS[this.agent.state] ?? 0x888888;
    this.stateIndicator.circle(16, -this.charH + 4, 4);
    this.stateIndicator.fill(color);
    this.stateIndicator.stroke({ color: 0x0a0a1a, width: 1 });
  }

  private updateSelectionBorder(): void {
    this.selectionBorder.clear();
    if (this.selected) {
      this.selectionBorder.roundRect(-20, -this.charH - 24, 40, this.charH + 40, 3);
      this.selectionBorder.stroke({ color: 0xe94560, width: 2 });
      this.selectionBorder.visible = true;
    } else {
      this.selectionBorder.visible = false;
    }
  }

  setSelected(selected: boolean): void {
    this.selected = selected;
    this.updateSelectionBorder();
  }

  getAgent(): Agent { return this.agent; }
  getTargetX(): number { return this.targetX; }
  getTargetY(): number { return this.targetY; }

  setTarget(x: number, y: number): void {
    this.targetX = x;
    this.targetY = y;
    this.atTarget = false;
    // Lock walk direction based on dominant axis at time of assignment
    const dx = x - this.x;
    const dy = y - this.y;
    const absDx = Math.abs(dx);
    const absDy = Math.abs(dy);
    if (absDx < 2 && absDy < 2) {
      this.lockedWalkAnim = null; // too close, no lock
    } else if (absDx >= absDy) {
      this.lockedWalkAnim = dx > 0 ? "walkRight" : "walkLeft";
    } else {
      this.lockedWalkAnim = dy > 0 ? "walkDown" : "walkUp";
    }
  }

  /** Make the sprite face toward a world X position (plays left/right idle frame) */
  faceTo(worldX: number): void {
    if (!this.loaded) return;
    const dx = worldX - this.x;
    this.playAnimation(dx > 0 ? "walkRight" : "walkLeft");
    // Immediately stop walking by setting target to current position
    // (the idle anim will resume on next tick when dist <= speed)
  }

  updateState(agent: Agent): void {
    const prevState = this.agent.state;
    this.agent = agent;
    this.updateStateIndicator();

    // When entering waiting_input, show persistent alert bubble with personality
    if (agent.state === "waiting_input" && prevState !== "waiting_input") {
      const phrase = getAgentPhrase(agent.id, "waiting_input");
      this.showAlertBubble(phrase);
    } else if (agent.state !== "waiting_input" && prevState === "waiting_input") {
      // Clear alert: hide bubble, reset scale, show a working thought immediately
      this.alertMode = false;
      this.bubbleContainer.scale.set(1);
      this.bubbleContainer.alpha = 1;
      this.hideThought();
      // Show appropriate thought for the new state
      this.thoughtTimer = this.thoughtInterval; // force thought on next tick
    }
  }

  private alertMode = false;
  private alertBlinkTimer = 0;

  private showAlertBubble(text: string): void {
    this.alertMode = true;
    this.alertBlinkTimer = 0;
    this.bubbleText.text = text;

    const padding = 10;
    const tw = this.bubbleText.width + padding * 2;
    const th = this.bubbleText.height + padding * 2;

    this.bubbleBg.clear();
    // Orange alert background — bigger and bolder
    this.bubbleBg.roundRect(-tw / 2, -th / 2, tw, th, 5);
    this.bubbleBg.fill({ color: 0xffaa00, alpha: 0.95 });
    this.bubbleBg.stroke({ color: 0x8b4513, width: 2 });
    // Tail
    this.bubbleBg.moveTo(-4, th / 2);
    this.bubbleBg.lineTo(0, th / 2 + 7);
    this.bubbleBg.lineTo(4, th / 2);
    this.bubbleBg.fill({ color: 0xffaa00, alpha: 0.95 });

    this.bubbleText.x = 0;
    this.bubbleText.y = 0;
    this.bubbleContainer.visible = true;
  }

  tick(delta: number): void {
    const speed = 1.5 * this.behaviorMoveSpeed * this.moveSpeed * delta;
    const dx = this.targetX - this.x;
    const dy = this.targetY - this.y;
    const dist = Math.sqrt(dx * dx + dy * dy);

    // Hysteresis: once arrived, need to be pushed > 8px to start walking again
    // This prevents the idle/walk/idle flicker caused by separateAgents() nudges
    const walkThreshold = this.atTarget ? 8 : speed;

    // Voice speaking indicator — checked every tick, independent of alertMode
    const voiceSpeaking = useOfficeStore.getState().voiceSpeaking;
    const isSpeaking = voiceSpeaking === this.agent.id;
    if (isSpeaking) {
      if (!this._voiceBubbleActive) {
        // Draw the voice bubble background once on activation
        const padding = 4;
        const tw = this.voiceBubbleText.width + padding * 2;
        const th = this.voiceBubbleText.height + padding * 2;
        this.voiceBubbleBg.clear();
        this.voiceBubbleBg.roundRect(-tw / 2, -th / 2, tw, th, 3);
        this.voiceBubbleBg.fill({ color: 0x7c3aed, alpha: 0.92 });
        this.voiceBubbleBg.stroke({ color: 0x4c1d95, width: 1 });
        this.voiceBubbleText.x = 0;
        this.voiceBubbleText.y = 0;
        this.voiceBubbleContainer.visible = true;
        this._voiceBubbleActive = true;
        this.voicePulseTimer = 0;
      }
      // Pulse: scale in and out rhythmically
      this.voicePulseTimer += delta;
      const pulse = 1.0 + Math.sin(this.voicePulseTimer * 0.2) * 0.15;
      this.voiceBubbleContainer.scale.set(pulse);
    } else if (this._voiceBubbleActive) {
      this.voiceBubbleContainer.visible = false;
      this.voiceBubbleContainer.scale.set(1);
      this._voiceBubbleActive = false;
    }

    // Alert mode: persistent pulsing bubble, skip ALL normal behavior
    if (this.alertMode) {
      this.alertBlinkTimer += delta;
      const t = this.alertBlinkTimer * 0.08;
      // Bubble: scale pulse + vertical bounce
      const s = 1.0 + Math.sin(t) * 0.12;
      this.bubbleContainer.scale.set(s);
      this.bubbleContainer.y = -this.charH - 18 + Math.sin(t * 1.5) * 2;
      this.bubbleContainer.alpha = 0.85 + Math.sin(t * 2) * 0.15;
      this.bubbleContainer.visible = true;
      // Stay in idle anim, flip sprite direction every ~4 seconds to "look around"
      if (this.loaded) {
        this.playAnimation("idle");
        if (this.animSprite) {
          this.animSprite.scale.x = Math.sin(t * 0.12) > 0
            ? this.displayScale
            : -this.displayScale;
        }
      }
      return;
    }

    if (dist > walkThreshold) {
      if (!this.loaded) return;
      this.atTarget = false;

      const targetAnim = this.lockedWalkAnim || (
        Math.abs(dx) >= Math.abs(dy)
          ? (dx > 0 ? "walkRight" : "walkLeft")
          : (dy > 0 ? "walkDown" : "walkUp")
      );

      this.playAnimation(targetAnim);
      this.x += (dx / dist) * speed;
      this.y += (dy / dist) * speed;
      this.hideThought();
    } else {
      this.x = this.targetX;
      this.y = this.targetY;
      this.atTarget = true;
      if (this.loaded && this.currentAnim !== "idle") {
        this.playAnimation("idle");
      }
    }

    // Cycle thoughts based on personality-derived timing
    this.thoughtTimer += delta;
    if (this.thoughtTimer > this.thoughtInterval) {
      this.thoughtTimer = 0;
      this.thoughtInterval = this.behaviorWaitMin + Math.random() * (this.behaviorWaitMax - this.behaviorWaitMin);
      if (dist <= speed) {
        this.showRandomThought();
      }
    }
  }
}
