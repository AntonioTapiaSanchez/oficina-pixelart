import { readdir, readFile, access } from "fs/promises";
import { join, basename, dirname } from "path";
import { fileURLToPath } from "url";
import matter from "gray-matter";
import { resolvePersonality } from "@oficina/shared";
import type { AgentMeta } from "@oficina/shared";

const __dirname = dirname(fileURLToPath(import.meta.url));

export async function scanBuiltInAgents(): Promise<AgentMeta[]> {
  const builtInDir = join(__dirname, "built-in-agents");

  try {
    await access(builtInDir);
  } catch {
    return [];
  }

  const files = await readdir(builtInDir);
  const mdFiles = files.filter((f) => f.endsWith(".md"));

  const agents: AgentMeta[] = [];

  for (const file of mdFiles) {
    const content = await readFile(join(builtInDir, file), "utf-8");
    const { data } = matter(content);
    const id = basename(file, ".md");
    const personality = resolvePersonality(id);

    agents.push({
      id,
      ...personality,
      role: (data.description as string) || "Sin descripcion",
      builtIn: true,
    });
  }

  return agents;
}

export async function scanProject(projectPath: string): Promise<AgentMeta[]> {
  const agentsDir = join(projectPath, ".claude", "agents");

  try {
    await access(agentsDir);
  } catch {
    return [];
  }

  const files = await readdir(agentsDir);
  const mdFiles = files.filter((f) => f.endsWith(".md"));

  const agents: AgentMeta[] = [];

  for (const file of mdFiles) {
    const content = await readFile(join(agentsDir, file), "utf-8");
    const { data } = matter(content);
    const id = basename(file, ".md");
    const personality = resolvePersonality(id);

    agents.push({
      id,
      ...personality,
      role: (data.description as string) || "Sin descripcion",
    });
  }

  return agents;
}
