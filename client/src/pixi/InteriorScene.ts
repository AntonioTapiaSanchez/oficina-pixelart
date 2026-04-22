import { Container } from "pixi.js";
import { renderOfficeLayout } from "./OfficeRenderer";
import type { OfficeLayout } from "./OfficeRenderer";
import type { DeskPosition, Waypoint } from "./TilemapRenderer";
import { AgentSpriteContainer } from "./AgentSprite";
import type { Agent, AgentState } from "@oficina/shared";
import officeLayoutData from "./data/office-layout.json";
import lobbyLayoutData from "./data/lobby-layout.json";
import { LobbyBehavior } from "./LobbyBehavior";
import { BubbleManager } from "./BubbleManager";
import { ReactionSystem } from "./ReactionSystem";
import type { AgentProcess } from "../store";

const TILE_SIZE = 16;
const INTERIOR_SCALE = 2;

export class InteriorScene extends Container {
  private layoutContainer: Container | null = null;
  private agentContainer = new Container();
  private sprites: Record<string, AgentSpriteContainer> = {};
  private currentBuildingId: string | null = null;
  private ready = false;
  private onAgentClick: ((agentId: string) => void) | null = null;
  private lobbyBehavior: LobbyBehavior | null = null;
  private bubbleManager: BubbleManager | null = null;
  private reactionSystem: ReactionSystem | null = null;
  private processToAgentType: Record<string, string> = {}; // processId → agentType

  constructor() {
    super();
    this.addChild(this.agentContainer);
  }

  async loadInterior(
    buildingId: string,
    agents: Record<string, Agent>,
    agentIds: string[],
    processes?: Record<string, AgentProcess>,
  ): Promise<void> {
    // Clean previous interior
    this.cleanup();
    this.currentBuildingId = buildingId;

    const isLobby = buildingId === "lobby";
    const layoutData = (isLobby ? lobbyLayoutData : officeLayoutData) as unknown as OfficeLayout;

    // Render the layout using the new office renderer
    const result = await renderOfficeLayout(layoutData, INTERIOR_SCALE);
    this.layoutContainer = result.container;
    this.addChildAt(this.layoutContainer, 0);

    // Get positions from layout data
    const deskPositions = this.getDeskPositions(layoutData);
    const waypoints = this.getWaypoints(layoutData);

    // Place agents
    if (isLobby) {
      // In lobby: all idle agents from the full agents map
      const idleAgents = Object.entries(agents)
        .filter(([, a]) => a.state === "idle")
        .map(([id]) => id);

      for (let i = 0; i < idleAgents.length; i++) {
        const agentId = idleAgents[i];
        const agent = agents[agentId];
        const wp = waypoints[i % waypoints.length];
        this.createAgentSprite(agent, wp.x, wp.y);
      }

      if (waypoints.length > 0) {
        this.bubbleManager = new BubbleManager(this);
        this.lobbyBehavior = new LobbyBehavior(waypoints, this.bubbleManager);

        for (const agentId of idleAgents) {
          const sprite = this.sprites[agentId];
          if (sprite) {
            this.lobbyBehavior.addAgent(agentId, sprite);
          }
        }
      }
    } else {
      // In office: create one sprite per active PROCESS (not per agent ID)
      // This allows "El Corredor #1" and "El Corredor #2" on separate desks
      const activeProcesses = processes
        ? Object.values(processes).filter((p) =>
            agentIds.includes(p.agentType) &&
            p.status !== "done" && p.status !== "error"
          )
        : [];

      if (activeProcesses.length > 0) {
        // Processes exist — create one sprite per process
        const instanceCount: Record<string, number> = {};
        let deskIdx = 0;
        for (const proc of activeProcesses) {
          const agent = agents[proc.agentType];
          if (!agent) continue;
          instanceCount[proc.agentType] = (instanceCount[proc.agentType] || 0) + 1;
          const num = instanceCount[proc.agentType];
          const totalOfType = activeProcesses.filter((p) => p.agentType === proc.agentType).length;
          // Create a virtual agent with process-specific ID and numbered name
          const label = totalOfType > 1 ? `${agent.name} #${num}` : agent.name;
          const processState = this.processStatusToAgentState(proc.status);
          const virtualAgent: Agent = {
            ...agent,
            id: proc.id, // use process ID as sprite key
            name: label,
            state: processState,
          };
          const desk = deskPositions[deskIdx % deskPositions.length];
          this.createAgentSprite(virtualAgent, desk.x, desk.y);
          // Map process ID → agent type for state updates
          this.processToAgentType[proc.id] = proc.agentType;
          deskIdx++;
        }
      } else {
        // No processes — fallback: show non-idle agents by ID (e.g., via hooks)
        let deskIdx = 0;
        for (const agentId of agentIds) {
          const agent = agents[agentId];
          if (!agent || agent.state === "idle") continue;
          const desk = deskPositions[deskIdx % deskPositions.length];
          this.createAgentSprite(agent, desk.x, desk.y);
          deskIdx++;
        }
      }
    }

    // Initialize reaction system for all scenes (lobby + office)
    if (!this.bubbleManager) {
      this.bubbleManager = new BubbleManager(this);
    }
    this.reactionSystem = new ReactionSystem(this.bubbleManager);
    for (const [spriteId, sprite] of Object.entries(this.sprites)) {
      // For process-based sprites, get state from the sprite's agent data
      const agent = agents[spriteId] || agents[this.processToAgentType[spriteId]];
      this.reactionSystem.registerSprite(spriteId, sprite, agent?.state);
    }

    this.ready = true;
  }

  /** Extract desk positions from the layout, scaling to pixel coords */
  private getDeskPositions(layout: OfficeLayout): DeskPosition[] {
    if (!layout.desks) return [];
    return layout.desks.map((d) => ({
      x: d.col * TILE_SIZE * INTERIOR_SCALE,
      y: d.row * TILE_SIZE * INTERIOR_SCALE,
      facing: d.facing,
    }));
  }

  /** Extract waypoints from the layout, scaling to pixel coords */
  private getWaypoints(layout: OfficeLayout): Waypoint[] {
    if (!layout.waypoints) return [];
    return layout.waypoints.map((wp) => ({
      id: wp.id,
      x: wp.col * TILE_SIZE * INTERIOR_SCALE,
      y: wp.row * TILE_SIZE * INTERIOR_SCALE,
    }));
  }

  private createAgentSprite(agent: Agent, x: number, y: number): void {
    const sprite = new AgentSpriteContainer(agent, x, y);
    sprite.on("pointertap", () => {
      if (this.onAgentClick) this.onAgentClick(agent.id);
    });
    this.sprites[agent.id] = sprite;
    this.agentContainer.addChild(sprite);
  }

  private processStatusToAgentState(status: string): AgentState {
    switch (status) {
      case "starting": case "processing": return "working";
      case "waiting_input": return "waiting_input";
      case "done": return "done";
      case "error": return "failed";
      default: return "working";
    }
  }

  setOnAgentClick(callback: (agentId: string) => void): void {
    this.onAgentClick = callback;
  }

  /** Update with processes for office scenes */
  updateWithProcesses(processes: Record<string, AgentProcess>): void {
    if (this.currentBuildingId === "lobby" || !this.ready) return;

    for (const [spriteId, sprite] of Object.entries(this.sprites)) {
      const proc = processes[spriteId];
      if (proc) {
        const agentType = this.processToAgentType[spriteId];
        const state = this.processStatusToAgentState(proc.status);
        sprite.updateState({ ...sprite.getAgent(), state });
      }
    }

    if (this.reactionSystem) {
      const stateMap: Record<string, { state: AgentState }> = {};
      for (const spriteId of Object.keys(this.sprites)) {
        const proc = processes[spriteId];
        if (proc) {
          stateMap[spriteId] = { state: this.processStatusToAgentState(proc.status) };
        }
      }
      this.reactionSystem.onAgentsUpdated(stateMap);
    }
  }

  updateAgents(agents: Record<string, Agent>): void {
    const isLobby = this.currentBuildingId === "lobby";

    if (isLobby && this.lobbyBehavior) {
      // Lobby: dynamically add/remove sprites based on idle state
      const waypoints = this.getWaypoints(
        (lobbyLayoutData as unknown as OfficeLayout),
      );

      for (const [id, agent] of Object.entries(agents)) {
        const hasSprite = !!this.sprites[id];
        const shouldBeInLobby = agent.state === "idle";

        if (shouldBeInLobby && !hasSprite) {
          // Agent became idle — add to lobby
          const wp = waypoints[Math.floor(Math.random() * waypoints.length)];
          this.createAgentSprite(agent, wp.x, wp.y);
          this.lobbyBehavior.addAgent(id, this.sprites[id]);
          if (this.reactionSystem) {
            this.reactionSystem.registerSprite(id, this.sprites[id], agent.state);
          }
        } else if (!shouldBeInLobby && hasSprite) {
          // Agent started working — remove from lobby
          this.lobbyBehavior.removeAgent(id);
          this.agentContainer.removeChild(this.sprites[id]);
          this.sprites[id].destroy({ children: true });
          delete this.sprites[id];
        } else if (hasSprite) {
          // Still in lobby — update state indicator
          this.sprites[id].updateState(agent);
        }
      }
    } else {
      // Office: just update state indicators
      for (const [id, sprite] of Object.entries(this.sprites)) {
        const agent = agents[id];
        if (agent) sprite.updateState(agent);
      }
    }

    // Notify reaction system of state changes
    if (this.reactionSystem) {
      this.reactionSystem.onAgentsUpdated(agents);
    }
  }

  setAgentSelected(agentId: string | null): void {
    for (const [id, sprite] of Object.entries(this.sprites)) {
      sprite.setSelected(id === agentId);
    }
  }

  tick(delta: number): void {
    if (!this.ready) return;
    for (const sprite of Object.values(this.sprites)) {
      sprite.tick(delta);
    }
    if (this.lobbyBehavior) this.lobbyBehavior.tick(delta);
    if (this.bubbleManager) this.bubbleManager.tick(delta);
    if (this.reactionSystem) this.reactionSystem.tick(delta);
  }

  cleanup(): void {
    if (this.layoutContainer) {
      this.removeChild(this.layoutContainer);
      this.layoutContainer.destroy({ children: true });
      this.layoutContainer = null;
    }
    for (const sprite of Object.values(this.sprites)) {
      this.agentContainer.removeChild(sprite);
      sprite.destroy({ children: true });
    }
    this.sprites = {};
    this.processToAgentType = {};
    if (this.lobbyBehavior) {
      this.lobbyBehavior.cleanup();
      this.lobbyBehavior = null;
    }
    if (this.bubbleManager) {
      this.bubbleManager.flush();
      this.bubbleManager = null;
    }
    if (this.reactionSystem) {
      this.reactionSystem.cleanup();
      this.reactionSystem = null;
    }
    this.ready = false;
  }

  getScenePixelSize(): { w: number; h: number } {
    const isLobby = this.currentBuildingId === "lobby";
    const layout = (isLobby ? lobbyLayoutData : officeLayoutData) as unknown as OfficeLayout;
    return {
      w: layout.cols * TILE_SIZE * INTERIOR_SCALE,
      h: layout.rows * TILE_SIZE * INTERIOR_SCALE,
    };
  }
}
