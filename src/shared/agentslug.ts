import { DIRECTORS } from "./org.js";

export const AGENT_SLUG_RE = /^[a-z0-9-]+$/;
export const ALLOWED_AGENT_SLUGS = new Set(["grok-bot", ...DIRECTORS.map((d) => d.slug)]);
export const AGENT_FILES = new Set(["persona.md", "memory.md"]);

export function decodeAgentSlug(raw: string): string | null {
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

export function isAllowedAgentSlug(slug: string): boolean {
  return AGENT_SLUG_RE.test(slug) && ALLOWED_AGENT_SLUGS.has(slug);
}
