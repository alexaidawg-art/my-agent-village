export const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";

export const DEFAULT_OPENROUTER_MODELS: Record<string, string> = {
  "grok-bot": "x-ai/grok-4.3",
  "project-zeus": "openai/gpt-4o-mini",
  "gadget-grove": "meta-llama/llama-3.3-70b-instruct",
  "kdp-ebooks": "google/gemini-3.5-flash",
  research: "perplexity/sonar",
  "play-store": "anthropic/claude-sonnet-4.6",
  marketing: "openai/gpt-4o-mini",
};

export const OPENROUTER_MODEL_LABELS: Record<string, string> = {
  "grok-bot": "Grok Bot",
  "project-zeus": "ChatGPT · Project Zeus",
  "gadget-grove": "Meta AI · Gadget Grove",
  "kdp-ebooks": "Gemini · KDP / Canva Ebooks",
  research: "Perplexity · Research",
  "play-store": "Claude · Play Store Games",
  marketing: "Zeely · Marketing",
};

export const OPENROUTER_MODEL_ENV: Record<string, string> = {
  "grok-bot": "OPENROUTER_MODEL_GROK_BOT",
  "project-zeus": "OPENROUTER_MODEL_ZEUS",
  "gadget-grove": "OPENROUTER_MODEL_GADGET",
  "kdp-ebooks": "OPENROUTER_MODEL_KDP",
  research: "OPENROUTER_MODEL_RESEARCH",
  "play-store": "OPENROUTER_MODEL_PLAY",
  marketing: "OPENROUTER_MODEL_MARKETING",
};

export interface OpenRouterMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface OpenRouterPayload {
  model: string;
  messages: OpenRouterMessage[];
  temperature: number;
}

export interface LlmStatus {
  enabled: boolean;
  provider: string;
  badge: string;
  fallback: boolean;
  models: Record<string, string>;
}

type EnvMap = Record<string, string | undefined>;

export function resolveOpenRouterKey(headerKey?: string | null, env: EnvMap = process.env): string {
  const fromHeader = headerKey?.trim() ?? "";
  if (fromHeader) return fromHeader;
  return env.OPENROUTER_API_KEY?.trim() ?? "";
}

export function openRouterKeyPresent(env: EnvMap = process.env, headerKey?: string | null): boolean {
  return Boolean(resolveOpenRouterKey(headerKey, env));
}

export function redactSecrets(text: string, key?: string): string {
  let out = text;
  if (key) out = out.split(key).join("[redacted]");
  return out.replace(/sk-or-v1-[A-Za-z0-9_-]+/g, "[redacted]");
}

export function modelForAgent(slug: string, env: EnvMap = process.env): string {
  const envName = OPENROUTER_MODEL_ENV[slug];
  const override = envName ? env[envName]?.trim() : "";
  if (override) return override;
  return DEFAULT_OPENROUTER_MODELS[slug] ?? DEFAULT_OPENROUTER_MODELS["grok-bot"];
}

export function allAgentModels(env: EnvMap = process.env): Record<string, string> {
  return Object.fromEntries(Object.keys(DEFAULT_OPENROUTER_MODELS).map((slug) => [slug, modelForAgent(slug, env)]));
}

export function buildOpenRouterPayload(model: string, system: string, user: string): OpenRouterPayload {
  return {
    model,
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    temperature: 0.4,
  };
}

export function localStatus(fallback = false): LlmStatus {
  return {
    enabled: false,
    provider: "local",
    badge: fallback ? "Local mode · $0 · OpenRouter fallback" : "Local mode · $0",
    fallback,
    models: {},
  };
}

export function openRouterStatus(env: EnvMap = process.env, fallback = false, headerKey?: string | null): LlmStatus {
  if (!openRouterKeyPresent(env, headerKey) || fallback) {
    return localStatus(fallback && openRouterKeyPresent(env, headerKey));
  }
  return {
    enabled: true,
    provider: "openrouter",
    badge: "OpenRouter Live",
    fallback: false,
    models: allAgentModels(env),
  };
}

export interface OpenRouterSuccess {
  ok: true;
  text: string;
  model: string;
}

export interface OpenRouterFailure {
  ok: false;
  reason: string;
  model: string;
}

export type OpenRouterResult = OpenRouterSuccess | OpenRouterFailure;

const OPENROUTER_TIMEOUT_MS = 12_000;

function readableOpenRouterReason(status: number, body: string, key: string): string {
  let detail = "";
  try {
    const parsed = JSON.parse(body) as { error?: { message?: string } | string; message?: string };
    if (typeof parsed.error === "string") detail = parsed.error;
    else detail = parsed.error?.message || parsed.message || "";
  } catch {
    detail = body.slice(0, 180);
  }
  const clean = redactSecrets(detail.replace(/\s+/g, " ").trim(), key);
  if (status === 401 || status === 403) return clean || "OpenRouter rejected this key";
  if (status === 404) return clean || "that model ID is not available";
  if (status === 429) return clean || "rate limit";
  if (status >= 500) return clean ? `OpenRouter ${status}: ${clean}` : `OpenRouter ${status}`;
  return clean ? `OpenRouter ${status}: ${clean}` : `OpenRouter ${status}`;
}

const FALLBACK_OPENROUTER_MODEL = "openai/gpt-4o-mini";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function completeOpenRouterOnce(options: {
  model: string;
  system: string;
  user: string;
  key: string;
  fetchImpl: typeof fetch;
  timeoutMs: number;
}): Promise<OpenRouterResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs);
  try {
    const res = await options.fetchImpl(OPENROUTER_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${options.key}`,
        "HTTP-Referer": "https://my-agent-village.local",
        "X-Title": "My Agent Village",
      },
      body: JSON.stringify(buildOpenRouterPayload(options.model, options.system, options.user)),
      signal: controller.signal,
    });
    const raw = await res.text();
    if (!res.ok) {
      return { ok: false, reason: readableOpenRouterReason(res.status, raw, options.key), model: options.model };
    }
    let data: { choices?: { message?: { content?: string } }[] } = {};
    try {
      data = JSON.parse(raw) as { choices?: { message?: { content?: string } }[] };
    } catch {
      return { ok: false, reason: "OpenRouter returned an unreadable reply", model: options.model };
    }
    const text = data.choices?.[0]?.message?.content?.trim();
    if (!text) return { ok: false, reason: "the live model returned an empty reply", model: options.model };
    return { ok: true, text: redactSecrets(text, options.key), model: options.model };
  } catch (err) {
    const aborted = err instanceof Error && (err.name === "AbortError" || /abort/i.test(err.message));
    return { ok: false, reason: aborted ? "OpenRouter timeout" : "could not reach OpenRouter", model: options.model };
  } finally {
    clearTimeout(timer);
  }
}

function shouldRetry(result: OpenRouterResult): boolean {
  if (result.ok) return false;
  return /OpenRouter 5\d\d|timeout|could not reach OpenRouter|unreadable/i.test(result.reason);
}

export async function completeOpenRouter(options: {
  slug: string;
  system: string;
  user: string;
  env?: EnvMap;
  apiKey?: string | null;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<OpenRouterResult | null> {
  const env = options.env ?? process.env;
  const key = resolveOpenRouterKey(options.apiKey, env);
  if (!key) return null;
  const model = modelForAgent(options.slug, env);
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? OPENROUTER_TIMEOUT_MS;
  const first = await completeOpenRouterOnce({ model, system: options.system, user: options.user, key, fetchImpl, timeoutMs });
  if (first.ok) return first;
  let latest: OpenRouterFailure = first;
  if (shouldRetry(first)) {
    await sleep(500);
    const retried = await completeOpenRouterOnce({ model, system: options.system, user: options.user, key, fetchImpl, timeoutMs });
    if (retried.ok) return retried;
    latest = retried;
  }
  if (model !== FALLBACK_OPENROUTER_MODEL && shouldRetry(latest)) {
    const fallback = await completeOpenRouterOnce({
      model: FALLBACK_OPENROUTER_MODEL,
      system: options.system,
      user: options.user,
      key,
      fetchImpl,
      timeoutMs,
    });
    if (fallback.ok) return fallback;
    return { ok: false, reason: `${latest.reason}; fallback ${fallback.reason}`, model };
  }
  return latest;
}

export async function testOpenRouterKey(options: {
  apiKey?: string | null;
  env?: EnvMap;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; message: string }> {
  const key = resolveOpenRouterKey(options.apiKey, options.env ?? process.env);
  if (!key) return { ok: false, message: "No OpenRouter key is set." };
  const fetchImpl = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const res = await fetchImpl("https://openrouter.ai/api/v1/auth/key", {
      method: "GET",
      headers: { Authorization: `Bearer ${key}` },
      signal: controller.signal,
    });
    const raw = await res.text();
    if (!res.ok) {
      let detail = "";
      try {
        const parsed = JSON.parse(raw) as { error?: { message?: string } | string; message?: string };
        detail = typeof parsed.error === "string" ? parsed.error : parsed.error?.message || parsed.message || "";
      } catch {
        detail = raw.slice(0, 180);
      }
      const clean = redactSecrets(detail.replace(/\s+/g, " ").trim(), key);
      return { ok: false, message: clean || `OpenRouter rejected this key (HTTP ${res.status}).` };
    }
    return { ok: true, message: "OpenRouter connection works." };
  } catch (err) {
    const aborted = err instanceof Error && (err.name === "AbortError" || /abort/i.test(err.message));
    return { ok: false, message: aborted ? "OpenRouter connection timed out." : "Could not reach OpenRouter." };
  } finally {
    clearTimeout(timer);
  }
}
