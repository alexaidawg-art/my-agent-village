import { afterEach, describe, expect, it, vi } from "vitest";
import {
  OPENROUTER_URL,
  allAgentModels,
  buildOpenRouterPayload,
  completeOpenRouter,
  modelForAgent,
  openRouterStatus,
  redactSecrets,
  resolveOpenRouterKey,
  testOpenRouterKey,
} from "../src/shared/openrouter";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("OpenRouter model routing", () => {
  it("selects the default model for every house", () => {
    const env = {};
    expect(modelForAgent("grok-bot", env)).toBe("x-ai/grok-4.3");
    expect(modelForAgent("project-zeus", env)).toBe("openai/gpt-4o-mini");
    expect(modelForAgent("gadget-grove", env)).toBe("meta-llama/llama-3.3-70b-instruct");
    expect(modelForAgent("kdp-ebooks", env)).toBe("google/gemini-3.5-flash");
    expect(modelForAgent("research", env)).toBe("perplexity/sonar");
    expect(modelForAgent("play-store", env)).toBe("anthropic/claude-sonnet-4.6");
    expect(modelForAgent("marketing", env)).toBe("openai/gpt-4o-mini");
  });

  it("honors per-agent environment overrides", () => {
    const env = {
      OPENROUTER_MODEL_ZEUS: "openai/gpt-4o",
      OPENROUTER_MODEL_GROK_BOT: "x-ai/grok-3",
      OPENROUTER_MODEL_MARKETING: "openai/gpt-4o-mini",
    };
    expect(modelForAgent("project-zeus", env)).toBe("openai/gpt-4o");
    expect(modelForAgent("grok-bot", env)).toBe("x-ai/grok-3");
    expect(modelForAgent("research", env)).toBe("perplexity/sonar");
    expect(allAgentModels(env)["project-zeus"]).toBe("openai/gpt-4o");
  });

  it("formats the OpenRouter chat payload", () => {
    expect(buildOpenRouterPayload("perplexity/sonar", "You are Perplexity.", "Scan the market")).toEqual({
      model: "perplexity/sonar",
      messages: [
        { role: "system", content: "You are Perplexity." },
        { role: "user", content: "Scan the market" },
      ],
      temperature: 0.4,
    });
  });

  it("posts the selected model to OpenRouter without exposing the key in the result", async () => {
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toBe(OPENROUTER_URL);
      const headers = init?.headers as Record<string, string>;
      expect(headers.Authorization).toBe("Bearer test-key");
      const body = JSON.parse(String(init?.body));
      expect(body.model).toBe("anthropic/claude-sonnet-4.6");
      expect(body.messages[1].content).toBe("Draft a Play Store listing");
      return new Response(JSON.stringify({ choices: [{ message: { content: "Store listing draft" } }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    const result = await completeOpenRouter({
      slug: "play-store",
      system: "You are Claude.",
      user: "Draft a Play Store listing",
      env: { OPENROUTER_API_KEY: "test-key" },
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(result).toEqual({ ok: true, text: "Store listing draft", model: "anthropic/claude-sonnet-4.6" });
    expect(JSON.stringify(result)).not.toContain("test-key");
  });

  it("falls back to local mode when OPENROUTER_API_KEY is unset", async () => {
    const status = openRouterStatus({});
    expect(status.enabled).toBe(false);
    expect(status.badge).toBe("Local mode · $0");
    const result = await completeOpenRouter({
      slug: "research",
      system: "sys",
      user: "hello",
      env: {},
      fetchImpl: vi.fn() as unknown as typeof fetch,
    });
    expect(result).toBeNull();
  });

  it("falls back cleanly when the OpenRouter request fails", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error("network down");
    });
    const result = await completeOpenRouter({
      slug: "marketing",
      system: "You are Zeely.",
      user: "Draft ad creatives",
      env: { OPENROUTER_API_KEY: "test-key" },
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result).toEqual({
      ok: false,
      reason: "could not reach OpenRouter",
      model: "openai/gpt-4o-mini",
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(openRouterStatus({ OPENROUTER_API_KEY: "test-key" }, true).badge).toBe(
      "Local mode · $0 · OpenRouter fallback",
    );
  });

  it("prefers a request header key over the environment key", async () => {
    expect(resolveOpenRouterKey("header-key", { OPENROUTER_API_KEY: "env-key" })).toBe("header-key");
    expect(resolveOpenRouterKey("", { OPENROUTER_API_KEY: "env-key" })).toBe("env-key");
    expect(resolveOpenRouterKey("", {})).toBe("");
    expect(openRouterStatus({}, false, "header-key").badge).toBe("OpenRouter Live");

    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      const headers = init?.headers as Record<string, string>;
      expect(headers.Authorization).toBe("Bearer header-key");
      return new Response(JSON.stringify({ choices: [{ message: { content: "from header" } }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    const result = await completeOpenRouter({
      slug: "research",
      system: "sys",
      user: "hello",
      env: { OPENROUTER_API_KEY: "env-key" },
      apiKey: "header-key",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result && "text" in result ? result.text : "").toBe("from header");
    expect(JSON.stringify(result)).not.toContain("header-key");
    expect(JSON.stringify(result)).not.toContain("env-key");
  });

  it("redacts keys from text and never returns them from a connection test", async () => {
    expect(redactSecrets("bad sk-or-v1-abc123 and header-key", "header-key")).toBe("bad [redacted] and [redacted]");
    const fetchImpl = vi.fn(async () => new Response("nope", { status: 401 }));
    const result = await testOpenRouterKey({
      apiKey: "sk-or-v1-secret",
      env: {},
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).not.toContain("sk-or-v1-secret");
    const missing = await testOpenRouterKey({ env: {} });
    expect(missing).toEqual({ ok: false, message: "No OpenRouter key is set." });
  });
});
