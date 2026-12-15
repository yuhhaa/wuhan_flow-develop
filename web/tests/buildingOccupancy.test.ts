import {expect, it} from "vitest";
import {hasBuildingFragments} from "../src/map/sandbox/buildingOccupancy";
import index from "../src/map/sandbox/buildingOccupancy.json";

it("matches the decoded r2 tile counts at every zoom, including the footprint edges", () => {
  const counts = [];
  for (const [key, level] of Object.entries(index.levels)) {
    let present = 0;
    for (let x = level.x; x < level.x + level.width; x++)
      for (let y = level.y; y < level.y + level.height; y++)
        present += Number(hasBuildingFragments(Number(key), x, y));
    counts.push(present);
    expect(hasBuildingFragments(Number(key), level.x - 1, level.y)).toBe(true);
  }
  expect(counts).toEqual([1,4,7,19,49,161,492]);
});

it("consults the canonical parent for overscaled requests and delegates unknown levels", () => {
  const level = index.levels["15"];
  for (let x = level.x; x < level.x + level.width; x++)
    for (let y = level.y; y < level.y + level.height; y++)
      expect(hasBuildingFragments(17,x*4+3,y*4+2)).toBe(hasBuildingFragments(15,x,y));
  expect(hasBuildingFragments(8,0,0)).toBe(true);
});
