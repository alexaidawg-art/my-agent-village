import { TILE, type InteriorMap, type TownMap, type TileKind } from "../shared/map";
import type { AgentDef } from "../shared/org";
import { drawCharacter, type Dir, type Pose } from "./sprites";

export interface ActorView {
  id: string;
  agent: AgentDef;
  x: number;
  y: number;
  dir: Dir;
  frame: number;
  pose: Pose;
  label?: string;
}

function hash(x: number, y: number): number {
  return ((x * 374761393 + y * 668265263) >>> 0) % 1000;
}

function drawGrass(ctx: CanvasRenderingContext2D, x: number, y: number, t: number): void {
  const n = hash(x, y);
  ctx.fillStyle = n % 3 === 0 ? "#4f8a3a" : n % 3 === 1 ? "#457c34" : "#3f7330";
  ctx.fillRect(x, y, TILE, TILE);
  if (n % 7 === 0) {
    ctx.fillStyle = "#6aa84a";
    ctx.fillRect(x + 4, y + 6, 2, 2);
  }
  if (n % 11 === 0) {
    ctx.fillStyle = "#d9e87a";
    ctx.fillRect(x + 10, y + 3 + ((t / 400 + n) % 2), 1, 2);
  }
}

function drawCobble(ctx: CanvasRenderingContext2D, x: number, y: number, warm = false): void {
  ctx.fillStyle = warm ? "#d2c09a" : "#cbb892";
  ctx.fillRect(x, y, TILE, TILE);
  ctx.fillStyle = warm ? "#b39a72" : "#a8906c";
  ctx.fillRect(x, y, TILE, 1);
  ctx.fillRect(x, y, 1, TILE);
  ctx.fillStyle = "#efe4cc";
  ctx.fillRect(x + 3, y + 4, 4, 3);
  ctx.fillRect(x + 9, y + 9, 4, 3);
}

function drawTree(ctx: CanvasRenderingContext2D, x: number, y: number, t: number): void {
  const sway = Math.sin(t / 500 + x) * 1.2;
  ctx.fillStyle = "#5a3a22";
  ctx.fillRect(x + 6, y + 9, 4, 7);
  ctx.fillStyle = "#2f6b2a";
  ctx.beginPath();
  ctx.ellipse(x + 8 + sway, y + 7, 8, 7, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#3f8a34";
  ctx.beginPath();
  ctx.ellipse(x + 6 + sway, y + 5, 5, 4, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawLantern(ctx: CanvasRenderingContext2D, x: number, y: number, t: number): void {
  const flicker = 0.65 + Math.sin(t / 120 + x) * 0.2;
  ctx.fillStyle = "#3a3228";
  ctx.fillRect(x + 7, y + 6, 2, 10);
  ctx.fillStyle = `rgba(255, 196, 80, ${flicker})`;
  ctx.fillRect(x + 5, y + 3, 6, 5);
  ctx.fillStyle = "#c9a227";
  ctx.fillRect(x + 5, y + 2, 6, 1);
}

function drawFlower(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.fillStyle = "#3f7330";
  ctx.fillRect(x, y, TILE, TILE);
  ctx.fillStyle = "#e85d75";
  ctx.fillRect(x + 4, y + 6, 3, 3);
  ctx.fillStyle = "#f0c14a";
  ctx.fillRect(x + 9, y + 8, 3, 3);
}

function drawFountain(ctx: CanvasRenderingContext2D, map: TownMap, t: number): void {
  const cx = map.square.x * TILE;
  const cy = map.square.y * TILE;
  ctx.fillStyle = "#8a8478";
  ctx.beginPath();
  ctx.ellipse(cx + 8, cy + 10, 22, 14, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#6f6a60";
  ctx.beginPath();
  ctx.ellipse(cx + 8, cy + 10, 18, 11, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#4aa3c7";
  ctx.beginPath();
  ctx.ellipse(cx + 8, cy + 10, 14, 8, 0, 0, Math.PI * 2);
  ctx.fill();
  const jet = 8 + Math.sin(t / 180) * 3;
  ctx.fillStyle = "#d7f3ff";
  ctx.fillRect(cx + 6, cy + 8 - jet, 4, jet);
  ctx.fillStyle = "#c9a227";
  ctx.fillRect(cx + 5, cy + 6, 6, 3);
  for (let i = 0; i < 6; i++) {
    const a = t / 200 + i;
    ctx.fillStyle = "rgba(220,245,255,0.8)";
    ctx.fillRect(cx + 8 + Math.cos(a) * 10, cy + 8 + Math.sin(a * 1.3) * 5, 2, 2);
  }
}

function drawBuilding(
  ctx: CanvasRenderingContext2D,
  b: TownMap["buildings"][number],
  t: number,
): void {
  const x = b.x * TILE;
  const y = b.y * TILE;
  const w = b.w * TILE;
  const h = b.h * TILE;

  ctx.fillStyle = "rgba(0,0,0,0.22)";
  ctx.fillRect(x + 4, y + h - 4, w, 6);

  ctx.fillStyle = b.wall;
  ctx.fillRect(x, y + 18, w, h - 18);
  ctx.fillStyle = b.roof;
  ctx.beginPath();
  ctx.moveTo(x - 4, y + 22);
  ctx.lineTo(x + w / 2, y - 6);
  ctx.lineTo(x + w + 4, y + 22);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = b.trim;
  ctx.fillRect(x, y + 20, w, 3);

  // windows
  ctx.fillStyle = "#7ec8e3";
  for (let i = 0; i < Math.max(2, b.w - 3); i++) {
    const wx = x + 10 + i * 18;
    if (wx + 10 > x + w - 8) break;
    const glow = 0.7 + Math.sin(t / 300 + i) * 0.15;
    ctx.fillStyle = `rgba(180, 230, 255, ${glow})`;
    ctx.fillRect(wx, y + 32, 10, 10);
    ctx.fillStyle = "#3a2a20";
    ctx.fillRect(wx + 4, y + 32, 1, 10);
    ctx.fillRect(wx, y + 36, 10, 1);
  }

  // door
  const dx = b.doorX * TILE;
  const dy = b.doorY * TILE;
  ctx.fillStyle = "#5a3a22";
  ctx.fillRect(dx + 2, dy - 10, 12, 22);
  ctx.fillStyle = "#c9a227";
  ctx.fillRect(dx + 11, dy, 2, 2);

  // chimney smoke
  ctx.fillStyle = "#6a5344";
  ctx.fillRect(x + w - 18, y + 4, 8, 12);
  for (let i = 0; i < 4; i++) {
    const sy = y - ((t / 40 + i * 10) % 28);
    ctx.fillStyle = `rgba(220,220,220,${0.35 - i * 0.06})`;
    ctx.beginPath();
    ctx.arc(x + w - 14 + Math.sin(t / 200 + i) * 3, sy, 3 + i, 0, Math.PI * 2);
    ctx.fill();
  }

  // flag
  ctx.fillStyle = "#3a3228";
  ctx.fillRect(x + 8, y - 10, 2, 16);
  ctx.fillStyle = b.trim;
  const wave = Math.sin(t / 180) * 3;
  ctx.beginPath();
  ctx.moveTo(x + 10, y - 10);
  ctx.lineTo(x + 22 + wave, y - 6);
  ctx.lineTo(x + 10, y - 2);
  ctx.fill();

  // unique roof props
  if (b.id === "project-zeus") {
    ctx.strokeStyle = `rgba(255, 120, 220, ${0.6 + Math.sin(t / 150) * 0.3})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x + w / 2, y + 4, 12, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "#1a1028";
    ctx.fillRect(x + 10, y + 8, 28, 10);
    ctx.fillStyle = "#7CFFEF";
    ctx.font = "6px monospace";
    ctx.fillText("LIVE", x + 14, y + 16);
  }
  if (b.id === "gadget-grove") {
    ctx.fillStyle = "#39d98a";
    ctx.fillRect(x + 6, y + 24, w - 12, 6);
    ctx.fillStyle = "#8a5a2a";
    ctx.fillRect(x + w - 22, y + h - 16, 12, 10);
    ctx.fillRect(x + w - 34, y + h - 14, 10, 8);
  }
  if (b.id === "kdp-ebooks") {
    ctx.fillStyle = "#f4efe4";
    ctx.fillRect(x + w / 2 - 10, y + 2, 8, 10);
    ctx.fillRect(x + w / 2 + 2, y + 2, 8, 10);
    ctx.fillStyle = "#8c3a3a";
    ctx.fillRect(x + w / 2 - 1, y + 2, 2, 10);
    ctx.fillStyle = "#c4a574";
    ctx.fillRect(x + w - 20, y + 8, 10, 12);
  }
  if (b.id === "research") {
    ctx.fillStyle = "#b08a3a";
    ctx.beginPath();
    ctx.arc(x + w / 2, y + 8, 12, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = "#d8dde8";
    ctx.fillRect(x + w / 2 + 6, y + 2, 14, 3);
  }
  if (b.id === "play-store") {
    ctx.fillStyle = "#222";
    ctx.fillRect(x + 12, y + 6, 28, 12);
    ctx.fillStyle = "#ffe066";
    ctx.fillRect(x + 16, y + 10, 6, 4);
    ctx.fillRect(x + 28, y + 9, 3, 3);
    ctx.fillRect(x + 33, y + 11, 3, 3);
  }
  if (b.id === "marketing") {
    ctx.fillStyle = "#888";
    ctx.beginPath();
    ctx.arc(x + w - 16, y + 6, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#f0c14a";
    ctx.fillRect(x + 8, y + 8, 22, 10);
    ctx.fillStyle = "#8a2434";
    ctx.font = "6px monospace";
    ctx.fillText("GROW", x + 10, y + 16);
  }
  if (b.id === "town-hall") {
    ctx.fillStyle = "#c9a227";
    ctx.fillRect(x + w / 2 - 8, y + 2, 16, 8);
    ctx.fillStyle = "#6b2d3c";
    ctx.fillRect(x + 4, y + h - 8, w - 8, 4);
  }

  // sign
  ctx.fillStyle = "#1b1f2a";
  ctx.fillRect(x + 6, y + h - 18, w - 12, 10);
  ctx.fillStyle = b.trim;
  ctx.font = "7px monospace";
  ctx.fillText(b.sign, x + 10, y + h - 10);
}

export function drawTown(
  ctx: CanvasRenderingContext2D,
  map: TownMap,
  t: number,
  mask: boolean,
): void {
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const kind = map.tiles[y][x];
      const px = x * TILE;
      const py = y * TILE;
      if (kind === "grass" || kind === "yard" || kind === "tree" || kind === "lantern" || kind === "flower") {
        drawGrass(ctx, px, py, t);
      }
      if (kind === "path" || kind === "door") drawCobble(ctx, px, py, false);
      if (kind === "square" || kind === "fountain") drawCobble(ctx, px, py, true);
      if (kind === "yard") {
        ctx.fillStyle = "rgba(210, 190, 120, 0.18)";
        ctx.fillRect(px, py, TILE, TILE);
      }
      if (kind === "flower") drawFlower(ctx, px, py);
      if (kind === "tree") drawTree(ctx, px, py, t);
      if (kind === "lantern") drawLantern(ctx, px, py, t);
    }
  }

  drawFountain(ctx, map, t);
  for (const b of map.buildings) drawBuilding(ctx, b, t);

  // birds
  for (let i = 0; i < 4; i++) {
    const bx = ((t / 30 + i * 140) % (map.width * TILE + 40)) - 20;
    const by = 24 + i * 18 + Math.sin(t / 200 + i) * 6;
    ctx.strokeStyle = "#2a3344";
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.quadraticCurveTo(bx + 4, by - 3, bx + 8, by);
    ctx.stroke();
  }

  if (mask) {
    for (let y = 0; y < map.height; y++) {
      for (let x = 0; x < map.width; x++) {
        ctx.fillStyle = map.walkable[y][x] ? "rgba(40, 200, 80, 0.38)" : "rgba(210, 40, 40, 0.42)";
        ctx.fillRect(x * TILE, y * TILE, TILE, TILE);
      }
    }
  }
}

function interiorPalette(id: InteriorMap["buildingId"]): { floor: string; wall: string; accent: string } {
  switch (id) {
    case "town-hall":
      return { floor: "#6b4a32", wall: "#d8c4a0", accent: "#c9a227" };
    case "project-zeus":
      return { floor: "#2a2140", wall: "#3a2a58", accent: "#ff6ad5" };
    case "gadget-grove":
      return { floor: "#2a3a30", wall: "#d5e6d0", accent: "#39d98a" };
    case "kdp-ebooks":
      return { floor: "#5a4030", wall: "#ead9b8", accent: "#e8d5a3" };
    case "research":
      return { floor: "#243044", wall: "#cfc6b4", accent: "#7ec8e3" };
    case "play-store":
      return { floor: "#2c2438", wall: "#f0d8b0", accent: "#ffe066" };
    case "marketing":
      return { floor: "#3a2830", wall: "#f0d0c8", accent: "#f0c14a" };
  }
}

export function drawInterior(
  ctx: CanvasRenderingContext2D,
  interior: InteriorMap,
  t: number,
  mask: boolean,
): void {
  const pal = interiorPalette(interior.buildingId);
  for (let y = 0; y < interior.height; y++) {
    for (let x = 0; x < interior.width; x++) {
      const kind: TileKind = interior.tiles[y][x];
      const px = x * TILE;
      const py = y * TILE;
      if (kind === "building") {
        ctx.fillStyle = pal.wall;
        ctx.fillRect(px, py, TILE, TILE);
        ctx.fillStyle = "rgba(0,0,0,0.12)";
        ctx.fillRect(px, py + TILE - 2, TILE, 2);
      } else if (kind === "door") {
        ctx.fillStyle = "#5a3a22";
        ctx.fillRect(px, py, TILE, TILE);
      } else {
        ctx.fillStyle = pal.floor;
        ctx.fillRect(px, py, TILE, TILE);
        ctx.fillStyle = "rgba(255,255,255,0.04)";
        ctx.fillRect(px, py, TILE, 1);
      }
    }
  }

  // fireplace
  ctx.fillStyle = "#3a2a22";
  ctx.fillRect(2 * TILE, 1 * TILE, 3 * TILE, 2 * TILE);
  const fire = 0.6 + Math.sin(t / 90) * 0.3;
  ctx.fillStyle = `rgba(255, 140, 40, ${fire})`;
  ctx.fillRect(2.4 * TILE, 1.6 * TILE, 2 * TILE, TILE);

  // rug
  ctx.fillStyle = pal.accent;
  ctx.globalAlpha = 0.18;
  ctx.fillRect(5 * TILE, 4 * TILE, 14 * TILE, 8 * TILE);
  ctx.globalAlpha = 1;

  // bookshelves / cabinets
  ctx.fillStyle = "#4a3424";
  ctx.fillRect(1.2 * TILE, 4 * TILE, 1.4 * TILE, 4 * TILE);
  ctx.fillRect(21.4 * TILE, 4 * TILE, 1.4 * TILE, 4 * TILE);
  ctx.fillStyle = pal.accent;
  for (let i = 0; i < 4; i++) {
    ctx.fillRect(1.35 * TILE, (4.3 + i * 0.9) * TILE, 1.1 * TILE, 0.25 * TILE);
    ctx.fillRect(21.55 * TILE, (4.3 + i * 0.9) * TILE, 1.1 * TILE, 0.25 * TILE);
  }

  // screens / props
  ctx.fillStyle = "#111";
  ctx.fillRect(18 * TILE, 2 * TILE, 4 * TILE, 2 * TILE);
  ctx.fillStyle = pal.accent;
  ctx.globalAlpha = 0.7 + Math.sin(t / 140) * 0.2;
  ctx.fillRect(18.3 * TILE, 2.3 * TILE, 3.4 * TILE, 1.4 * TILE);
  ctx.globalAlpha = 1;

  // plants
  ctx.fillStyle = "#2f6b2a";
  ctx.beginPath();
  ctx.arc(3.2 * TILE, 12.5 * TILE, 8, 0, Math.PI * 2);
  ctx.arc(20.8 * TILE, 12.5 * TILE, 8, 0, Math.PI * 2);
  ctx.fill();

  if (interior.buildingId === "town-hall") {
    ctx.fillStyle = "#5a3a22";
    ctx.fillRect(8 * TILE, 7 * TILE, 8 * TILE, 2 * TILE);
    ctx.fillStyle = "#c9a227";
    ctx.fillRect(8 * TILE, 7 * TILE, 8 * TILE, 3);
    ctx.fillStyle = "#8c3a3a";
    ctx.fillRect(11.4 * TILE, 4.4 * TILE, 1.4 * TILE, 1.2 * TILE);
    ctx.fillStyle = "#d8c4a0";
    ctx.fillRect(10 * TILE, 1.3 * TILE, 4 * TILE, 1.2 * TILE);
  } else {
    ctx.fillStyle = "#5a3a22";
    ctx.fillRect(4 * TILE, 5 * TILE, 5 * TILE, TILE);
    ctx.fillRect(15 * TILE, 5 * TILE, 5 * TILE, TILE);
    ctx.fillStyle = "#2a3344";
    ctx.fillRect(5 * TILE, 4.2 * TILE, 1.4 * TILE, 0.8 * TILE);
    ctx.fillRect(16.4 * TILE, 4.2 * TILE, 1.4 * TILE, 0.8 * TILE);
    ctx.fillStyle = pal.accent;
    ctx.fillRect(5.15 * TILE, 4.3 * TILE, 1.1 * TILE, 0.55 * TILE);
    ctx.fillRect(16.55 * TILE, 4.3 * TILE, 1.1 * TILE, 0.55 * TILE);
    ctx.fillStyle = "#c4a574";
    ctx.fillRect(11 * TILE, 8 * TILE, 2 * TILE, 1.2 * TILE);
  }

  if (mask) {
    for (let y = 0; y < interior.height; y++) {
      for (let x = 0; x < interior.width; x++) {
        ctx.fillStyle = interior.walkable[y][x] ? "rgba(40, 200, 80, 0.38)" : "rgba(210, 40, 40, 0.42)";
        ctx.fillRect(x * TILE, y * TILE, TILE, TILE);
      }
    }
  }
}

export function drawActors(ctx: CanvasRenderingContext2D, actors: ActorView[], camX: number, camY: number): void {
  const sorted = [...actors].sort((a, b) => a.y - b.y);
  for (const a of sorted) {
    const sx = a.x * TILE - camX;
    const sy = a.y * TILE - camY - 18;
    drawCharacter(ctx, sx, sy, a.agent, { dir: a.dir, frame: a.frame, pose: a.pose, scale: 2 });
    if (a.label) {
      ctx.font = "8px Nunito, sans-serif";
      ctx.fillStyle = "rgba(0,0,0,0.55)";
      const w = ctx.measureText(a.label).width + 6;
      const lift = a.pose === "sit" ? 12 : 8;
      ctx.fillRect(sx + 16 - w / 2, sy - lift, w, 10);
      ctx.fillStyle = "#f4efe4";
      ctx.fillText(a.label, sx + 19 - w / 2, sy - lift + 8);
    }
  }
}
