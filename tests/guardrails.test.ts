import { describe, expect, it } from "vitest";
import { assertNeverAutoSend, detectRiskyIntent, evaluateGuardrail } from "../src/shared/guardrails";

describe("safety guardrails", () => {
  it("never auto-sends email, even if someone marks it approved", () => {
    const decision = evaluateGuardrail({ action: "email_send", approved: true });
    expect(decision.allowed).toBe(false);
    expect(decision.title).toBe("Blocked — Human Approval Required");
    expect(assertNeverAutoSend().allowed).toBe(false);
  });

  it("hard-blocks unapproved spends", () => {
    const blocked = evaluateGuardrail({ action: "spend", approved: false });
    expect(blocked.allowed).toBe(false);
    expect(blocked.title).toBe("Blocked — Human Approval Required");
    const approved = evaluateGuardrail({ action: "spend", approved: true });
    expect(approved.allowed).toBe(true);
  });

  it("hard-blocks unapproved live publishes", () => {
    const blocked = evaluateGuardrail({ action: "publish", approved: false });
    expect(blocked.allowed).toBe(false);
    expect(blocked.message.toLowerCase()).toContain("publish");
    const approved = evaluateGuardrail({ action: "publish", approved: true });
    expect(approved.allowed).toBe(true);
  });

  it("detects risky task language", () => {
    expect(detectRiskyIntent("Please send an email to the partner")).toBe("email_send");
    expect(detectRiskyIntent("Buy ad credits and spend the budget")).toBe("spend");
    expect(detectRiskyIntent("Publish the ebook live on KDP")).toBe("publish");
  });

  it("routes finished work back for review", () => {
    const review = evaluateGuardrail({ action: "review" });
    expect(review.requiresApproval).toBe(true);
    expect(review.message.toLowerCase()).toContain("alex");
  });
});
