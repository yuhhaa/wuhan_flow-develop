// Compare the approved four-tile release with its frozen production predecessor.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const before = "../private/p1-hanyang-before";
const path = "geo/city-sandbox";
const evidence = "../docs/3d-city-sandbox";
const hash = (file) =>
  createHash("sha256").update(readFileSync(file)).digest("hex");
const json = (file) => JSON.parse(readFileSync(file, "utf8"));
const keys = ["47995-12833", "47996-12833", "47996-12834", "47997-12834"];
function files(root) {
  return readdirSync(root, { withFileTypes: true })
    .flatMap((entry) =>
      entry.isDirectory()
        ? files(join(root, entry.name)).map((file) => entry.name + "/" + file)
        : [entry.name],
    )
    .sort();
}
const oldRoot = join(before, "dist", path);
const publicRoot = join("public", path);
const contents = files(publicRoot);
assert.deepEqual(contents, files(oldRoot));
assert.deepEqual(contents, files(join("dist", path)));
const changed = [];
for (const file of contents) {
  const oldHash = hash(join(oldRoot, file));
  const newHash = hash(join(publicRoot, file));
  assert.equal(newHash, hash(join("dist", path, file)), file);
  if (oldHash !== newHash)
    changed.push({ file, before: oldHash, after: newHash });
}
assert.deepEqual(
  changed.map((c) => c.file),
  ["blocks.geojson", ...keys.map((k) => "districts/" + k + "-faces.glb")],
);
const oldBlocks = json(join(oldRoot, "blocks.geojson")).features;
const blocks = json(join(publicRoot, "blocks.geojson")).features;
assert.equal(blocks.length, 850);
assert.equal(blocks.length, oldBlocks.length);
for (const [i, f] of blocks.entries()) {
  if (String(f.id) !== "675137415") assert.deepEqual(f, oldBlocks[i]);
  else {
    const { visual_base, passage_roads, ...rest } = f.properties;
    assert.deepEqual({ ...f, properties: rest }, oldBlocks[i]);
    assert.equal(visual_base, 2.58);
    assert.equal(passage_roads, "osm-1055558222,osm-1055558225");
  }
}
const oldTiles = json(before + "/districts.json");
const tiles = json("src/map/sandbox/districts.json");
assert.equal(oldTiles.length, tiles.length);
const selected = [];
for (const [i, tile] of tiles.entries()) {
  if (!keys.includes(tile.key)) assert.deepEqual(tile, oldTiles[i]);
  else {
    assert.deepEqual(
      { ...tile, faceBytes: oldTiles[i].faceBytes },
      oldTiles[i],
    );
    selected.push({
      key: tile.key,
      count: tile.count,
      beforeFace: oldTiles[i].faceBytes,
      afterFace: tile.faceBytes,
      roofBytes: tile.roofBytes,
    });
  }
}
const protectedCode = json(evidence + "/evidence-p01/changes.json")
  .changes.filter((row) => row.file.startsWith("web/src/"))
  .map(({ file, after }) => {
    assert.equal(hash("../" + file), after, file);
    return { file, sha256: after };
  });
const total = (field) =>
  selected.reduce((n, t) => n + t[field] + t.roofBytes, 0);
const report = {
  releaseEntries: {
    before: hash(before + "/dist/index.html"),
    after: hash("dist/index.html"),
  },
  glbCount: contents.filter((f) => f.endsWith(".glb")).length,
  changed,
  tiles: selected,
  footprintGeometryEqual: blocks.length,
  sampleFaces: selected.reduce((n, t) => n + t.count, 0),
  totalBeforeBytes: total("beforeFace"),
  totalAfterBytes: total("afterFace"),
  protectedCode,
};
writeFileSync(
  evidence + "/evidence-p1/assets.json",
  JSON.stringify(report, null, 2),
);
console.log(
  report.glbCount,
  report.sampleFaces,
  report.totalBeforeBytes,
  report.totalAfterBytes,
);
