import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer as createViteServer } from "vite";
import { sql } from "./db";
import { getIdentity } from "../cursor/identity";
import {
  decodeAgentSlug,
  isAllowedAgentSlug,
  readAllowedAgentFile,
  resolveContainedPath,
  writeAllowedAgentMemory,
} from "../src/shared/agentsafe";
import { DIRECTORS, ALL_SEEDED_AGENTS } from "../src/shared/org";
import { routeTask } from "../src/shared/routing";
import { detectRiskyIntent, evaluateGuardrail, type GuardedAction } from "../src/shared/guardrails";
import {
  completeOpenRouter,
  localStatus,
  openRouterKeyPresent,
  openRouterStatus,
  redactSecrets,
  testOpenRouterKey,
  type LlmStatus,
} from "../src/shared/openrouter";

function approvalAction(action: GuardedAction): ApprovalRecord["action"] | null {
  if (action === "spend" || action === "publish" || action === "email_send" || action === "hire") return action;
  return null;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const AGENTS_DIR = path.resolve(ROOT, "agents");
const DATA_DIR = path.resolve(ROOT, "data");
const RUNTIME = resolveContainedPath(DATA_DIR, "runtime.json")!;
const DIST_DIR = path.resolve(ROOT, "dist");
const PORT = Number(process.env.PORT || 5173);
const isProd = process.env.NODE_ENV === "production";

interface Deliverable {
  title: string;
  summary: string;
  sections: { heading: string; body: string }[];
  takeaways: string[];
  draftEmail?: string;
  needsApproval?: GuardedAction | null;
  model?: string;
  provider?: string;
}

let lastOpenRouterFallback = false;

function headerOpenRouterKey(req: http.IncomingMessage): string {
  const raw = req.headers["x-openrouter-api-key"];
  const value = Array.isArray(raw) ? raw[0] : raw;
  return typeof value === "string" ? value.trim() : "";
}

function currentLlmStatus(headerKey = ""): LlmStatus {
  if (openRouterKeyPresent(process.env, headerKey)) return openRouterStatus(process.env, lastOpenRouterFallback, headerKey);
  const legacy = llmConfig();
  if (legacy.enabled) {
    return {
      enabled: true,
      provider: legacy.provider,
      badge: `LLM: ${legacy.provider}`,
      fallback: false,
      models: {},
    };
  }
  return localStatus(false);
}

interface TaskRecord {
  id: string;
  text: string;
  slug: string;
  directorName: string;
  status: "queued" | "working" | "review" | "blocked";
  deliverable?: Deliverable;
  createdAt: string;
}

interface ApprovalRecord {
  id: string;
  action: "spend" | "publish" | "email_send" | "hire";
  detail: string;
  status: "pending" | "approved" | "denied";
  createdAt: string;
}

interface Runtime {
  tasks: TaskRecord[];
  approvals: ApprovalRecord[];
  hired: { id: string; name: string; directorId: string; slug: string }[];
}

function ensureDirs(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(AGENTS_DIR, { recursive: true });
}

async function loadRuntime(): Promise<Runtime> {
  ensureDirs();
  const rows = await sql<{ payload: Runtime }>("select payload from village_state where id = $1", ["main"]);
  if (rows[0]?.payload) return rows[0].payload;
  if (fs.existsSync(RUNTIME)) return JSON.parse(fs.readFileSync(RUNTIME, "utf8")) as Runtime;
  return { tasks: [], approvals: [], hired: [] };
}

async function saveRuntime(rt: Runtime): Promise<void> {
  await sql(
    `insert into village_state (id, payload, updated_at)
     values ($1, $2::jsonb, now())
     on conflict (id) do update set payload = excluded.payload, updated_at = now()`,
    ["main", JSON.stringify(rt)],
  );
  if (!(process.env.CURSOR_APP_ID ?? "").trim()) {
    fs.writeFileSync(RUNTIME, JSON.stringify(rt, null, 2));
  }
}

async function readAgent(slug: string): Promise<{ persona: string; memory: string }> {
  if (!isAllowedAgentSlug(slug)) return { persona: "", memory: "" };
  const persona = readAllowedAgentFile(AGENTS_DIR, slug, "persona.md") ?? "";
  const rows = await sql<{ body: string }>("select body from agent_memory where slug = $1", [slug]);
  const fileMemory = readAllowedAgentFile(AGENTS_DIR, slug, "memory.md") ?? "";
  return {
    persona,
    memory: rows[0]?.body ?? fileMemory,
  };
}

async function appendMemory(slug: string, note: string): Promise<boolean> {
  if (!isAllowedAgentSlug(slug)) return false;
  const current = await readAgent(slug);
  const stamp = new Date().toISOString();
  const body = `${current.memory}\n- ${stamp}: ${note}\n`;
  await sql(
    `insert into agent_memory (slug, body, updated_at)
     values ($1, $2, now())
     on conflict (slug) do update set body = excluded.body, updated_at = now()`,
    [slug, body],
  );
  if (!(process.env.CURSOR_APP_ID ?? "").trim()) {
    return writeAllowedAgentMemory(AGENTS_DIR, slug, body);
  }
  return true;
}

function llmConfig(): { enabled: boolean; provider: string; base?: string; key?: string; model?: string } {
  if (process.env.OPENAI_API_KEY && process.env.OPENAI_BASE_URL) {
    return {
      enabled: true,
      provider: "openai-compatible",
      base: process.env.OPENAI_BASE_URL.replace(/\/$/, ""),
      key: process.env.OPENAI_API_KEY,
      model: process.env.OPENAI_MODEL || "gpt-4o-mini",
    };
  }
  if (process.env.OPENAI_API_KEY) {
    return {
      enabled: true,
      provider: "openai",
      base: "https://api.openai.com/v1",
      key: process.env.OPENAI_API_KEY,
      model: process.env.OPENAI_MODEL || "gpt-4o-mini",
    };
  }
  if (process.env.OLLAMA_HOST) {
    return {
      enabled: true,
      provider: "ollama",
      base: `${process.env.OLLAMA_HOST.replace(/\/$/, "")}/v1`,
      key: process.env.OLLAMA_API_KEY || "ollama",
      model: process.env.OLLAMA_MODEL || "llama3.2",
    };
  }
  return { enabled: false, provider: "local" };
}

async function llmComplete(
  system: string,
  user: string,
  slug: string,
  apiKey = "",
): Promise<{ text: string; model: string; provider: string } | null> {
  if (openRouterKeyPresent(process.env, apiKey)) {
    const result = await completeOpenRouter({ slug, system, user, apiKey });
    if (result) {
      lastOpenRouterFallback = false;
      return { text: result.text, model: result.model, provider: "openrouter" };
    }
    lastOpenRouterFallback = true;
    return null;
  }

  const cfg = llmConfig();
  if (!cfg.enabled || !cfg.base) return null;
  try {
    const res = await fetch(`${cfg.base}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${cfg.key}`,
      },
      body: JSON.stringify({
        model: cfg.model,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        temperature: 0.4,
      }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const text = data.choices?.[0]?.message?.content ?? null;
    return text ? { text, model: cfg.model || "unknown", provider: cfg.provider } : null;
  } catch {
    return null;
  }
}

async function localDeliverable(task: string, slug: string, directorName: string): Promise<Deliverable> {
  const director = DIRECTORS.find((d) => d.slug === slug)!;
  const files = await readAgent(slug);
  const risk = detectRiskyIntent(task);
  const draftEmail =
    risk === "email_send" || /\bemail\b/i.test(task)
      ? `Subject: Draft for Alex's review\n\nHi,\n\n${task}\n\n— ${directorName}\n\n[DRAFT ONLY — not sent]`
      : undefined;

  return {
    title: `${director.aiBrain ?? directorName} · ${director.title.replace(/^.*?Director, /, "")} deliverable`,
    summary: `${director.aiBrain ?? directorName} (${director.villageName ?? directorName}) completed a local-mode brief for: "${task}". Finished work is routed back to Alex for review.`,
    sections: [
      {
        heading: "Assignment",
        body: task,
      },
      {
        heading: "AI brain",
        body: `${director.aiBrain ?? directorName} runs this house${director.villageName ? ` as ${director.villageName}` : ""}.`,
      },
      {
        heading: "Director notes",
        body: `${director.personality} Persona file loaded (${files.persona.split("\n")[0] || slug}).`,
      },
      {
        heading: "Recommended next step",
        body:
          risk === "publish"
            ? "This looks like a live publish. The village drafted the work and stopped for Alex's approval."
            : risk === "spend"
              ? "This looks like a spend. No money or credits move until Alex approves."
              : "Review the card, then tell Grok Bot if you want a revision.",
      },
    ],
    takeaways: [
      `${director.aiBrain ?? directorName} owns ${director.slug}.`,
      "Work stayed inside the village until Alex reviews it.",
      risk ? `Guardrail triggered: ${risk}.` : "No spend, send, or live publish was executed.",
    ],
    draftEmail,
    needsApproval: risk,
    model: "local-village",
    provider: "local",
  };
}

async function makeDeliverable(task: string, slug: string, directorName: string, apiKey = ""): Promise<Deliverable> {
  const files = await readAgent(slug);
  const llm = await llmComplete(
    `${files.persona}\n\nYou write concise village deliverables for Alex. Never claim an email was sent, money was spent, or anything was published live. Return plain text with a title, summary, 3 sections, and 3 takeaways.`,
    `Task: ${task}\nMemory:\n${files.memory}`,
    slug,
    apiKey,
  );
  const local = await localDeliverable(task, slug, directorName);
  if (!llm) return local;
  return {
    ...local,
    summary: llm.text.slice(0, 1200),
    sections: [
      { heading: "Model draft", body: llm.text.slice(0, 4000) },
      ...local.sections.slice(1),
    ],
    model: llm.model,
    provider: llm.provider,
  };
}

function json(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "private, no-store",
  });
  res.end(JSON.stringify(body));
}

const MAX_BODY_BYTES = 16_384;
const MAX_TEXT = 2_000;
const llmHits = new Map<string, number[]>();

function clientKey(req: http.IncomingMessage): string {
  return String(req.socket.remoteAddress || "local");
}

function allowLlmCall(req: http.IncomingMessage): boolean {
  const now = Date.now();
  const key = clientKey(req);
  const recent = (llmHits.get(key) ?? []).filter((t) => now - t < 60_000);
  if (recent.length >= 20) {
    llmHits.set(key, recent);
    return false;
  }
  recent.push(now);
  llmHits.set(key, recent);
  return true;
}

async function requireViewer(req: http.IncomingMessage, res: http.ServerResponse): Promise<boolean> {
  const identity = await getIdentity(req);
  if (!identity.verified) {
    json(res, 401, { error: "Sign in required" });
    return false;
  }
  return true;
}

async function readBody(req: http.IncomingMessage): Promise<any> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = chunk as Buffer;
    size += buf.length;
    if (size > MAX_BODY_BYTES) {
      throw new Error("Request body too large");
    }
    chunks.push(buf);
  }
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function clip(text: string, max = MAX_TEXT): string {
  return text.trim().slice(0, max);
}

async function agentList() {
  const agents = ALL_SEEDED_AGENTS.filter((a) => a.role === "director" || a.role === "cos");
  return Promise.all(
    agents.map(async (a) => {
      const files = await readAgent(a.slug);
      return { slug: a.slug, name: a.name, persona: files.persona, memory: files.memory };
    }),
  );
}

async function handleApi(req: http.IncomingMessage, res: http.ServerResponse): Promise<boolean> {
  const url = new URL(req.url || "/", `http://${req.headers.host}`);
  if (!url.pathname.startsWith("/api/")) return false;
  if (!(await requireViewer(req, res))) return true;
  const rt = await loadRuntime();
  const requestKey = headerOpenRouterKey(req);

  try {
    if (req.method === "GET" && url.pathname === "/api/state") {
      if (!(await requireViewer(req, res))) return true;
      const llm = currentLlmStatus(requestKey);
      json(res, 200, {
        agents: await agentList(),
        tasks: rt.tasks,
        approvals: rt.approvals,
        hired: rt.hired,
        llm,
      });
      return true;
    }

    if (req.method === "POST" && url.pathname === "/api/openrouter/test") {
      if (!(await requireViewer(req, res))) return true;
      if (!allowLlmCall(req)) {
        json(res, 429, { ok: false, message: "Too many village requests. Wait a minute and try again." });
        return true;
      }
      const result = await testOpenRouterKey({ apiKey: requestKey });
      json(res, 200, { ok: result.ok, message: redactSecrets(result.message, requestKey) });
      return true;
    }

    if (req.method === "POST" && url.pathname === "/api/route") {
      if (!(await requireViewer(req, res))) return true;
      const body = await readBody(req);
      json(res, 200, routeTask(String(body.text || "")));
      return true;
    }

    if (req.method === "POST" && url.pathname === "/api/tasks") {
      const body = await readBody(req);
      if (!(await requireViewer(req, res))) return true;
      if (!allowLlmCall(req)) {
        json(res, 429, { error: "Too many village requests. Wait a minute and try again." });
        return true;
      }
      const text = clip(String(body.text || ""));
      if (!text) {
        json(res, 400, { error: "Task text required" });
        return true;
      }
      const routed = routeTask(text);
      const risk = detectRiskyIntent(text);
      const task: TaskRecord = {
        id: `task-${Date.now()}`,
        text,
        slug: routed.slug,
        directorName: routed.directorName,
        status: "working",
        createdAt: new Date().toISOString(),
      };
      rt.tasks.unshift(task);
      let blocked: { title: string; message: string } | undefined;
      if (risk) {
        const decision = evaluateGuardrail({ action: risk, approved: false, detail: text });
        blocked = { title: decision.title, message: decision.message };
        const action = approvalAction(risk);
        if (action) {
          rt.approvals.unshift({
            id: `appr-${Date.now()}`,
            action,
            detail: text,
            status: "pending",
            createdAt: new Date().toISOString(),
          });
        }
        task.status = "blocked";
      }
      await saveRuntime(rt);
      json(res, 200, { task, blocked, route: routed });
      return true;
    }

    const complete = url.pathname.match(/^\/api\/tasks\/([^/]+)\/complete$/);
    if (req.method === "POST" && complete) {
      if (!(await requireViewer(req, res))) return true;
      if (!allowLlmCall(req)) {
        json(res, 429, { error: "Too many village requests. Wait a minute and try again." });
        return true;
      }
      const task = rt.tasks.find((t) => t.id === complete[1]);
      if (!task) {
        json(res, 404, { error: "Task not found" });
        return true;
      }
      task.deliverable = await makeDeliverable(task.text, task.slug, task.directorName, requestKey);
      task.status = "review";
      await appendMemory(task.slug, `Completed "${task.text}". Takeaways: ${task.deliverable.takeaways.join(" | ")}`);
      await saveRuntime(rt);
      json(res, 200, task);
      return true;
    }

    if (req.method === "POST" && url.pathname === "/api/chat") {
      if (!(await requireViewer(req, res))) return true;
      if (!allowLlmCall(req)) {
        json(res, 429, { error: "Too many village requests. Wait a minute and try again." });
        return true;
      }
      const body = await readBody(req);
      const agentId = clip(String(body.agentId || ""), 80);
      const message = clip(String(body.message || ""));
      const seeded = ALL_SEEDED_AGENTS.find((a) => a.id === agentId);
      const hired = rt.hired.find((h) => h.id === agentId);
      const name = seeded?.name || hired?.name || "Villager";
      const slug = seeded?.slug || hired?.slug || "grok-bot";
      const safeSlug = slug === "alex" ? "grok-bot" : slug;
      if (!isAllowedAgentSlug(safeSlug)) {
        json(res, 400, { error: "Unknown agent" });
        return true;
      }
      const files = await readAgent(safeSlug);
      const llm = await llmComplete(
        `${files.persona}\nStay in character. Keep replies short. Never send email, spend money, or publish live.`,
        message,
        slug === "alex" ? "grok-bot" : slug,
        requestKey,
      );
      const reply =
        llm?.text ||
        `I heard you. "${message}". ${
          seeded?.role === "cos"
            ? "I can route that, fetch a director, or open the to-do list."
            : seeded?.aiBrain
            ? `${seeded.personality} I am ${seeded.aiBrain}${seeded.villageName ? `, village name ${seeded.villageName}` : ""}.`
            : seeded?.personality || "I'll note that for the director."
        }`;
      json(res, 200, {
        reply,
        speaker: name,
        model: llm?.model || "local-village",
        provider: llm?.provider || "local",
      });
      return true;
    }

    const mem = url.pathname.match(/^\/api\/agents\/([^/]+)\/memory$/);
    if (req.method === "POST" && mem) {
      if (!(await requireViewer(req, res))) return true;
      const slug = decodeAgentSlug(mem[1]);
      if (!slug || !isAllowedAgentSlug(slug)) {
        json(res, 400, { error: "Unknown agent" });
        return true;
      }
      const body = await readBody(req);
      const wrote = await appendMemory(slug, clip(String(body.note || "")));
      if (!wrote) {
        json(res, 400, { error: "Unknown agent" });
        return true;
      }
      json(res, 200, { ok: true });
      return true;
    }

    if (req.method === "POST" && url.pathname === "/api/guard") {
      if (!(await requireViewer(req, res))) return true;
      const body = await readBody(req);
      const decision = evaluateGuardrail({
        action: body.action as GuardedAction,
        approved: Boolean(body.approved),
        detail: body.detail,
      });
      json(res, 200, decision);
      return true;
    }

    if (req.method === "POST" && url.pathname === "/api/approvals") {
      if (!(await requireViewer(req, res))) return true;
      const body = await readBody(req);
      const action = body.action as ApprovalRecord["action"];
      const decision = evaluateGuardrail({ action, approved: false, detail: body.detail });
      const approval: ApprovalRecord = {
        id: `appr-${Date.now()}`,
        action,
        detail: clip(String(body.detail || "")),
        status: "pending",
        createdAt: new Date().toISOString(),
      };
      rt.approvals.unshift(approval);
      await saveRuntime(rt);
      json(res, 200, { approval, decision });
      return true;
    }

    const appr = url.pathname.match(/^\/api\/approvals\/([^/]+)$/);
    if (req.method === "POST" && appr) {
      if (!(await requireViewer(req, res))) return true;
      const body = await readBody(req);
      const item = rt.approvals.find((a) => a.id === appr[1]);
      if (!item) {
        json(res, 404, { error: "Approval not found" });
        return true;
      }
      item.status = body.approve ? "approved" : "denied";
      await saveRuntime(rt);
      json(res, 200, item);
      return true;
    }

    if (req.method === "POST" && url.pathname === "/api/hire") {
      if (!(await requireViewer(req, res))) return true;
      const body = await readBody(req);
      const decision = evaluateGuardrail({ action: "hire", approved: true });
      if (!decision.allowed) {
        json(res, 403, { error: decision.message, decision });
        return true;
      }
      const director = DIRECTORS.find((d) => d.id === body.directorId);
      if (!director) {
        json(res, 400, { error: "Unknown director" });
        return true;
      }
      const worker = {
        id: `hire-${Date.now()}`,
        name: clip(String(body.name || "New Worker"), 40) || "New Worker",
        directorId: director.id,
        slug: director.slug,
      };
      rt.hired.push(worker);
      await appendMemory(director.slug, `Hired yellow-vest worker ${worker.name}.`);
      await saveRuntime(rt);
      json(res, 200, { worker });
      return true;
    }

    json(res, 404, { error: "Not found" });
    return true;
  } catch (err) {
    const message = err instanceof Error ? err.message : "Server error";
    json(res, 500, { error: redactSecrets(message, requestKey) });
    return true;
  }
}

async function main(): Promise<void> {
  ensureDirs();
  const vite = isProd
    ? null
    : await createViteServer({
        root: ROOT,
        server: { middlewareMode: true },
        appType: "spa",
      });

  const server = http.createServer(async (req, res) => {
    if (await handleApi(req, res)) return;
    if (vite) {
      vite.middlewares(req, res, () => {
        res.statusCode = 404;
        res.end("Not found");
      });
      return;
    }
    let urlPath = "/";
    try {
      urlPath = decodeURIComponent((req.url || "/").split("?")[0] || "/");
    } catch {
      res.statusCode = 400;
      res.end("Bad request");
      return;
    }
    const relative = urlPath === "/" ? "index.html" : urlPath.replace(/^\/+/, "");
    let file = resolveContainedPath(DIST_DIR, relative);
    if (!file) {
      res.statusCode = 403;
      res.end("Forbidden");
      return;
    }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      file = resolveContainedPath(DIST_DIR, "index.html");
    }
    if (!file) {
      res.statusCode = 404;
      res.end("Not found");
      return;
    }
    const ext = path.extname(file);
    const types: Record<string, string> = {
      ".html": "text/html",
      ".js": "text/javascript",
      ".css": "text/css",
      ".svg": "image/svg+xml",
      ".json": "application/json",
    };
    res.writeHead(200, { "Content-Type": types[ext] || "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  });

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`My Agent Village running at http://127.0.0.1:${PORT}`);
  });
}

main();
