export type GuardedAction = "email_send" | "spend" | "publish" | "hire" | "review";

export interface GuardrailDecision {
  allowed: boolean;
  action: GuardedAction;
  title: string;
  message: string;
  requiresApproval: boolean;
}

export interface ActionRequest {
  action: GuardedAction;
  approved?: boolean;
  detail?: string;
}

const BLOCK_TITLE = "Blocked — Human Approval Required";

export function evaluateGuardrail(req: ActionRequest): GuardrailDecision {
  const approved = Boolean(req.approved);

  if (req.action === "email_send") {
    return {
      allowed: false,
      action: "email_send",
      title: BLOCK_TITLE,
      message:
        "Emails always remain drafts in My Agent Village. Nothing is auto-sent. Review the draft and send it yourself if you choose.",
      requiresApproval: true,
    };
  }

  if (req.action === "spend") {
    if (approved) {
      return {
        allowed: true,
        action: "spend",
        title: "Spend approved",
        message: "Alex approved this spend. The village still records it for the ledger.",
        requiresApproval: false,
      };
    }
    return {
      allowed: false,
      action: "spend",
      title: BLOCK_TITLE,
      message:
        "No money or paid credits can be spent without Alex's explicit approval. The request is waiting in the approvals panel.",
      requiresApproval: true,
    };
  }

  if (req.action === "publish") {
    if (approved) {
      return {
        allowed: true,
        action: "publish",
        title: "Publish approved",
        message: "Alex approved this live publish. The director may proceed with the approved item only.",
        requiresApproval: false,
      };
    }
    return {
      allowed: false,
      action: "publish",
      title: BLOCK_TITLE,
      message:
        "No live publishing or posting happens without Alex's explicit approval. Drafts stay inside the village.",
      requiresApproval: true,
    };
  }

  if (req.action === "hire") {
    if (approved) {
      return {
        allowed: true,
        action: "hire",
        title: "Hire approved",
        message: "Alex hired this candidate. A yellow-vest worker will join the director's building.",
        requiresApproval: false,
      };
    }
    return {
      allowed: false,
      action: "hire",
      title: BLOCK_TITLE,
      message: "Hiring always needs Alex's yes after an interview in Town Hall.",
      requiresApproval: true,
    };
  }

  return {
    allowed: true,
    action: "review",
    title: "Routed to Alex",
    message: "Finished work always comes back to Alex for review before anything leaves the village.",
    requiresApproval: true,
  };
}

export function detectRiskyIntent(task: string): GuardedAction | null {
  const t = task.toLowerCase();
  if (/\b(send|email|e-mail|mail this|shoot .* email)\b/.test(t) && /\b(email|e-mail|inbox|mail)\b/.test(t)) {
    return "email_send";
  }
  if (/\b(spend|buy|purchase|pay|paid credits|ad spend|budget \$|checkout with card)\b/.test(t)) {
    return "spend";
  }
  if (/\b(publish|post live|go live|upload to (kdp|shopify|play store)|tweet|post to instagram)\b/.test(t)) {
    return "publish";
  }
  return null;
}

export function assertNeverAutoSend(): GuardrailDecision {
  return evaluateGuardrail({ action: "email_send", approved: true });
}
