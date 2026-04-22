/**
 * Companion model warmup — avoids the "first request is slow" problem.
 *
 * LM Studio has two behaviours that cause cold-start latency:
 *   1. JIT Auto-Load: model loads on first request (~5-30s).
 *   2. JIT Auto-Unload: model unloads after ~5 minutes of inactivity.
 *
 * We address both from our side by:
 *   • Pre-warming on server boot — check if the model is already listed in
 *     /v1/models; if not, fire a tiny chat-completion to force JIT load.
 *   • Keep-alive every 4 minutes — just under the unload timeout so the
 *     model stays resident. Skipped when the companion was recently busy.
 *   • In-flight dedupe — if a warmup is already running, new callers share
 *     the same promise instead of piling up queued completions on LM Studio
 *     (which serializes them, compounding latency during a cold load).
 *   • Boot retry — if LM Studio isn't reachable when the app starts, we
 *     retry every 15s for the first 2 minutes before falling back to the
 *     regular 4-minute keep-alive cadence.
 *
 * The resulting state (modelLoaded) is exposed via /api/companion/status
 * and broadcast via WS (`companion:model-status`) so the UI can show an
 * accurate "model ready" indicator instead of a hardcoded label.
 */

import { chatCompletion, isLMStudioAvailable, listModelsWithState } from "../providers/lmstudio-provider.js";
import { isCompanionBusy } from "./companion-session.js";
import { buildCompanionSystemPrompt } from "./context-mirror.js";
import { broadcast } from "../ws.js";

const MODEL_ID = process.env.COMPANION_MODEL_ID ?? "qwen3-30b-a3b-instruct-2507-mlx";
// Slightly under LM Studio's default 5-minute JIT Auto-Unload.
const KEEP_ALIVE_INTERVAL_MS = 4 * 60 * 1000;
// Only warm if at least this long has passed since last companion activity
// (no point pinging if the user just chatted).
const MIN_IDLE_BEFORE_PING_MS = 3 * 60 * 1000;
// Boot retry: if LM Studio isn't reachable yet when the app starts, poll
// on this cadence before giving up and letting the keepalive take over.
const BOOT_RETRY_INTERVAL_MS = 15 * 1000;
const BOOT_RETRY_WINDOW_MS = 2 * 60 * 1000;

let keepAliveTimer: NodeJS.Timeout | null = null;
let lastWarmAt = 0;
let lastKnownBusy = false;
let inflight: Promise<void> | null = null;
let modelLoaded = false;
let lmStudioAvailable = false;

export interface CompanionModelStatus {
  modelId: string;
  modelLoaded: boolean;
  lmStudioAvailable: boolean;
}

export function getCompanionModelStatus(): CompanionModelStatus {
  return {
    modelId: MODEL_ID,
    modelLoaded,
    lmStudioAvailable,
  };
}

function setModelLoaded(loaded: boolean, available: boolean): void {
  const changed = loaded !== modelLoaded || available !== lmStudioAvailable;
  modelLoaded = loaded;
  lmStudioAvailable = available;
  if (changed) {
    broadcast({
      type: "companion:model-status",
      modelId: MODEL_ID,
      modelLoaded,
      lmStudioAvailable,
    } as any);
  }
}

async function runWarmup(reason: "boot" | "keepalive" | "manual"): Promise<void> {
  const available = await isLMStudioAvailable();
  if (!available) {
    setModelLoaded(false, false);
    console.log(`[warmup:${reason}] LM Studio no disponible — skip`);
    return;
  }

  // Probe load state (informational + drives the "listo / cargando" pill).
  // The OpenAI-compatible /v1/models can list a JIT-unloaded model, so we
  // use LM Studio's native /api/v0/models which exposes `state`.
  let loadedInStudio = false;
  try {
    const models = await listModelsWithState();
    const entry = models.find((m) => m.id === MODEL_ID);
    loadedInStudio = entry?.state === "loaded";
    if (entry && !loadedInStudio) {
      console.log(`[warmup:${reason}] modelo conocido pero state=${entry.state}`);
    } else if (!entry) {
      console.log(`[warmup:${reason}] ${MODEL_ID} no está listado`);
    }
  } catch (err) {
    console.warn(`[warmup:${reason}] listModelsWithState failed:`, (err as Error).message);
  }

  // Skip only if the model is already loaded AND we've already primed the
  // prefix cache this session. Otherwise fire the full warmup — with the
  // real system prompt — so LM Studio's prefix KV cache gets populated.
  // That's the actual source of "first message is slow": processing the
  // full system prompt (several thousand tokens with persona + memory +
  // workspace context) from scratch. Subsequent messages reuse the prefix
  // KV and feel fast.
  if (loadedInStudio && lastWarmAt > 0) {
    setModelLoaded(true, true);
    console.log(`[warmup:${reason}] modelo cargado y cache caliente — skip`);
    return;
  }

  let systemPrompt = "";
  try {
    systemPrompt = await buildCompanionSystemPrompt();
  } catch (err) {
    console.warn(`[warmup:${reason}] buildCompanionSystemPrompt failed:`, (err as Error).message);
  }

  const startedAt = Date.now();
  try {
    await chatCompletion({
      model: MODEL_ID,
      messages: systemPrompt
        ? [{ role: "system", content: systemPrompt }, { role: "user", content: "ping" }]
        : [{ role: "user", content: "ping" }],
      maxTokens: 1,
      temperature: 0,
    });
    const tookMs = Date.now() - startedAt;
    lastWarmAt = Date.now();
    setModelLoaded(true, true);
    console.log(`[warmup:${reason}] OK en ${tookMs}ms (system prompt ${systemPrompt.length} chars)`);
  } catch (err) {
    // Don't crash on warmup failures — the user can still use the companion
    // once LM Studio is reachable again. Just log.
    setModelLoaded(loadedInStudio, true);
    console.warn(`[warmup:${reason}] failed:`, (err as Error).message);
  }
}

/** Dedupe wrapper: if a warmup is in flight, share its promise. */
function fireWarmupRequest(reason: "boot" | "keepalive" | "manual"): Promise<void> {
  if (inflight) return inflight;
  inflight = runWarmup(reason).finally(() => {
    inflight = null;
  });
  return inflight;
}

async function bootRetryLoop(): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < BOOT_RETRY_WINDOW_MS) {
    if (await isLMStudioAvailable()) {
      await fireWarmupRequest("boot");
      return;
    }
    setModelLoaded(false, false);
    await new Promise((r) => setTimeout(r, BOOT_RETRY_INTERVAL_MS));
  }
  // Still not available after the window — keepalive will keep trying.
  console.log(`[warmup:boot] LM Studio no disponible tras ${BOOT_RETRY_WINDOW_MS / 1000}s — delego al keepalive`);
}

/**
 * Called once on server boot. Returns immediately — the warmup runs in the
 * background so we don't block the server starting up.
 */
export function startCompanionWarmup(): void {
  // Initial warm with boot-retry — covers the case where the user launches
  // oficina before LM Studio is fully up.
  bootRetryLoop().catch(() => { /* logged inside */ });

  // Periodic keep-alive. Skip if companion is actively busy or was recently.
  if (keepAliveTimer) clearInterval(keepAliveTimer);
  keepAliveTimer = setInterval(() => {
    const busy = isCompanionBusy();
    if (busy) {
      lastKnownBusy = true;
      return;
    }
    // If we just finished a turn, don't ping immediately — the cache is
    // already warm. Wait until MIN_IDLE passes before pinging again.
    if (lastKnownBusy) {
      lastKnownBusy = false;
      lastWarmAt = Date.now();
      return;
    }
    if (Date.now() - lastWarmAt < MIN_IDLE_BEFORE_PING_MS) return;
    fireWarmupRequest("keepalive").catch(() => { /* logged inside */ });
  }, KEEP_ALIVE_INTERVAL_MS);
}

/** Manual trigger, e.g. from the UI when the user opens the companion chat
 *  (so the first real message doesn't have to eat the load cost). */
export async function warmupNow(): Promise<{ ok: boolean; tookMs: number; available: boolean; modelLoaded: boolean }> {
  const started = Date.now();
  await fireWarmupRequest("manual");
  return {
    ok: modelLoaded,
    tookMs: Date.now() - started,
    available: lmStudioAvailable,
    modelLoaded,
  };
}

export function stopCompanionWarmup(): void {
  if (keepAliveTimer) {
    clearInterval(keepAliveTimer);
    keepAliveTimer = null;
  }
}
