import { describe, expect, it } from "vitest";
import { BUILDINGS, buildTownMap, townWalkGrid } from "../src/shared/map";
import { findPath, isWalkable, type WalkGrid } from "../src/shared/pathfinding";

describe("walkability and A* paths", () => {
  const map = buildTownMap();
  const grid = townWalkGrid(map);

  it("marks the town square spawn as walkable", () => {
    expect(isWalkable(grid, map.spawn.x, map.spawn.y)).toBe(true);
    expect(isWalkable(grid, map.square.x, map.square.y + 2)).toBe(true);
  });

  it("has an unobstructed walkable path from the Town Square to every building door", () => {
    expect(BUILDINGS).toHaveLength(7);
    const start = { x: map.square.x, y: map.square.y + 2 };
    for (const building of BUILDINGS) {
      expect(isWalkable(grid, building.doorX, building.doorY), `${building.name} door`).toBe(true);
      const path = findPath(grid, start, { x: building.doorX, y: building.doorY });
      expect(path, `path to ${building.name}`).not.toBeNull();
      expect(path!.length).toBeGreaterThan(1);
      for (const step of path!) {
        expect(isWalkable(grid, step.x, step.y), `${building.name} step ${step.x},${step.y}`).toBe(true);
      }
      const last = path![path!.length - 1];
      expect(last).toEqual({ x: building.doorX, y: building.doorY });
    }
  });

  it("connects every front door to the Town Square with cobble paths", () => {
    const paved = new Set(["path", "square", "door", "yard"]);
    const pavedGrid: WalkGrid = {
      width: map.width,
      height: map.height,
      walkable: map.tiles.map((row) => row.map((kind) => paved.has(kind))),
    };
    const start = { x: map.square.x, y: map.square.y + 2 };
    expect(paved.has(map.tiles[start.y][start.x])).toBe(true);
    for (const building of BUILDINGS) {
      const path = findPath(pavedGrid, start, { x: building.doorX, y: building.doorY });
      expect(path, `cobble path to ${building.name}`).not.toBeNull();
    }
  });

  it("does not treat building walls or the fountain as walkable", () => {
    const hall = BUILDINGS.find((b) => b.id === "town-hall")!;
    expect(isWalkable(grid, hall.x + 1, hall.y + 1)).toBe(false);
    expect(isWalkable(grid, map.square.x, map.square.y)).toBe(false);
  });
});
