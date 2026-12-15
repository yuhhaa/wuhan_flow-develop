// Decode the on-disk release, including empty XYZ and tile-boundary duplicates.
import fs from "node:fs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { VectorTile } from "@mapbox/vector-tile";
import Pbf from "pbf";
const dir = "public/geo/lod1/20261201-r2",
  docs = "../docs/3d-city-sandbox/lod1-release";
const read = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const manifest = read(dir + "/manifest.json"),
  inputs = read("../tmp/lod1-first/features.json");
const expected = new Map(inputs.map((f) => [f.id, f]));
const unique = new Map(),
  ids = new Set(),
  holes = new Set(),
  hash = createHash("sha256");
const water = read("scripts/lod1/legacy-water.json"),
  totals = { tiles: 0, empty: 0, bytes: 0 };
for (const [z, l] of Object.entries(manifest.levels)) {
  const level = { tiles: 0, empty: 0, bytes: 0 };
  for (const x of fs.readdirSync(dir + "/" + z).sort((a, b) => a - b))
    for (const file of fs
      .readdirSync(dir + "/" + z + "/" + x)
      .sort((a, b) => parseInt(a) - parseInt(b))) {
      const rel = [z, x, file].join("/"),
        raw = fs.readFileSync(dir + "/" + rel);
      hash.update(rel).update(raw);
      level.bytes += raw.length;
      level.tiles++;
      const layer = new VectorTile(new Pbf(raw)).layers.buildings;
      if (!layer?.length) {
        level.empty++;
        continue;
      }
      assert.equal(layer.extent, 8192);
      for (let i = 0; i < layer.length; i++) {
        const f = layer.feature(i),
          p = f.properties,
          input = expected.get(p.uid);
        assert.ok(input, p.uid);
        assert.equal(p.ver, input.v);
        assert.equal(p.district, input.n);
        assert.equal(p.owner, input.owner);
        assert.ok(p.h > 0 && p.base >= 0 && p.h > p.base);
        if (input.review)
          for (const reason of input.review.split(","))
            assert.ok(p.review.split(",").includes(reason));
        if (+z !== 15) continue;
        assert.ok(f.type === 3 && f.loadGeometry().length);
        const old = unique.get(p.uid);
        if (old) assert.deepEqual(old, p);
        else {
          unique.set(p.uid, p);
          assert.ok(!ids.has(f.id));
          ids.add(f.id);
        }
        const g = f.toGeoJSON(+x, parseInt(file), +z).geometry;
        if (
          (g.type === "Polygon" ? [g.coordinates] : g.coordinates).some(
            (poly) => poly.length > 1,
          )
        )
          holes.add(p.uid);
      }
    }
  assert.deepEqual(level, l);
  for (const k of Object.keys(totals)) totals[k] += level[k];
}
assert.equal(hash.digest("hex"), manifest.sha256);
assert.deepEqual(new Set(unique.keys()), new Set(expected.keys()));
for (const id of water.ids)
  assert.equal(unique.get("way/" + id).review, "water");
const counts = {};
for (const p of unique.values()) counts[p.src] = (counts[p.src] ?? 0) + 1;
assert.deepEqual(counts, manifest.heights);
const cols = [
  "uid",
  "ver",
  "district",
  "kind",
  "use",
  "src",
  "h",
  "base",
  "basis",
  "levels",
  "raw_h",
  "roof",
  "color",
  "owner",
  "review",
];
const cell = (v) => '"' + String(v ?? "").replaceAll('"', '""') + '"';
fs.writeFileSync(
  docs + "/buildings.csv",
  "\uFEFF" +
    [
      cols.join(","),
      ...Array.from(unique.keys())
        .sort()
        .map((k) => cols.map((c) => cell(unique.get(k)[c])).join(",")),
    ].join("\n"),
);
const countsDistrict = read(docs + "/processing.json").districts;
const lines = [
  [
    "行政区",
    "快照对象",
    "首批选中",
    "入瓦片",
    "可挤出",
    "复核轮廓",
    "独立地标",
    "首批占快照对象百分比",
  ].join(","),
];
for (const [name, v] of Object.entries(countsDistrict)) {
  const { extrudable = 0, review = 0 } = manifest.districts[name],
    n = extrudable + review;
  assert.equal(n + (v.landmark ?? 0) + (v.duplicate ?? 0), v.selected);
  lines.push(
    [
      name,
      v.snapshot,
      v.selected,
      n,
      extrudable,
      review,
      v.landmark ?? 0,
      ((100 * v.selected) / v.snapshot).toFixed(2),
    ].join(","),
  );
}
fs.writeFileSync(docs + "/districts.csv", "\uFEFF" + lines.join("\n"));
const evidence = {
  ...totals,
  unique: unique.size,
  sha256: manifest.sha256,
  interiorRingObjectsInInput: inputs.filter((i) =>
    i.geometry.coordinates.some((p) => p.length > 1),
  ).length,
  objectsWithClosedInteriorRingInTile: holes.size,
  inputMultiPolygonWithMultipleOuters: inputs.filter(
    (i) => i.geometry.coordinates.length > 1,
  ).length,
};
fs.writeFileSync(
  docs + "/evidence/decoded.json",
  JSON.stringify(evidence, null, 2),
);
console.log(evidence);
