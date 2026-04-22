import { Container, Graphics, Text, TextStyle } from "pixi.js";

const BUBBLE_STYLE = new TextStyle({
  fontFamily: "Press Start 2P, monospace",
  fontSize: 8,
  fill: "#111111",
  align: "center",
  wordWrap: true,
  wordWrapWidth: 100,
});

const MAX_VISIBLE = 3;
const BUBBLE_DURATION = 180; // ~3 seconds at 60fps
const BUBBLE_FADE = 12; // ~200ms fade

interface ActiveBubble {
  container: Container;
  timer: number;
}

export class BubbleManager {
  private parent: Container;
  private activeBubbles: ActiveBubble[] = [];
  private queue: { x: number; y: number; text: string }[] = [];

  constructor(parent: Container) {
    this.parent = parent;
  }

  showBubble(x: number, y: number, text: string): void {
    if (this.activeBubbles.length >= MAX_VISIBLE) {
      this.queue.push({ x, y, text });
      return;
    }
    this.createBubble(x, y, text);
  }

  private createBubble(x: number, y: number, text: string): void {
    const container = new Container();
    container.x = x;
    container.y = y;

    const textObj = new Text({ text, style: BUBBLE_STYLE });
    textObj.anchor.set(0.5, 0.5);

    const padding = 6;
    const tw = textObj.width + padding * 2;
    const th = textObj.height + padding * 2;

    const bg = new Graphics();
    bg.roundRect(-tw / 2, -th / 2, tw, th, 4);
    bg.fill({ color: 0xffffff, alpha: 0.92 });
    bg.stroke({ color: 0x888888, width: 0.5 });
    // Tail
    bg.moveTo(-3, th / 2);
    bg.lineTo(0, th / 2 + 5);
    bg.lineTo(3, th / 2);
    bg.fill({ color: 0xffffff, alpha: 0.92 });

    container.addChild(bg);
    container.addChild(textObj);
    container.alpha = 0;

    this.parent.addChild(container);
    this.activeBubbles.push({ container, timer: 0 });
  }

  tick(delta: number): void {
    for (let i = this.activeBubbles.length - 1; i >= 0; i--) {
      const bubble = this.activeBubbles[i];
      bubble.timer += delta;

      // Fade in
      if (bubble.timer < BUBBLE_FADE) {
        bubble.container.alpha = bubble.timer / BUBBLE_FADE;
      }
      // Visible
      else if (bubble.timer < BUBBLE_DURATION - BUBBLE_FADE) {
        bubble.container.alpha = 1;
      }
      // Fade out
      else if (bubble.timer < BUBBLE_DURATION) {
        const fadeProgress = (bubble.timer - (BUBBLE_DURATION - BUBBLE_FADE)) / BUBBLE_FADE;
        bubble.container.alpha = 1 - fadeProgress;
      }
      // Remove
      else {
        this.parent.removeChild(bubble.container);
        bubble.container.destroy({ children: true });
        this.activeBubbles.splice(i, 1);

        // Process queue
        if (this.queue.length > 0) {
          const next = this.queue.shift()!;
          this.createBubble(next.x, next.y, next.text);
        }
      }
    }
  }

  flush(): void {
    for (const bubble of this.activeBubbles) {
      this.parent.removeChild(bubble.container);
      bubble.container.destroy({ children: true });
    }
    this.activeBubbles = [];
    this.queue = [];
  }
}
