import { Router } from "express";
import { readFile, writeFile, mkdir } from "fs/promises";
import { join } from "path";
import { executeRequest } from "./postman-proxy.js";
import { resolveRequestVariables } from "./postman-env.js";
import { broadcast } from "./ws.js";
import { getState } from "./state.js";
import type { SavedSnapshot } from "@oficina/shared";

const POSTMAN_API = "https://api.getpostman.com";

function getApiKey(): string | null {
  return process.env.POSTMAN_API_KEY || null;
}

async function postmanFetch(path: string, options: RequestInit = {}): Promise<Response> {
  const apiKey = getApiKey();
  if (!apiKey) throw new Error("POSTMAN_API_KEY not configured");
  return fetch(`${POSTMAN_API}${path}`, {
    ...options,
    headers: {
      "X-Api-Key": apiKey,
      "Content-Type": "application/json",
      ...options.headers,
    },
  });
}

const SNAPSHOTS_DIR = ".claude/oficina";
const SNAPSHOTS_FILE = "api-snapshots.json";

async function getSnapshotsPath(): Promise<string | null> {
  const state = getState();
  if (!state) return null;
  const projectPath = state.path;
  const dir = join(projectPath, SNAPSHOTS_DIR);
  await mkdir(dir, { recursive: true });
  return join(dir, SNAPSHOTS_FILE);
}

async function readSnapshots(): Promise<SavedSnapshot[]> {
  const path = await getSnapshotsPath();
  if (!path) return [];
  try {
    const data = await readFile(path, "utf-8");
    return JSON.parse(data);
  } catch {
    return [];
  }
}

async function writeSnapshots(snapshots: SavedSnapshot[]): Promise<void> {
  const path = await getSnapshotsPath();
  if (!path) return;
  await writeFile(path, JSON.stringify(snapshots, null, 2), "utf-8");
}

export function createPostmanRoutes(): Router {
  const router = Router();

  // Status
  router.get("/api/postman/status", (_req, res) => {
    res.json({ configured: !!getApiKey() });
  });

  // Collections CRUD
  router.get("/api/postman/collections", async (_req, res) => {
    try {
      const r = await postmanFetch("/collections");
      const data = await r.json();
      res.json(data);
    } catch (err: any) {
      res.status(502).json({ error: err.message });
    }
  });

  router.get("/api/postman/collections/:id", async (req, res) => {
    try {
      const r = await postmanFetch(`/collections/${req.params.id}`);
      const data = await r.json();
      res.json(data);
    } catch (err: any) {
      res.status(502).json({ error: err.message });
    }
  });

  router.post("/api/postman/collections", async (req, res) => {
    try {
      const r = await postmanFetch("/collections", {
        method: "POST",
        body: JSON.stringify(req.body),
      });
      const data = await r.json();
      res.json(data);
    } catch (err: any) {
      res.status(502).json({ error: err.message });
    }
  });

  router.put("/api/postman/collections/:id", async (req, res) => {
    try {
      const r = await postmanFetch(`/collections/${req.params.id}`, {
        method: "PUT",
        body: JSON.stringify(req.body),
      });
      const data = await r.json();
      res.json(data);
    } catch (err: any) {
      res.status(502).json({ error: err.message });
    }
  });

  router.delete("/api/postman/collections/:id", async (req, res) => {
    try {
      const r = await postmanFetch(`/collections/${req.params.id}`, { method: "DELETE" });
      const data = await r.json();
      res.json(data);
    } catch (err: any) {
      res.status(502).json({ error: err.message });
    }
  });

  // Folders CRUD
  router.post("/api/postman/collections/:colId/folders", async (req, res) => {
    try {
      const r = await postmanFetch(`/collections/${req.params.colId}/folders`, {
        method: "POST",
        body: JSON.stringify(req.body),
      });
      const data = await r.json();
      res.json(data);
    } catch (err: any) {
      res.status(502).json({ error: err.message });
    }
  });

  router.put("/api/postman/collections/:colId/folders/:folderId", async (req, res) => {
    try {
      const r = await postmanFetch(`/collections/${req.params.colId}/folders/${req.params.folderId}`, {
        method: "PUT",
        body: JSON.stringify(req.body),
      });
      const data = await r.json();
      res.json(data);
    } catch (err: any) {
      res.status(502).json({ error: err.message });
    }
  });

  router.delete("/api/postman/collections/:colId/folders/:folderId", async (req, res) => {
    try {
      const r = await postmanFetch(`/collections/${req.params.colId}/folders/${req.params.folderId}`, {
        method: "DELETE",
      });
      const data = await r.json();
      res.json(data);
    } catch (err: any) {
      res.status(502).json({ error: err.message });
    }
  });

  // Requests CRUD
  router.post("/api/postman/collections/:colId/requests", async (req, res) => {
    try {
      const r = await postmanFetch(`/collections/${req.params.colId}/requests`, {
        method: "POST",
        body: JSON.stringify(req.body),
      });
      const data = await r.json();
      res.json(data);
    } catch (err: any) {
      res.status(502).json({ error: err.message });
    }
  });

  router.put("/api/postman/collections/:colId/requests/:reqId", async (req, res) => {
    try {
      const r = await postmanFetch(`/collections/${req.params.colId}/requests/${req.params.reqId}`, {
        method: "PUT",
        body: JSON.stringify(req.body),
      });
      const data = await r.json();
      res.json(data);
    } catch (err: any) {
      res.status(502).json({ error: err.message });
    }
  });

  router.delete("/api/postman/collections/:colId/requests/:reqId", async (req, res) => {
    try {
      const r = await postmanFetch(`/collections/${req.params.colId}/requests/${req.params.reqId}`, {
        method: "DELETE",
      });
      const data = await r.json();
      res.json(data);
    } catch (err: any) {
      res.status(502).json({ error: err.message });
    }
  });

  // Environments
  router.get("/api/postman/environments", async (_req, res) => {
    try {
      const r = await postmanFetch("/environments");
      const data = await r.json();
      res.json(data);
    } catch (err: any) {
      res.status(502).json({ error: err.message });
    }
  });

  router.get("/api/postman/environments/:id", async (req, res) => {
    try {
      const r = await postmanFetch(`/environments/${req.params.id}`);
      const data = await r.json();
      res.json(data);
    } catch (err: any) {
      res.status(502).json({ error: err.message });
    }
  });

  // HTTP Proxy (execute requests)
  router.post("/api/postman/request/send", async (req, res) => {
    const {
      method, url, headers = {}, body = null,
      timeout = 30000, allowPrivateIPs = false,
      envValues = {}, localOverrides = {},
    } = req.body;

    if (!url) {
      res.status(400).json({ error: "URL is required" });
      return;
    }

    const requestId = `req-${Date.now().toString(36)}`;
    const resolved = resolveRequestVariables(
      { url, headers, body },
      envValues, localOverrides,
    );

    broadcast({
      type: "api:request-started",
      requestId,
      url: resolved.url,
      method: method || "GET",
      agentId: req.body.agentId,
    });

    try {
      const result = await executeRequest({
        method: method || "GET",
        url: resolved.url,
        headers: resolved.headers,
        body: resolved.body,
        timeout,
        allowPrivateIPs,
      });

      broadcast({
        type: "api:request-completed",
        requestId,
        status: result.status,
        duration: result.duration,
        bodyPreview: result.body.slice(0, 200),
        agentId: req.body.agentId,
      });

      res.json({ requestId, ...result });
    } catch (err: any) {
      res.status(502).json({ requestId, error: err.message });
    }
  });

  // ─── Snapshots ───

  // Named routes FIRST (before :id)
  router.get("/api/postman/snapshots/export", async (_req, res) => {
    const snapshots = await readSnapshots();
    res.setHeader("Content-Disposition", "attachment; filename=api-snapshots.json");
    res.json(snapshots);
  });

  router.post("/api/postman/snapshots/import", async (req, res) => {
    const incoming = req.body as SavedSnapshot[];
    if (!Array.isArray(incoming)) {
      return res.status(400).json({ error: "Expected array of snapshots" });
    }
    const existing = await readSnapshots();
    const byId = new Map(existing.map((s) => [s.id, s]));

    let added = 0, updated = 0, skipped = 0;
    for (const snap of incoming) {
      const local = byId.get(snap.id);
      if (!local) {
        existing.push(snap);
        added++;
      } else if (new Date(snap.updatedAt) > new Date(local.updatedAt)) {
        const idx = existing.findIndex((s) => s.id === snap.id);
        if (idx >= 0) existing[idx] = snap;
        updated++;
      } else {
        skipped++;
      }
    }
    await writeSnapshots(existing);
    res.json({ added, updated, skipped, total: existing.length });
  });

  // Then parameterized routes
  router.get("/api/postman/snapshots", async (_req, res) => {
    const snapshots = await readSnapshots();
    res.json({ snapshots });
  });

  router.post("/api/postman/snapshots", async (req, res) => {
    const snapshot = req.body as SavedSnapshot;
    if (!snapshot.id || !snapshot.requestId) {
      return res.status(400).json({ error: "Missing id or requestId" });
    }
    const snapshots = await readSnapshots();
    const idx = snapshots.findIndex((s) => s.id === snapshot.id);
    if (idx >= 0) {
      snapshots[idx] = snapshot;
    } else {
      snapshots.push(snapshot);
    }
    await writeSnapshots(snapshots);

    // Trigger auto-doc generation
    try {
      const { generateSnapshotDoc } = await import("./snapshot-docs.js");
      await generateSnapshotDoc(snapshot);
    } catch (err) {
      console.error("[snapshots] doc generation error", err);
    }

    res.json({ snapshot });
  });

  router.delete("/api/postman/snapshots/:id", async (req, res) => {
    const snapshots = await readSnapshots();
    const filtered = snapshots.filter((s) => s.id !== req.params.id);
    await writeSnapshots(filtered);
    res.json({ deleted: true });
  });

  return router;
}
