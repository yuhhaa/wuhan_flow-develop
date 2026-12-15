import { expect, it } from "vitest";
import { Vector2 } from "three";
import { classifyBlock, roofSurface } from "../scripts/city-sandbox/blocks.mjs";
import { visibleDetails } from "../src/map/sandbox/detailAssets";
import districts from "../src/map/sandbox/districts.json";

it("keeps independent height evidence and stable typology", () => {
  const block = {
    id: "9",
    tags: { building: "office", "building:levels": "5" },
  };
  expect(classifyBlock(block)).toMatchObject({
    category: "office",
    visual_height: 17.5,
    visual_source: "OSM levels × 3.5 m",
  });
  expect(
    classifyBlock({ ...block, tags: { ...block.tags, height: "23" } })
      .visual_height,
  ).toBe(23);
  const factory = { id: "6", tags: { building: "industrial" } };
  expect(classifyBlock(factory)).toEqual(classifyBlock(factory));
  expect(classifyBlock(factory)).toMatchObject({
    category: "industrial",
    roof: "shed",
    visual_source: "分类示意高度",
  });
});
it.each(["gable", "shed", "hip", "flat"])(
  "keeps a concavity and courtyard open for %s roofs",
  (mode) => {
    const rings = [
      [
        [0, 0],
        [10, 0],
        [10, 10],
        [6, 10],
        [6, 8],
        [0, 8],
      ],
      [
        [2, 2],
        [2, 4],
        [4, 4],
        [4, 2],
      ],
    ].map((r) => r.map((p) => new Vector2(...p)));
    const { triangles } = roofSurface(rings, mode, 12, 2);
    let area = 0;
    for (let i = 0; i < triangles.length; i += 9) {
      const [ax, ay, az, bx, by, bz, cx, cy, cz] = triangles.slice(i, i + 9);
      area += Math.abs((bx - ax) * (cz - az) - (cx - ax) * (bz - az)) / 2;
      for (const h of [ay, by, cy]) {
        expect(h).toBeGreaterThanOrEqual(12 - 1e-6);
        expect(h).toBeLessThanOrEqual(14 + 1e-6);
      }
      const x = (ax + bx + cx) / 3,
        n = -(az + bz + cz) / 3;
      expect(x > 2 && x < 4 && n > 2 && n < 4).toBe(false);
      expect(x < 6 && n > 8).toBe(false);
    }
    expect(area).toBeCloseTo(84, 5);
  },
);
it("limits roof and facade tiles by zoom, visibility and strict height policy", () => {
  const view = (z) => ({
    getBounds: () => ({
      getWest: () => 114.28,
      getEast: () => 114.31,
      getSouth: () => 30.57,
      getNorth: () => 30.59,
      contains: () => true,
    }),
    getCenter: () => ({ lng: 114.294, lat: 30.584 }),
    getZoom: () => z,
  });
  const opts = {
    buildings: true,
    illustrativeBuildings: true,
    buildingOpacity: 0.65,
  };
  for (const [z, roofs, faces] of [
    [14, 0, 0],
    [16, 8, 0],
    [18, 8, 4],
  ]) {
    const list = visibleDetails(view(z), opts);
    expect(list.filter((a) => a.url.endsWith("-roof.glb"))).toHaveLength(roofs);
    expect(list.filter((a) => a.url.endsWith("-faces.glb"))).toHaveLength(
      faces,
    );
  }
  expect(
    visibleDetails(view(18), { ...opts, illustrativeBuildings: false }).some(
      (a) => a.block,
    ),
  ).toBe(false);
  expect(districts.every((d) => d.roofBytes > 0 && d.faceBytes > 0)).toBe(true);
});
