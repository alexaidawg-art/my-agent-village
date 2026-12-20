import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  decodeAgentSlug,
  isAllowedAgentSlug,
  readAllowedAgentFile,
  resolveAgentFile,
  resolveContainedPath,
  writeAllowedAgentMemory,
} from "../src/shared/agentsafe";

const TRAVERSAL_SLUGS = ["..", "foo/../../package", "../package.json", "..%2F", "..%2fpackage.json", "unknown-house"];

describe("agent path safety", () => {
  const roots: string[] = [];

  afterEach(() => {
    for (const root of roots) fs.rmSync(root, { recursive: true, force: true });
    roots.length = 0;
  });

  function tempAgents(): string {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "village-agents-"));
    roots.push(root);
    fs.mkdirSync(path.join(root, "research"), { recursive: true });
    fs.writeFileSync(path.join(root, "research", "persona.md"), "persona");
    fs.writeFileSync(path.join(root, "research", "memory.md"), "memory");
    fs.writeFileSync(path.join(path.dirname(root), "package.json"), "{\"secret\":true}");
    return root;
  }

  it("allows only known village slugs that match the strict pattern", () => {
    expect(isAllowedAgentSlug("project-zeus")).toBe(true);
    expect(isAllowedAgentSlug("grok-bot")).toBe(true);
    for (const slug of TRAVERSAL_SLUGS) {
      expect(isAllowedAgentSlug(slug), slug).toBe(false);
      expect(isAllowedAgentSlug(decodeAgentSlug(slug) ?? slug), slug).toBe(false);
    }
  });

  it("refuses to resolve traversal slugs for persona or memory reads", () => {
    const root = tempAgents();
    for (const slug of TRAVERSAL_SLUGS) {
      expect(resolveAgentFile(root, slug, "persona.md"), slug).toBeNull();
      expect(resolveAgentFile(root, slug, "memory.md"), slug).toBeNull();
      expect(readAllowedAgentFile(root, slug, "persona.md"), slug).toBeNull();
      expect(readAllowedAgentFile(root, slug, "memory.md"), slug).toBeNull();
    }
    expect(readAllowedAgentFile(root, "research", "memory.md")).toBe("memory");
  });

  it("refuses to write memory outside the agents directory", () => {
    const root = tempAgents();
    const outside = path.join(path.dirname(root), "package.json");
    const before = fs.readFileSync(outside, "utf8");
    for (const slug of TRAVERSAL_SLUGS) {
      expect(writeAllowedAgentMemory(root, slug, "pwned"), slug).toBe(false);
    }
    expect(fs.readFileSync(outside, "utf8")).toBe(before);
    expect(writeAllowedAgentMemory(root, "research", "updated")).toBe(true);
    expect(fs.readFileSync(path.join(root, "research", "memory.md"), "utf8")).toBe("updated");
  });

  it("keeps static file resolution inside dist", () => {
    const dist = path.resolve("dist");
    expect(resolveContainedPath(dist, "index.html")).toBe(path.join(dist, "index.html"));
    expect(resolveContainedPath(dist, "..", "package.json")).toBeNull();
    expect(resolveContainedPath(dist, "assets", "..", "..", "server", "index.ts")).toBeNull();
  });
});
