import type { AgentSpriteContainer } from "./AgentSprite";
import type { Waypoint } from "./TilemapRenderer";
import { BubbleManager } from "./BubbleManager";
import { useOfficeStore } from "../store";
import { getPersonality } from "@oficina/shared";
import conversationData from "./data/conversations.json";

// Default fallbacks (used only if profile is missing)
const WAIT_MIN = 180;
const WAIT_MAX = 300;
const CONVERSATION_RANGE = 60; // pixels (2 tiles at scale 2)
const AGENT_MIN_DISTANCE = 28; // minimum pixels between agents (collision)

// Conversation uses frame-countdown (delta-based) instead of setTimeout
// to stay consistent with the Pixi ticker timing system and avoid stale
// closures when the scene is cleaned up during a pending timer.
const RESPONSE_DELAY = 90;   // ~1.5s at 60fps before B responds
const CONVERSATION_END = 270; // ~4.5s total before both agents move on

interface AgentBehavior {
  sprite: AgentSpriteContainer;
  agentId: string;
  moveSpeed: number;           // multiplier from profile
  waitMin: number;             // frames from profile
  waitMax: number;             // frames from profile
  currentWaypoint: number;
  waitTimer: number;
  waitDuration: number;
  inConversation: boolean;
  conversationTimer: number;       // counts up while inConversation
  conversationPartner: AgentBehavior | null;
  conversationPhase: 'idle' | 'speaking' | 'responding' | 'ending';
  pendingResponseText: string;
}

export class LobbyBehavior {
  private agents: AgentBehavior[] = [];
  private waypoints: Waypoint[];
  private bubbleManager: BubbleManager;
  private conversationCooldown = 0;

  constructor(waypoints: Waypoint[], bubbleManager: BubbleManager) {
    this.waypoints = waypoints;
    this.bubbleManager = bubbleManager;
  }

  addAgent(agentId: string, sprite: AgentSpriteContainer): void {
    const wpIdx = Math.floor(Math.random() * this.waypoints.length);
    const personality = useOfficeStore.getState().personalities[agentId]
      || getPersonality(agentId, agentId, '');
    sprite.moveSpeed = personality.moveSpeed;
    this.agents.push({
      sprite,
      agentId,
      moveSpeed: personality.moveSpeed,
      waitMin: personality.waitMin,
      waitMax: personality.waitMax,
      currentWaypoint: wpIdx,
      waitTimer: 0,
      waitDuration: personality.waitMin + Math.random() * (personality.waitMax - personality.waitMin),
      inConversation: false,
      conversationTimer: 0,
      conversationPartner: null,
      conversationPhase: 'idle',
      pendingResponseText: '',
    });
  }

  tick(delta: number): void {
    this.conversationCooldown = Math.max(0, this.conversationCooldown - delta);

    for (const agent of this.agents) {
      // Advance conversation timers for agents in conversation
      if (agent.inConversation) {
        agent.conversationTimer += delta;

        // Phase: waiting for B to respond
        if (agent.conversationPhase === 'speaking' &&
            agent.conversationTimer >= RESPONSE_DELAY &&
            agent.conversationPartner) {
          agent.conversationPhase = 'responding';
          const partner = agent.conversationPartner;
          this.bubbleManager.showBubble(
            partner.sprite.x, partner.sprite.y - 70, agent.pendingResponseText,
          );
        }

        // Phase: end conversation
        if (agent.conversationPhase === 'responding' &&
            agent.conversationTimer >= CONVERSATION_END) {
          agent.inConversation = false;
          agent.conversationPhase = 'idle';
          agent.conversationPartner = null;
          agent.conversationTimer = 0;
          // Pick new waypoint
          agent.currentWaypoint = Math.floor(Math.random() * this.waypoints.length);
          agent.sprite.setTarget(
            this.waypoints[agent.currentWaypoint].x,
            this.waypoints[agent.currentWaypoint].y,
          );
        }
        continue;
      }

      // Check if agent has reached waypoint
      const wp = this.waypoints[agent.currentWaypoint];
      const dx = wp.x - agent.sprite.x;
      const dy = wp.y - agent.sprite.y;
      const dist = Math.sqrt(dx * dx + dy * dy);

      if (dist < 6) {
        // At waypoint, wait then pick a new one
        agent.waitTimer += delta;
        if (agent.waitTimer >= agent.waitDuration) {
          // Pick a waypoint not occupied by another agent
          const occupied = new Set(this.agents.map(a => a.currentWaypoint));
          let newWp = agent.currentWaypoint;
          let attempts = 0;
          while ((newWp === agent.currentWaypoint || occupied.has(newWp)) && attempts < 20) {
            newWp = Math.floor(Math.random() * this.waypoints.length);
            attempts++;
          }
          // Fallback: if all occupied, just pick any different one
          if (newWp === agent.currentWaypoint) {
            newWp = (agent.currentWaypoint + 1) % this.waypoints.length;
          }
          agent.currentWaypoint = newWp;
          agent.waitTimer = 0;
          agent.waitDuration = agent.waitMin + Math.random() * (agent.waitMax - agent.waitMin);

          const target = this.waypoints[newWp];
          agent.sprite.setTarget(target.x, target.y);
        }
      } else if (agent.sprite.getTargetX() !== wp.x || agent.sprite.getTargetY() !== wp.y) {
        // Target drifted (shouldn't happen) — re-assign only if different
        agent.sprite.setTarget(wp.x, wp.y);
      }
    }

    // Push apart overlapping agents
    this.separateAgents();

    // Check for conversations
    if (this.conversationCooldown <= 0) {
      this.checkConversations();
    }
  }

  private separateAgents(): void {
    for (let i = 0; i < this.agents.length; i++) {
      for (let j = i + 1; j < this.agents.length; j++) {
        const agA = this.agents[i];
        const agB = this.agents[j];
        // Skip separation if either agent is waiting at their waypoint —
        // pushing idle agents causes walk/idle flicker
        const aWaiting = agA.waitTimer > 0 && !agA.inConversation;
        const bWaiting = agB.waitTimer > 0 && !agB.inConversation;
        if (aWaiting || bWaiting) continue;

        const a = agA.sprite;
        const b = agB.sprite;
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const dist = Math.sqrt(dx * dx + dy * dy);

        if (dist < AGENT_MIN_DISTANCE && dist > 0.1) {
          const overlap = (AGENT_MIN_DISTANCE - dist) / 2;
          const nx = dx / dist;
          const ny = dy / dist;
          a.x += nx * overlap;
          a.y += ny * overlap;
          b.x -= nx * overlap;
          b.y -= ny * overlap;
        } else if (dist < 0.1) {
          a.x += Math.random() * 4 - 2;
          a.y += Math.random() * 4 - 2;
        }
      }
    }
  }

  private checkConversations(): void {
    for (let i = 0; i < this.agents.length; i++) {
      for (let j = i + 1; j < this.agents.length; j++) {
        const a = this.agents[i];
        const b = this.agents[j];
        if (a.inConversation || b.inConversation) continue;

        // Check if same waypoint and both stationary
        if (a.currentWaypoint !== b.currentWaypoint) continue;

        const dx = a.sprite.x - b.sprite.x;
        const dy = a.sprite.y - b.sprite.y;
        const dist = Math.sqrt(dx * dx + dy * dy);

        if (dist < CONVERSATION_RANGE) {
          this.triggerConversation(a, b);
          return; // one conversation at a time
        }
      }
    }
  }

  private triggerConversation(a: AgentBehavior, b: AgentBehavior): void {
    const pair = conversationData.pairs[
      Math.floor(Math.random() * conversationData.pairs.length)
    ];

    // Agent A starts conversation — tracks timer and drives the phase transitions
    a.inConversation = true;
    a.conversationPhase = 'speaking';
    a.conversationTimer = 0;
    a.conversationPartner = b;
    a.pendingResponseText = pair.b; // B's response, shown after RESPONSE_DELAY

    // Agent B waits — does not drive the timer, just marks inConversation
    b.inConversation = true;
    b.conversationPhase = 'responding'; // B will be "ended" when A ends
    b.conversationTimer = CONVERSATION_END; // B ends on next tick after A ends
    b.conversationPartner = a;
    b.pendingResponseText = '';

    this.conversationCooldown = 600; // ~10 seconds before another conversation can start

    // Agent A speaks first immediately
    this.bubbleManager.showBubble(a.sprite.x, a.sprite.y - 70, pair.a);
  }

  removeAgent(agentId: string): void {
    const idx = this.agents.findIndex((a) => a.agentId === agentId);
    if (idx === -1) return;
    const agent = this.agents[idx];
    // If in conversation, free the partner
    if (agent.inConversation && agent.conversationPartner) {
      agent.conversationPartner.inConversation = false;
      agent.conversationPartner.conversationPhase = 'idle';
      agent.conversationPartner.conversationPartner = null;
    }
    this.agents.splice(idx, 1);
  }

  hasAgent(agentId: string): boolean {
    return this.agents.some((a) => a.agentId === agentId);
  }

  cleanup(): void {
    this.agents = [];
  }
}
