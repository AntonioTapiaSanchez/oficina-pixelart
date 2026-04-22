/**
 * LM Studio provider — HTTP client for the OpenAI-compatible API exposed by LM Studio
 * at http://127.0.0.1:1234 by default. Used by the local companion (Gemma 4 26B A4B)
 * and any other agent that opts into a local backend.
 *
 * Key traits:
 *  - Reasoning models (Gemma 4) emit `reasoning_content` separately from `content`.
 *  - Tool calling follows the OpenAI function-calling schema.
 *  - Default `max_tokens` is generous (800) to accommodate reasoning budget.
 */

const DEFAULT_BASE_URL = process.env.LMSTUDIO_BASE_URL ?? "http://127.0.0.1:1234";
const DEFAULT_HEALTH_TIMEOUT_MS = 2000;

export interface LMStudioConfig {
  baseUrl?: string;
  timeoutMs?: number;
}

export interface LMStudioModel {
  id: string;
  object: string;
  owned_by: string;
}

export interface LMStudioToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

/**
 * Multimodal content part — follows the OpenAI Chat Completions schema so
 * LM Studio (and any compatible backend) can consume images alongside text.
 */
export type LMStudioContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string; detail?: "auto" | "low" | "high" } };

export interface LMStudioMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | LMStudioContentPart[] | null;
  name?: string;
  tool_calls?: LMStudioToolCall[];
  tool_call_id?: string;
}

export interface LMStudioTool {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface ChatCompletionParams {
  model: string;
  messages: LMStudioMessage[];
  tools?: LMStudioTool[];
  toolChoice?: "auto" | "none" | "required";
  temperature?: number;
  /** Nucleus sampling cutoff. Qwen3 recommends 0.8; GPT-style models default 1.0. */
  topP?: number;
  /** Repetition guard. Qwen3 recommends 1.0 to avoid looping the same tool/phrase. */
  presencePenalty?: number;
  maxTokens?: number;
  signal?: AbortSignal;
}

export interface ChatCompletionUsage {
  promptTokens: number;
  completionTokens: number;
  reasoningTokens: number;
  totalTokens: number;
}

export type FinishReason = "stop" | "length" | "tool_calls" | "content_filter" | null;

export interface ChatCompletionResult {
  content: string;
  reasoning: string;
  toolCalls: LMStudioToolCall[];
  finishReason: FinishReason;
  usage: ChatCompletionUsage;
  model: string;
  raw: unknown;
}

export interface StreamDelta {
  content?: string;
  reasoning?: string;
  toolCallDelta?: { index: number; id?: string; name?: string; argumentsFragment?: string };
  finishReason?: FinishReason;
}

function resolveBaseUrl(cfg?: LMStudioConfig): string {
  return (cfg?.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, "");
}

/** Quick health probe — returns true only if /v1/models responds within timeout. */
export async function isLMStudioAvailable(cfg?: LMStudioConfig): Promise<boolean> {
  const url = `${resolveBaseUrl(cfg)}/v1/models`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), cfg?.timeoutMs ?? DEFAULT_HEALTH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

/** Lists models currently loaded in LM Studio. */
export async function listLocalModels(cfg?: LMStudioConfig): Promise<LMStudioModel[]> {
  const url = `${resolveBaseUrl(cfg)}/v1/models`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), cfg?.timeoutMs ?? DEFAULT_HEALTH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`LM Studio /v1/models returned ${res.status}`);
    const data = (await res.json()) as { data?: LMStudioModel[] };
    return data.data ?? [];
  } finally {
    clearTimeout(timeout);
  }
}

export interface LMStudioModelDetail {
  id: string;
  /** "loaded" when the model is resident in memory and ready to serve; "not-loaded"
   *  when LM Studio knows about the model but hasn't loaded it into memory yet
   *  (JIT Auto-Unload leaves the record but evicts the weights). */
  state: "loaded" | "not-loaded" | string;
  type?: string;
}

/** Lists every model LM Studio knows about, with its load state. Uses the
 *  native /api/v0/models endpoint — the OpenAI-compatible /v1/models does
 *  not expose load state reliably across LM Studio versions. */
export async function listModelsWithState(cfg?: LMStudioConfig): Promise<LMStudioModelDetail[]> {
  const url = `${resolveBaseUrl(cfg)}/api/v0/models`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), cfg?.timeoutMs ?? DEFAULT_HEALTH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`LM Studio /api/v0/models returned ${res.status}`);
    const data = (await res.json()) as { data?: LMStudioModelDetail[] };
    return data.data ?? [];
  } finally {
    clearTimeout(timeout);
  }
}

function buildRequestBody(params: ChatCompletionParams, stream: boolean): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: params.model,
    messages: params.messages,
    temperature: params.temperature ?? 0.3,
    stream,
  };
  if (typeof params.topP === "number") body.top_p = params.topP;
  if (typeof params.presencePenalty === "number") body.presence_penalty = params.presencePenalty;
  // Only include max_tokens when the caller explicitly sets it. Leaving it
  // out lets LM Studio (or any OpenAI-compatible backend) use whatever the
  // loaded model supports as its natural output cap.
  if (typeof params.maxTokens === "number" && params.maxTokens > 0) {
    body.max_tokens = params.maxTokens;
  }
  if (params.tools && params.tools.length > 0) {
    body.tools = params.tools;
    body.tool_choice = params.toolChoice ?? "auto";
  }
  return body;
}

/** Synchronous chat completion. Returns the whole response once generation finishes. */
export async function chatCompletion(
  params: ChatCompletionParams,
  cfg?: LMStudioConfig,
): Promise<ChatCompletionResult> {
  const url = `${resolveBaseUrl(cfg)}/v1/chat/completions`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(buildRequestBody(params, false)),
    signal: params.signal,
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`LM Studio completion failed: ${res.status} ${text}`);
  }

  const data = (await res.json()) as LMStudioCompletionResponse;
  const choice = data.choices?.[0];
  const message = choice?.message;

  const usageRaw = data.usage ?? {};
  const usage: ChatCompletionUsage = {
    promptTokens: usageRaw.prompt_tokens ?? 0,
    completionTokens: usageRaw.completion_tokens ?? 0,
    reasoningTokens: usageRaw.completion_tokens_details?.reasoning_tokens ?? 0,
    totalTokens: usageRaw.total_tokens ?? 0,
  };

  return {
    content: message?.content ?? "",
    reasoning: message?.reasoning_content ?? "",
    toolCalls: message?.tool_calls ?? [],
    finishReason: (choice?.finish_reason ?? null) as FinishReason,
    usage,
    model: data.model ?? params.model,
    raw: data,
  };
}

/** Streaming chat completion. Yields deltas until the stream closes. */
export async function* streamChatCompletion(
  params: ChatCompletionParams,
  cfg?: LMStudioConfig,
): AsyncGenerator<StreamDelta, void, unknown> {
  const url = `${resolveBaseUrl(cfg)}/v1/chat/completions`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
    body: JSON.stringify(buildRequestBody(params, true)),
    signal: params.signal,
  });

  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => "");
    throw new Error(`LM Studio stream failed: ${res.status} ${text}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const payload = trimmed.slice(5).trim();
      if (payload === "[DONE]") return;

      let event: LMStudioStreamChunk;
      try {
        event = JSON.parse(payload) as LMStudioStreamChunk;
      } catch {
        continue;
      }

      const delta = event.choices?.[0]?.delta;
      const finishReason = event.choices?.[0]?.finish_reason ?? undefined;

      if (!delta && !finishReason) continue;

      if (delta?.content) yield { content: delta.content };
      if (delta?.reasoning_content) yield { reasoning: delta.reasoning_content };
      if (delta?.tool_calls) {
        for (const tc of delta.tool_calls) {
          yield {
            toolCallDelta: {
              index: tc.index,
              id: tc.id,
              name: tc.function?.name,
              argumentsFragment: tc.function?.arguments,
            },
          };
        }
      }
      if (finishReason) yield { finishReason: finishReason as FinishReason };
    }
  }
}

// ─── Internal response shapes ────────────────────────────

interface LMStudioCompletionResponse {
  id: string;
  model: string;
  choices: Array<{
    index: number;
    message: {
      role: string;
      content: string | null;
      reasoning_content?: string;
      tool_calls?: LMStudioToolCall[];
    };
    finish_reason: string | null;
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
    completion_tokens_details?: { reasoning_tokens?: number };
  };
}

interface LMStudioStreamChunk {
  id?: string;
  model?: string;
  choices?: Array<{
    index: number;
    delta?: {
      role?: string;
      content?: string;
      reasoning_content?: string;
      tool_calls?: Array<{
        index: number;
        id?: string;
        type?: "function";
        function?: { name?: string; arguments?: string };
      }>;
    };
    finish_reason?: string | null;
  }>;
}
