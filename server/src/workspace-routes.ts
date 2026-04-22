import { Router } from "express";
import { getState } from "./state.js";
import {
  readWorkspaceMeta,
  listSectionFiles,
  readArtifact,
  saveArtifact,
  createSection,
  deleteArtifact,
  getWorkspaceStats,
} from "./workspace-manager.js";

export function createWorkspaceRoutes(): Router {
  const router = Router();

  // GET /api/workspace/:agentType — workspace meta
  router.get("/api/workspace/:agentType", async (req, res) => {
    const state = getState();
    if (!state) { res.status(400).json({ error: "No project connected" }); return; }

    const { agentType } = req.params;
    const meta = await readWorkspaceMeta(state.path, agentType);
    if (!meta) { res.status(404).json({ error: "Workspace not found" }); return; }

    res.json(meta);
  });

  // GET /api/workspace/:agentType/_stats — artifact counts per section
  // MUST be defined before /:section to avoid Express matching "_stats" as a section
  router.get("/api/workspace/:agentType/_stats", async (req, res) => {
    const state = getState();
    if (!state) { res.status(400).json({ error: "No project connected" }); return; }

    const { agentType } = req.params;
    const meta = await readWorkspaceMeta(state.path, agentType);
    if (!meta) { res.status(404).json({ error: "Workspace not found" }); return; }

    const stats = await getWorkspaceStats(state.path, agentType);
    res.json({ stats });
  });

  // POST /api/workspace/:agentType/_sections — create section {id, label}
  // MUST be defined before /:section to avoid Express matching "_sections" as a section
  router.post("/api/workspace/:agentType/_sections", async (req, res) => {
    const state = getState();
    if (!state) { res.status(400).json({ error: "No project connected" }); return; }

    const { agentType } = req.params;
    const { id, label } = req.body;

    if (!id || typeof id !== "string") { res.status(400).json({ error: "id required" }); return; }
    if (!label || typeof label !== "string") { res.status(400).json({ error: "label required" }); return; }

    const meta = await readWorkspaceMeta(state.path, agentType);
    if (!meta) { res.status(404).json({ error: "Workspace not found" }); return; }

    await createSection(state.path, agentType, id, label);
    res.json({ ok: true });
  });

  // GET /api/workspace/:agentType/:section — list files in section
  router.get("/api/workspace/:agentType/:section", async (req, res) => {
    const state = getState();
    if (!state) { res.status(400).json({ error: "No project connected" }); return; }

    const { agentType, section } = req.params;
    const meta = await readWorkspaceMeta(state.path, agentType);
    if (!meta) { res.status(404).json({ error: "Workspace not found" }); return; }

    const files = await listSectionFiles(state.path, agentType, section);
    res.json({ files });
  });

  // GET /api/workspace/:agentType/:section/:fileName — read artifact
  router.get("/api/workspace/:agentType/:section/:fileName", async (req, res) => {
    const state = getState();
    if (!state) { res.status(400).json({ error: "No project connected" }); return; }

    const { agentType, section, fileName } = req.params;
    const artifact = await readArtifact(state.path, agentType, section, fileName);
    if (!artifact) { res.status(404).json({ error: "Artifact not found" }); return; }

    res.json(artifact);
  });

  // POST /api/workspace/:agentType/:section — create artifact {title, type, content}
  router.post("/api/workspace/:agentType/:section", async (req, res) => {
    const state = getState();
    if (!state) { res.status(400).json({ error: "No project connected" }); return; }

    const { agentType, section } = req.params;
    const { title, type, content } = req.body;

    if (!title || typeof title !== "string") { res.status(400).json({ error: "title required" }); return; }
    if (!type || typeof type !== "string") { res.status(400).json({ error: "type required" }); return; }
    if (typeof content !== "string") { res.status(400).json({ error: "content required" }); return; }

    const fileName = await saveArtifact(state.path, agentType, section, title, type, content);
    res.json({ ok: true, fileName });
  });

  // DELETE /api/workspace/:agentType/:section/:fileName — delete artifact
  router.delete("/api/workspace/:agentType/:section/:fileName", async (req, res) => {
    const state = getState();
    if (!state) { res.status(400).json({ error: "No project connected" }); return; }

    const { agentType, section, fileName } = req.params;
    const meta = await readWorkspaceMeta(state.path, agentType);
    if (!meta) { res.status(404).json({ error: "Workspace not found" }); return; }

    await deleteArtifact(state.path, agentType, section, fileName);
    res.json({ ok: true });
  });

  return router;
}
