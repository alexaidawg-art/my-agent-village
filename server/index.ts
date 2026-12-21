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
import { DIRECTORS, ALL_SEEDED_AGENTS, GROK_BOT } from "../src/shared/org";
import {
  assignDirector,
  fallbackNotice,
  liveBadge,
  looksLikeTask,
  withFallbackNotice,
} from "../src/shared/delegation";
import { routeTask } from "../src/shared/routing";
import { localAwareReply, nextTaskBrief, recommendedNextTask, wantsToStartNext } from "../src/shared/nexttask";
import { safeMkdir, safeReadFile, safeWriteFile } from "../src/shared/persist";
import { detectRiskyIntent, evaluateGuardrail, type GuardedAction } from "../src/shared/guardrails";
import {
  allAgentModels,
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
  badge?: string;
  fallback?: boolean;
  fallbackReason?: string;
}

let lastOpenRouterFallback = false;

function headerOpenRouterKey(req: http.IncomingMessage): string {
  const raw = req.headers["x-openrouter-api-key"];
  const value = Array.isArray(raw) ? raw[0] : raw;
  return typeof value === "string" ? value.trim() : "";
}

function currentLlmStatus(headerKey = ""): LlmStatus {
  const models = allAgentModels(process.env);
  if (openRouterKeyPresent(process.env, headerKey)) {
    return { ...openRouterStatus(process.env, lastOpenRouterFallback, headerKey), models };
  }
  const legacy = llmConfig();
  if (legacy.enabled) {
    return {
      enabled: true,
      provider: legacy.provider,
      badge: `LLM: ${legacy.provider}`,
      fallback: false,
      models,
    };
  }
  return { ...localStatus(false), models };
}

interface TaskRecord {
  id: string;
  text: string;
  slug: string;
  directorName: string;
  status: "queued" | "assigned" | "working" | "review" | "done" | "blocked";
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

const memoryRuntime: { current: Runtime | null } = { current: null };
const memoryAgents = new Map<string, string>();

function ensureDirs(): void {
  safeMkdir(DATA_DIR);
  safeMkdir(AGENTS_DIR);
}

async function loadRuntime(): Promise<Runtime> {
  ensureDirs();
  try {
    const rows = await sql<{ payload: Runtime }>("select payload from village_state where id = $1", ["main"]);
    if (rows[0]?.payload) {
      memoryRuntime.current = rows[0].payload;
      return rows[0].payload;
    }
  } catch {
    if (memoryRuntime.current) return memoryRuntime.current;
  }
  const disk = safeReadFile(RUNTIME);
  if (disk) {
    try {
      const parsed = JSON.parse(disk) as Runtime;
      memoryRuntime.current = parsed;
      return parsed;
    } catch {
      // Ignore a corrupt local snapshot and keep the village usable.
    }
  }
  memoryRuntime.current ??= { tasks: [], approvals: [], hired: [] };
  return memoryRuntime.current;
}

async function saveRuntime(rt: Runtime): Promise<void> {
  memoryRuntime.current = rt;
  try {
    await sql(
      `insert into village_state (id, payload, updated_at)
       values ($1, $2::jsonb, now())
       on conflict (id) do update set payload = excluded.payload, updated_at = now()`,
      ["main", JSON.stringify(rt)],
    );
  } catch {
    // Keep the in-memory snapshot if the database write fails.
  }
  if (!(process.env.CURSOR_APP_ID ?? "").trim()) {
    safeWriteFile(RUNTIME, JSON.stringify(rt, null, 2));
  }
}

async function readAgent(slug: string): Promise<{ persona: string; memory: string }> {
  if (!isAllowedAgentSlug(slug)) return { persona: "", memory: "" };
  const persona = readAllowedAgentFile(AGENTS_DIR, slug, "persona.md") ?? "";
  try {
    const rows = await sql<{ body: string }>("select body from agent_memory where slug = $1", [slug]);
    if (rows[0]?.body) {
      memoryAgents.set(slug, rows[0].body);
      return { persona, memory: rows[0].body };
    }
  } catch {
    // Fall through to memory or the persona folder.
  }
  const fileMemory = readAllowedAgentFile(AGENTS_DIR, slug, "memory.md") ?? "";
  return {
    persona,
    memory: memoryAgents.get(slug) ?? fileMemory,
  };
}

async function appendMemory(slug: string, note: string): Promise<boolean> {
  if (!isAllowedAgentSlug(slug)) return false;
  const current = await readAgent(slug);
  const stamp = new Date().toISOString();
  const body = `${current.memory}\n- ${stamp}: ${note}\n`;
  memoryAgents.set(slug, body);
  try {
    await sql(
      `insert into agent_memory (slug, body, updated_at)
       values ($1, $2, now())
       on conflict (slug) do update set body = excluded.body, updated_at = now()`,
      [slug, body],
    );
  } catch {
    // Chat and tasks must still return if persistence is unavailable.
  }
  if (!(process.env.CURSOR_APP_ID ?? "").trim()) {
    writeAllowedAgentMemory(AGENTS_DIR, slug, body);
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

interface LlmReply {
  text: string | null;
  model: string;
  provider: string;
  fallback: boolean;
  fallbackReason?: string;
}

async function llmComplete(
  system: string,
  user: string,
  slug: string,
  apiKey = "",
): Promise<LlmReply | null> {
  if (openRouterKeyPresent(process.env, apiKey)) {
    const result = await completeOpenRouter({ slug, system, user, apiKey });
    if (result?.ok) {
      lastOpenRouterFallback = false;
      return { text: result.text, model: result.model, provider: "openrouter", fallback: false };
    }
    lastOpenRouterFallback = true;
    return {
      text: null,
      model: result?.model || "local-village",
      provider: "local",
      fallback: true,
      fallbackReason: result?.reason || "the live model did not answer",
    };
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
    if (!res.ok) {
      return {
        text: null,
        model: cfg.model || "unknown",
        provider: "local",
        fallback: true,
        fallbackReason: `legacy model HTTP ${res.status}`,
      };
    }
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const text = data.choices?.[0]?.message?.content ?? null;
    return text
      ? { text, model: cfg.model || "unknown", provider: cfg.provider, fallback: false }
      : {
          text: null,
          model: cfg.model || "unknown",
          provider: "local",
          fallback: true,
          fallbackReason: "the live model returned an empty reply",
        };
  } catch {
    return {
      text: null,
      model: cfg.model || "unknown",
      provider: "local",
      fallback: true,
      fallbackReason: "could not reach the live model",
    };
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
    badge: "Local mode",
    fallback: false,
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
  if (llm?.text && !llm.fallback) {
    return {
      ...local,
      summary: llm.text.slice(0, 1200),
      sections: [
        { heading: "Model draft", body: llm.text.slice(0, 4000) },
        ...local.sections.slice(1),
      ],
      model: llm.model,
      provider: llm.provider,
      badge: liveBadge(llm.model, llm.provider),
      fallback: false,
    };
  }
  if (llm?.fallback) {
    const reason = llm.fallbackReason || "the live model did not answer";
    return {
      ...local,
      summary: `${fallbackNotice(reason)}\n\n${local.summary}`,
      fallback: true,
      fallbackReason: reason,
      badge: "Local mode",
    };
  }
  return local;
}

function localChatReply(
  message: string,
  seeded: (typeof ALL_SEEDED_AGENTS)[number] | undefined,
  tasks: Runtime["tasks"],
): string {
  const slug = seeded?.slug === "alex" || !seeded ? "grok-bot" : seeded.slug;
  const name = seeded?.name || "Grok Bot";
  return localAwareReply(message, slug, name, tasks, seeded?.personality || "I'll note that for the director.");
}

async function runAgentChat(
  agentId: string,
  message: string,
  rt: Runtime,
  requestKey: string,
): Promise<{
  reply: string;
  speaker: string;
  model: string;
  provider: string;
  badge: string;
  fallback: boolean;
  fallbackReason?: string;
}> {
  const seeded = ALL_SEEDED_AGENTS.find((a) => a.id === agentId);
  const hired = rt.hired.find((h) => h.id === agentId);
  const name = seeded?.name || hired?.name || "Villager";
  const slug = seeded?.slug || hired?.slug || "grok-bot";
  const safeSlug = slug === "alex" ? "grok-bot" : slug;
  const files = await readAgent(safeSlug);
  const brief = nextTaskBrief(safeSlug, name, rt.tasks);
  const llm = await llmComplete(
    `${files.persona}\n${brief}\nStay in character. Keep replies short. Never send email, spend money, or publish live. Always say what you understood and what task you are ready to start next.`,
    `${message}\n\nMemory:\n${files.memory}`,
    slug === "alex" ? "grok-bot" : slug,
    requestKey,
  );
  const fallback = Boolean(llm?.fallback);
  const live = Boolean(llm?.text && !fallback);
  const base = live ? llm!.text! : localChatReply(message, seeded, rt.tasks);
  const reply = fallback ? withFallbackNotice(base, llm?.fallbackReason) : base;
  const model = live ? llm!.model : "local-village";
  const provider = live ? llm!.provider : "local";
  return {
    reply,
    speaker: name,
    model,
    provider,
    badge: liveBadge(model, provider, fallback || !live),
    fallback,
    fallbackReason: fallback ? llm?.fallbackReason : undefined,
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

async function createVillageTask(
  rt: Runtime,
  text: string,
  directorId: string | undefined,
  requestKey: string,
  runNow: boolean,
): Promise<{ task: TaskRecord; blocked?: { title: string; message: string }; route: ReturnType<typeof assignDirector> }> {
  const routed = assignDirector(text, directorId);
  const risk = detectRiskyIntent(text);
  const task: TaskRecord = {
    id: `task-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    text,
    slug: routed.slug,
    directorName: routed.directorName,
    status: "assigned",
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
  } else if (runNow) {
    task.status = "working";
    task.deliverable = await makeDeliverable(task.text, task.slug, task.directorName, requestKey);
    task.status = "done";
    await appendMemory(task.slug, `Completed "${task.text}". Takeaways: ${task.deliverable.takeaways.join(" | ")}`);
  }
  await saveRuntime(rt);
  return { task, blocked, route: routed };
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
  const requestKey = headerOpenRouterKey(req);

  try {
    const rt = await loadRuntime();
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
      const directorId = clip(String(body.directorId || "auto"), 80);
      const created = await createVillageTask(rt, text, directorId, requestKey, false);
      json(res, 200, created);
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
      if (task.status === "blocked") {
        json(res, 200, task);
        return true;
      }
      task.status = "working";
      await saveRuntime(rt);
      task.deliverable = await makeDeliverable(task.text, task.slug, task.directorName, requestKey);
      task.status = "done";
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
      if (!message) {
        json(res, 400, { error: "Message required" });
        return true;
      }

      if (agentId === "everyone") {
        const speakers = [GROK_BOT, ...DIRECTORS];
        const replies = await Promise.all(speakers.map((speaker) => runAgentChat(speaker.id, message, rt, requestKey)));
        json(res, 200, {
          reply: replies.map((r) => `${r.speaker}: ${r.reply}`).join("\n\n"),
          speaker: "Everyone",
          model: replies.every((r) => r.provider === "openrouter") ? "meeting" : "local-village",
          provider: replies.some((r) => r.provider === "openrouter") ? "openrouter" : "local",
          badge: replies.map((r) => `${r.speaker}: ${r.badge}`).join(" · "),
          fallback: replies.some((r) => r.fallback),
          replies,
        });
        return true;
      }

      const seeded = ALL_SEEDED_AGENTS.find((a) => a.id === agentId);
      const hired = rt.hired.find((h) => h.id === agentId);
      const slug = seeded?.slug || hired?.slug || "grok-bot";
      const safeSlug = slug === "alex" ? "grok-bot" : slug;
      if (!isAllowedAgentSlug(safeSlug)) {
        json(res, 400, { error: "Unknown agent" });
        return true;
      }

      const chat = await runAgentChat(agentId, message, rt, requestKey);
      const startNext = agentId === "grok-bot" && wantsToStartNext(message);
      const taskText = startNext ? recommendedNextTask("grok-bot", rt.tasks) : message;
      if (agentId === "grok-bot" && (looksLikeTask(message) || startNext)) {
        let created;
        try {
          created = await createVillageTask(rt, taskText, "auto", requestKey, true);
        } catch (err) {
          const reason = err instanceof Error ? err.message : "the assignment could not be saved";
          json(res, 200, {
            ...chat,
            reply: `${chat.reply}\n\nI understood the task, but I could not start it yet: ${reason}`,
          });
          return true;
        }
        const directorBit = created.blocked
          ? `${created.blocked.title}. ${created.blocked.message}`
          : `${created.task.directorName} finished the assignment.`;
        const deliverableText = created.task.deliverable
          ? `\n\n${created.task.directorName} (${created.task.deliverable.badge || "Local mode"}):\n${created.task.deliverable.summary}`
          : "";
        json(res, 200, {
          ...chat,
          reply: `${chat.reply}\n\nAssigned to ${created.task.directorName}. ${directorBit}${deliverableText}`,
          delegated: created,
        });
        return true;
      }

      json(res, 200, chat);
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
    try {
      if (await handleApi(req, res)) return;
    } catch (err) {
      if (!res.headersSent) {
        const message = err instanceof Error ? err.message : "Server error";
        json(res, 500, { error: redactSecrets(message) });
      }
      return;
    }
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
