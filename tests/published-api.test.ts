import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { POST as chatPost } from "../api/chat";
import { GET as healthGet } from "../api/health";
import { GET as pingGet } from "../api/ping";
import { GET as stateGet } from "../api/state";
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

  it("answers the zero-dependency ping and health routes", async () => {
    const ping = pingGet();
    expect(ping).toBeInstanceOf(Response);
    expect((ping as Response).status).toBe(200);
    expect(await (ping as Response).json()).toEqual({ ok: true, service: "village" });
    const health = healthGet();
    expect(health).toBeInstanceOf(Response);
    expect((health as Response).status).toBe(200);
    expect(await (health as Response).json()).toEqual({ ok: true, service: "village" });
  });

  it("answers through the published chat and state entrypoints without local agent files", async () => {
    const chat = await chatPost(
      new Request("https://agent-village-4be1.apps.grok.bot/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ agentId: "pixel", message: "Hello Claude" }),
      }),
    );
    expect(chat).toBeInstanceOf(Response);
    const chatResponse = chat as Response;
    expect(chatResponse.status).toBe(200);
    expect(chatResponse.headers.get("content-type")).toContain("application/json");
    const chatBody = (await chatResponse.json()) as { speaker: string; reply: string };
    expect(chatBody.speaker).toBe("Claude");
    expect(chatBody.reply).toContain("Claude");

    const state = await stateGet(new Request("https://agent-village-4be1.apps.grok.bot/api/state"));
    expect(state).toBeInstanceOf(Response);
    const stateResponse = state as Response;
    expect(stateResponse.status).toBe(200);
    const stateBody = (await stateResponse.json()) as { agents: { persona: string }[] };
    expect(stateBody.agents.length).toBe(7);
    expect(stateBody.agents.every((agent) => agent.persona.length > 0)).toBe(true);
  });

  it("bundles the published chat entrypoint without import.meta or a missing identity.dev.js", () => {
    execFileSync(
      "npx",
      [
        "--yes",
        "esbuild",
        "api/chat.ts",
        "--bundle",
        "--platform=node",
        "--format=cjs",
        "--packages=external",
        "--outfile=node_modules/.cache/village-chat-fn.cjs",
      ],
      { cwd: process.cwd(), stdio: "pipe" },
    );
    const loaded = execFileSync(
      "node",
      [
        "-e",
        `const mod = require("./node_modules/.cache/village-chat-fn.cjs");
         if (typeof mod.POST !== "function") throw new Error("POST export missing");
         mod.POST(new Request("https://example.test/api/chat", {
           method: "POST",
           headers: { "content-type": "application/json" },
           body: JSON.stringify({ agentId: "pixel", message: "Hello Claude" }),
         })).then(async (res) => {
           const body = await res.json();
           if (res.status !== 200 || !body.reply) throw new Error("chat failed " + res.status + " " + JSON.stringify(body));
           console.log("ok");
           process.exit(0);
         }).catch((err) => { console.error(err); process.exit(1); });`,
      ],
      { encoding: "utf8" },
    );
    expect(loaded).toContain("ok");

    execFileSync(
      "npx",
      [
        "--yes",
        "esbuild",
        "api/chat.ts",
        "--bundle",
        "--platform=node",
        "--format=esm",
        "--packages=external",
        "--outfile=node_modules/.cache/village-chat-fn.mjs",
      ],
      { cwd: process.cwd(), stdio: "pipe" },
    );
    const esm = execFileSync(
      "node",
      [
        "--input-type=module",
        "-e",
        `import { POST } from "./node_modules/.cache/village-chat-fn.mjs";
         const res = await POST(new Request("https://example.test/api/chat", {
           method: "POST",
           headers: { "content-type": "application/json" },
           body: JSON.stringify({ agentId: "lumen", message: "Hey how are you" }),
         }));
         const body = await res.json();
         if (res.status !== 200 || !body.reply) throw new Error("esm chat failed " + res.status);
         console.log("ok");
         process.exit(0);`,
      ],
      { cwd: process.cwd(), encoding: "utf8" },
    );
    expect(esm).toContain("ok");
  });

  it("keeps the browser client pointed at the same published routes", () => {
    expect(api.state).toBeTypeOf("function");
    expect(api.chat).toBeTypeOf("function");
    expect(api.createTask).toBeTypeOf("function");
    expect(api.completeTask).toBeTypeOf("function");
    expect(api.testOpenRouter).toBeTypeOf("function");
  });
});
