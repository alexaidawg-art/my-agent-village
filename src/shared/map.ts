import type { BuildingId } from "./org";

export type { BuildingId };
import type { WalkGrid } from "./pathfinding";

export const MAP_W = 56;
export const MAP_H = 40;
export const TILE = 16;

export type TileKind =
  | "grass"
  | "path"
  | "square"
  | "yard"
  | "door"
  | "building"
  | "water"
  | "tree"
  | "lantern"
  | "flower"
  | "fountain";

export interface BuildingDef {
  id: BuildingId;
  name: string;
  shortName: string;
  x: number;
  y: number;
  w: number;
  h: number;
  doorX: number;
  doorY: number;
  yardX: number;
  yardY: number;
  roof: string;
  wall: string;
  trim: string;
  sign: string;
}

export interface TownMap {
  width: number;
  height: number;
  tiles: TileKind[][];
  walkable: boolean[][];
  buildings: BuildingDef[];
  square: { x: number; y: number };
  spawn: { x: number; y: number };
}

export const BUILDINGS: BuildingDef[] = [
  {
    id: "town-hall",
    name: "Town Hall",
    shortName: "Town Hall",
    x: 22,
    y: 1,
    w: 12,
    h: 8,
    doorX: 28,
    doorY: 8,
    yardX: 28,
    yardY: 10,
    roof: "#6b2d3c",
    wall: "#d8c4a0",
    trim: "#c9a227",
    sign: "TOWN HALL",
  },
  {
    id: "research",
    name: "Research",
    shortName: "Research",
    x: 2,
    y: 3,
    w: 10,
    h: 7,
    doorX: 7,
    doorY: 9,
    yardX: 7,
    yardY: 11,
    roof: "#2a4a78",
    wall: "#cfc6b4",
    trim: "#7ec8e3",
    sign: "OBSERVATORY",
  },
  {
    id: "project-zeus",
    name: "Project Zeus",
    shortName: "Project Zeus",
    x: 44,
    y: 3,
    w: 10,
    h: 7,
    doorX: 49,
    doorY: 9,
    yardX: 49,
    yardY: 11,
    roof: "#4a2870",
    wall: "#d8c8e8",
    trim: "#ff6ad5",
    sign: "PROJECT ZEUS",
  },
  {
    id: "kdp-ebooks",
    name: "KDP / Canva Ebooks",
    shortName: "KDP Ebooks",
    x: 1,
    y: 16,
    w: 10,
    h: 7,
    doorX: 10,
    doorY: 19,
    yardX: 12,
    yardY: 19,
    roof: "#8c3a3a",
    wall: "#ead9b8",
    trim: "#e8d5a3",
    sign: "KDP EBOOKS",
  },
  {
    id: "gadget-grove",
    name: "Gadget Grove",
    shortName: "Gadget Grove",
    x: 45,
    y: 16,
    w: 10,
    h: 7,
    doorX: 45,
    doorY: 19,
    yardX: 43,
    yardY: 19,
    roof: "#1f7a4d",
    wall: "#d5e6d0",
    trim: "#39d98a",
    sign: "GADGET GROVE",
  },
  {
    id: "play-store",
    name: "Play Store Games",
    shortName: "Play Store",
    x: 2,
    y: 28,
    w: 10,
    h: 7,
    doorX: 7,
    doorY: 28,
    yardX: 7,
    yardY: 26,
    roof: "#c45a1a",
    wall: "#f0d8b0",
    trim: "#ffe066",
    sign: "PLAY STORE",
  },
  {
    id: "marketing",
    name: "Marketing",
    shortName: "Marketing",
    x: 44,
    y: 28,
    w: 10,
    h: 7,
    doorX: 49,
    doorY: 28,
    yardX: 49,
    yardY: 26,
    roof: "#8a2434",
    wall: "#f0d0c8",
    trim: "#f0c14a",
    sign: "MARKETING",
  },
];

const WALKABLE_KINDS: Set<TileKind> = new Set(["grass", "path", "square", "yard", "door"]);

function fill(tiles: TileKind[][], kind: TileKind): void {
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) tiles[y][x] = kind;
  }
}

function setTile(tiles: TileKind[][], x: number, y: number, kind: TileKind): void {
  if (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H) return;
  tiles[y][x] = kind;
}

function paintRect(
  tiles: TileKind[][],
  x: number,
  y: number,
  w: number,
  h: number,
  kind: TileKind,
): void {
  for (let yy = y; yy < y + h; yy++) {
    for (let xx = x; xx < x + w; xx++) setTile(tiles, xx, yy, kind);
  }
}

function carvePath(tiles: TileKind[][], x0: number, y0: number, x1: number, y1: number): void {
  let x = x0;
  let y = y0;
  const stamp = (px: number, py: number) => {
    for (let oy = 0; oy <= 1; oy++) {
      for (let ox = 0; ox <= 1; ox++) {
        const tx = px + ox;
        const ty = py + oy;
        if (tx < 0 || ty < 0 || tx >= MAP_W || ty >= MAP_H) continue;
        const cur = tiles[ty][tx];
        if (cur === "building" || cur === "fountain" || cur === "water" || cur === "door") continue;
        tiles[ty][tx] = "path";
      }
    }
  };
  stamp(x, y);
  while (x !== x1) {
    x += x < x1 ? 1 : -1;
    stamp(x, y);
  }
  while (y !== y1) {
    y += y < y1 ? 1 : -1;
    stamp(x, y);
  }
}

function isBuildingTile(b: BuildingDef, x: number, y: number): boolean {
  return x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h;
}

export function buildTownMap(): TownMap {
  const tiles: TileKind[][] = Array.from({ length: MAP_H }, () =>
    Array.from({ length: MAP_W }, () => "grass" as TileKind),
  );
  fill(tiles, "grass");

  const square = { x: 28, y: 19 };

  for (let y = 14; y <= 24; y++) {
    for (let x = 21; x <= 35; x++) {
      const dx = x - square.x;
      const dy = y - square.y;
      if (dx * dx + dy * dy * 1.15 <= 52) tiles[y][x] = "square";
    }
  }

  paintRect(tiles, square.x - 1, square.y - 1, 3, 3, "fountain");
  setTile(tiles, square.x, square.y, "fountain");

  for (const b of BUILDINGS) {
    paintRect(tiles, b.x, b.y, b.w, b.h, "building");
    setTile(tiles, b.doorX, b.doorY, "door");
    const yardTiles = [
      [b.yardX, b.yardY],
      [b.yardX - 1, b.yardY],
      [b.yardX + 1, b.yardY],
      [b.yardX, b.yardY + (b.doorY >= b.y + b.h - 1 ? 1 : b.doorY <= b.y ? -1 : 0)],
    ];
    for (const [yx, yy] of yardTiles) {
      if (yx < 0 || yy < 0 || yx >= MAP_W || yy >= MAP_H) continue;
      if (tiles[yy][yx] === "grass") tiles[yy][yx] = "yard";
    }
  }

  const routes: Record<string, [number, number][]> = {
    "town-hall": [
      [28, 8],
      [28, 21],
    ],
    research: [
      [7, 9],
      [7, 13],
      [13, 13],
      [13, 19],
      [21, 19],
    ],
    "project-zeus": [
      [49, 9],
      [49, 13],
      [43, 13],
      [43, 19],
      [35, 19],
    ],
    "kdp-ebooks": [
      [10, 19],
      [21, 19],
    ],
    "gadget-grove": [
      [45, 19],
      [35, 19],
    ],
    "play-store": [
      [7, 28],
      [7, 24],
      [13, 24],
      [13, 19],
    ],
    marketing: [
      [49, 28],
      [49, 24],
      [43, 24],
      [43, 19],
    ],
  };

  for (const b of BUILDINGS) {
    const points = routes[b.id];
    for (let i = 0; i < points.length - 1; i++) {
      carvePath(tiles, points[i][0], points[i][1], points[i + 1][0], points[i + 1][1]);
    }
    setTile(tiles, b.doorX, b.doorY, "door");
  }

  const lanterns = [
    [20, 14],
    [36, 14],
    [20, 24],
    [36, 24],
    [28, 13],
    [28, 25],
  ];
  for (const [lx, ly] of lanterns) {
    if (tiles[ly][lx] === "grass" || tiles[ly][lx] === "square") tiles[ly][lx] = "lantern";
  }

  const trees = [
    [16, 6],
    [18, 12],
    [14, 22],
    [16, 32],
    [39, 6],
    [38, 12],
    [40, 23],
    [38, 33],
    [24, 32],
    [32, 33],
    [12, 14],
    [42, 14],
    [4, 13],
    [51, 13],
    [4, 26],
    [51, 26],
    [18, 36],
    [36, 36],
  ];
  for (const [tx, ty] of trees) {
    if (tiles[ty]?.[tx] === "grass") tiles[ty][tx] = "tree";
  }

  const flowers = [
    [19, 16],
    [37, 16],
    [19, 22],
    [37, 22],
    [25, 12],
    [31, 12],
    [25, 27],
    [31, 27],
  ];
  for (const [fx, fy] of flowers) {
    if (tiles[fy][fx] === "grass") tiles[fy][fx] = "flower";
  }

  for (const b of BUILDINGS) {
    setTile(tiles, b.doorX, b.doorY, "door");
    if (tiles[b.yardY]?.[b.yardX] && tiles[b.yardY][b.yardX] !== "door") {
      if (!BUILDINGS.some((other) => isBuildingTile(other, b.yardX, b.yardY) && tiles[b.yardY][b.yardX] !== "door")) {
        if (tiles[b.yardY][b.yardX] !== "building") tiles[b.yardY][b.yardX] = "yard";
      }
    }
  }

  const walkable: boolean[][] = tiles.map((row) => row.map((kind) => WALKABLE_KINDS.has(kind)));

  return {
    width: MAP_W,
    height: MAP_H,
    tiles,
    walkable,
    buildings: BUILDINGS,
    square,
    spawn: { x: 28, y: 22 },
  };
}

export function townWalkGrid(map: TownMap = buildTownMap()): WalkGrid {
  return { width: map.width, height: map.height, walkable: map.walkable };
}

export function buildingById(id: BuildingId): BuildingDef {
  return BUILDINGS.find((b) => b.id === id)!;
}

export const INTERIOR_W = 24;
export const INTERIOR_H = 16;

export interface InteriorMap {
  buildingId: BuildingId;
  width: number;
  height: number;
  tiles: TileKind[][];
  walkable: boolean[][];
  exit: { x: number; y: number };
  seats: { x: number; y: number; occupant: string }[];
  workspots: { x: number; y: number }[];
}

export function buildInterior(buildingId: BuildingId): InteriorMap {
  const tiles: TileKind[][] = Array.from({ length: INTERIOR_H }, () =>
    Array.from({ length: INTERIOR_W }, () => "square" as TileKind),
  );
  for (let x = 0; x < INTERIOR_W; x++) {
    tiles[0][x] = "building";
    tiles[INTERIOR_H - 1][x] = "building";
  }
  for (let y = 0; y < INTERIOR_H; y++) {
    tiles[y][0] = "building";
    tiles[y][INTERIOR_W - 1] = "building";
  }

  const exit = { x: 12, y: INTERIOR_H - 2 };
  tiles[INTERIOR_H - 1][12] = "door";
  tiles[INTERIOR_H - 2][12] = "door";

  const seats: InteriorMap["seats"] = [];
  const workspots: InteriorMap["workspots"] = [];

  if (buildingId === "town-hall") {
    for (let x = 8; x <= 15; x++) {
      tiles[7][x] = "building";
      tiles[8][x] = "building";
    }
    seats.push({ x: 12, y: 5, occupant: "alex" });
    const directorSeats = [
      { x: 8, y: 6, occupant: "lumen" },
      { x: 10, y: 6, occupant: "bolt" },
      { x: 14, y: 6, occupant: "quill" },
      { x: 8, y: 10, occupant: "nova" },
      { x: 12, y: 10, occupant: "pixel" },
      { x: 16, y: 10, occupant: "echo" },
    ];
    seats.push(...directorSeats);
    tiles[6][12] = "yard";
    for (const s of directorSeats) tiles[s.y][s.x] = "yard";
    workspots.push({ x: 4, y: 4 }, { x: 19, y: 4 });
  } else {
    for (let x = 4; x <= 8; x++) tiles[5][x] = "building";
    for (let x = 15; x <= 19; x++) tiles[5][x] = "building";
    tiles[4][6] = "yard";
    tiles[4][17] = "yard";
    workspots.push({ x: 6, y: 4 }, { x: 17, y: 4 }, { x: 12, y: 6 });
    seats.push({ x: 6, y: 4, occupant: "director" }, { x: 17, y: 4, occupant: "worker" });
  }

  const walkable = tiles.map((row, y) =>
    row.map((kind, x) => {
      if (kind === "door" || kind === "yard" || kind === "square" || kind === "path") return true;
      if (buildingId === "town-hall" && seats.some((s) => s.x === x && s.y === y)) return true;
      return false;
    }),
  );
  walkable[exit.y][exit.x] = true;
  walkable[INTERIOR_H - 1][12] = true;

  return {
    buildingId,
    width: INTERIOR_W,
    height: INTERIOR_H,
    tiles,
    walkable,
    exit,
    seats,
    workspots,
  };
}

export function interiorWalkGrid(interior: InteriorMap): WalkGrid {
  return { width: interior.width, height: interior.height, walkable: interior.walkable };
}
