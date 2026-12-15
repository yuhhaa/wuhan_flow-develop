import fs from "node:fs";
import { ShapeUtils, Vector2 } from "three";
import pip from "@turf/boolean-point-in-polygon";
const read = (k) =>
  JSON.parse(fs.readFileSync("public/geo/" + k + ".geojson")).features;
const bounds = (pts) =>
  pts.reduce(
    (a, p) => [
      Math.min(a[0], p[0]),
      Math.min(a[1], p[1]),
      Math.max(a[2], p[0]),
      Math.max(a[3], p[1]),
    ],
    [Infinity, Infinity, -Infinity, -Infinity],
  );
const hit = (a, b) =>
  a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
const proj = ([x, y]) => [(x - 114.29) * 95800, (y - 30.55) * 110900];
const orient = (a, b, p) =>
  (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
function prepare(f) {
  let rings = f.geometry.coordinates.map((r) =>
    r.slice(0, -1).map((p) => new Vector2(...proj(p))),
  );
  let ix = ShapeUtils.triangulateShape(rings[0], rings.slice(1)),
    p = rings.flat().map((v) => v.toArray());
  return {
    f,
    box: bounds(f.geometry.coordinates.flat()),
    t: ix
      .map((is) => is.map((i) => p[i]))
      .map((t) => (orient(...t) > 0 ? t : t.reverse())),
  };
}
function overlap(a, b) {
  if (!hit(a.box, b.box)) return 0;
  let sum = 0;
  for (const x of a.t)
    for (const y of b.t) {
      if (!hit(bounds(x), bounds(y))) continue;
      let pts = x;
      for (let j = 0; j < 3 && pts.length; j++) {
        let arr = [];
        for (let i = 0; i < pts.length; i++) {
          let u = pts[i],
            v = pts[(i + 1) % pts.length],
            h = orient(y[j], y[(j + 1) % 3], u),
            k = orient(y[j], y[(j + 1) % 3], v);
          if (h >= 0) arr.push(u);
          if (h >= 0 !== k >= 0)
            arr.push(u.map((z, n) => z + ((v[n] - z) * h) / (h - k)));
        }
        pts = arr;
      }
      for (let i = 1; i < pts.length - 1; i++)
        sum += Math.abs(orient(pts[0], pts[i], pts[i + 1])) / 2;
    }
  return sum;
}
const before = "../private/phase3-p0-before/web";
const baseline = JSON.parse(
  fs.readFileSync(before + "/public/geo/city-sandbox/blocks.geojson"),
).features;
const features = read("city-sandbox/blocks");
const ids = [1490035692, 683637442, 614353287, 1313911146];
const buildings = features
  .filter((f) => ids.includes(Number(f.id)))
  .map(prepare);
const hanyang = process.argv.includes("--hanyang");
const pilotKeys = new Set(["47995-12833","47996-12833","47996-12834","47997-12834"]);
const pilot = hanyang ? features.filter(f=>{
  const [w,s,e,n]=bounds(f.geometry.coordinates[0]);
  return pilotKeys.has(Math.floor((w+e)*210)+"-"+Math.floor((s+n)*210));
}).map(prepare) : [];
const checked = [...buildings,...pilot];
const bbox = bounds(checked.flatMap((b) => b.f.geometry.coordinates[0]));
const roadHits = [];
const segs = [];
for (const edge of read("citywide-roads")) {
  const p = edge.geometry.coordinates;
  if (!hit(bounds(p), bbox)) continue;
  for (let i = 1; i < p.length; i++) {
    const u = p[i - 1],
      v = p[i],
      box = bounds([u, v]);
    if (hit(box, bbox)) segs.push({ u, v, box, attr: edge.properties });
  }
}
const cross = (a, b) => a[0] * b[1] - a[1] * b[0],
  minus = (a, b) => [a[0] - b[0], a[1] - b[1]];
for (const a of checked) {
  const len = new Map();
  for (const { u, v, box, attr } of segs) {
    if (!hit(box, a.box)) continue;
    const d = minus(v, u),
      ts = [0, 1];
    for (const ring of a.f.geometry.coordinates) {
      for (let i = 1; i < ring.length; i++) {
        const w = ring[i - 1],
          e = minus(ring[i], w),
          den = cross(d, e);
        if (Math.abs(den) < 1e-16) continue;
        const t = cross(minus(w, u), e) / den,
          k = cross(minus(w, u), d) / den;
        if (t > 0 && t < 1 && k >= 0 && k <= 1) ts.push(t);
      }
    }
    ts.sort((x, y) => x - y);
    for (let j = 1; j < ts.length; j++) {
      const t = (ts[j] + ts[j - 1]) / 2;
      if (
        ts[j] - ts[j - 1] > 1e-10 &&
        pip([u[0] + d[0] * t, u[1] + d[1] * t], a.f, { ignoreBoundary: true })
      ) {
        let k = attr.edge_id,
          z = len.get(k) || { m: 0, attr };
        z.m += (ts[j] - ts[j - 1]) * Math.hypot(d[0] * 95800, d[1] * 110900);
        len.set(k, z);
      }
    }
  }
  for (const { m, attr } of len.values())
    if (m > 1)
      roadHits.push([
        a.f.id,
        attr.edge_id,
        Math.round(m),
        attr.layer,
        attr.bridge,
        attr.tunnel,
        attr.highway,
      ]);
}

import assert from "node:assert/strict";
const geometry = (fs) => fs.map((f) => [f.id, f.geometry]);
assert.deepEqual(geometry(baseline), geometry(features));
assert.equal(features.length, 850);
assert.deepEqual(
  features
    .filter((f) => f.properties.spatial_review)
    .map((f) => Number(f.id))
    .sort(),
  ids.slice().sort(),
);
const get = (id) => buildings.find((b) => Number(b.f.id) === id);
assert.equal(get(1490035692).f.properties.osm_layer, "1");
assert.equal(get(614353287).f.properties.osm_layer, "1");
const pair = overlap(get(1490035692), get(683637442));
assert.ok(pair > 750 && pair < 775);
for (const [id, road, expected] of [
  [614353287, 690674909, 94],
  [614353287, 177788428, 94],
  [614353287, 177629408, 5],
  [1313911146, 621914990, 59],
]) {
  const row = roadHits.find(
    (r) => Number(r[0]) === id && r[1] === "osm-" + road,
  );
  assert.ok(
    row && Math.abs(row[2] - expected) < 3,
    JSON.stringify([id, road, roadHits]),
  );
}
// Read the exported roof triangles directly. The exporter bakes vertices into mesh coordinates.
function meshCoverage(root) {
  const manifest = JSON.parse(
    fs.readFileSync(root + "/src/map/sandbox/districts.json"),
  );
  const covered = Object.fromEntries(ids.map((id) => [id, 0]));
  for (const tile of manifest) {
    if (!buildings.some((b) => hit(tile.bounds, b.box))) continue;
    const bytes = fs.readFileSync(root + "/public" + tile.url + "-roof.glb");
    const n = bytes.readUInt32LE(12),
      g = JSON.parse(bytes.subarray(20, 20 + n)),
      start = 28 + n;
    const read = (accessor, i, dim = 0) => {
      const a = g.accessors[accessor],
        v = g.bufferViews[a.bufferView],
        width = { 5123: 2, 5125: 4, 5126: 4, 5121: 1 }[a.componentType];
      const off =
        start +
        (v.byteOffset || 0) +
        (a.byteOffset || 0) +
        i * (v.byteStride || width * (a.type === "VEC3" ? 3 : 1)) +
        width * dim;
      return a.componentType === 5126
        ? bytes.readFloatLE(off)
        : bytes.readUIntLE(off, width);
    };
    const [x, y] = tile.anchor,
      rad = Math.PI / 180,
      scale = 6371008.8 * Math.cos(y * rad),
      ny = Math.log(Math.tan(Math.PI / 4 + (y * rad) / 2));
    for (const node of g.nodes.filter((n) => n.mesh !== undefined)) {
      assert.ok(
        !node.matrix && !node.translation && !node.rotation && !node.scale,
      );
      for (const p of g.meshes[node.mesh].primitives) {
        const pos = p.attributes.POSITION,
          indices = p.indices,
          count = g.accessors[indices ?? pos].count;
        for (let i = 0; i < count; i += 3) {
          const xy = [i, i + 1, i + 2].map((j) => {
            const k = indices === undefined ? j : read(indices, j);
            return [
              x + read(pos, k, 0) / scale / rad,
              (2 * Math.atan(Math.exp(ny - read(pos, k, 2) / scale)) -
                Math.PI / 2) /
                rad,
            ];
          });
          const b = bounds(xy),
            tr = xy.map(proj);
          if (orient(...tr) < 0) tr.reverse();
          for (const f of buildings)
            if (hit(b, f.box))
              covered[f.f.id] += overlap({ box: b, t: [tr] }, f);
        }
      }
    }
  }
  return {
    represented: manifest.reduce((a, t) => a + t.count, 0),
    overlapAreaM2: covered,
  };
}
const oldMeshes = meshCoverage(before),
  newMeshes = meshCoverage(".");
assert.equal(oldMeshes.represented, 850);
assert.equal(newMeshes.represented, 846);
for (const id of ids) {
  assert.ok(oldMeshes.overlapAreaM2[id] > 1);
  assert.ok(newMeshes.overlapAreaM2[id] < 1, JSON.stringify(newMeshes));
}
const report = {
  unchangedFootprints: 850,
  overlapM2: pair,
  roadHits,
  before: oldMeshes,
  after: newMeshes,
};
if(hanyang){
  assert.equal(pilot.length,35);
  const memberIds=new Set(pilot.map(b=>b.f.id));
  const pilotRoads=roadHits.filter(([id])=>memberIds.has(id));
  const groundCrossings=pilotRoads.filter(row=>Number(row[3])===0 && row[4]==="no" && row[5]==="no");
  const water=read("water").flatMap(f=>f.geometry.type==="Polygon"?[f]:f.geometry.coordinates.map(coordinates=>({...f,geometry:{type:"Polygon",coordinates}}))).map(prepare);
  const overlaps=pilot.flatMap(b=>water.map(w=>overlap(b,w))).reduce((a,b)=>a+b,0);
  report.pilot={faces:pilot.length,roadCrossingsOver1m:pilotRoads,groundCrossings,waterOverlapM2:overlaps};
  assert.equal(groundCrossings.length,0);
  assert.ok(overlaps<0.01);
}
fs.writeFileSync(
  "../docs/3d-city-sandbox/"+(hanyang?"evidence-p1":"evidence-p0")+"/geometry.json",
  JSON.stringify(report, null, 2),
);
console.log(report);
