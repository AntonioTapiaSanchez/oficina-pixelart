import { WebSocketServer, WebSocket } from "ws";
import type { Server } from "http";
import type { IncomingMessage } from "http";
import type { WSEvent } from "@oficina/shared";
import { getRestoreSnapshot } from "./session-store.js";
import { routeWSMessage } from "./ws-message-router.js";
import { writeTerminal, resizeTerminal } from "./pty-manager.js";
import { validateToken } from "./remote-auth.js";
import { parse as parseCookie } from "cookie";

let wss: WebSocketServer;

// Track which project path each WebSocket connection is subscribed to
const clientProjects = new Map<WebSocket, string | null>();

// Track authentication state per WebSocket connection
const clientAuth = new Map<WebSocket, { authenticated: boolean; sessionId?: string }>();

const LOCALHOST_ADDRS = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

function isLocalConnection(req: IncomingMessage): boolean {
  const addr = req.socket.remoteAddress ?? "";
  const hasCfHeader = !!req.headers["cf-connecting-ip"];
  return LOCALHOST_ADDRS.has(addr) && !hasCfHeader;
}

function isAuthenticated(ws: WebSocket): boolean {
  const auth = clientAuth.get(ws);
  return !!auth?.authenticated;
}

export function setupWebSocket(server: Server): void {
  wss = new WebSocketServer({ server, path: "/ws" });

  wss.on("connection", (ws, req) => {
    const local = isLocalConnection(req);

    if (local) {
      // Local connections are always authenticated
      clientAuth.set(ws, { authenticated: true });
    } else {
      // Remote: try cookie-based auth first
      let authenticated = false;
      let sessionId: string | undefined;

      if (req.headers.cookie) {
        try {
          const cookies = parseCookie(req.headers.cookie);
          const token = cookies["session-token"];
          if (token) {
            const session = validateToken(token);
            if (session) {
              authenticated = true;
              sessionId = session.id;
            }
          }
        } catch {
          // Malformed cookie — ignore
        }
      }

      clientAuth.set(ws, { authenticated, sessionId });

      if (!authenticated) {
        // Give client 5 seconds to send auth message
        const authTimeout = setTimeout(() => {
          const auth = clientAuth.get(ws);
          if (auth && !auth.authenticated) {
            ws.close(4001, "Authentication timeout");
            clientAuth.delete(ws);
          }
        }, 5000);

        // Store timeout so we can clear it on auth success
        (ws as any).__authTimeout = authTimeout;
      }
    }

    // Only proceed with project subscription and snapshot for authenticated clients
    if (isAuthenticated(ws)) {
      initializeConnection(ws, req);
    }

    (ws as any).voiceEnabled = false;

    ws.on("message", (data: Buffer | string, isBinary: boolean) => {
      const auth = clientAuth.get(ws);

      // Unauthenticated remote connection: only accept auth message
      if (!auth?.authenticated) {
        if (isBinary) return; // Ignore binary from unauthenticated clients

        const text = typeof data === "string" ? data : data.toString();
        try {
          const msg = JSON.parse(text);
          if (msg.type === "auth" && typeof msg.token === "string") {
            const session = validateToken(msg.token);
            if (session) {
              clientAuth.set(ws, { authenticated: true, sessionId: session.id });
              // Clear auth timeout
              if ((ws as any).__authTimeout) {
                clearTimeout((ws as any).__authTimeout);
                delete (ws as any).__authTimeout;
              }
              // Send acknowledgment
              ws.send(JSON.stringify({ type: "auth:ok" }));
              // Now initialize the connection
              initializeConnection(ws, req);
              return;
            }
          }
        } catch {
          // Malformed message
        }
        // Invalid auth attempt — close
        ws.close(4001, "Authentication failed");
        clientAuth.delete(ws);
        return;
      }

      // --- Authenticated: process normally ---

      // Binary frames = audio PCM chunks
      if (isBinary) {
        const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
        voiceMessageHandlers.onAudioChunk?.(ws, buf);
        return;
      }

      // Text frames = JSON messages
      const text = typeof data === "string" ? data : data.toString();
      try {
        const msg = JSON.parse(text);
        if (msg.type === "voice:enable") {
          (ws as any).voiceEnabled = true;
          return;
        }
        if (msg.type === "voice:disable") {
          (ws as any).voiceEnabled = false;
          return;
        }
        if (msg.type === "terminal:input") {
          writeTerminal(msg.terminalId as string, msg.data as string);
          return;
        }
        if (msg.type === "terminal:resize") {
          resizeTerminal(msg.terminalId as string, msg.cols as number, msg.rows as number);
          return;
        }
      } catch {}

      routeWSMessage(text, {
        voice: (msg) => voiceMessageHandlers.onVoiceMessage?.(ws, msg),
      });
    });

    ws.on("close", () => {
      // Clear auth timeout if pending
      if ((ws as any).__authTimeout) {
        clearTimeout((ws as any).__authTimeout);
      }
      clientProjects.delete(ws);
      clientAuth.delete(ws);
    });
  });

}

/** Initialize a newly authenticated connection: extract project, send snapshot */
function initializeConnection(ws: WebSocket, req: IncomingMessage): void {
  // Extract ?project= query param from the upgrade request URL
  let projectPath: string | null = null;
  if (req.url) {
    try {
      // req.url is a path + query, not a full URL — prepend a dummy base
      const parsed = new URL(req.url, "http://localhost");
      const p = parsed.searchParams.get("project");
      if (p) projectPath = decodeURIComponent(p);
    } catch {
      // Malformed URL — ignore, treat as unscoped
    }
  }
  clientProjects.set(ws, projectPath);

  // Send session restore snapshot to reconnecting client
  try {
    const snapshot = getRestoreSnapshot();
    const hasData = snapshot.cli.events.length > 0 || Object.keys(snapshot.agents).length > 0;
    if (hasData) {
      ws.send(JSON.stringify({ type: "session:restore", snapshot }));
    }
  } catch (err) {
    console.error("[ws] Failed to send restore snapshot:", err);
  }
}

/** Broadcast to ALL connected authenticated clients regardless of project subscription. */
export function broadcast(event: WSEvent): void {
  if (!wss) return;
  const data = JSON.stringify(event);
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN && isAuthenticated(client)) {
      client.send(data);
    }
  }
}

/**
 * Broadcast only to authenticated clients subscribed to a specific project, plus clients
 * with no project filter (legacy connections).
 */
export function broadcastTo(projectPath: string, event: WSEvent): void {
  if (!wss) return;
  const data = JSON.stringify(event);
  for (const client of wss.clients) {
    if (client.readyState !== WebSocket.OPEN) continue;
    if (!isAuthenticated(client)) continue;
    const subscribed = clientProjects.get(client);
    // Send if: client has no project filter OR client is subscribed to this project
    if (subscribed === null || subscribed === undefined || subscribed === projectPath) {
      client.send(data);
    }
  }
}

export const voiceMessageHandlers: {
  onAudioChunk?: (ws: WebSocket, data: Buffer) => void;
  onVoiceMessage?: (ws: WebSocket, msg: Record<string, unknown>) => void;
} = {};

export function broadcastBinary(data: Buffer, filter?: (ws: WebSocket) => boolean): void {
  if (!wss) return;
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      if (!filter || filter(client)) {
        client.send(data);
      }
    }
  }
}

/** Disconnect all WebSocket connections for a specific session */
export function disconnectSession(sessionId: string): void {
  for (const [ws, auth] of clientAuth.entries()) {
    if (auth.sessionId === sessionId) {
      try { ws.send(JSON.stringify({ type: "auth:revoked" })); } catch {}
      ws.close(4001, "Session revoked");
      clientAuth.delete(ws);
    }
  }
}

/** Disconnect all remote (session-based) WebSocket connections */
export function disconnectAllRemoteSessions(): void {
  for (const [ws, auth] of clientAuth.entries()) {
    if (auth.sessionId) {
      try { ws.send(JSON.stringify({ type: "auth:revoked" })); } catch {}
      ws.close(4001, "Session revoked");
      clientAuth.delete(ws);
    }
  }
}
