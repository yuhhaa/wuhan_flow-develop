// Run from web/. Offline producer; publishes only into a new version directory.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { GeoJSONVT } from "@maplibre/geojson-vt";
import { fromGeojsonVt } from "@maplibre/vt-pbf";
import { VectorTile } from "@mapbox/vector-tile";
import Pbf from "pbf";
import { classifyBlock } from "../city-sandbox/blocks.mjs";
import { heightMeters } from "../prepare-buildings.mjs";

const stage = "../tmp/lod1-first",
  docs = "../docs/3d-city-sandbox/lod1-release";
const read = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const release = "20261201-r2",
  out = "public/geo/lod1/" + release;
const data = read(stage + "/features.json"),
  windows = read(stage + "/windows.json");
const source = read(docs + "/processing.json");
const legacy = new Map(
  read("public/geo/city-sandbox/blocks.geojson").features.map(
    ({ properties: p }) => [p.osm_type + "/" + p.osm_id, p],
  ),
);
const sum = (obj, k) => (obj[k] = (obj[k] ?? 0) + 1);
const features = [],
  far = [],
  exceptions = [],
  heights = {},
  counts = {},
  colors = new Set();
const groups = new Map();
for (const item of data) {
  const [osmType, id] = item.id.split("/");
  item.block = classifyBlock({ id, osmType, tags: item.tags });
  const p = item.block;
  item.group = item.n + "/" + p.category;
  if (p.visual_source !== "分类示意高度") {
    if (!groups.has(item.group)) groups.set(item.group, []);
    groups.get(item.group).push(p.visual_height);
  }
}
for (const values of groups.values()) values.sort((a, b) => a - b);
for (const item of data) {
  const [type, id] = item.id.split("/");
  const p = item.block,
    old = legacy.get(item.id),
    t = item.tags;
  const levels = Number(t["building:levels"]),
    validLevels = levels > 0 && levels <= 60;
  let h = p.visual_height,
    base = p.base,
    rule =
      p.visual_source === "OSM height"
        ? "height"
        : validLevels
          ? "levels"
          : "illustrative";
  let basis = rule,
    color = p.color;
  if (old) {
    h = old.visual_height;
    base = old.visual_base ?? old.base;
    color = old.color;
    rule =
      old.visual_source === "OSM height"
        ? "height"
        : old.visual_source === "分类示意高度"
          ? "illustrative"
          : "levels";
    basis = "p1";
  } else if (rule === "illustrative") {
    const cohort = groups.get(item.group);
    if (cohort?.length >= 8) {
      const median = cohort[Math.floor(cohort.length / 2)];
      h =
        Math.round(
          Math.max(h * 0.67, Math.min(h * 1.33, median)) *
            (0.9 + (p.seed % 21) / 100) *
            10,
        ) / 10;
      basis = "district-type-bounded";
    }
  }
  const issues = [];
  if (t.height && heightMeters(t.height) === null)
    issues.push("invalid_height");
  if (t["building:levels"] && !validLevels) issues.push("invalid_levels");
  if (h >= 150) issues.push("high_rise_check");
  let review = item.review;
  const minLevel = Number(t["building:min_level"]);
  if (!old && !t.min_height && minLevel > 0 && validLevels)
    base = (minLevel * h) / levels;
  if (
    t.min_height &&
    Number(t.min_height) !== 0 &&
    heightMeters(t.min_height) === null
  )
    issues.push("invalid_base");
  if (
    base >= h ||
    (Number(t.layer) > 0 && !base && !old) ||
    issues.includes("invalid_base")
  ) {
    review = [review, "base_unverified"].filter(Boolean).join(",");
    issues.push("vertical_extent");
    base = 0;
  }
  if (issues.length)
    exceptions.push([
      item.id,
      t.height,
      t["building:levels"],
      t.min_height,
      h,
      rule,
      issues.join(";"),
    ]);
  const tag = {
    uid: item.id,
    ver: item.v,
    district: item.n,
    kind: p.category,
    use: t.building,
    h,
    base,
    src: rule,
    basis,
    color,
    owner: item.owner,
  };
  if (t.height) tag.raw_h = t.height;
  if (t["building:levels"]) tag.levels = t["building:levels"];
  if (t["roof:shape"]) tag.roof = t["roof:shape"];
  if (review) tag.review = review;
  const feature = {
    type: "Feature",
    id: Number(id) * 2 + Number(type === "relation"),
    properties: tag,
    geometry: item.geometry,
  };
  features.push(feature);
  far.push({ ...feature, geometry: item.far });
  sum(heights, rule);
  colors.add(color);
  const c = (counts[item.n] ??= {});
  sum(c, review ? "review" : "extrudable");
}
const csv = (v) => '"' + String(v ?? "").replaceAll('"', '""') + '"';
fs.writeFileSync(
  docs + "/height-exceptions.csv",
  [
    "uid,raw_height,raw_levels,raw_base,render_height,height_source,issue",
    ...exceptions.map((r) => r.map(csv).join(",")),
  ].join("\n"),
);
const extent = 8192,
  minzoom = 9,
  maxzoom = 15;
const index = (items) =>
  new GeoJSONVT(
    { type: "FeatureCollection", features: items },
    { extent, maxZoom: maxzoom, tolerance: 0, buffer: 64 },
  );
const detail = index(features),
  overview = index(far);
const bounds = [
  Math.min(...Object.values(windows).map((b) => b[0])),
  Math.min(...Object.values(windows).map((b) => b[1])),
  Math.max(...Object.values(windows).map((b) => b[2])),
  Math.max(...Object.values(windows).map((b) => b[3])),
];
// Include the full geometry of boundary-straddling objects in the source bounds.
for (const f of features)
  for (const poly of f.geometry.coordinates)
    for (const ring of poly)
      for (const [x, y] of ring) {
        bounds[0] = Math.min(bounds[0], x);
        bounds[1] = Math.min(bounds[1], y);
        bounds[2] = Math.max(bounds[2], x);
        bounds[3] = Math.max(bounds[3], y);
      }
function xy(lon, lat, z) {
  const n = 2 ** z;
  return [
    Math.floor(((lon + 180) / 360) * n),
    Math.floor(
      ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) * n) / 2,
    ),
  ];
}
// A fresh staging directory avoids exposing a partial release or overwriting older tiles.
const dest = fs.mkdtempSync(stage + "/tiles-"),
  levelsReport = {},
  decoded = new Set(),
  fingerprint = createHash("sha256");
let maxBytes = 0;
for (let z = minzoom; z <= maxzoom; z++) {
  const [x0, y0] = xy(bounds[0], bounds[3], z),
    [x1, y1] = xy(bounds[2], bounds[1], z);
  const level = (levelsReport[z] = { tiles: 0, empty: 0, bytes: 0 });
  for (let x = x0; x <= x1; x++)
    for (let y = y0; y <= y1; y++) {
      const tile = (z <= 11 ? overview : detail).getTile(z, x, y);
      const features = tile?.features ?? [];
      // A legal empty layer also decodes on static hosts (no fallback HTML/404).
      const bytes = fromGeojsonVt(
        { buildings: { features } },
        { extent, version: 2 },
      );
      const name = z + "/" + x + "/" + y + ".pbf",
        file = path.join(dest, name);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, bytes);
      level.tiles++;
      level.bytes += bytes.length;
      if (!features.length) level.empty++;
      maxBytes = Math.max(maxBytes, bytes.length);
      fingerprint.update(name).update(bytes);
      if (z === maxzoom && features.length) {
        const layer = new VectorTile(new Pbf(bytes)).layers.buildings;
        assert.equal(layer.extent, extent);
        for (let i = 0; i < layer.length; i++) {
          const f = layer.feature(i);
          assert.ok(f.type === 3 && f.loadGeometry().length > 0);
          decoded.add(f.properties.uid);
        }
      }
    }
}
assert.equal(decoded.size, data.length);
const sha256 = fingerprint.digest("hex");
const meta = {
  tilejson: "3.0.0",
  name: "武汉首批建筑 · " + release,
  scheme: "xyz",
  minzoom,
  maxzoom,
  bounds,
  tiles: ["/geo/lod1/" + release + "/{z}/{x}/{y}.pbf"],
  attribution: "© OpenStreetMap contributors · ODbL 1.0",
  vector_layers: [
    {
      id: "buildings",
      fields: {
        uid: "String",
        ver: "Number",
        district: "String",
        kind: "String",
        h: "Number",
        src: "String",
      },
    },
  ],
};
const manifest = {
  release,
  sha256,
  source: source.source,
  sourceSha256: source.sha256,
  sourceTimestamp: source.timestamp,
  license: "ODbL-1.0",
  windows,
  objects: data.length,
  decoded: decoded.size,
  heights,
  colors: colors.size,
  districts: counts,
  levels: levelsReport,
  maxBytes,
};
fs.writeFileSync(dest + "/tiles.json", JSON.stringify(meta));
fs.writeFileSync(dest + "/manifest.json", JSON.stringify(manifest, null, 2));
fs.writeFileSync(
  dest + "/LICENSE.txt",
  "© OpenStreetMap contributors. Derived geographic database: ODbL 1.0. https://www.openstreetmap.org/copyright\nSource: https://download.geofabrik.de/asia/china/hubei/hubei-261201.osm.pbf\n",
);
if (fs.existsSync(out)) {
  assert.equal(
    read(out + "/manifest.json").sha256,
    sha256,
    "Use a new release version for changed tiles",
  );
} else {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.renameSync(dest, out);
}
fs.writeFileSync(docs + "/manifest.json", JSON.stringify(manifest, null, 2));
console.log({ objects: data.length, sha256, levelsReport, maxBytes });
