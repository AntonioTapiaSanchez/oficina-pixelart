import type { Agent } from "@oficina/shared";
import type { BuildingGroup } from "../store";

// ─── Category derivation ────────────────────────────────

const ROLE_TO_CATEGORY: Record<string, string> = {
  debugger: "debugging",
  debug: "debugging",
  sentry: "debugging",
  bug: "debugging",
  test: "testing",
  runner: "testing",
  creation: "desarrollo",
  creator: "desarrollo",
  refactoring: "desarrollo",
  code: "desarrollo",
  analyzer: "analisis",
  analysis: "analisis",
  docs: "analisis",
  flow: "analisis",
};

const CATEGORY_NAMES: Record<string, string> = {
  debugging: "Debugging",
  testing: "Testing",
  desarrollo: "Desarrollo",
  analisis: "Analisis",
  general: "General",
};

const CATEGORY_COLORS: Record<string, number> = {
  debugging: 0xe94560,
  testing: 0x53d8fb,
  desarrollo: 0x4ade80,
  analisis: 0x8b5cf6,
  general: 0xffaa00,
};

export function deriveCategory(agent: Agent): string {
  const roleLower = agent.role.toLowerCase();
  for (const [keyword, category] of Object.entries(ROLE_TO_CATEGORY)) {
    if (roleLower.includes(keyword)) return category;
  }
  const idLower = agent.id.toLowerCase();
  for (const [keyword, category] of Object.entries(ROLE_TO_CATEGORY)) {
    if (idLower.includes(keyword)) return category;
  }
  return "general";
}

// ─── Building group computation ─────────────────────────

const MAX_BUILDING_SLOTS = 8; // excluding lobby

export function computeBuildingGroups(agents: Record<string, Agent>): BuildingGroup[] {
  // Group agents by category
  const categoryMap = new Map<string, string[]>();
  for (const [id, agent] of Object.entries(agents)) {
    const cat = deriveCategory(agent);
    if (!categoryMap.has(cat)) categoryMap.set(cat, []);
    categoryMap.get(cat)!.push(id);
  }

  // Convert to array and sort by size (largest first)
  let groups = Array.from(categoryMap.entries()).map(([cat, ids]) => ({
    category: cat,
    agentIds: ids,
  }));
  groups.sort((a, b) => b.agentIds.length - a.agentIds.length);

  // Merge smallest groups if too many
  while (groups.length > MAX_BUILDING_SLOTS) {
    // Merge two smallest
    const last = groups.pop()!;
    const secondLast = groups.pop()!;
    groups.push({
      category: "general",
      agentIds: [...secondLast.agentIds, ...last.agentIds],
    });
    groups.sort((a, b) => b.agentIds.length - a.agentIds.length);
  }

  // Assign to building slots
  const buildingGroups: BuildingGroup[] = groups.map((g, i) => ({
    id: `building-${g.category}`,
    name: CATEGORY_NAMES[g.category] || g.category,
    slotIndex: i,
    agentIds: g.agentIds,
    accentColor: CATEGORY_COLORS[g.category] || 0xffaa00,
  }));

  // Always add lobby
  buildingGroups.push({
    id: "lobby",
    name: "Lobby",
    slotIndex: MAX_BUILDING_SLOTS, // last slot
    agentIds: [], // all idle agents go here regardless
    accentColor: 0xffaa00,
  });

  return buildingGroups;
}
