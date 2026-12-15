// Independent disk readback of published trial files, including the catalogue and occupancy sidecars.
import fs from "node:fs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { parse } from "csv-parse/sync";
import { VectorTile } from "@mapbox/vector-tile";
import Pbf from "pbf";
const base = "../tmp/lod1-batch2-assets/geo/lod1/",
  docs = "../docs/3d-city-sandbox/lod1-2a/";
const idRows = parse(fs.readFileSync(docs + "id-check.csv"), {
  columns: true,
  bom: true,
});
const expected = new Map(
  idRows.filter((r) => r.assignment === "2A").map((r) => [r.canonical_uid, r]),
);
const frozen = Object.fromEntries(
  ["web/dist", "tmp/lod1-release-r2", "tmp/lod1-memory-sparse"].map((p) => [
    p,
    createHash("sha256")
      .update(fs.readFileSync("../" + p + "/index.html"))
      .digest("hex"),
  ]),
);
const prior = JSON.parse(
  fs.readFileSync("../docs/3d-city-sandbox/lod1-memory/rollback.json"),
);
assert.deepEqual(Object.values(frozen), [
  prior.frozen_p1_index,
  prior.frozen_r2_index,
  prior.isolated_index["lod1-memory-sparse"],
]);
const priorIds = new Set(
  idRows.filter((r) => r.assignment === "R2").map((r) => r.source_uid),
);
for (const k of ["way/128400530", "way/81641900"])
  assert.ok(priorIds.delete(k));
const all = new Set([...priorIds, ...expected.keys()]),
  ref = new Map(),
  summary = { frozen, assets: {} };
const checkFlat = process.argv.includes("--flat");
const releases = ["delta-2a", "city-2a"];
if (checkFlat) releases.push("flat-2a");
for (const rel of releases) {
  const dir = base + rel;
  const read = (k) =>
    JSON.parse(fs.readFileSync(dir + "/" + k + ".json", "utf8"));
  const manifest = read("manifest"),
    occ = read("occupancy");
  const profiles = rel === "city-2a" ? read("profiles") : null,
    sha = createHash("sha256");
  const files = fs
    .readdirSync(dir, { recursive: true })
    .filter((f) => f.endsWith(".pbf"))
    .map((f) => f.replaceAll("\\", "/"))
    .sort();
  const listed = [];
  for (const [z, cols] of Object.entries(occ)) {
    const seen = new Set();
    let fragments = 0;
    for (const [x, ys] of Object.entries(cols))
      for (const y of ys) {
        const file = z + "/" + x + "/" + y + ".pbf",
          bytes = fs.readFileSync(dir + "/" + file);
        listed.push(file);
        sha.update(file).update(bytes);
        for (const [name, l] of Object.entries(
          new VectorTile(new Pbf(bytes)).layers,
        ))
          for (let i = 0; i < l.length; i++) {
            const f = l.feature(i),
              p = { ...f.properties };
            if (profiles) {
              assert.ok(profiles[p.profile]);
              Object.assign(p, profiles[p.profile]);
              delete p.profile;
              if (name.startsWith("wall_"))
                assert.ok(
                  !p.review && !p.base && name === "wall_" + p.color.slice(1),
                );
            }
            if (rel !== "delta-2a") {
              p.owner ??= "tile";
              p.base ??= 0;
              p.basis ??= p.src;
            }
            assert.equal(
              p.uid,
              (f.id % 2 ? "relation/" : "way/") + Math.floor(f.id / 2),
            );
            assert.ok(
              f.type === 3 &&
                Number.isFinite(p.h) &&
                p.h > p.base &&
                p.base >= 0,
            );
            if (p.wave === "2A") {
              const record = expected.get(p.uid);
              assert.ok(record && !priorIds.has(p.uid));
              assert.equal(p.district, record.district);
              assert.equal(p.ver, Number(record.version));
              if (ref.has(p.uid)) assert.deepEqual(ref.get(p.uid), p);
              else ref.set(p.uid, p);
            } else assert.ok(priorIds.has(p.uid));
            seen.add(p.uid);
            fragments++;
          }
      }
    assert.deepEqual(
      seen,
      rel === "delta-2a" ? new Set(expected.keys()) : all,
      "missing ID at z" + z,
    );
    assert.equal(fragments, manifest.levels[z].fragments);
  }
  assert.deepEqual(listed.sort(), files);
  assert.equal(sha.digest("hex"), manifest.sha256);
  summary.assets[rel] = {
    tiles: files.length,
    bytes: Object.values(manifest.levels).reduce((n, l) => n + l.bytes, 0),
    tileSha256: manifest.sha256,
  };
}
assert.equal(ref.size, 12332);
const keys = [
  "uid",
  "ver",
  "district",
  "kind",
  "use",
  "h",
  "base",
  "src",
  "basis",
  "raw_h",
  "levels",
  "roof",
  "review",
];
const quote = (v) => '"' + String(v ?? "").replaceAll('"', '""') + '"';
fs.writeFileSync(
  docs + "2a-objects.csv",
  "\uFEFF" +
    [
      keys.join(","),
      ...[...ref]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([, r]) => keys.map((k) => quote(r[k])).join(",")),
    ].join("\n"),
);
summary.sources = {};
summary.review = {};
for (const r of ref.values()) {
  summary.sources[r.src] = (summary.sources[r.src] ?? 0) + 1;
  if (r.review) summary.review[r.review] = (summary.review[r.review] ?? 0) + 1;
}
fs.writeFileSync(
  docs + (checkFlat ? "disk-verification-flat.json" : "disk-verification.json"),
  JSON.stringify(summary, null, 2),
);
console.log(summary);
