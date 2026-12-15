import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import type { RegionFeature } from "../src/contracts";
import {
  areaGeometryIssue,
  regionDisplayFeatures,
} from "../src/map/RegionGeometry";
const read = (p: string) => JSON.parse(readFileSync(p, "utf8"));
it("renders closed policy areas, keeps missing outlines out of the boundary layer, with source provenance", () => {
  const regions = read("public/geo/regions.geojson");
  expect(regions).toEqual(read("public/geo/policy-regions.geojson"));
  expect(regions.features).toHaveLength(14);
  for (const code of ["LT-01", "LT-02", "LT-03", "LS-02", "LS-03", "LS-04", "LS-05", "LS-07"]) {
    const f = regions.features.find(
      (f: RegionFeature) => f.properties.code === code,
    );
    expect(f.properties.policy_id).toBe("武公交规〔2023〕64号");
    expect(f.properties.verification).toBe("pending");
    expect(f.geometry.type).toBe("Polygon");
    expect(areaGeometryIssue(f.geometry)).toBeNull();
    expect(f.geometry.coordinates[0].length).toBeGreaterThan(8);
  }
  const f = regions.features.find(
    (f: RegionFeature) => f.properties.code === "LT-02",
  );
  expect(f.properties.boundary_status).toBe("policy_map_reference");
  expect(f.properties.accuracy_note).toContain("非正式测绘GIS");
  const display = regionDisplayFeatures(regions.features);
  expect(display.filter((f) => f.geometry.type === "Polygon")).toHaveLength(8);
  expect(
    display.every((f) =>
      ["Polygon", "MultiPolygon", "LineString", "MultiLineString", "Point", "MultiPoint"].includes(f.geometry.type),
    ),
  ).toBe(true);
  expect(
    display.find((f) => f.properties.code === "LS-08")!.geometry.type,
  ).toBe("MultiLineString");
});
it("does not confuse a missing area with source control roads or a bridge corridor", () => {
  const regions = read("public/geo/regions.geojson").features;
  for (const code of ["LS-01", "LS-06"]) {
    const f = regions.find((f: RegionFeature) => f.properties.code === code);
    expect(f.properties.semantic_type).toBe("area_missing");
    expect(f.geometry.type).toBe("Point");
    expect(f.properties.accuracy_note).toContain("仅定位");
  }
  for (const code of ["LS-08", "LS-09", "SD-01", "SD-02"]) {
    const f = regions.find((f: RegionFeature) => f.properties.code === code);
    expect(f.properties.semantic_type).toBe("corridor");
    expect(f.geometry.type).toBe("MultiLineString");
    expect(f.properties.corridor_half_width_m).toBe(30);
  }
});
it("retains registered illustration provenance and source geometry separately", () => {
  const regions = read("public/geo/regions.geojson").features;
  const audit = read("../tools/geo-source/policy/boundary-audit.json");
  for (const code of ["LS-02", "LS-03", "LS-04", "LS-05", "LS-07"]) {
    const reference = read(`../tools/geo-source/policy/map-reference-${code}.json`);
    const f = regions.find((f: RegionFeature) => f.properties.code === code);
    expect(f.geometry).toEqual(reference.geometry);
    expect(f.properties.geometry_source).toContain("相关政策及思考.docx");
    expect(f.properties.accuracy_note).toContain("非正式测绘GIS");
    expect(reference.registration.source_sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(reference.registration.anchors.length).toBeGreaterThanOrEqual(4);
    expect(audit.areas.find((a: { code: string }) => a.code === code).original_control_geometry.type).toBe("MultiLineString");
  }
});
it("bridge and tunnel controls contain only acquired motor-road source sections", () => {
  const regions = read("public/geo/regions.geojson").features;
  const source = new Map<string, { tags: Record<string, string>; coordinates: number[][] }>(read("../tools/geo-source/policy/boundary-source-ways.json").map((w: { id: string }) => [w.id, w]));
  for (const code of ["SD-01", "SD-02"]) {
    const f = regions.find((f: RegionFeature) => f.properties.code === code);
    expect(f.properties.source_way_ids.length).toBe(f.geometry.coordinates.length);
    expect(new Set(f.properties.source_way_ids).size).toBe(f.properties.source_way_ids.length);
    f.properties.source_way_ids.forEach((id: string, i: number) => {
      const w = source.get(id)!;
      expect(w).toBeTruthy();
      expect(w.tags.highway).toMatch(/^(motorway|trunk|primary|secondary|tertiary)(_link)?$/);
      expect(w.tags.bridge === "yes" || w.tags.tunnel === "yes").toBe(true);
      expect(f.geometry.coordinates[i]).toEqual(w.coordinates);
    });
  }
  const first = regions.find((f: RegionFeature) => f.properties.code === "SD-01");
  for (const id of ["osm-104683955", "osm-104683970", "osm-264411350", "osm-426933532", "osm-629739864", "osm-629739868"]) expect(first.properties.source_way_ids).toContain(id);
});
it("rejects open, swapped and self-crossing rings; preserves multipolygon components and holes", () => {
  const ring = [
      [0, 0],
      [4, 0],
      [4, 4],
      [0, 4],
      [0, 0],
    ],
    hole = [
      [1, 1],
      [1, 2],
      [2, 2],
      [2, 1],
      [1, 1],
    ];
  expect(
    areaGeometryIssue({ type: "Polygon", coordinates: [ring, hole] }),
  ).toBeNull();
  expect(
    areaGeometryIssue({
      type: "MultiPolygon",
      coordinates: [
        [ring, hole],
        [
          [
            [6, 0],
            [8, 0],
            [8, 2],
            [6, 2],
            [6, 0],
          ],
        ],
      ],
    }),
  ).toBeNull();
  expect(
    areaGeometryIssue({ type: "Polygon", coordinates: [ring.slice(0, -1)] }),
  ).toBe("未闭合环");
  expect(
    areaGeometryIssue({
      type: "Polygon",
      coordinates: [
        [
          [30, 114],
          [31, 114],
          [31, 115],
          [30, 114],
        ],
      ],
    }),
  ).toBe("坐标无效");
  expect(
    areaGeometryIssue({
      type: "Polygon",
      coordinates: [
        [
          [0, 0],
          [4, 4],
          [0, 4],
          [4, 0],
          [0, 0],
        ],
      ],
    }),
  ).toBe("自交环");
  expect(
    areaGeometryIssue({
      type: "Polygon",
      coordinates: [
        ring,
        [
          [5, 1],
          [5, 2],
          [6, 2],
          [6, 1],
          [5, 1],
        ],
      ],
    }),
  ).toBe("内环在外环之外");
});
