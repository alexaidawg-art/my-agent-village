export interface Point {
  x: number;
  y: number;
}

export interface WalkGrid {
  width: number;
  height: number;
  walkable: boolean[][];
}

const DIRS: Point[] = [
  { x: 1, y: 0 },
  { x: -1, y: 0 },
  { x: 0, y: 1 },
  { x: 0, y: -1 },
];

export function inBounds(grid: WalkGrid, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < grid.width && y < grid.height;
}

export function isWalkable(grid: WalkGrid, x: number, y: number): boolean {
  return inBounds(grid, x, y) && grid.walkable[y][x];
}

function key(p: Point): string {
  return `${p.x},${p.y}`;
}

function heuristic(a: Point, b: Point): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

export function findPath(grid: WalkGrid, start: Point, goal: Point): Point[] | null {
  if (!isWalkable(grid, start.x, start.y) || !isWalkable(grid, goal.x, goal.y)) {
    return null;
  }
  if (start.x === goal.x && start.y === goal.y) return [{ ...start }];

  const open: Point[] = [{ ...start }];
  const came = new Map<string, string>();
  const gScore = new Map<string, number>([[key(start), 0]]);
  const fScore = new Map<string, number>([[key(start), heuristic(start, goal)]]);
  const closed = new Set<string>();

  while (open.length) {
    open.sort((a, b) => (fScore.get(key(a)) ?? Infinity) - (fScore.get(key(b)) ?? Infinity));
    const current = open.shift()!;
    const ck = key(current);
    if (closed.has(ck)) continue;
    closed.add(ck);

    if (current.x === goal.x && current.y === goal.y) {
      const path: Point[] = [{ ...current }];
      let cursor = ck;
      while (came.has(cursor)) {
        cursor = came.get(cursor)!;
        const [x, y] = cursor.split(",").map(Number);
        path.push({ x, y });
      }
      path.reverse();
      return path;
    }

    for (const d of DIRS) {
      const nx = current.x + d.x;
      const ny = current.y + d.y;
      if (!isWalkable(grid, nx, ny)) continue;
      const nk = `${nx},${ny}`;
      if (closed.has(nk)) continue;
      const tentative = (gScore.get(ck) ?? Infinity) + 1;
      if (tentative < (gScore.get(nk) ?? Infinity)) {
        came.set(nk, ck);
        gScore.set(nk, tentative);
        fScore.set(nk, tentative + heuristic({ x: nx, y: ny }, goal));
        if (!open.some((p) => p.x === nx && p.y === ny)) {
          open.push({ x: nx, y: ny });
        }
      }
    }
  }

  return null;
}

export function nearestWalkable(grid: WalkGrid, target: Point, maxRadius = 8): Point | null {
  if (isWalkable(grid, target.x, target.y)) return { ...target };
  for (let r = 1; r <= maxRadius; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        const x = target.x + dx;
        const y = target.y + dy;
        if (isWalkable(grid, x, y)) return { x, y };
      }
    }
  }
  return null;
}
