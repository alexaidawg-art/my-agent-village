import { AGENT_SEED } from "./agent-seed.js";
import { getIdentity } from "../../cursor/identity.js";
import { decodeAgentSlug, isAllowedAgentSlug } from "../../src/shared/agentslug.js";
import { DIRECTORS, ALL_SEEDED_AGENTS, GROK_BOT } from "../../src/shared/org.js";
import {
  assignDirector,
  fallbackNotice,
  liveBadge,
  looksLikeTask,
  withFallbackNotice,
} from "../../src/shared/delegation.js";
import { routeTask } from "../../src/shared/routing.js";
import { localAwareReply, nextTaskBrief, recommendedNextTask, wantsToStartNext } from "../../src/shared/nexttask.js";
import { detectRiskyIntent, evaluateGuardrail, type GuardedAction } from "../../src/shared/guardrails.js";
import {
  allAgentModels,
  completeOpenRouter,
  localStatus,
  openRouterKeyPresent,
  openRouterStatus,
  redactSecrets,
  testOpenRouterKey,
  type LlmStatus,
} from "../../src/shared/openrouter.js";

function approvalAction(action: GuardedAction): ApprovalRecord["action"] | null {
  if (action === "spend" || action === "publish" || action === "email_send" || action === "hire") return action;
  return null;
}

function publishedRuntime(): boolean {
  return Boolean((process.env.CURSOR_APP_ID ?? "").trim());
}

async function sql<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  const db = await import("./db.js");
  return db.sql<T>(text, params);
}

async function localDisk() {
  if (publishedRuntime()) return null;
  try {
    const path = await import("node:path");
    const persist = await import("../../src/shared/persist.js");
    const agentsafe = await import("../../src/shared/agentsafe.js");
    const root = process.cwd();
    return {
      agentsDir: path.resolve(root, "agents"),
      runtimeFile: path.resolve(root, "data", "runtime.json"),
      dataDir: path.resolve(root, "data"),
      persist,
      agentsafe,
    };
  } catch {
    return null;
  }
}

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

function headerOpenRouterKey(request: Request): string {
  return request.headers.get("x-openrouter-api-key")?.trim() ?? "";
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

async function loadRuntime(): Promise<Runtime> {
  try {
    const rows = await sql<{ payload: Runtime }>("select payload from village_state where id = $1", ["main"]);
    if (rows[0]?.payload) {
      memoryRuntime.current = rows[0].payload;
      return rows[0].payload;
    }
  } catch {
    if (memoryRuntime.current) return memoryRuntime.current;
  }
  const disk = await localDisk();
  if (disk) {
    disk.persist.safeMkdir(disk.dataDir);
    const raw = disk.persist.safeReadFile(disk.runtimeFile);
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as Runtime;
        memoryRuntime.current = parsed;
        return parsed;
      } catch {
        // Ignore a corrupt local snapshot and keep the village usable.
      }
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
  const disk = await localDisk();
  if (disk) {
    disk.persist.safeMkdir(disk.dataDir);
    disk.persist.safeWriteFile(disk.runtimeFile, JSON.stringify(rt, null, 2));
  }
}

async function readAgent(slug: string): Promise<{ persona: string; memory: string }> {
  if (!isAllowedAgentSlug(slug)) return { persona: "", memory: "" };
  const seed = AGENT_SEED[slug] ?? { persona: "", memory: "" };
  let persona = seed.persona;
  let fileMemory = seed.memory;
  const disk = await localDisk();
  if (disk) {
    persona = disk.agentsafe.readAllowedAgentFile(disk.agentsDir, slug, "persona.md") || persona;
    fileMemory = disk.agentsafe.readAllowedAgentFile(disk.agentsDir, slug, "memory.md") || fileMemory;
  }
  try {
    const rows = await sql<{ body: string }>("select body from agent_memory where slug = $1", [slug]);
    if (rows[0]?.body) {
      memoryAgents.set(slug, rows[0].body);
      return { persona, memory: rows[0].body };
    }
  } catch {
    // Fall through to bundled seed or local files.
  }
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
  const disk = await localDisk();
  if (disk) disk.agentsafe.writeAllowedAgentMemory(disk.agentsDir, slug, body);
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

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "private, no-store",
    },
  });
}

const MAX_BODY_BYTES = 16_384;
const MAX_TEXT = 2_000;
const llmHits = new Map<string, number[]>();

function clientKey(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "local";
}

function allowLlmCall(request: Request): boolean {
  const now = Date.now();
  const key = clientKey(request);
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

async function requireViewer(request: Request): Promise<Response | null> {
  const identity = await getIdentity(request);
  if (!identity.verified) {
    return json(401, { error: "Sign in required" });
  }
  return null;
}

async function readBody(request: Request): Promise<any> {
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) {
    throw new Error("Request body too large");
  }
  if (!raw.trim()) return {};
  return JSON.parse(raw);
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

export async function handleVillageApi(request: Request): Promise<Response> {
  let requestKey = "";
  try {
  const url = new URL(request.url, "https://village.local");
  if (!url.pathname.startsWith("/api/")) return json(404, { error: "Not found" });
  if (url.pathname === "/api/ping") return json(200, { ok: true, service: "village" });
  const denied = await requireViewer(request);
  if (denied) return denied;
  requestKey = headerOpenRouterKey(request);

    const rt = await loadRuntime();
    if (request.method === "GET" && url.pathname === "/api/state") {
      const llm = currentLlmStatus(requestKey);
      return json(200, {
        agents: await agentList(),
        tasks: rt.tasks,
        approvals: rt.approvals,
        hired: rt.hired,
        llm,
      });
    }

    if (request.method === "POST" && url.pathname === "/api/openrouter/test") {
      if (!allowLlmCall(request)) {
        return json(429, { ok: false, message: "Too many village requests. Wait a minute and try again." });
      }
      const result = await testOpenRouterKey({ apiKey: requestKey });
      return json(200, { ok: result.ok, message: redactSecrets(result.message, requestKey) });
    }

    if (request.method === "POST" && url.pathname === "/api/route") {
      const body = await readBody(request);
      return json(200, routeTask(String(body.text || "")));
    }

    if (request.method === "POST" && url.pathname === "/api/tasks") {
      if (!allowLlmCall(request)) {
        return json(429, { error: "Too many village requests. Wait a minute and try again." });
      }
      const body = await readBody(request);
      const text = clip(String(body.text || ""));
      if (!text) return json(400, { error: "Task text required" });
      const directorId = clip(String(body.directorId || "auto"), 80);
      const created = await createVillageTask(rt, text, directorId, requestKey, false);
      return json(200, created);
    }

    const complete = url.pathname.match(/^\/api\/tasks\/([^/]+)\/complete$/);
    if (request.method === "POST" && complete) {
      if (!allowLlmCall(request)) {
        return json(429, { error: "Too many village requests. Wait a minute and try again." });
      }
      const task = rt.tasks.find((t) => t.id === complete[1]);
      if (!task) return json(404, { error: "Task not found" });
      if (task.status === "blocked") return json(200, task);
      task.status = "working";
      await saveRuntime(rt);
      task.deliverable = await makeDeliverable(task.text, task.slug, task.directorName, requestKey);
      task.status = "done";
      await appendMemory(task.slug, `Completed "${task.text}". Takeaways: ${task.deliverable.takeaways.join(" | ")}`);
      await saveRuntime(rt);
      return json(200, task);
    }

    if (request.method === "POST" && url.pathname === "/api/chat") {
      if (!allowLlmCall(request)) {
        return json(429, { error: "Too many village requests. Wait a minute and try again." });
      }
      const body = await readBody(request);
      const agentId = clip(String(body.agentId || ""), 80);
      const message = clip(String(body.message || ""));
      if (!message) return json(400, { error: "Message required" });

      if (agentId === "everyone") {
        const speakers = [GROK_BOT, ...DIRECTORS];
        const replies = await Promise.all(speakers.map((speaker) => runAgentChat(speaker.id, message, rt, requestKey)));
        return json(200, {
          reply: replies.map((r) => `${r.speaker}: ${r.reply}`).join("\n\n"),
          speaker: "Everyone",
          model: replies.every((r) => r.provider === "openrouter") ? "meeting" : "local-village",
          provider: replies.some((r) => r.provider === "openrouter") ? "openrouter" : "local",
          badge: replies.map((r) => `${r.speaker}: ${r.badge}`).join(" · "),
          fallback: replies.some((r) => r.fallback),
          replies,
        });
      }

      const seeded = ALL_SEEDED_AGENTS.find((a) => a.id === agentId);
      const hired = rt.hired.find((h) => h.id === agentId);
      const slug = seeded?.slug || hired?.slug || "grok-bot";
      const safeSlug = slug === "alex" ? "grok-bot" : slug;
      if (!isAllowedAgentSlug(safeSlug)) return json(400, { error: "Unknown agent" });

      const chat = await runAgentChat(agentId, message, rt, requestKey);
      const startNext = agentId === "grok-bot" && wantsToStartNext(message);
      const taskText = startNext ? recommendedNextTask("grok-bot", rt.tasks) : message;
      if (agentId === "grok-bot" && (looksLikeTask(message) || startNext)) {
        let created;
        try {
          created = await createVillageTask(rt, taskText, "auto", requestKey, true);
        } catch (err) {
          const reason = err instanceof Error ? err.message : "the assignment could not be saved";
          return json(200, {
            ...chat,
            reply: `${chat.reply}\n\nI understood the task, but I could not start it yet: ${reason}`,
          });
        }
        const directorBit = created.blocked
          ? `${created.blocked.title}. ${created.blocked.message}`
          : `${created.task.directorName} finished the assignment.`;
        const deliverableText = created.task.deliverable
          ? `\n\n${created.task.directorName} (${created.task.deliverable.badge || "Local mode"}):\n${created.task.deliverable.summary}`
          : "";
        return json(200, {
          ...chat,
          reply: `${chat.reply}\n\nAssigned to ${created.task.directorName}. ${directorBit}${deliverableText}`,
          delegated: created,
        });
      }

      return json(200, chat);
    }

    const mem = url.pathname.match(/^\/api\/agents\/([^/]+)\/memory$/);
    if (request.method === "POST" && mem) {
      const slug = decodeAgentSlug(mem[1]);
      if (!slug || !isAllowedAgentSlug(slug)) return json(400, { error: "Unknown agent" });
      const body = await readBody(request);
      const wrote = await appendMemory(slug, clip(String(body.note || "")));
      if (!wrote) return json(400, { error: "Unknown agent" });
      return json(200, { ok: true });
    }

    if (request.method === "POST" && url.pathname === "/api/guard") {
      const body = await readBody(request);
      const decision = evaluateGuardrail({
        action: body.action as GuardedAction,
        approved: Boolean(body.approved),
        detail: body.detail,
      });
      return json(200, decision);
    }

    if (request.method === "POST" && url.pathname === "/api/approvals") {
      const body = await readBody(request);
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
      return json(200, { approval, decision });
    }

    const appr = url.pathname.match(/^\/api\/approvals\/([^/]+)$/);
    if (request.method === "POST" && appr) {
      const body = await readBody(request);
      const item = rt.approvals.find((a) => a.id === appr[1]);
      if (!item) return json(404, { error: "Approval not found" });
      item.status = body.approve ? "approved" : "denied";
      await saveRuntime(rt);
      return json(200, item);
    }

    if (request.method === "POST" && url.pathname === "/api/hire") {
      const body = await readBody(request);
      const decision = evaluateGuardrail({ action: "hire", approved: true });
      if (!decision.allowed) return json(403, { error: decision.message, decision });
      const director = DIRECTORS.find((d) => d.id === body.directorId);
      if (!director) return json(400, { error: "Unknown director" });
      const worker = {
        id: `hire-${Date.now()}`,
        name: clip(String(body.name || "New Worker"), 40) || "New Worker",
        directorId: director.id,
        slug: director.slug,
      };
      rt.hired.push(worker);
      await appendMemory(director.slug, `Hired yellow-vest worker ${worker.name}.`);
      await saveRuntime(rt);
      return json(200, { worker });
    }

    return json(404, { error: "Not found" });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Server error";
    return json(500, { error: redactSecrets(message, requestKey) });
  }
}
