// Extend the immutable material trial at the two additional camera levels needed to frame Wuhan.
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { GeoJSONVT } from "@maplibre/geojson-vt";
import { fromGeojsonVt } from "@maplibre/vt-pbf";
import { VectorTile } from "@mapbox/vector-tile";
import Pbf from "pbf";
const flat = process.argv.includes("--flat");
const release = flat ? "flat-2a" : "city-2a";
const parent = "../tmp/lod1-batch2-assets/geo/lod1",
  src = parent + (flat ? "/combined-2a" : "/materials-2a"),
  out = parent + "/" + release;
assert.ok(!fs.existsSync(out));
const tmp = fs.mkdtempSync(parent + "/stage-city-");
fs.cpSync(src, tmp, { recursive: true });
const read = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const write = (p, v) => fs.writeFileSync(p, JSON.stringify(v));
const occupancy = read(src + "/occupancy.json"),
  manifest = read(src + "/manifest.json"),
  meta = read(src + "/tiles.json");
const props = new Map();
for (const f of fs
  .readdirSync(src + "/15", { recursive: true })
  .filter((f) => f.endsWith(".pbf"))) {
  for (const [layer, l] of Object.entries(
    new VectorTile(new Pbf(fs.readFileSync(src + "/15/" + f))).layers,
  ))
    for (let i = 0; i < l.length; i++) {
      const v = l.feature(i);
      props.set(v.properties.uid, {
        id: v.id,
        layer,
        properties: v.properties,
      });
    }
}
const features = [];
for (const p of [
  "../tmp/lod1-first/features.json",
  "../tmp/lod1-2a-input/features.json",
])
  for (const item of read(p)) {
    const attr = props.get(item.id);
    assert.ok(attr, item.id);
    features.push({
      type: "Feature",
      id: attr.id,
      properties: attr.properties,
      geometry: item.far ?? item.geometry,
    });
  }
assert.equal(features.length, props.size);
assert.equal(props.size, 37283);
const all = new Set(props.keys()),
  hash = createHash("sha256");
for (const z of [7, 8]) {
  // Keep finer on-disk precision than the z9 far representation. Subpixel rings may
  // still collapse when MapLibre projects into its fixed internal rendering grid.
  const extent = 8192 * 2 ** (11 - z),
    indexed = new GeoJSONVT(
      { type: "FeatureCollection", features },
      { extent, maxZoom: z, tolerance: 0, buffer: 64 },
    );
  const xy = (x, y) => [
    Math.floor(((x + 180) / 360) * 2 ** z),
    Math.floor(
      (1 - Math.asinh(Math.tan((y * Math.PI) / 180)) / Math.PI) * 2 ** (z - 1),
    ),
  ];
  const [w, s, e, n] = meta.bounds,
    [x0, y0] = xy(w, n),
    [x1, y1] = xy(e, s),
    seen = new Set();
  occupancy[z] = {};
  const level = (manifest.levels[z] = { tiles: 0, fragments: 0, bytes: 0 });
  for (let x = x0; x <= x1; x++)
    for (let y = y0; y <= y1; y++) {
      const tile = indexed.getTile(z, x, y);
      if (!tile?.features.length) continue;
      const layers = {};
      for (const f of tile.features)
        (layers[props.get(f.tags.uid).layer] ??= {
          features: [],
        }).features.push(f);
      const bytes = fromGeojsonVt(layers, { extent, version: 2 }),
        file = z + "/" + x + "/" + y + ".pbf";
      for (const [key, l] of Object.entries(
        new VectorTile(new Pbf(bytes)).layers,
      ))
        for (let i = 0; i < l.length; i++) {
          const f = l.feature(i),
            raw = layers[key].features[i];
          assert.equal(f.id, raw.id);
          assert.deepEqual(f.properties, raw.tags);
          const rings = f.loadGeometry();
          assert.equal(rings.length, raw.geometry.length);
          for (let k = 0; k < rings.length; k++)
            assert.ok(
              rings[k].length === raw.geometry[k].length &&
                rings[k].every(
                  (p, j) =>
                    p.x === raw.geometry[k][j][0] &&
                    p.y === raw.geometry[k][j][1],
                ),
            );
          seen.add(f.properties.uid);
        }
      (occupancy[z][x] ??= []).push(y);
      fs.mkdirSync(path.dirname(tmp + "/" + file), { recursive: true });
      fs.writeFileSync(tmp + "/" + file, bytes);
      hash.update(file).update(bytes);
      level.tiles++;
      level.fragments += tile.features.length;
      level.bytes += bytes.length;
    }
  assert.deepEqual(seen, all);
}
manifest.parentTileSha256 = manifest.sha256;
manifest.additionalZoomSha256 = hash.digest("hex");
const whole = createHash("sha256");
for (const z of Object.keys(manifest.levels)
  .map(Number)
  .sort((a, b) => a - b))
  for (const x of Object.keys(occupancy[z])
    .map(Number)
    .sort((a, b) => a - b))
    for (const y of occupancy[z][x]) {
      const file = z + "/" + x + "/" + y + ".pbf";
      whole.update(file).update(fs.readFileSync(tmp + "/" + file));
    }
manifest.sha256 = whole.digest("hex");
manifest.release = release;
manifest.verifiedFragments = Object.values(manifest.levels).reduce(
  (n, l) => n + l.fragments,
  0,
);
write(tmp + "/manifest.json", manifest);
write(tmp + "/occupancy.json", occupancy);
write(tmp + "/tiles.json", {
  ...meta,
  name: "武汉首批与 2A 独立预览",
  minzoom: 7,
  tiles: ["/geo/lod1/" + release + "/{z}/{x}/{y}.pbf"],
});
fs.renameSync(tmp, out);
fs.writeFileSync(
  "../docs/3d-city-sandbox/lod1-2a/" + release + ".json",
  JSON.stringify(manifest, null, 2),
);
