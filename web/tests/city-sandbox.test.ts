import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MercatorCoordinate } from "maplibre-gl";
import assets from "../src/map/sandbox/landmarks.json";
import tower from "../scripts/city-sandbox/yellow-crane.json";

const json = (path: string) =>
  JSON.parse(readFileSync(path, "utf8").replace(/^\uFEFF/, ""));
type XY = [number, number];
function readMesh(key: string) {
  const data = readFileSync("public/geo/city-sandbox/" + key + ".glb");
  expect(data.toString("ascii", 0, 4)).toBe("glTF");
  expect(data.readUInt32LE(4)).toBe(2);
  expect(data.readUInt32LE(8)).toBe(data.length);
  const size = data.readUInt32LE(12);
  const gltf = JSON.parse(data.toString("utf8", 20, 20 + size));
  expect(gltf.buffers[0].uri).toBeUndefined();
  return { data, gltf, binary: 28 + size };
}
describe("registered Wuhan grey models", () => {
  it("preserves all four reviewed OSM polygons with their documented relative layer", () => {
    const features = json("public/geo/city-sandbox/blocks.geojson").features as GeoJSON.Feature[];
    const flagged = features.filter(f => f.properties?.spatial_review);
    expect(Object.fromEntries(flagged.map(f => [String(f.id), f.properties?.osm_layer]))).toEqual({
      "1490035692": "1", "683637442": null, "614353287": "1", "1313911146": null,
    });
    const districts = json("src/map/sandbox/districts.json") as { count: number }[];
    expect(districts.reduce((n, d) => n + d.count, 0)).toBe(features.length - flagged.length);
  });
  it("loads three self-contained metric GLBs within the coarse budget", () => {
    expect(assets.map((a) => a.key).sort()).toEqual([
      "bridge",
      "customs",
      "tower",
    ]);
    for (const asset of assets)
      expect(readMesh(asset.key).data.length).toBe(asset.bytes);
    expect(assets.reduce((n, a) => n + a.bytes, 0)).toBeLessThan(
      4 * 1024 * 1024,
    );
    expect(tower.id).toBe(81641900);
    expect(tower.coordinates[0]).toEqual(tower.coordinates.at(-1));
    expect(assets.find((a) => a.key === "tower")!.bbox[1][1]).toBeCloseTo(51.4);
  });
  it("retains all published ordinary footprints, their stable identity and height source", () => {
    const blocks = json("public/geo/city-sandbox/blocks.geojson")
      .features as GeoJSON.Feature[];
    const published = json("public/geo/buildings.geojson")
      .features as GeoJSON.Feature[];
    const byRing = new Map(
      published.map((f) => [JSON.stringify(f.geometry), f]),
    );
    const banks = json("scripts/city-sandbox/bank-footprints.json").ways as {
      id: string;
      coordinates: XY[];
    }[];
    const bankById = new Map(banks.map((w) => [w.id, w]));
    const rels = json("scripts/city-sandbox/building-relations.json")
      .relations as {
      id: string;
      members: { role: string; coordinates: XY[] }[];
    }[];
    const relById = new Map(rels.map((r) => [r.id, r]));
    const relBlocks = blocks.filter(
      (f) => f.properties?.osm_type === "relation",
    );
    expect(new Set(relBlocks.map((f) => f.properties?.osm_id)).size).toBe(
      relById.size,
    );
    expect(blocks).toHaveLength(
      published.length - 1 + bankById.size + relBlocks.length,
    );
    expect(new Set(blocks.map((f) => f.id)).size).toBe(blocks.length);
    for (const f of blocks) {
      expect(String(f.id)).not.toBe("128400530");
      if (f.properties?.osm_type === "relation") {
        const r = relById.get(String(f.properties.osm_id))!;
        const geo = f.geometry as GeoJSON.Polygon;
        const vertices = new Set(
          r.members.flatMap((m) => m.coordinates.map((v) => v.join(","))),
        );
        expect(
          geo.coordinates.flat().every((p) => vertices.has(p.join(","))),
        ).toBe(true);
        if (r.members.some((m) => m.role === "inner"))
          expect(geo.coordinates.length).toBeGreaterThan(1);
        continue;
      }
      const original = byRing.get(JSON.stringify(f.geometry));
      if (!original) {
        expect(f.geometry).toEqual({
          type: "Polygon",
          coordinates: [bankById.get(String(f.id))?.coordinates],
        });
        continue;
      }
      expect(original?.properties?.height).toBe(f.properties?.height);
      expect(original?.properties?.height_source).toBe(
        f.properties?.height_source,
      );
    }
  });
  it.each(["bridge", "bridge-detail"])(
    "places both directed lane axes on exported %s triangles",
    (key) => {
      const { gltf, data, binary } = readMesh(key);
      const deck = gltf.meshes[0].primitives[0];
      const acc = gltf.accessors[deck.attributes.POSITION],
        view = gltf.bufferViews[acc.bufferView];
      const offset = binary + (view.byteOffset ?? 0) + (acc.byteOffset ?? 0);
      const tris: XY[][] = [];
      for (let i = 0; i < acc.count; i += 3) {
        const tri: XY[] = [];
        for (let j = 0; j < 3; j++) {
          const at = offset + (i + j) * (view.byteStride ?? 12);
          if (Math.abs(data.readFloatLE(at + 4) + 0.12) < 0.001)
            tri.push([data.readFloatLE(at), data.readFloatLE(at + 8)]);
        }
        if (tri.length === 3) tris.push(tri);
      }
      const cross = (a: XY, b: XY, p: XY) =>
        (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
      const inside = (p: XY) =>
        tris.some(([a, b, c]) => {
          const signs = [cross(a, b, p), cross(b, c, p), cross(c, a, p)];
          return Math.min(...signs) >= -0.06 || Math.max(...signs) <= 0.06;
        });
      const asset = assets.find((a) => a.key === "bridge")!;
      const origin = MercatorCoordinate.fromLngLat(asset.anchor as XY),
        unit = origin.meterInMercatorCoordinateUnits();
      const network = json("public/geo/citywide-network.json") as {
        ways: { id: string; coordinates: XY[] }[];
      };
      const roads = network.ways.filter((w) =>
        ["osm-28908192", "osm-455183575"].includes(w.id),
      );
      expect(roads).toHaveLength(2);
      for (const road of roads) {
        const path = road.coordinates.map((p) =>
          MercatorCoordinate.fromLngLat(p),
        );
        for (let i = 1; i < path.length; i++)
          for (const fraction of [0, 0.25, 0.5, 0.75, 1]) {
            const a = path[i - 1],
              b = path[i];
            expect(
              inside([
                (a.x + (b.x - a.x) * fraction - origin.x) / unit,
                (a.y + (b.y - a.y) * fraction - origin.y) / unit,
              ]),
            ).toBe(true);
          }
      }
    },
  );
});
