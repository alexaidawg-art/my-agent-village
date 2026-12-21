export interface AgentFile {
  slug: string;
  name: string;
  persona: string;
  memory: string;
}

export interface TaskRecord {
  id: string;
  text: string;
  slug: string;
  directorName: string;
  status: "queued" | "assigned" | "working" | "review" | "done" | "blocked";
  deliverable?: Deliverable;
  createdAt: string;
}

export interface Deliverable {
  title: string;
  summary: string;
  sections: { heading: string; body: string }[];
  takeaways: string[];
  draftEmail?: string;
  needsApproval?: "spend" | "publish" | "email_send" | null;
  model?: string;
  provider?: string;
  badge?: string;
  fallback?: boolean;
  fallbackReason?: string;
}

export interface ChatReply {
  reply: string;
  speaker: string;
  model: string;
  provider: string;
  badge: string;
  fallback: boolean;
  fallbackReason?: string;
  replies?: ChatReply[];
  delegated?: {
    task: TaskRecord;
    blocked?: { title: string; message: string };
    route: { slug: string; directorName: string; reason: string };
  };
}

export interface ApprovalRecord {
  id: string;
  action: "spend" | "publish" | "email_send" | "hire";
  detail: string;
  status: "pending" | "approved" | "denied";
  createdAt: string;
}

export interface VillageState {
  agents: AgentFile[];
  tasks: TaskRecord[];
  approvals: ApprovalRecord[];
  hired: { id: string; name: string; directorId: string; slug: string }[];
  llm: {
    enabled: boolean;
    provider: string;
    badge: string;
    fallback: boolean;
    models: Record<string, string>;
  };
}

export const OPENROUTER_STORAGE_KEY = "my-agent-village.openrouter";

export function readBrowserOpenRouterKey(): string {
  try {
    return localStorage.getItem(OPENROUTER_STORAGE_KEY)?.trim() ?? "";
  } catch {
    return "";
  }
}

export function saveBrowserOpenRouterKey(key: string): void {
  localStorage.setItem(OPENROUTER_STORAGE_KEY, key.trim());
}

export function clearBrowserOpenRouterKey(): void {
  localStorage.removeItem(OPENROUTER_STORAGE_KEY);
}

function requestHeaders(): Record<string, string> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const key = readBrowserOpenRouterKey();
  if (key) headers["X-OpenRouter-Api-Key"] = key;
  return headers;
}

const REQUEST_TIMEOUT_MS = 30_000;

function sanitizeDiagnostic(text: string): string {
  return text
    .replace(/sk-or-v1-[A-Za-z0-9_-]+/g, "[redacted]")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 180);
}

async function readJsonBody(res: Response): Promise<Record<string, unknown>> {
  const raw = await res.text();
  if (!raw.trim()) return {};
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    const snippet = sanitizeDiagnostic(raw);
    if (!res.ok) {
      throw new Error(snippet ? `HTTP ${res.status}: ${snippet}` : `HTTP ${res.status}`);
    }
    throw new Error("The village returned an unreadable reply.");
  }
}

async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      ...init,
      headers: { ...requestHeaders(), ...(init?.headers ?? {}) },
      signal: controller.signal,
    });
    const body = await readJsonBody(res);
    if (!res.ok) {
      throw new Error(sanitizeDiagnostic(String(body.error || res.statusText || `HTTP ${res.status}`)) || `HTTP ${res.status}`);
    }
    return body as T;
  } catch (err) {
    if (err instanceof Error && (err.name === "AbortError" || /abort/i.test(err.message))) {
      throw new Error("The village timed out waiting for a reply.");
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export const api = {
  state: () => json<VillageState>("/api/state"),
  route: (text: string) => json<{ slug: string; directorName: string; reason: string }>("/api/route", {
    method: "POST",
    body: JSON.stringify({ text }),
  }),
  createTask: (text: string, directorId = "auto") =>
    json<{ task: TaskRecord; blocked?: { title: string; message: string }; route: { slug: string; directorName: string; reason: string } }>(
      "/api/tasks",
      {
        method: "POST",
        body: JSON.stringify({ text, directorId }),
      },
    ),
  completeTask: (id: string) => json<TaskRecord>(`/api/tasks/${id}/complete`, { method: "POST" }),
  chat: (agentId: string, message: string) =>
    json<ChatReply>("/api/chat", {
      method: "POST",
      body: JSON.stringify({ agentId, message }),
    }),
  appendMemory: (slug: string, note: string) =>
    json<{ ok: boolean }>(`/api/agents/${slug}/memory`, {
      method: "POST",
      body: JSON.stringify({ note }),
    }),
  requestApproval: (action: ApprovalRecord["action"], detail: string) =>
    json<{ approval: ApprovalRecord; decision: { title: string; message: string; allowed: boolean } }>(
      "/api/approvals",
      { method: "POST", body: JSON.stringify({ action, detail }) },
    ),
  resolveApproval: (id: string, approve: boolean) =>
    json<ApprovalRecord>(`/api/approvals/${id}`, {
      method: "POST",
      body: JSON.stringify({ approve }),
    }),
  hire: (directorId: string, name: string) =>
    json<{ worker: { id: string; name: string; directorId: string; slug: string } }>("/api/hire", {
      method: "POST",
      body: JSON.stringify({ directorId, name }),
    }),
  guard: (action: "email_send" | "spend" | "publish", detail: string) =>
    json<{ title: string; message: string; allowed: boolean }>("/api/guard", {
      method: "POST",
      body: JSON.stringify({ action, detail }),
    }),
  testOpenRouter: () =>
    json<{ ok: boolean; message: string }>("/api/openrouter/test", {
      method: "POST",
      body: JSON.stringify({}),
    }),
};
