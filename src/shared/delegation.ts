import { DIRECTORS, directorById, directorBySlug } from "./org.js";
import { routeTask, type RouteResult } from "./routing.js";

const SMALLTALK =
  /^(hi|hello|hey|thanks|thank you|ok|okay|yo|good morning|good evening|how are you|what's up|whats up)[\s!.?]*$/i;

const EXPLICIT = /\b(delegate|assign|route|hand off|handoff)\b/i;
const HAVE_DO = /\b(have|ask|tell|get)\b.+\b(write|draft|research|make|create|design|outline|prepare|build|plan)\b/i;
const ACTION =
  /\b(write|draft|research|create|make|design|outline|prepare|build|plan|brainstorm|investigate|audit|review|script|listing|campaign)\b/i;

export function looksLikeTask(message: string): boolean {
  const text = message.trim();
  if (!text || SMALLTALK.test(text)) return false;
  if (EXPLICIT.test(text) || HAVE_DO.test(text)) return true;
  if (ACTION.test(text) && text.split(/\s+/).length >= 3) return true;
  return routeTask(text).score > 0 && text.split(/\s+/).length >= 4;
}

export function assignDirector(text: string, directorId?: string | null): RouteResult {
  const wanted = directorId?.trim() ?? "";
  if (wanted && wanted !== "auto") {
    const director = directorById(wanted) ?? directorBySlug(wanted) ?? DIRECTORS.find((d) => d.slug === wanted);
    if (director) {
      return {
        slug: director.slug,
        directorId: director.id,
        directorName: director.name,
        reason: `Alex assigned this to ${director.name}.`,
        score: 99,
      };
    }
  }
  return routeTask(text);
}

export function taskStatusLabel(status: string): string {
  if (status === "queued" || status === "assigned") return "Assigned";
  if (status === "working") return "Working";
  if (status === "review" || status === "done") return "Done";
  if (status === "blocked") return "Blocked";
  return status;
}

export function liveBadge(model: string, provider: string, fallback = false): string {
  if (fallback || provider === "local" || model === "local-village") return "Local mode";
  return `Live · ${model}`;
}

export function fallbackNotice(reason: string): string {
  const clean = reason.replace(/\s+/g, " ").trim() || "the live model did not answer";
  return `OpenRouter fallback: ${clean}`;
}

export function withFallbackNotice(reply: string, reason?: string | null): string {
  if (!reason) return reply;
  const notice = fallbackNotice(reason);
  return reply.includes(notice) ? reply : `${notice}\n\n${reply}`;
}
