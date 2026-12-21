import { describe, expect, it } from "vitest";
import { routeTask } from "../src/shared/routing";

describe("task routing", () => {
  it("assigns livestream work to Project Zeus", () => {
    expect(routeTask("Draft a livestream rundown for tonight's Project Zeus episode").slug).toBe("project-zeus");
  });

  it("assigns Shopify gadget work to Gadget Grove", () => {
    expect(routeTask("Write a Shopify product listing for a new gadget").slug).toBe("gadget-grove");
  });

  it("assigns ebook work to KDP / Canva", () => {
    expect(routeTask("Outline a Canva ebook chapter for KDP").slug).toBe("kdp-ebooks");
  });

  it("assigns research briefs to Research", () => {
    expect(routeTask("Research competitor pricing and write a brief").slug).toBe("research");
  });

  it("assigns mobile game work to Play Store", () => {
    expect(routeTask("Design a Play Store screenshot set for the mobile game").slug).toBe("play-store");
  });

  it("assigns campaign work to Marketing", () => {
    expect(routeTask("Draft a marketing campaign and growth promo").slug).toBe("marketing");
  });
});
