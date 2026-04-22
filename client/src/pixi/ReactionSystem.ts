import type { AgentSpriteContainer } from "./AgentSprite";
import type { BubbleManager } from "./BubbleManager";
import { getAgentPhrase } from "@oficina/shared";
import type { AgentState } from "@oficina/shared";

const REACTION_RADIUS = 150;  // pixels — neighbors within this range react
const REACTION_COOLDOWN = 480; // ~8 seconds at 60fps
const STAGGER_DELAY = 12;     // ~200ms between each neighbor's reaction
const FACE_DURATION = 180;    // ~3 seconds to look at source before resuming

interface FaceOverride {
  agentId: string;
  targetX: number;
  timer: number;
}

export class ReactionSystem {
  private sprites: Record<string, AgentSpriteContainer> = {};
  private bubbleManager: BubbleManager;
  private cooldown = 0;
  private previousStates: Record<string, AgentState> = {};
  private faceOverrides: FaceOverride[] = [];

  constructor(bubbleManager: BubbleManager) {
    this.bubbleManager = bubbleManager;
  }

  registerSprite(agentId: string, sprite: AgentSpriteContainer, currentState?: AgentState): void {
    this.sprites[agentId] = sprite;
    // If agent is already in a notable state, trigger reaction immediately
    if (currentState && currentState !== "idle" && currentState !== "walking") {
      this.previousStates[agentId] = "idle"; // pretend previous was idle
      this.onStateChange(agentId, "idle", currentState);
    }
  }

  /** Call this when agent states are updated — detects changes and triggers reactions */
  onAgentsUpdated(agentStates: Record<string, { state: AgentState }>): void {
    for (const [agentId, agent] of Object.entries(agentStates)) {
      const prev = this.previousStates[agentId];
      const curr = agent.state;

      if (prev !== curr) {
        if (prev !== undefined) {
          this.onStateChange(agentId, prev, curr);
        }
        this.previousStates[agentId] = curr;
      }
    }
  }

  private onStateChange(agentId: string, _oldState: AgentState, newState: AgentState): void {
    if (this.cooldown > 0) return;

    const source = this.sprites[agentId];
    if (!source) return;

    // Determine what phrase type the source shows
    let selfPhraseType: string | null = null;
    let neighborPhraseType: string | null = null;

    switch (newState) {
      case "working":
        selfPhraseType = "start_working";
        break;
      case "done":
        selfPhraseType = "done";
        neighborPhraseType = "react_to_done";
        break;
      case "failed":
        selfPhraseType = "failed";
        neighborPhraseType = "react_to_failed";
        break;
      case "waiting_input":
        selfPhraseType = "waiting_input";
        neighborPhraseType = "react_to_waiting";
        break;
    }

    if (!selfPhraseType) return;

    // Show source's own phrase
    const selfPhrase = getAgentPhrase(agentId, selfPhraseType as any);
    this.bubbleManager.showBubble(source.x, source.y - 70, selfPhrase);

    // Find neighbors and show reactions
    if (neighborPhraseType) {
      const neighbors = this.findNeighbors(agentId, REACTION_RADIUS);
      let staggerIndex = 0;

      for (const neighborId of neighbors) {
        const neighbor = this.sprites[neighborId];
        if (!neighbor) continue;

        const delay = staggerIndex * STAGGER_DELAY;
        const phrase = getAgentPhrase(neighborId, neighborPhraseType as any);

        setTimeout(() => {
          if (this.sprites[neighborId]) {
            this.bubbleManager.showBubble(neighbor.x, neighbor.y - 70, phrase);
          }
        }, delay * 16);

        staggerIndex++;
      }
    }

    // For done, failed, and waiting_input: neighbors turn to look at source
    if (newState === "done" || newState === "failed" || newState === "waiting_input") {
      const neighbors = this.findNeighbors(agentId, REACTION_RADIUS);
      for (const neighborId of neighbors) {
        this.faceOverrides.push({
          agentId: neighborId,
          targetX: source.x,
          timer: FACE_DURATION,
        });
        const neighbor = this.sprites[neighborId];
        if (neighbor) {
          neighbor.faceTo(source.x);
        }
      }
    }

    this.cooldown = REACTION_COOLDOWN;
  }

  private findNeighbors(sourceId: string, radius: number): string[] {
    const source = this.sprites[sourceId];
    if (!source) return [];

    const neighbors: string[] = [];
    for (const [id, sprite] of Object.entries(this.sprites)) {
      if (id === sourceId) continue;
      const dx = sprite.x - source.x;
      const dy = sprite.y - source.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist <= radius) {
        neighbors.push(id);
      }
    }
    return neighbors;
  }

  tick(delta: number): void {
    this.cooldown = Math.max(0, this.cooldown - delta);

    // Expire face overrides
    for (let i = this.faceOverrides.length - 1; i >= 0; i--) {
      this.faceOverrides[i].timer -= delta;
      if (this.faceOverrides[i].timer <= 0) {
        this.faceOverrides.splice(i, 1);
      }
    }
  }

  cleanup(): void {
    this.sprites = {};
    this.previousStates = {};
    this.faceOverrides = [];
    this.cooldown = 0;
  }
}
