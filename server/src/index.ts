import express from "express";
import { createServer } from "http";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { existsSync } from "fs";
import { SERVER_HOST, SERVER_PORT } from "@oficina/shared";
import { createRoutes } from "./routes.js";
import { setupWebSocket } from "./ws.js";
import { initVoiceManager } from "./voice-manager.js";
import { createVoiceRoutes } from "./voice-routes.js";
import { registerShutdownHandlers } from "./tunnel-manager.js";
import { remoteAuthMiddleware } from "./auth-middleware.js";
import { authRouter } from "./auth-routes.js";
import { setAlertCallback } from "./remote-auth.js";
import { broadcast } from "./ws.js";
import cookieParser from "cookie-parser";
import { getTunnelStatus } from "./tunnel-manager.js";

// Prevent EPIPE crashes when running as Tauri sidecar
process.on("uncaughtException", (err: NodeJS.ErrnoException) => {
  if (err.code === "EPIPE") return;
  console.error("[oficina] Uncaught exception:", err);
});
process.on("unhandledRejection", (reason) => {
  console.error("[oficina] Unhandled rejection:", reason);
});

const app = express();

// CORS — dynamic origin based on tunnel status
app.use((_req, res, next) => {
  const origin = _req.headers.origin || "";
  const tunnel = getTunnelStatus();
  const allowedOrigins = new Set([
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    `http://localhost:${SERVER_PORT}`,
    `http://127.0.0.1:${SERVER_PORT}`,
  ]);
  if (tunnel.active && tunnel.url) {
    allowedOrigins.add(tunnel.url);
  }
  if (origin && allowedOrigins.has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
  }
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Access-Control-Allow-Credentials", "true");
  if (_req.method === "OPTIONS") {
    res.sendStatus(204);
    return;
  }
  next();
});

app.use(express.json());
app.use(cookieParser());

// Serve static client files BEFORE auth middleware — the SPA must load
// so remote users can see the login screen. API endpoints are protected by auth.
const __dirname = dirname(fileURLToPath(import.meta.url));
let clientDist: string | undefined;

// 1. Tauri sidecar bundles client-dist alongside server
if (process.env.TAURI_SIDECAR) {
  const candidate = join(__dirname, "client-dist");
  if (existsSync(join(candidate, "index.html"))) {
    clientDist = candidate;
  }
}
// 2. Dev/tunnel mode — use client/dist from project root
if (!clientDist) {
  const candidate = join(__dirname, "..", "..", "client", "dist");
  if (existsSync(join(candidate, "index.html"))) {
    clientDist = candidate;
  }
}
if (clientDist) {
  console.log(`[oficina] Serving static files from ${clientDist}`);
  app.use(express.static(clientDist));
}

// Auth routes (public: /auth/verify, /auth/status) — before auth middleware
app.use("/auth", authRouter);

// Auth middleware — protects all API endpoints below
app.use(remoteAuthMiddleware);

app.use(createRoutes());
app.use(createVoiceRoutes());

// SPA fallback — serves index.html for all non-API routes
// No auth needed: the React app handles showing login screen for unauthenticated remote users
if (clientDist) {
  app.get("/{*path}", (_req, res) => {
    res.sendFile(join(clientDist!, "index.html"));
  });
}

const server = createServer(app);
setupWebSocket(server);

setAlertCallback(() => {
  broadcast({
    type: "remote:session_alert",
    message: "Llevas varias horas con sesiones remotas activas. Considera regenerar el codigo.",
  } as any);
});

server.listen(SERVER_PORT, () => {
  console.log(
    `[oficina] Server running at http://${SERVER_HOST}:${SERVER_PORT}`,
  );
  console.log(
    `[oficina] WebSocket at ws://${SERVER_HOST}:${SERVER_PORT}/ws`,
  );
  initVoiceManager().catch((err) =>
    console.error("[voice] Init failed:", err)
  );
  registerShutdownHandlers();
});
