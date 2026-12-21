import {
  TILE,
  buildInterior,
  buildTownMap,
  interiorWalkGrid,
  townWalkGrid,
  type BuildingId,
  type InteriorMap,
  type TownMap,
} from "../shared/map";
import { findPath, isWalkable, nearestWalkable, type Point, type WalkGrid } from "../shared/pathfinding";
import {
  ALEX,
  GROK_BOT,
  DIRECTORS,
  STARTER_WORKERS,
  type AgentDef,
} from "../shared/org";
import { api, type ChatReply, type TaskRecord, type VillageState } from "../api";
import { drawActors, drawInterior, drawTown, type ActorView } from "./render";
import type { Dir, Pose } from "./sprites";

export type ViewId = "town" | BuildingId;

interface Actor {
  id: string;
  agent: AgentDef;
  x: number;
  y: number;
  px: number;
  py: number;
  dir: Dir;
  frame: number;
  pose: Pose;
  path: Point[];
  speed: number;
  scene: ViewId;
  busy: boolean;
  talked: Set<string>;
  workTimer: number;
  label: string;
}

export interface GameHooks {
  onHint: (text: string) => void;
  onChat: (agent: AgentDef, history: { who: string; text: string; model?: string }[]) => void;
  onDeliverable: (task: TaskRecord) => void;
  onBlocked: (title: string, message: string) => void;
  onState: (state: VillageState) => void;
  onView: (view: ViewId) => void;
}

function dirFromDelta(dx: number, dy: number): Dir {
  if (Math.abs(dx) > Math.abs(dy)) return dx < 0 ? "left" : "right";
  return dy < 0 ? "up" : "down";
}

function tileOf(actor: Actor): Point {
  return { x: Math.round(actor.x), y: Math.round(actor.y) };
}

export class Game {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  map: TownMap;
  interiors = new Map<BuildingId, InteriorMap>();
  actors: Actor[] = [];
  view: ViewId = "town";
  keys = new Set<string>();
  mask = false;
  meeting = false;
  running = true;
  last = 0;
  camX = 0;
  camY = 0;
  scale = 3;
  hooks: GameHooks;
  chatHistory = new Map<string, { who: string; text: string; model?: string }[]>();
  hired: AgentDef[] = [];
  pendingTask: TaskRecord | null = null;
  lastM = 0;
  clickPath: Point[] | null = null;

  constructor(canvas: HTMLCanvasElement, hooks: GameHooks) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d")!;
    this.hooks = hooks;
    this.map = buildTownMap();
    for (const b of this.map.buildings) this.interiors.set(b.id, buildInterior(b.id));
    this.spawnCast();
    this.bind();
    this.resize();
    window.addEventListener("resize", () => this.resize());
  }

  spawnCast(): void {
    const add = (agent: AgentDef, x: number, y: number, scene: ViewId = "town") => {
      this.actors.push({
        id: agent.id,
        agent,
        x,
        y,
        px: x,
        py: y,
        dir: "down",
        frame: 0,
        pose: "walk",
        path: [],
        speed: agent.role === "cho" ? 3.2 : 2.4,
        scene,
        busy: false,
        talked: new Set(),
        workTimer: 0,
        label: agent.shortLabel,
      });
    };
    add(ALEX, this.map.spawn.x, this.map.spawn.y);
    add(GROK_BOT, this.map.spawn.x - 1, this.map.spawn.y);
    for (const d of DIRECTORS) {
      const b = this.map.buildings.find((x) => x.id === d.buildingId)!;
      add(d, b.yardX, b.yardY);
    }
    for (const w of STARTER_WORKERS) {
      const b = this.map.buildings.find((x) => x.id === w.buildingId)!;
      add(w, b.yardX + 1, b.yardY);
    }
  }

  bind(): void {
    window.addEventListener("keydown", (e) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT" || (e.target as HTMLElement)?.tagName === "TEXTAREA") {
        return;
      }
      this.keys.add(e.key.toLowerCase());
      if (e.key.toLowerCase() === "t") this.tryTalk();
      if (e.key.toLowerCase() === "m") {
        const now = performance.now();
        if (now - this.lastM < 400) this.summonGrokBot();
        this.lastM = now;
      }
      if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(e.key.toLowerCase())) {
        e.preventDefault();
      }
    });
    window.addEventListener("keyup", (e) => this.keys.delete(e.key.toLowerCase()));
    this.canvas.addEventListener("pointerdown", (e) => this.onPointer(e));
  }

  resize(): void {
    const stage = this.canvas.parentElement!;
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    this.canvas.width = w;
    this.canvas.height = h;
    this.ctx.imageSmoothingEnabled = false;
    if (this.view === "town") {
      const fit = Math.min(w / (this.map.width * TILE + 24), h / (this.map.height * TILE + 28));
      this.scale = Math.max(1.05, Math.min(2.2, fit * 0.96));
    } else {
      const fit = Math.min(w / (24 * TILE + 16), h / (16 * TILE + 16));
      this.scale = Math.max(0.85, Math.min(3.1, fit * 0.96));
    }
  }

  grid(): WalkGrid {
    if (this.view === "town") return townWalkGrid(this.map);
    return interiorWalkGrid(this.interiors.get(this.view)!);
  }

  alex(): Actor {
    return this.actors.find((a) => a.id === "alex")!;
  }

  grokBot(): Actor {
    return this.actors.find((a) => a.id === "grok-bot")!;
  }

  setView(view: ViewId): void {
    this.view = view;
    this.resize();
    this.hooks.onView(view);
    const alex = this.alex();
    if (view === "town") {
      alex.scene = "town";
      alex.x = this.map.spawn.x;
      alex.y = this.map.spawn.y;
      alex.path = [];
      this.grokBot().scene = "town";
      this.grokBot().x = this.map.spawn.x - 1;
      this.grokBot().y = this.map.spawn.y;
      this.grokBot().path = [];
      for (const a of this.actors) {
        if (a.agent.role === "director" || a.agent.role === "worker") {
          const b = this.map.buildings.find((x) => x.id === a.agent.buildingId);
          if (!b) continue;
          a.scene = "town";
          a.x = a.agent.role === "worker" ? b.yardX + 1 : b.yardX;
          a.y = b.yardY;
          a.path = [];
          a.pose = "walk";
        }
      }
    } else {
      const interior = this.interiors.get(view)!;
      alex.scene = view;
      alex.x = interior.exit.x;
      alex.y = interior.exit.y;
      alex.path = [];
      this.grokBot().scene = view;
      this.grokBot().x = interior.exit.x - 1;
      this.grokBot().y = interior.exit.y;
      this.grokBot().path = [];
      for (const a of this.actors) {
        if (a.agent.buildingId === view && a.agent.role !== "cho" && a.agent.role !== "cos") {
          a.scene = view;
          const spot = interior.workspots[0];
          a.x = spot.x;
          a.y = Math.min(interior.height - 3, spot.y + 2);
        }
      }
    }
    this.hooks.onHint(
      view === "town"
        ? "WASD / arrows to walk · Shift to run · click to path · T to talk · double-tap M for Grok Bot"
        : "Walk to the door at the bottom to leave · T to talk",
    );
  }

  onPointer(e: PointerEvent): void {
    const rect = this.canvas.getBoundingClientRect();
    const sx = (e.clientX - rect.left) * (this.canvas.width / rect.width);
    const sy = (e.clientY - rect.top) * (this.canvas.height / rect.height);
    const wx = (sx / this.scale + this.camX) / TILE;
    const wy = (sy / this.scale + this.camY) / TILE;
    const tx = Math.floor(wx);
    const ty = Math.floor(wy);

    const hit = this.actors.find((a) => a.scene === this.view && Math.abs(a.x - wx) < 0.8 && Math.abs(a.y - wy) < 1.1);
    if (hit && hit.id !== "alex") {
      this.openChat(hit);
      return;
    }

    if (this.view === "town") {
      const door = this.map.buildings.find((b) => b.doorX === tx && b.doorY === ty);
      if (door) {
        this.walkAlexTo({ x: door.doorX, y: door.doorY }, () => this.setView(door.id));
        return;
      }
    } else {
      const leaving = this.view;
      const interior = this.interiors.get(leaving)!;
      if (tx === interior.exit.x && (ty === interior.exit.y || ty === interior.height - 1)) {
        const b = this.map.buildings.find((x) => x.id === leaving)!;
        this.setView("town");
        const alex = this.alex();
        alex.x = b.yardX;
        alex.y = b.yardY;
        this.grokBot().x = b.yardX - 1;
        this.grokBot().y = b.yardY;
        return;
      }
    }

    const goal = nearestWalkable(this.grid(), { x: tx, y: ty });
    if (goal) this.walkAlexTo(goal);
  }

  walkAlexTo(goal: Point, done?: () => void): void {
    const alex = this.alex();
    const path = findPath(this.grid(), tileOf(alex), goal);
    if (!path) {
      this.hooks.onHint("That tile is blocked. Toggle Mask to see walkable paths.");
      return;
    }
    alex.path = path.slice(1);
    alex.busy = false;
    if (done) {
      const check = () => {
        if (alex.path.length === 0) done();
        else requestAnimationFrame(check);
      };
      requestAnimationFrame(check);
    }
  }

  tryTalk(): void {
    const alex = this.alex();
    const near = this.actors
      .filter((a) => a.scene === this.view && a.id !== "alex")
      .sort((a, b) => Math.hypot(a.x - alex.x, a.y - alex.y) - Math.hypot(b.x - alex.x, b.y - alex.y))[0];
    if (near && Math.hypot(near.x - alex.x, near.y - alex.y) < 2.2) this.openChat(near);
    else this.hooks.onHint("Walk closer to someone, then press T.");
  }

  openChat(actor: Actor): void {
    const hist = this.chatHistory.get(actor.id) ?? [];
    this.hooks.onChat(actor.agent, hist);
  }

  async sendChat(agentId: string, message: string): Promise<ChatReply> {
    const hist = this.chatHistory.get(agentId) ?? [];
    hist.push({ who: "Alex", text: message });
    const speaker =
      agentId === "everyone"
        ? "Everyone"
        : this.actors.find((a) => a.id === agentId)?.agent.name || DIRECTORS.find((d) => d.id === agentId)?.name || "Grok Bot";
    hist.push({ who: speaker, text: `${speaker} is thinking...` });
    this.chatHistory.set(agentId, hist);
    let res: ChatReply;
    try {
      res = await api.chat(agentId, message);
    } catch (err) {
      hist.pop();
      hist.push({
        who: speaker,
        text: err instanceof Error ? err.message : "No reply yet.",
      });
      this.chatHistory.set(agentId, hist);
      throw err;
    }
    hist.pop();
    hist.push({ who: res.speaker, text: res.reply, model: res.badge || res.model });
    this.chatHistory.set(agentId, hist);
    if (agentId === "grok-bot") {
      const lower = message.toLowerCase();
      const director = DIRECTORS.find(
        (d) =>
          lower.includes(d.name.toLowerCase()) ||
          lower.includes((d.villageName ?? "").toLowerCase()) ||
          lower.includes((d.aiBrain ?? "").toLowerCase()) ||
          lower.includes(d.slug.replace("-", " ")),
      );
      if (director && /(bring|fetch|call|summon|get)/.test(lower)) {
        this.fetchDirector(director.id);
      }
    }
    if (res.delegated?.task) {
      const director = this.actors.find((a) => a.agent.slug === res.delegated!.task.slug && a.agent.role === "director");
      if (director) this.fetchDirector(director.id);
      if (res.delegated.blocked) this.hooks.onBlocked(res.delegated.blocked.title, res.delegated.blocked.message);
      else if (res.delegated.task.deliverable) this.hooks.onDeliverable(res.delegated.task);
      const state = await api.state();
      this.hooks.onState(state);
    }
    return res;
  }

  summonGrokBot(): void {
    const atlas = this.grokBot();
    const alex = this.alex();
    atlas.scene = alex.scene;
    atlas.pose = "phone";
    const goal = nearestWalkable(this.grid(), { x: Math.round(alex.x) - 1, y: Math.round(alex.y) }) ?? tileOf(alex);
    const path = findPath(this.grid(), tileOf(atlas), goal);
    if (path) atlas.path = path.slice(1);
    this.hooks.onHint("Grok Bot is on the way.");
    setTimeout(() => {
      if (atlas.pose === "phone" && !this.pendingTask) atlas.pose = "walk";
    }, 2500);
  }

  fetchDirector(id: string): void {
    const director = this.actors.find((a) => a.id === id);
    const alex = this.alex();
    if (!director) return;
    this.grokBot().pose = "phone";
    director.scene = alex.scene;
    director.speed = 4.2;
    const goal = nearestWalkable(this.grid(), { x: Math.round(alex.x) + 1, y: Math.round(alex.y) }) ?? tileOf(alex);
    const path = findPath(this.grid(), tileOf(director), goal);
    if (path) director.path = path.slice(1);
    this.hooks.onHint(`${director.agent.name} is running over.`);
  }

  async delegate(
    text: string,
    directorId = "auto",
  ): Promise<{ task: TaskRecord; blocked?: { title: string; message: string } }> {
    const created = await api.createTask(text, directorId);
    if (created.blocked) this.hooks.onBlocked(created.blocked.title, created.blocked.message);
    this.pendingTask = created.blocked ? null : created.task;
    const atlas = this.grokBot();
    atlas.pose = "phone";
    const director = this.actors.find((a) => a.agent.slug === created.task.slug && a.agent.role === "director");
    this.hooks.onHint(`Grok Bot assigned this to ${created.task.directorName}. Status: Assigned.`);
    if (director && !created.blocked) {
      this.fetchDirector(director.id);
      director.workTimer = 4.5;
      director.busy = true;
      created.task.status = "working";
      this.hooks.onHint(`${created.task.directorName} is working. Status: Working.`);
    }
    const state = await api.state();
    this.hooks.onState(state);
    return created;
  }

  async finishWork(director: Actor): Promise<void> {
    if (!this.pendingTask) return;
    try {
      const done = await api.completeTask(this.pendingTask.id);
      this.pendingTask = null;
      director.busy = false;
      director.workTimer = 0;
      this.grokBot().pose = "walk";
      if (done.deliverable) this.hooks.onDeliverable(done);
      this.hooks.onHint(`${done.directorName} finished. Status: Done.`);
    } catch (err) {
      this.hooks.onHint(err instanceof Error ? err.message : "The director could not finish that task.");
    }
    const state = await api.state();
    this.hooks.onState(state);
  }

  startMeeting(): void {
    this.meeting = true;
    this.setView("town-hall");
    const interior = this.interiors.get("town-hall")!;
    const alex = this.alex();
    const head = interior.seats.find((s) => s.occupant === "alex")!;
    alex.x = head.x;
    alex.y = head.y;
    alex.pose = "sit";
    alex.dir = "down";
    alex.path = [];
    this.grokBot().scene = "town-hall";
    this.grokBot().x = 4;
    this.grokBot().y = 12;
    this.grokBot().pose = "walk";
    for (const d of DIRECTORS) {
      const actor = this.actors.find((a) => a.id === d.id)!;
      const seat = interior.seats.find((s) => s.occupant === d.id)!;
      actor.scene = "town-hall";
      actor.x = seat.x;
      actor.y = seat.y;
      actor.pose = "sit";
      actor.dir = seat.y < 8 ? "down" : "up";
      actor.label = d.shortLabel;
      actor.path = [];
    }
    this.hooks.onHint("Town Hall meeting. Talk to Everyone, or click a director.");
  }

  endMeeting(): void {
    this.meeting = false;
    for (const a of this.actors) a.pose = "walk";
    this.setView("town");
    for (const d of DIRECTORS) {
      const actor = this.actors.find((a) => a.id === d.id)!;
      const b = this.map.buildings.find((x) => x.id === d.buildingId)!;
      actor.scene = "town";
      actor.x = b.yardX;
      actor.y = b.yardY;
    }
    for (const w of this.actors.filter((a) => a.agent.role === "worker")) {
      const b = this.map.buildings.find((x) => x.id === w.agent.buildingId)!;
      w.scene = "town";
      w.x = b.yardX + 1;
      w.y = b.yardY;
    }
  }

  addWorker(agent: AgentDef): void {
    const b = this.map.buildings.find((x) => x.id === agent.buildingId)!;
    this.actors.push({
      id: agent.id,
      agent,
      x: b.yardX,
      y: b.yardY + 1,
      px: b.yardX,
      py: b.yardY + 1,
      dir: "down",
      frame: 0,
      pose: "walk",
      path: [],
      speed: 2.2,
      scene: "town",
      busy: false,
      talked: new Set(),
      workTimer: 0,
      label: agent.name,
    });
  }

  start(): void {
    const loop = (t: number) => {
      if (!this.running) return;
      const dt = Math.min(0.05, (t - this.last) / 1000 || 0.016);
      this.last = t;
      this.update(dt, t);
      this.draw(t);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  update(dt: number, t: number): void {
    this.updateAlex(dt);
    this.updateGrokBot(dt);
    this.updateNpcs(dt, t);
    this.checkDoors();
    this.updateCamera();
  }

  updateAlex(dt: number): void {
    const alex = this.alex();
    if (this.meeting) return;
    const run = this.keys.has("shift") ? 1.7 : 1;
    let dx = 0;
    let dy = 0;
    if (this.keys.has("a") || this.keys.has("arrowleft")) dx -= 1;
    if (this.keys.has("d") || this.keys.has("arrowright")) dx += 1;
    if (this.keys.has("w") || this.keys.has("arrowup")) dy -= 1;
    if (this.keys.has("s") || this.keys.has("arrowdown")) dy += 1;
    if (dx || dy) {
      alex.path = [];
      const len = Math.hypot(dx, dy) || 1;
      this.tryMove(alex, (dx / len) * alex.speed * run * dt, (dy / len) * alex.speed * run * dt);
      alex.dir = dirFromDelta(dx, dy);
      alex.frame = Math.floor(performance.now() / 120) % 3;
    } else if (alex.path.length) {
      this.followPath(alex, dt, alex.speed * run);
    } else {
      alex.frame = 0;
    }
  }

  updateGrokBot(dt: number): void {
    const atlas = this.grokBot();
    const alex = this.alex();
    if (atlas.scene !== alex.scene) {
      atlas.scene = alex.scene;
      atlas.x = alex.x - 1;
      atlas.y = alex.y;
    }
    if (this.meeting) return;
    const dist = Math.hypot(atlas.x - alex.x, atlas.y - alex.y);
    if (atlas.path.length) {
      this.followPath(atlas, dt, 3.4);
    } else if (dist > 1.6) {
      const goal = nearestWalkable(this.grid(), tileOf(alex));
      if (goal) {
        const path = findPath(this.grid(), tileOf(atlas), goal);
        if (path) atlas.path = path.slice(1);
      }
    }
    if (atlas.path.length) atlas.frame = Math.floor(performance.now() / 120) % 3;
    else atlas.frame = 0;
  }

  updateNpcs(dt: number, t: number): void {
    const alex = this.alex();
    for (const npc of this.actors) {
      if (npc.agent.role === "cho" || npc.agent.role === "cos") continue;

      if (npc.workTimer > 0) {
        npc.workTimer -= dt;
        if (npc.agent.buildingId) {
          const interior = this.interiors.get(npc.agent.buildingId)!;
          npc.scene = npc.agent.buildingId;
          npc.x = interior.workspots[0].x;
          npc.y = interior.workspots[0].y + 1;
        }
        if (npc.workTimer <= 0 && npc.agent.role === "director") {
          void this.finishWork(npc);
          if (npc.agent.buildingId) {
            const b = this.map.buildings.find((x) => x.id === npc.agent.buildingId)!;
            npc.scene = "town";
            npc.x = b.yardX;
            npc.y = b.yardY;
          }
        }
        continue;
      }

      if (npc.scene !== this.view && npc.scene !== "town") continue;

      if (this.meeting && npc.scene === "town-hall") continue;

      if (npc.scene === this.view) {
        const dist = Math.hypot(npc.x - alex.x, npc.y - alex.y);
        if (dist < 3.2) {
          npc.dir = dirFromDelta(alex.x - npc.x, alex.y - npc.y);
        }
      }

      if (npc.path.length) {
        this.followPath(npc, dt, npc.speed);
        npc.frame = Math.floor(t / 130) % 3;
        continue;
      }

      npc.frame = 0;
      if (npc.scene !== "town" || this.view !== "town") continue;

      if (npc.agent.role === "director" && !npc.busy) {
        const b = this.map.buildings.find((x) => x.id === npc.agent.buildingId)!;
        if (Math.hypot(npc.x - b.yardX, npc.y - b.yardY) > 1.4) {
          const path = findPath(townWalkGrid(this.map), tileOf(npc), { x: b.yardX, y: b.yardY });
          if (path) npc.path = path.slice(1);
        } else if (Math.random() < 0.004) {
          const gx = b.yardX + (Math.random() < 0.5 ? -1 : 1);
          const gy = b.yardY;
          if (isWalkable(townWalkGrid(this.map), gx, gy)) {
            const path = findPath(townWalkGrid(this.map), tileOf(npc), { x: gx, y: gy });
            if (path) npc.path = path.slice(1);
          }
        }
      }

      if (npc.agent.role === "worker") {
        if (Math.random() < 0.01) {
          const spots = this.map.tiles.flatMap((row, y) =>
            row.map((k, x) => (k === "path" || k === "square" ? { x, y } : null)).filter(Boolean),
          ) as Point[];
          const goal = spots[Math.floor(Math.random() * spots.length)];
          const path = findPath(townWalkGrid(this.map), tileOf(npc), goal);
          if (path) npc.path = path.slice(1);
        }
        for (const other of this.actors) {
          if (other.id === npc.id || other.scene !== "town") continue;
          if (npc.talked.has(other.id)) continue;
          if (Math.hypot(other.x - npc.x, other.y - npc.y) < 1.3) {
            npc.talked.add(other.id);
            npc.path = [];
            this.hooks.onHint(`${npc.agent.name} swapped notes with ${other.agent.name}.`);
            break;
          }
        }
      }
    }
  }

  followPath(actor: Actor, dt: number, speed: number): void {
    const next = actor.path[0];
    if (!next) return;
    const dx = next.x - actor.x;
    const dy = next.y - actor.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.08) {
      actor.x = next.x;
      actor.y = next.y;
      actor.path.shift();
      return;
    }
    actor.dir = dirFromDelta(dx, dy);
    actor.x += (dx / dist) * speed * dt;
    actor.y += (dy / dist) * speed * dt;
  }

  tryMove(actor: Actor, dx: number, dy: number): void {
    const grid = this.grid();
    const nx = actor.x + dx;
    const ny = actor.y + dy;
    if (isWalkable(grid, Math.round(nx), Math.round(actor.y))) actor.x = nx;
    if (isWalkable(grid, Math.round(actor.x), Math.round(ny))) actor.y = ny;
  }

  checkDoors(): void {
    if (this.meeting) return;
    const alex = this.alex();
    if (this.view === "town") {
      const door = this.map.buildings.find(
        (b) => Math.abs(alex.x - b.doorX) < 0.45 && Math.abs(alex.y - b.doorY) < 0.45,
      );
      if (door && (this.keys.has("w") || this.keys.has("arrowup") || this.keys.has("enter"))) {
        this.setView(door.id);
      }
    } else {
      const interior = this.interiors.get(this.view)!;
      if (Math.abs(alex.x - interior.exit.x) < 0.5 && alex.y >= interior.exit.y - 0.1) {
        if (this.keys.has("s") || this.keys.has("arrowdown")) {
          const b = this.map.buildings.find((x) => x.id === this.view)!;
          this.setView("town");
          alex.x = b.doorX;
          alex.y = b.doorY + (b.doorY < b.y + b.h / 2 ? -1 : 1);
          if (!isWalkable(townWalkGrid(this.map), Math.round(alex.x), Math.round(alex.y))) {
            alex.x = b.yardX;
            alex.y = b.yardY;
          }
        }
      }
    }
  }

  updateCamera(): void {
    const alex = this.alex();
    const viewW = this.canvas.width / this.scale;
    const viewH = this.canvas.height / this.scale;
    const worldW = (this.view === "town" ? this.map.width : 24) * TILE;
    const worldH = (this.view === "town" ? this.map.height : 16) * TILE;
    if (this.view !== "town" || (worldW <= viewW && worldH <= viewH)) {
      this.camX = (worldW - viewW) / 2;
      this.camY = (worldH - viewH) / 2;
      return;
    }
    this.camX = Math.max(0, Math.min(worldW - viewW, alex.x * TILE - viewW / 2));
    this.camY = Math.max(0, Math.min(worldH - viewH, alex.y * TILE - viewH / 2));
    if (worldW < viewW) this.camX = (worldW - viewW) / 2;
    if (worldH < viewH) this.camY = (worldH - viewH) / 2;
  }

  draw(t: number): void {
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#1a2418";
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.scale(this.scale, this.scale);
    ctx.translate(-this.camX, -this.camY);
    ctx.imageSmoothingEnabled = false;

    if (this.view === "town") drawTown(ctx, this.map, t, this.mask);
    else drawInterior(ctx, this.interiors.get(this.view)!, t, this.mask);

    const views: ActorView[] = this.actors
      .filter((a) => a.scene === this.view)
      .map((a) => ({
        id: a.id,
        agent: a.agent,
        x: a.x,
        y: a.y,
        dir: a.dir,
        frame: a.frame,
        pose: a.pose,
        label: a.agent.shortLabel,
      }));
    drawActors(ctx, views, 0, 0);
  }
}
