export const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";

export const DEFAULT_OPENROUTER_MODELS: Record<string, string> = {
  "grok-bot": "x-ai/grok-3-mini",
  "project-zeus": "openai/gpt-4o-mini",
  "gadget-grove": "meta-llama/llama-3.3-70b-instruct",
  "kdp-ebooks": "google/gemini-2.5-flash",
  research: "perplexity/sonar",
  "play-store": "anthropic/claude-3.7-sonnet",
  marketing: "openai/gpt-4o-mini",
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

export async function completeOpenRouter(options: {
  slug: string;
  system: string;
  user: string;
  env?: EnvMap;
  apiKey?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<{ text: string; model: string } | null> {
  const env = options.env ?? process.env;
  const key = resolveOpenRouterKey(options.apiKey, env);
  if (!key) return null;
  const model = modelForAgent(options.slug, env);
  const fetchImpl = options.fetchImpl ?? fetch;
  try {
    const res = await fetchImpl(OPENROUTER_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`,
        "HTTP-Referer": "https://my-agent-village.local",
        "X-Title": "My Agent Village",
      },
      body: JSON.stringify(buildOpenRouterPayload(model, options.system, options.user)),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const text = data.choices?.[0]?.message?.content?.trim();
    return text ? { text: redactSecrets(text, key), model } : null;
  } catch {
    return null;
  }
}

export async function testOpenRouterKey(options: {
  apiKey?: string | null;
  env?: EnvMap;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; message: string }> {
  const key = resolveOpenRouterKey(options.apiKey, options.env ?? process.env);
  if (!key) return { ok: false, message: "No OpenRouter key is set." };
  const fetchImpl = options.fetchImpl ?? fetch;
  try {
    const res = await fetchImpl("https://openrouter.ai/api/v1/auth/key", {
      method: "GET",
      headers: { Authorization: `Bearer ${key}` },
    });
    if (!res.ok) return { ok: false, message: "OpenRouter rejected this key." };
    return { ok: true, message: "OpenRouter connection works." };
  } catch {
    return { ok: false, message: "Could not reach OpenRouter." };
  }
}
