import { describe, expect, it } from "vitest";
import { handleVillageApi } from "../server/village";
import { api } from "../src/api";

const FRONTEND_ROUTES = [
  ["GET", "/api/state"],
  ["POST", "/api/route"],
  ["POST", "/api/tasks"],
  ["POST", "/api/tasks/task-1/complete"],
  ["POST", "/api/chat"],
  ["POST", "/api/agents/research/memory"],
  ["POST", "/api/approvals"],
  ["POST", "/api/approvals/appr-1"],
  ["POST", "/api/hire"],
  ["POST", "/api/guard"],
  ["POST", "/api/openrouter/test"],
] as const;

describe("published village API", () => {
  it("answers every frontend route with JSON instead of a missing-page 404", async () => {
    for (const [method, path] of FRONTEND_ROUTES) {
      const response = await handleVillageApi(
        new Request(`http://127.0.0.1${path}`, {
          method,
          headers: { "Content-Type": "application/json" },
          body: method === "GET" ? undefined : JSON.stringify({ text: "hello", agentId: "grok-bot", message: "hello", directorId: "nova", action: "spend", detail: "test" }),
        }),
      );
      expect(response.headers.get("content-type"), path).toContain("application/json");
      const body = (await response.json()) as { error?: string; reply?: string };
      expect(body, path).toBeTruthy();
      if (response.status === 404) {
        expect(body.error, path).toMatch(/not found/i);
      }
    }
  });

  it("returns a chat reply for Claude instead of HTTP 404", async () => {
    const response = await handleVillageApi(
      new Request("http://127.0.0.1/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ agentId: "pixel", message: "Hello Claude" }),
      }),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as { reply: string; speaker: string };
    expect(body.speaker).toBe("Claude");
    expect(body.reply.length).toBeGreaterThan(0);
  });

  it("keeps the browser client pointed at the same published routes", () => {
    expect(api.state).toBeTypeOf("function");
    expect(api.chat).toBeTypeOf("function");
    expect(api.createTask).toBeTypeOf("function");
    expect(api.completeTask).toBeTypeOf("function");
    expect(api.testOpenRouter).toBeTypeOf("function");
  });
});
