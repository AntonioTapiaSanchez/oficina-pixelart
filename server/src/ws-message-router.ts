export interface WSMessageHandlers {
  voice: (msg: Record<string, unknown>) => void;
}

export function routeWSMessage(
  raw: string | Buffer,
  handlers: WSMessageHandlers
): void {
  if (Buffer.isBuffer(raw)) return;
  try {
    const msg = JSON.parse(raw.toString());
    if (!msg?.type || typeof msg.type !== "string") return;
    if (msg.type.startsWith("voice:")) {
      handlers.voice(msg);
    }
  } catch {
    // Ignore malformed messages
  }
}
