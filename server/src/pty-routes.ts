import { Router } from "express";
import {
  createTerminal, listTerminals, destroyTerminal, resizeTerminal, getTerminal, isPtyAvailable,
} from "./pty-manager.js";
import { getState } from "./state.js";
import { broadcast } from "./ws.js";

export function createPtyRoutes(): Router {
  const router = Router();

  router.get("/api/terminal/capabilities", (_req, res) => {
    res.json({ interactive: isPtyAvailable() });
  });

  router.get("/api/terminal/list", (_req, res) => {
    res.json({ terminals: listTerminals() });
  });

  router.post("/api/terminal/create", (req, res) => {
    const projectPath = getState()?.path;
    if (!projectPath) {
      res.status(400).json({ error: "No project connected" });
      return;
    }
    const { name, createdBy, cols, rows } = req.body;
    try {
      const term = createTerminal({
        name: name || `Terminal ${listTerminals().length + 1}`,
        createdBy: createdBy || "user",
        cwd: projectPath,
        cols,
        rows,
        onData: (data) => {
          broadcast({ type: "terminal:data", terminalId: term.id, data });
        },
        onExit: (code) => {
          broadcast({ type: "terminal:exit", code });
          broadcast({ type: "terminal:closed", terminalId: term.id });
        },
      });

      broadcast({
        type: "terminal:created",
        terminalId: term.id,
        name: term.name,
        createdBy: term.createdBy,
      });

      res.json({ terminalId: term.id, name: term.name });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  router.delete("/api/terminal/:id", (req, res) => {
    const destroyed = destroyTerminal(req.params.id);
    if (destroyed) {
      broadcast({ type: "terminal:closed", terminalId: req.params.id });
    }
    res.json({ ok: destroyed });
  });

  router.post("/api/terminal/:id/resize", (req, res) => {
    const { cols, rows } = req.body;
    const ok = resizeTerminal(req.params.id, cols, rows);
    res.json({ ok });
  });

  router.get("/api/terminal/:id/scrollback", (req, res) => {
    const term = getTerminal(req.params.id);
    if (!term) {
      res.status(404).json({ error: "Terminal not found" });
      return;
    }
    res.json({ data: term.getScrollback() });
  });

  return router;
}
