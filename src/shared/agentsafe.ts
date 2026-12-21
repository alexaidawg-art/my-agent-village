import fs from "node:fs";
import path from "node:path";
import { DIRECTORS } from "./org";
import { safeMkdir, safeWriteFile } from "./persist";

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

export function isInsideRoot(root: string, resolved: string): boolean {
  const base = path.resolve(root);
  const prefix = base.endsWith(path.sep) ? base : `${base}${path.sep}`;
  return resolved === base || resolved.startsWith(prefix);
}

export function resolveContainedPath(root: string, ...parts: string[]): string | null {
  const base = path.resolve(root);
  const resolved = path.resolve(base, ...parts);
  return isInsideRoot(base, resolved) ? resolved : null;
}

export function resolveAgentDir(agentsDir: string, slug: string): string | null {
  if (!isAllowedAgentSlug(slug)) return null;
  return resolveContainedPath(agentsDir, slug);
}

export function resolveAgentFile(agentsDir: string, slug: string, fileName: string): string | null {
  if (!AGENT_FILES.has(fileName)) return null;
  const dir = resolveAgentDir(agentsDir, slug);
  if (!dir) return null;
  return resolveContainedPath(agentsDir, slug, fileName);
}

export function readAllowedAgentFile(agentsDir: string, slug: string, fileName: "persona.md" | "memory.md"): string | null {
  const file = resolveAgentFile(agentsDir, slug, fileName);
  if (!file) return null;
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
}

export function writeAllowedAgentMemory(agentsDir: string, slug: string, body: string): boolean {
  const dir = resolveAgentDir(agentsDir, slug);
  const file = resolveAgentFile(agentsDir, slug, "memory.md");
  if (!dir || !file) return false;
  if (!safeMkdir(dir)) return false;
  const resolvedDir = path.resolve(dir);
  if (!isInsideRoot(agentsDir, resolvedDir)) return false;
  return safeWriteFile(file, body);
}
