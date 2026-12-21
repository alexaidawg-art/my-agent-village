import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { writeAllowedAgentMemory } from "../src/shared/agentsafe";
import { localAwareReply, nextTaskBrief, recommendedNextTask, wantsToStartNext } from "../src/shared/nexttask";
import { completeOpenRouter, testOpenRouterKey } from "../src/shared/openrouter";
import { safeMkdir, safeWriteFile } from "../src/shared/persist";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("chat resilience and next-task awareness", () => {
  it("times out a hung OpenRouter call with a readable reason", async () => {
    const fetchImpl = vi.fn((_url: string, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          const err = new Error("aborted");
          err.name = "AbortError";
          reject(err);
        });
      });
    });
    const result = await completeOpenRouter({
      slug: "research",
      system: "You are Perplexity.",
      user: "hello",
      env: { OPENROUTER_API_KEY: "test-key" },
      fetchImpl: fetchImpl as unknown as typeof fetch,
      timeoutMs: 20,
    });
    expect(result).toEqual({ ok: false, reason: "OpenRouter timeout; fallback OpenRouter timeout", model: "perplexity/sonar" });
  });

  it("reports the exact OpenRouter connection failure", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ error: { message: "Invalid credentials" } }), { status: 401 }));
    const result = await testOpenRouterKey({
      apiKey: "bad-key",
      env: {},
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result.ok).toBe(false);
    expect(result.message).toContain("Invalid credentials");
  });

  it("keeps going when a memory write hits a read-only folder", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "village-ro-"));
    const agents = path.join(root, "agents");
    fs.mkdirSync(path.join(agents, "research"), { recursive: true });
    fs.writeFileSync(path.join(agents, "research", "memory.md"), "old");
    fs.chmodSync(path.join(agents, "research", "memory.md"), 0o444);
    fs.chmodSync(path.join(agents, "research"), 0o555);
    fs.chmodSync(agents, 0o555);
    expect(safeMkdir(path.join(root, "data"))).toBe(true);
    expect(safeWriteFile(path.join(agents, "research", "memory.md"), "new")).toBe(false);
    expect(writeAllowedAgentMemory(agents, "research", "new")).toBe(false);
    fs.chmodSync(agents, 0o755);
    fs.chmodSync(path.join(agents, "research"), 0o755);
    fs.chmodSync(path.join(agents, "research", "memory.md"), 0o644);
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("tells each agent what is open and what to start next", () => {
    const tasks = [
      { text: "Draft a Zeus script", slug: "project-zeus", directorName: "ChatGPT", status: "assigned" },
      { text: "Old research brief", slug: "research", directorName: "Perplexity", status: "done" },
    ];
    expect(recommendedNextTask("project-zeus", tasks)).toBe("Draft a Zeus script");
    expect(nextTaskBrief("research", "Perplexity", tasks)).toContain("Next recommended step:");
    expect(localAwareReply("What now?", "grok-bot", "Grok Bot", tasks, "")).toContain("ready to start next");
    expect(localAwareReply("What now?", "research", "Perplexity", tasks, "Cited research.")).toContain("understood");
    expect(wantsToStartNext("go")).toBe(true);
    expect(wantsToStartNext("hello")).toBe(false);
  });
});
