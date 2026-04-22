import { SERVER_PORT } from "@oficina/shared";

/**
 * Returns the base URL for API calls.
 * - Dev (Vite :5173): empty string — Vite proxy forwards /api/* to :4800
 * - Tunnel / production (served from :4800): empty string — same origin
 * - Tauri: empty string — sidecar serves everything from :4800
 *
 * We always use relative URLs so CORS and tunnel work seamlessly.
 * The only exception is when window.location.port differs from SERVER_PORT
 * AND there's no Vite proxy (shouldn't happen in normal setups).
 */
export function apiBase(): string {
  return "";
}
