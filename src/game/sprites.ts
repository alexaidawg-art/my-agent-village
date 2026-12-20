import type { AgentDef } from "../shared/org";

export type Dir = "down" | "up" | "left" | "right";
export type Pose = "walk" | "sit" | "phone";

export interface SpriteDraw {
  dir: Dir;
  frame: number;
  pose: Pose;
  scale?: number;
}

function px(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
  s: number,
): void {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), s, s);
}

function rect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
): void {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

export function drawCharacter(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  agent: AgentDef,
  draw: SpriteDraw,
): void {
  const s = draw.scale ?? 3;
  const p = agent.palette;
  const dir = draw.dir;
  const frame = draw.frame % 3;
  const sit = draw.pose === "sit";
  const phone = draw.pose === "phone";
  const stride = sit ? 0 : frame === 1 ? -1 : frame === 2 ? 1 : 0;
  const bob = sit ? 2 : frame === 0 ? 0 : 1;

  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));

  // shadow
  ctx.fillStyle = "rgba(0,0,0,0.28)";
  ctx.beginPath();
  ctx.ellipse(8 * s, 23 * s, 6 * s, 2 * s, 0, 0, Math.PI * 2);
  ctx.fill();

  const ox = 0;
  const oy = bob;

  // legs
  if (sit) {
    rect(ctx, ox + 4 * s, oy + 16 * s, 3 * s, 4 * s, p.pants);
    rect(ctx, ox + 9 * s, oy + 16 * s, 3 * s, 4 * s, p.pants);
    rect(ctx, ox + 3 * s, oy + 19 * s, 4 * s, 2 * s, p.shoes);
    rect(ctx, ox + 9 * s, oy + 19 * s, 4 * s, 2 * s, p.shoes);
  } else if (dir === "left" || dir === "right") {
    const flip = dir === "left" ? -1 : 1;
    rect(ctx, ox + (7 + stride * flip) * s, oy + 16 * s, 3 * s, 5 * s, p.pants);
    rect(ctx, ox + (6 - stride * flip) * s, oy + 17 * s, 3 * s, 4 * s, p.pants);
    rect(ctx, ox + (7 + stride * flip) * s, oy + 21 * s, 3 * s, 2 * s, p.shoes);
    rect(ctx, ox + (5 - stride * flip) * s, oy + 21 * s, 3 * s, 2 * s, p.shoes);
  } else {
    rect(ctx, ox + (4 + (stride < 0 ? stride : 0)) * s, oy + 16 * s, 3 * s, 5 * s, p.pants);
    rect(ctx, ox + (9 + (stride > 0 ? stride : 0)) * s, oy + 16 * s, 3 * s, 5 * s, p.pants);
    rect(ctx, ox + (4 + (stride < 0 ? stride : 0)) * s, oy + 21 * s, 3 * s, 2 * s, p.shoes);
    rect(ctx, ox + (9 + (stride > 0 ? stride : 0)) * s, oy + 21 * s, 3 * s, 2 * s, p.shoes);
  }

  // torso
  const shirt = agent.accessory === "vest" ? "#f5d000" : p.shirt;
  rect(ctx, ox + 4 * s, oy + 10 * s, 8 * s, 7 * s, shirt);
  rect(ctx, ox + 3 * s, oy + 11 * s, 2 * s, 5 * s, shirt);
  rect(ctx, ox + 11 * s, oy + 11 * s, 2 * s, 5 * s, shirt);
  if (agent.accessory === "vest") {
    rect(ctx, ox + 5 * s, oy + 10 * s, 6 * s, 6 * s, p.shirt);
    rect(ctx, ox + 4 * s, oy + 10 * s, 8 * s, 2 * s, "#f5d000");
    rect(ctx, ox + 7 * s, oy + 12 * s, 2 * s, 4 * s, "#f5d000");
  }
  if (agent.accessory === "tie") {
    rect(ctx, ox + 7 * s, oy + 10 * s, 2 * s, 5 * s, p.accent);
  }
  if (agent.role === "cho") {
    rect(ctx, ox + 4 * s, oy + 10 * s, 8 * s, 1 * s, p.accent);
  }

  // arms
  if (phone) {
    rect(ctx, ox + 11 * s, oy + 8 * s, 2 * s, 5 * s, p.skin);
    rect(ctx, ox + 12 * s, oy + 6 * s, 3 * s, 4 * s, "#1a1a1a");
    rect(ctx, ox + 12.5 * s, oy + 6.5 * s, 2 * s, 2.5 * s, "#39d98a");
  } else if (!sit) {
    const armSwing = stride;
    rect(ctx, ox + 2 * s, oy + (11 + armSwing) * s, 2 * s, 5 * s, p.skin);
    rect(ctx, ox + 12 * s, oy + (11 - armSwing) * s, 2 * s, 5 * s, p.skin);
  } else {
    rect(ctx, ox + 3 * s, oy + 12 * s, 2 * s, 4 * s, p.skin);
    rect(ctx, ox + 11 * s, oy + 12 * s, 2 * s, 4 * s, p.skin);
  }

  // head
  rect(ctx, ox + 4 * s, oy + 3 * s, 8 * s, 8 * s, p.skin);
  rect(ctx, ox + 3 * s, oy + 4 * s, 1 * s, 5 * s, p.skin);
  rect(ctx, ox + 12 * s, oy + 4 * s, 1 * s, 5 * s, p.skin);

  // hair
  rect(ctx, ox + 3 * s, oy + 2 * s, 10 * s, 4 * s, p.hair);
  rect(ctx, ox + 3 * s, oy + 4 * s, 2 * s, 4 * s, p.hair);
  rect(ctx, ox + 11 * s, oy + 4 * s, 2 * s, 4 * s, p.hair);
  if (dir === "up") {
    rect(ctx, ox + 4 * s, oy + 3 * s, 8 * s, 7 * s, p.hair);
  }

  // face
  if (dir !== "up") {
    const eyeY = oy + 6 * s;
    if (dir === "left") {
      px(ctx, ox + 5 * s, eyeY, "#1a1a1a", s);
    } else if (dir === "right") {
      px(ctx, ox + 10 * s, eyeY, "#1a1a1a", s);
    } else {
      px(ctx, ox + 6 * s, eyeY, "#1a1a1a", s);
      px(ctx, ox + 9 * s, eyeY, "#1a1a1a", s);
      rect(ctx, ox + 7 * s, oy + 9 * s, 2 * s, 1 * s, "#c47a6a");
    }
  }

  if (agent.accessory === "glasses" && dir !== "up") {
    rect(ctx, ox + 5 * s, oy + 6 * s, 3 * s, 2 * s, "rgba(180,220,255,0.55)");
    rect(ctx, ox + 8 * s, oy + 6 * s, 3 * s, 2 * s, "rgba(180,220,255,0.55)");
    rect(ctx, ox + 5 * s, oy + 6 * s, 6 * s, 1 * s, "#333");
  }
  if (agent.accessory === "headset") {
    rect(ctx, ox + 3 * s, oy + 5 * s, 1 * s, 4 * s, p.accent);
    rect(ctx, ox + 12 * s, oy + 5 * s, 1 * s, 4 * s, p.accent);
    rect(ctx, ox + 4 * s, oy + 2 * s, 8 * s, 1 * s, p.accent);
  }
  if (agent.accessory === "cap") {
    rect(ctx, ox + 3 * s, oy + 2 * s, 10 * s, 3 * s, p.accent);
    rect(ctx, ox + (dir === "left" ? 1 : 10) * s, oy + 4 * s, 5 * s, 1 * s, p.accent);
  }
  if (agent.accessory === "scarf") {
    rect(ctx, ox + 4 * s, oy + 10 * s, 8 * s, 2 * s, p.accent);
  }
  if (agent.accessory === "bow") {
    rect(ctx, ox + 6 * s, oy + 2 * s, 4 * s, 2 * s, p.accent);
  }

  ctx.restore();
}

export function portraitDataUrl(agent: AgentDef): string {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 80;
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = "#1b1f2a";
  ctx.fillRect(0, 0, 64, 80);
  drawCharacter(ctx, 8, 4, agent, { dir: "down", frame: 0, pose: "walk", scale: 3 });
  return c.toDataURL();
}
