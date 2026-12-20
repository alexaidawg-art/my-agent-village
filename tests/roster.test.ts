import { describe, expect, it } from "vitest";
import { DIRECTORS, GROK_BOT } from "../src/shared/org";
import { routeTask } from "../src/shared/routing";
import fs from "node:fs";
import path from "node:path";

describe("official AI roster", () => {
  it("names Grok Bot as Chief of Staff", () => {
    expect(GROK_BOT.name).toBe("Grok Bot");
    expect(GROK_BOT.slug).toBe("grok-bot");
    expect(GROK_BOT.title).toBe("Chief of Staff");
  });

  it("assigns the locked AI brain to each project house", () => {
    const expected: Record<string, string> = {
      "project-zeus": "ChatGPT",
      "gadget-grove": "Meta AI",
      "kdp-ebooks": "Gemini + Canva",
      research: "Perplexity",
      "play-store": "Claude",
      marketing: "Zeely",
    };
    for (const director of DIRECTORS) {
      expect(director.aiBrain).toBe(expected[director.slug]);
      expect(director.name).toBe(expected[director.slug]);
      const persona = fs.readFileSync(path.join("agents", director.slug, "persona.md"), "utf8");
      expect(persona).toContain(expected[director.slug]);
      expect(persona).toContain("Grok Bot");
    }
    const cos = fs.readFileSync(path.join("agents", "grok-bot", "persona.md"), "utf8");
    expect(cos).toContain("Grok Bot");
    expect(cos).not.toContain("Atlas");
  });

  it("routes tasks by the assigned AI brain names", () => {
    expect(routeTask("Ask ChatGPT for a TikTok livestream script").slug).toBe("project-zeus");
    expect(routeTask("Have Meta AI draft an Instagram dropshipping angle").slug).toBe("gadget-grove");
    expect(routeTask("Gemini and Canva recipe book cover").slug).toBe("kdp-ebooks");
    expect(routeTask("Perplexity cited market research").slug).toBe("research");
    expect(routeTask("Claude Play Store game code").slug).toBe("play-store");
    expect(routeTask("Zeely paid ad creatives").slug).toBe("marketing");
  });
});
