import { afterEach, describe, expect, it, vi } from "vitest";
import { assignDirector, fallbackNotice, liveBadge, looksLikeTask, taskStatusLabel, withFallbackNotice } from "../src/shared/delegation";
import { completeOpenRouter, modelForAgent } from "../src/shared/openrouter";
import { DIRECTORS, GROK_BOT } from "../src/shared/org";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("delegation and live reporting", () => {
  it("lets Grok Bot auto-route a Town Hall assignment", () => {
    expect(looksLikeTask("delegate competitor pricing to Research")).toBe(true);
    expect(assignDirector("delegate competitor pricing to Research").slug).toBe("research");
    expect(looksLikeTask("have ChatGPT write a Zeus script")).toBe(true);
    expect(assignDirector("have ChatGPT write a Zeus script").slug).toBe("project-zeus");
    expect(looksLikeTask("assign Meta AI to Gadget Grove ad ideas")).toBe(true);
    expect(assignDirector("assign Meta AI to Gadget Grove ad ideas").slug).toBe("gadget-grove");
  });

  it("does not treat small talk as a delegated task", () => {
    expect(looksLikeTask("hello")).toBe(false);
    expect(looksLikeTask("thanks")).toBe(false);
  });

  it("honors a manual director pick over auto routing", () => {
    const research = DIRECTORS.find((d) => d.slug === "research")!;
    const marketing = DIRECTORS.find((d) => d.slug === "marketing")!;
    expect(assignDirector("Draft a Shopify listing", research.id).slug).toBe("research");
    expect(assignDirector("Draft a Shopify listing", "auto").slug).toBe("gadget-grove");
    expect(assignDirector("Need a first brief", marketing.slug).directorName).toBe("Zeely");
  });

  it("labels task progress and live versus local badges", () => {
    expect(taskStatusLabel("assigned")).toBe("Assigned");
    expect(taskStatusLabel("working")).toBe("Working");
    expect(taskStatusLabel("done")).toBe("Done");
    expect(taskStatusLabel("review")).toBe("Done");
    expect(liveBadge("openai/gpt-4o-mini", "openrouter")).toBe("Live · openai/gpt-4o-mini");
    expect(liveBadge("local-village", "local")).toBe("Local mode");
    expect(fallbackNotice("rate limit")).toBe("OpenRouter fallback: rate limit");
    expect(withFallbackNotice("Local brief", "timeout")).toContain("OpenRouter fallback: timeout");
  });

  it("runs a live OpenRouter To-do completion against the assigned director model", async () => {
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      expect(body.model).toBe(modelForAgent("research"));
      expect(String(body.messages[0].content)).toContain("Research");
      return new Response(JSON.stringify({ choices: [{ message: { content: "Cited market brief" } }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    const routed = assignDirector("Research competitor pricing and write a brief", "auto");
    expect(routed.slug).toBe("research");
    const result = await completeOpenRouter({
      slug: routed.slug,
      system: "You are Perplexity. Research director.",
      user: "Research competitor pricing and write a brief",
      env: { OPENROUTER_API_KEY: "test-key" },
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result).toEqual({ ok: true, text: "Cited market brief", model: "perplexity/sonar" });
  });

  it("runs Town Hall Grok Bot delegation on the live Chief of Staff model, then the director model", async () => {
    const models: string[] = [];
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      models.push(body.model);
      return new Response(JSON.stringify({ choices: [{ message: { content: `reply from ${body.model}` } }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    const message = "have ChatGPT write a Zeus script";
    expect(looksLikeTask(message)).toBe(true);
    const grok = await completeOpenRouter({
      slug: GROK_BOT.slug,
      system: "You are Grok Bot.",
      user: message,
      env: { OPENROUTER_API_KEY: "test-key" },
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const assigned = assignDirector(message);
    const director = await completeOpenRouter({
      slug: assigned.slug,
      system: "You are ChatGPT.",
      user: message,
      env: { OPENROUTER_API_KEY: "test-key" },
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(assigned.slug).toBe("project-zeus");
    expect(grok).toMatchObject({ ok: true, model: "x-ai/grok-4.3" });
    expect(director).toMatchObject({ ok: true, model: "openai/gpt-4o-mini" });
    expect(models).toEqual(["x-ai/grok-4.3", "openai/gpt-4o-mini"]);
  });

  it("collects Everyone meeting replies from Grok Bot and every director model", async () => {
    const seen: string[] = [];
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      seen.push(body.model);
      return new Response(JSON.stringify({ choices: [{ message: { content: `${body.model} here` } }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    const speakers = [GROK_BOT, ...DIRECTORS];
    const replies = [];
    for (const speaker of speakers) {
      replies.push(
        await completeOpenRouter({
          slug: speaker.slug,
          system: speaker.name,
          user: "Status check",
          env: { OPENROUTER_API_KEY: "test-key" },
          fetchImpl: fetchImpl as unknown as typeof fetch,
        }),
      );
    }
    expect(replies).toHaveLength(7);
    expect(seen).toEqual([
      "x-ai/grok-4.3",
      "openai/gpt-4o-mini",
      "meta-llama/llama-3.3-70b-instruct",
      "google/gemini-3.5-flash",
      "perplexity/sonar",
      "anthropic/claude-sonnet-4.6",
      "openai/gpt-4o-mini",
    ]);
    expect(replies.every((r) => r && r.ok)).toBe(true);
  });

  it("surfaces a readable OpenRouter fallback reason instead of hiding the error", async () => {
    const fetchImpl = vi.fn(async () => {
      return new Response(JSON.stringify({ error: { message: "No endpoints found for this model" } }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      });
    });
    const result = await completeOpenRouter({
      slug: "play-store",
      system: "You are Claude.",
      user: "Draft a listing",
      env: { OPENROUTER_API_KEY: "test-key" },
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result).toEqual({
      ok: false,
      reason: "No endpoints found for this model",
      model: "anthropic/claude-sonnet-4.6",
    });
    expect(withFallbackNotice("Local listing draft", result && !result.ok ? result.reason : "")).toBe(
      "OpenRouter fallback: No endpoints found for this model\n\nLocal listing draft",
    );
  });
});
