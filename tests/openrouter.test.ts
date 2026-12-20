import { afterEach, describe, expect, it, vi } from "vitest";
import {
  OPENROUTER_URL,
  allAgentModels,
  buildOpenRouterPayload,
  completeOpenRouter,
  modelForAgent,
  openRouterStatus,
} from "../src/shared/openrouter";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("OpenRouter model routing", () => {
  it("selects the default model for every house", () => {
    const env = {};
    expect(modelForAgent("grok-bot", env)).toBe("x-ai/grok-3-mini");
    expect(modelForAgent("project-zeus", env)).toBe("openai/gpt-4o-mini");
    expect(modelForAgent("gadget-grove", env)).toBe("meta-llama/llama-3.3-70b-instruct");
    expect(modelForAgent("kdp-ebooks", env)).toBe("google/gemini-2.5-flash");
    expect(modelForAgent("research", env)).toBe("perplexity/sonar");
    expect(modelForAgent("play-store", env)).toBe("anthropic/claude-3.7-sonnet");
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
      expect(body.model).toBe("anthropic/claude-3.7-sonnet");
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

    expect(result).toEqual({ text: "Store listing draft", model: "anthropic/claude-3.7-sonnet" });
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
    expect(result).toBeNull();
    expect(openRouterStatus({ OPENROUTER_API_KEY: "test-key" }, true).badge).toBe(
      "Local mode · $0 · OpenRouter fallback",
    );
  });
});
