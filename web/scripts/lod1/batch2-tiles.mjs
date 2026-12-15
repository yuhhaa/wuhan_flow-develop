// Run from web/. Immutable trial roots share the original integer tile grid.
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { VectorTile } from "@mapbox/vector-tile";
import Pbf from "pbf";
import { fromGeojsonVt } from "@maplibre/vt-pbf";
import { GeoJSONVT } from "@maplibre/geojson-vt";
import { classifyBlock } from "../city-sandbox/blocks.mjs";
import { heightMeters } from "../prepare-buildings.mjs";

const old = "public/geo/lod1/20261201-r2";
const docs = "../docs/3d-city-sandbox/lod1-2a";
const release = process.argv[2];
if (
  ![
    "geometry",
    "attributes",
    "materials",
    "materials-2a",
    "combined-2a",
    "delta-2a",
  ].includes(release)
)
  throw Error("Unknown trial");
const byMaterial = release.startsWith("materials");
const catalogued = release === "materials-2a";
const delta = release === "delta-2a";
const fullAttributes = release === "geometry" || delta;
const dest = "../tmp/lod1-batch2-assets/geo/lod1/" + release;
const read = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const metadata = read(old + "/tiles.json");
const extent = 8192;
const indexed = new Set();
const raw = release.endsWith("-2a")
  ? read("../tmp/lod1-2a-input/features.json")
  : [];
const subjects = raw.map((item) => {
  assert.ok(!indexed.has(item.id));
  indexed.add(item.id);
  const [osmType, id] = item.id.split("/");
  const b = classifyBlock({ osmType, id, tags: item.tags }),
    t = item.tags;
  const src =
    b.visual_source === "OSM height"
      ? "height"
      : b.visual_source === "分类示意高度"
        ? "illustrative"
        : "levels";
  let base = b.base;
  if (
    !t.min_height &&
    Number(t["building:min_level"]) > 0 &&
    Number(t["building:levels"]) > 0 &&
    Number(t["building:levels"]) <= 60
  )
    base =
      (Number(t["building:min_level"]) * b.visual_height) /
      Number(t["building:levels"]);
  if (
    base >= b.visual_height ||
    (Number(t.layer) > 0 && !base) ||
    (t.min_height &&
      Number(t.min_height) !== 0 &&
      heightMeters(t.min_height) === null)
  ) {
    base = 0;
    item.review = [item.review, "base_unverified"].filter(Boolean).join(",");
  }
  const p = {
    uid: item.id,
    ver: item.v,
    district: item.n,
    kind: b.category,
    use: t.building,
    h: b.visual_height,
    base,
    src,
    basis: src === "illustrative" ? "class-seeded" : src,
    color: b.color,
    owner: "tile",
    wave: "2A",
  };
  for (const [key, value] of Object.entries({
    levels: t["building:levels"],
    raw_h: t.height,
    roof: t["roof:shape"],
    review: item.review,
  }))
    if (value) p[key] = value;
  return {
    type: "Feature",
    id: 2 * Number(id) + Number(osmType === "relation"),
    geometry: item.geometry,
    properties: p,
  };
});
if (raw.length) assert.equal(indexed.size, 12332);
const index =
  subjects.length &&
  new GeoJSONVT(
    { type: "FeatureCollection", features: subjects },
    { extent, maxZoom: 15, tolerance: 0, buffer: 64 },
  );
const bounds = delta ? [180, 90, -180, -90] : [...metadata.bounds];
for (const { geometry } of subjects)
  for (const poly of geometry.coordinates)
    for (const ring of poly)
      for (const [x, y] of ring) {
        bounds[0] = Math.min(bounds[0], x);
        bounds[1] = Math.min(bounds[1], y);
        bounds[2] = Math.max(bounds[2], x);
        bounds[3] = Math.max(bounds[3], y);
      }
const same = (a, b) => a[0] === b[0] && a[1] === b[1];
function redundant(a, b, c) {
  return (
    (b[0] - a[0]) * (c[1] - b[1]) === (b[1] - a[1]) * (c[0] - b[0]) &&
    (b[0] - a[0]) * (b[0] - c[0]) + (b[1] - a[1]) * (b[1] - c[1]) <= 0
  );
}
const area = (r) =>
  r.slice(1).reduce((sum, p, i) => sum + r[i][0] * p[1] - p[0] * r[i][1], 0);
function compress(r) {
  if (r.length < 5 || !same(r[0], r.at(-1)) || !area(r)) return r;
  const q = [];
  for (const p of r) {
    if (q.length && same(q.at(-1), p)) continue;
    while (q.length >= 2 && redundant(q.at(-2), q.at(-1), p)) q.pop();
    q.push(p);
  }
  if (q.length < 4 || area(q) !== area(r)) return r;
  // Confirm every skipped point lies on the replacement segment in monotone order.
  let j = 0;
  for (let i = 1; i < q.length; i++) {
    while (j + 1 < r.length && !same(r[j], q[i])) {
      assert.ok(redundant(r[j], r[j + 1], q[i]));
      j++;
    }
    assert.ok(same(r[j], q[i]));
  }
  assert.ok(r.slice(j).every((p) => same(p, q.at(-1))));
  return q;
}
// Older tiles carry these three defaults on every single fragment. Absent keys in
// the attribute trial have exactly one interpretation; picker/filter keys stay intact.
function encode(p) {
  const q = { ...p };
  if (q.owner === "tile") delete q.owner;
  if (q.base === 0) delete q.base;
  if (q.basis === q.src) delete q.basis;
  return q;
}
const unpack = (p) => ({ owner: "tile", base: 0, basis: p.src, ...p });
// Store repeated provenance tuples once. All values used by native filters remain in the MVT.
const profiles = [],
  profileIds = new Map();
function compact(p) {
  const q = { ...p },
    profile = {};
  for (const key of ["ver", "use", "basis", "levels", "roof", "raw_h"])
    if (key in q) {
      profile[key] = q[key];
      delete q[key];
    }
  const key = JSON.stringify(profile);
  if (!profileIds.has(key)) {
    profileIds.set(key, profiles.length);
    profiles.push(profile);
  }
  q.profile = profileIds.get(key);
  return q;
}
function decode(bytes) {
  const layer = new VectorTile(new Pbf(bytes)).layers.buildings;
  return Array.from({ length: layer?.length ?? 0 }, (_, i) => {
    const f = layer.feature(i);
    return {
      id: f.id,
      type: f.type,
      tags: f.properties,
      geometry: f.loadGeometry().map((r) => r.map((p) => [p.x, p.y])),
    };
  });
}
const xy = (lon, lat, z) => [
  Math.floor(((lon + 180) / 360) * 2 ** z),
  Math.floor(
    (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) * 2 ** (z - 1),
  ),
];
const levels = {},
  occupied = {},
  ids = new Set(),
  added = new Set(),
  reviews = new Set();
const fingerprint = createHash("sha256");
const materials = new Set();
let verified = 0,
  points = 0,
  removed = 0;
fs.mkdirSync(path.dirname(dest), { recursive: true });
const staging = fs.mkdtempSync(path.dirname(dest) + "/stage-");
for (let z = 9; z <= 15; z++) {
  const [x0, y0] = xy(bounds[0], bounds[3], z),
    [x1, y1] = xy(bounds[2], bounds[1], z);
  const level = (levels[z] = { tiles: 0, bytes: 0, fragments: 0 });
  occupied[z] = {};
  for (let x = x0; x <= x1; x++)
    for (let y = y0; y <= y1; y++) {
      const key = z + "/" + x + "/" + y + ".pbf";
      const first =
        !delta && fs.existsSync(old + "/" + key)
          ? decode(fs.readFileSync(old + "/" + key))
          : [];
      const fresh = index ? (index.getTile(z, x, y)?.features ?? []) : [];
      const items = [...first, ...fresh];
      if (!items.length) continue;
      const encoded = items.map((f) => {
        const geometry =
          release === "attributes" ? f.geometry : f.geometry.map(compress);
        f.geometry.forEach((r, i) => {
          points += r.length;
          removed += r.length - geometry[i].length;
        });
        return {
          ...f,
          geometry,
          tags: fullAttributes
            ? f.tags
            : catalogued
              ? compact(encode(f.tags))
              : encode(f.tags),
        };
      });
      const layers = { buildings: { features: [] } };
      for (const f of encoded) {
        const subgroup =
          byMaterial && !f.tags.base && !f.tags.review
            ? "wall_" + f.tags.color.slice(1)
            : "buildings";
        if (subgroup !== "buildings") materials.add(f.tags.color);
        (layers[subgroup] ??= { features: [] }).features.push(f);
      }
      const bytes = fromGeojsonVt(layers, { extent, version: 2 });
      let decoded;
      if (byMaterial) {
        // Compare by intrinsic ID after regrouping; a clipped multipolygon is a single MVT feature.
        const byId = new Map();
        const tile = new VectorTile(new Pbf(bytes));
        for (const [layerName, l] of Object.entries(tile.layers))
          for (let i = 0; i < l.length; i++) {
            const f = l.feature(i);
            assert.ok(!byId.has(f.id));
            if (layerName !== "buildings")
              assert.equal(layerName, "wall_" + f.properties.color.slice(1));
            byId.set(f.id, {
              id: f.id,
              tags: f.properties,
              geometry: f.loadGeometry().map((r) => r.map((p) => [p.x, p.y])),
            });
          }
        decoded = items.map((f) => byId.get(f.id));
      } else decoded = decode(bytes);
      assert.equal(decoded.length, items.length);
      decoded.forEach((f, i) => {
        const original = items[i];
        assert.equal(f.id, original.id);
        const restored = { ...f.tags };
        if (catalogued) {
          Object.assign(restored, profiles[restored.profile]);
          delete restored.profile;
        }
        assert.deepEqual(
          fullAttributes ? restored : unpack(restored),
          original.tags,
        );
        const rings = encoded[i].geometry;
        assert.ok(
          f.geometry.length === rings.length &&
            f.geometry.every(
              (r, k) =>
                r.length === rings[k].length &&
                r.every((p, j) => same(p, rings[k][j])),
            ),
        );
        if (z === 15) {
          ids.add(f.tags.uid);
          if (f.tags.wave === "2A") {
            added.add(f.tags.uid);
            if (f.tags.review) reviews.add(f.tags.uid);
          }
        }
      });
      verified += decoded.length;
      (occupied[z][x] ??= []).push(y);
      fs.mkdirSync(path.dirname(staging + "/" + key), { recursive: true });
      fs.writeFileSync(staging + "/" + key, bytes);
      fingerprint.update(key).update(bytes);
      level.tiles++;
      level.bytes += bytes.length;
      level.fragments += items.length;
    }
}
assert.deepEqual(added, indexed);
assert.equal(ids.size, (delta ? 0 : 24951) + indexed.size);
const manifest = {
  release,
  source: read(old + "/manifest.json").sourceSha256,
  license: "ODbL-1.0",
  levels,
  decodedAt15: ids.size,
  addedAt15: added.size,
  addedReview: reviews.size,
  verifiedFragments: verified,
  inputPoints: points,
  removedPoints: removed,
  materials: [...materials].sort(),
  sha256: fingerprint.digest("hex"),
};
const save = (p, v) => fs.writeFileSync(p, JSON.stringify(v, null, 2));
save(staging + "/manifest.json", manifest);
save(staging + "/tiles.json", {
  ...metadata,
  name: "武汉建筑独立试验 · " + release,
  bounds,
  vector_layers: [
    ...metadata.vector_layers,
    ...manifest.materials.map((c) => ({
      ...metadata.vector_layers[0],
      id: "wall_" + c.slice(1),
    })),
  ],
  tiles: ["/geo/lod1/" + release + "/{z}/{x}/{y}.pbf"],
});
fs.writeFileSync(staging + "/occupancy.json", JSON.stringify(occupied));
if (catalogued)
  fs.writeFileSync(staging + "/profiles.json", JSON.stringify(profiles));
fs.copyFileSync(old + "/LICENSE.txt", staging + "/LICENSE.txt");
if (fs.existsSync(dest)) throw Error("Version directory exists: " + dest);
fs.renameSync(staging, dest);
save(docs + "/" + release + ".json", manifest);
console.log(manifest);
