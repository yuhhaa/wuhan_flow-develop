import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import type { Feature, Polygon, FeatureCollection } from "geojson";
import tiles from "../src/map/sandbox/districts.json";

const root = "public/geo/city-sandbox";
const keys = new Set([
  "47995-12833",
  "47996-12833",
  "47996-12834",
  "47997-12834",
]);
interface Properties {
  osm_type: string;
  osm_id: string;
  part: string;
  visual_eave: number;
  visual_base?: number;
  passage_roads?: string;
  levels_raw?: string;
}
type Footprint = Feature<Polygon, Properties>;
const features = (
  JSON.parse(
    readFileSync(root + "/blocks.geojson", "utf8"),
  ) as FeatureCollection<Polygon, Properties>
).features;
const member = (f: Footprint) =>
  [f.properties.osm_type, f.properties.osm_id, f.properties.part].join("/");
function key(f: Footprint) {
  return [0, 1]
    .map((i) => {
      const coords = f.geometry.coordinates[0].map((p) => p[i]);
      return Math.floor((Math.max(...coords) + Math.min(...coords)) * 210);
    })
    .join("-");
}
interface NodeMesh {
  name?: string;
  extras?: { members: { id: string; first: number; count: number }[] };
  extensions?: {
    EXT_mesh_gpu_instancing: { attributes: Record<string, number> };
  };
}
interface Asset {
  nodes: NodeMesh[];
  images?: unknown[];
  accessors: {
    type: string;
    componentType: number;
    bufferView: number;
    count: number;
    byteOffset?: number;
  }[];
  bufferViews: { byteOffset?: number; byteStride?: number }[];
}
function ringsInMeters(f: Footprint, [lon, lat]: number[]) {
  const rad = Math.PI / 180,
    scale = 6371008.8 * Math.cos(lat * rad);
  const north = (y: number) => Math.log(Math.tan(Math.PI / 4 + (y * rad) / 2));
  return f.geometry.coordinates.map((r) =>
    r.map(([x, y]) => [
      (x - lon) * scale * rad,
      (north(y) - north(lat)) * scale,
    ]),
  );
}
function boundaryDistance(x: number, y: number, rings: number[][][]) {
  let nearest = Infinity;
  for (const ring of rings)
    for (let i = 1; i < ring.length; i++) {
      const [a, b] = ring[i - 1],
        dx = ring[i][0] - a,
        dy = ring[i][1] - b;
      const t = Math.max(
        0,
        Math.min(1, ((x - a) * dx + (y - b) * dy) / (dx * dx + dy * dy || 1)),
      );
      nearest = Math.min(nearest, Math.hypot(x - a - t * dx, y - b - t * dy));
    }
  return nearest;
}

it("registers the 35 pilot facades to the outer and courtyard walls and leaves the mapped passage open", () => {
  let bytes = 0,
    tested = 0,
    seenPassage = false,
    seenCourt = false;
  for (const tile of tiles.filter((t) => keys.has(t.key))) {
    const expected = features.filter((f) => key(f) === tile.key);
    const data = readFileSync("public" + tile.url + "-faces.glb");
    expect(data.length).toBe(tile.faceBytes);
    bytes += data.length + tile.roofBytes;
    const n = data.readUInt32LE(12),
      g: Asset = JSON.parse(data.subarray(20, 20 + n).toString());
    const windows = g.nodes.find(
      (node) => node.name === "Street and courtyard openings",
    )!;
    const attrs = windows.extensions!.EXT_mesh_gpu_instancing.attributes;
    const xyz = (a: number, i: number) => {
      const acc = g.accessors[a],
        bv = g.bufferViews[acc.bufferView];
      expect(acc.componentType).toBe(5126);
      const offset =
        28 +
        n +
        (bv.byteOffset ?? 0) +
        (acc.byteOffset ?? 0) +
        i * (bv.byteStride ?? 12);
      return [0, 4, 8].map((k) => data.readFloatLE(offset + k));
    };
    const members = windows.extras!.members;
    expect(members.map((m) => m.id).sort()).toEqual(
      expected.map(member).sort(),
    );
    expect(g.images?.length ?? 0).toBe(0);
    let cursor = 0;
    for (const m of members) {
      expect(m.first).toBe(cursor);
      const source = expected.find((f) => member(f) === m.id)!;
      const rings = ringsInMeters(source, tile.anchor);
      const base = source.properties.visual_base ?? 0;
      if (source.properties.osm_id === "675137415") {
        expect(source.properties.passage_roads?.split(",")).toEqual([
          "osm-1055558222",
          "osm-1055558225",
        ]);
        expect(base).toBeGreaterThan(0);
        seenPassage = true;
      }
      for (let i = m.first; i < m.first + m.count; i++) {
        const [x, y, z] = xyz(attrs.TRANSLATION, i);
        const [, height] = xyz(attrs.SCALE, i);
        expect(boundaryDistance(x, -z, rings)).toBeLessThan(0.092);
        expect(y - height / 2).toBeGreaterThanOrEqual(base - 1e-4);
        expect(y + height / 2).toBeLessThanOrEqual(
          source.properties.visual_eave + 1e-4,
        );
        if (rings.length > 1 && boundaryDistance(x, -z, rings.slice(1)) < 0.092)
          seenCourt = true;
      }
      cursor += m.count;
      tested++;
    }
    expect(cursor).toBe(g.accessors[attrs.TRANSLATION].count);
  }
  expect([tested, seenPassage, seenCourt]).toEqual([35, true, true]);
  expect(bytes).toBeLessThanOrEqual(1024 * 1024);
});
