// Preserve the 12 unaffected roofs/facades in the one mixed legacy tile.
// Use exactly its existing anchor, original ring geometry and mesh generator.
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { blockMeshes } from "../city-sandbox/blocks.mjs";
const read = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const review = read("scripts/lod1/legacy-water.json");
const t = read("src/map/sandbox/districts.json").find(
  (d) => d.key === review.district,
);
const risk = read("../tmp/lod1-first/features.json").filter(
  (f) => f.owner === "legacy" && f.review === "water",
);
assert.deepEqual(risk.map((f) => f.id.split("/")[1]).sort(), review.ids);
const fsOld = read("public/geo/city-sandbox/blocks.geojson").features;
const members = fsOld.filter((f) => {
  if (f.properties.spatial_review) return false;
  const ring = f.geometry.coordinates[0];
  return (
    [0, 1]
      .map((i) => {
        const axis = ring.map((p) => p[i]);
        return Math.floor((Math.min(...axis) + Math.max(...axis)) * 210);
      })
      .join("-") === t.key
  );
});
assert.equal(members.length, t.count);
const kept = members.filter(
  (f) => !review.ids.includes(String(f.properties.osm_id)),
);
assert.equal(kept.length, 12);
const radians = Math.PI / 180;
const north = (y) => Math.log(Math.tan(Math.PI / 4 + (y * radians) / 2));
const local = ([lon, lat], [x, y]) => {
  const scale = 6371008.8 * Math.cos(y * radians);
  return [(lon - x) * radians * scale, (north(lat) - north(y)) * scale];
};
globalThis.FileReader = class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer();
    this.onloadend?.();
  }
};
const { medium, near } = blockMeshes(kept, t.anchor, local);
for (const [scene, kind] of [
  [medium, "roof"],
  [near, "faces"],
]) {
  const raw = Buffer.from(
    await new GLTFExporter().parseAsync(scene, { binary: true }),
  );
  const file = "public" + review.replacement + "-" + kind + ".glb";
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // Three emits generated JSON names in some geometries. Preserve a released file.
  if (fs.existsSync(file))
    assert.ok(
      fs.readFileSync(file).equals(raw),
      "Version the replacement before changing it",
    );
  else fs.writeFileSync(file, raw);
}
