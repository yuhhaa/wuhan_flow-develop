// Run from web/: node scripts/city-sandbox/generate.mjs
import fs from "node:fs";
import * as T from "three";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { classifyBlock, blockMeshes, relationFeatures } from "./blocks.mjs";
import { towerDetail, customsDetail, bridgeDetail } from "./architecture.mjs";
import { landscape } from "./landscape.mjs";
import { pilotTiles, pilotFacades, annotatePassage } from "./pilot-facades.mjs";

const json = (path) =>
  JSON.parse(fs.readFileSync(path, "utf8").replace(/^\uFEFF/, ""));
const ways = json("../tools/geo-source/osm-ways.json");
const network = json("public/geo/citywide-network.json");
const out = "public/geo/city-sandbox/";
const metadata = [];
const environment = json(
  "scripts/city-sandbox/corridor-environment.json",
).elements;
async function writeGLB(scene, file) {
  const bytes = await new GLTFExporter().parseAsync(scene, { binary: true });
  fs.writeFileSync(out + file, Buffer.from(bytes));
  return bytes.byteLength;
}
// GLTFExporter uses the browser FileReader interface for binary data.
globalThis.FileReader = class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer();
    this.onloadend?.();
  }
};
const material = (color) =>
  new T.MeshStandardMaterial({
    color,
    roughness: 0.88,
    metalness: 0.04,
    flatShading: true,
  });
const stone = material(0xb5b1a6),
  trim = material(0xd8d2bd),
  roof = material(0x928573);
const asphalt = material(0x647481),
  steel = material(0x96a6af);
const radius = 6371008.8,
  rad = Math.PI / 180;
const northing = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * rad) / 2));
function local([lon, lat], [x, y]) {
  const scale = radius * Math.cos(y * rad);
  return [(lon - x) * rad * scale, (northing(lat) - northing(y)) * scale];
}
function midpoint(ring) {
  return [0, 1].map(
    (i) =>
      (Math.max(...ring.map((p) => p[i])) +
        Math.min(...ring.map((p) => p[i]))) /
      2,
  );
}
function tileKey(feature) {
  const [x,y]=midpoint(feature.geometry.coordinates[0]);
  return Math.floor(x*420)+"-"+Math.floor(y*420);
}
async function writeFacade(key, items, anchor, original) {
  const mesh=pilotTiles.has(key)?pilotFacades(items,anchor,local,network.ways):original;
  return writeGLB(mesh,"districts/"+key+"-faces.glb");
}
if (process.argv.includes("--hanyang-only")) {
  const tiles=json("src/map/sandbox/districts.json");
  const features=json(out+"blocks.geojson").features;
  annotatePassage(features,network.ways);
  const selected=tiles.filter(t=>pilotTiles.has(t.key));
  if(selected.length!==4 || selected.reduce((n,t)=>n+t.count,0)!==35)throw Error("Pilot scope changed");
  for (const tile of selected) {
    const items=features.filter(f=>!f.properties.spatial_review && tileKey(f)===tile.key);
    if(items.length!==tile.count)throw Error("Pilot membership changed: "+tile.key);
    tile.faceBytes=await writeFacade(tile.key,items,tile.anchor);
  }
  fs.writeFileSync("src/map/sandbox/districts.json", JSON.stringify(tiles));
  fs.writeFileSync(out+"blocks.geojson",JSON.stringify({type:"FeatureCollection",features}));
  process.exit(0);
}
function add(group, geometry, mat, x = 0, y = 0, z = 0) {
  const mesh = new T.Mesh(geometry, mat);
  mesh.position.set(x, y, z);
  group.add(mesh);
  return mesh;
}
function block(group, x, z, width, depth, base, height, mat, angle = 0) {
  const mesh = add(
    group,
    new T.BoxGeometry(width, height, depth),
    mat,
    x,
    base + height / 2,
    z,
  );
  mesh.rotation.y = angle;
  return mesh;
}
function prism(group, points, base, height, mat) {
  const shape = new T.Shape(points.map(([e, n]) => new T.Vector2(e, n)));
  const geo = new T.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: false,
  });
  geo.rotateX(-Math.PI / 2);
  add(group, geo, mat, 0, base, 0);
}
async function publish(
  key,
  name,
  group,
  anchor,
  source,
  datum,
  zoom,
  orientation,
  refine,
) {
  group.updateMatrixWorld(true);
  // One draw per material; retain separate GLBs so failed loads and picks have stable IDs.
  const batches = new Map();
  for (const mesh of group.children) {
    const g = mesh.geometry.index
      ? mesh.geometry.toNonIndexed()
      : mesh.geometry.clone();
    g.applyMatrix4(mesh.matrixWorld);
    g.deleteAttribute("uv");
    if (!batches.has(mesh.material)) batches.set(mesh.material, []);
    batches.get(mesh.material).push(g);
  }
  const scene = new T.Scene();
  for (const [mat, gs] of batches)
    scene.add(new T.Mesh(mergeGeometries(gs), mat));
  const box = new T.Box3().setFromObject(scene);
  const bytes = await writeGLB(scene, key + ".glb");
  const detail = key === "tower" ? new T.Scene() : scene.clone();
  refine(detail);
  const detailBytes = await writeGLB(detail, key + "-detail.glb");
  metadata.push({
    key,
    name,
    anchor,
    zoom,
    url: "/geo/city-sandbox/" + key + ".glb",
    version: 2,
    lod: "远景体量 / 近景建筑表达",
    detailUrl: "/geo/city-sandbox/" + key + "-detail.glb",
    detailBytes,
    detailBbox: (() => {
      const b = new T.Box3().setFromObject(detail);
      return [b.min.toArray(), b.max.toArray()];
    })(),
    datum,
    orientation,
    axes: "glTF metres: +X east, +Y up, +Z south",
    bbox: [box.min.toArray(), box.max.toArray()],
    source,
    license:
      "OSM derived geometry: ODbL-1.0; original schematic meshes created for WUHAN FLOW",
    bytes,
  });
}

const tower = json("scripts/city-sandbox/yellow-crane.json");
const ta = midpoint(tower.coordinates),
  towerGroup = new T.Group();
const tRing = tower.coordinates.slice(0, -1).map((p) => local(p, ta));
// These two main corners describe the west-to-east side of the surveyed footprint.
const corner = local([114.2971357, 30.5469185], ta),
  west = local([114.2968568, 30.5470065], ta);
const heading = Math.atan2(corner[1] - west[1], corner[0] - west[0]);
prism(towerGroup, tRing, 0, 2, stone);
for (let i = 0; i < 5; i++) {
  const width = 22 - i * 1.9,
    y = 2 + i * 9;
  block(towerGroup, 0, 0, width, width, y, 6.6, stone, heading);
  block(
    towerGroup,
    0,
    0,
    width + 1.6,
    width + 1.6,
    y + 0.5,
    0.7,
    trim,
    heading,
  );
  const cap = new T.CylinderGeometry(
    (width - 3) / Math.SQRT2,
    (width + 6) / Math.SQRT2,
    2.4,
    4,
  );
  const mesh = add(towerGroup, cap, roof, 0, y + 7.8, 0);
  mesh.rotation.y = heading + Math.PI / 4;
}
block(towerGroup, 0, 0, 9, 1.4, 47, 4.4, roof, heading);
await publish(
  "tower",
  "黄鹤楼",
  towerGroup,
  ta,
  tower.source,
  "主楼基座相对 0 m，周边林地起伏为示意",
  18.4,
  "底层按 OSM 轮廓，两主角点定屋檐方向",
  (scene) => {
    prism(scene, tRing, 0, 2, stone);
    towerDetail(scene, heading);
  },
);

const customs = ways.find((w) => String(w.id) === "128400530");
const ca = midpoint(customs.coordinates),
  cRing = customs.coordinates.slice(0, -1).map((p) => local(p, ca));
const customsGroup = new T.Group();
prism(customsGroup, cRing, 0, 20, stone);
prism(customsGroup, cRing, 20, 0.9, trim);
// Long north-facing street facade, corners 6 and 7 in the closed U-shaped outline.
const [a, b] = cRing.slice(6, 8);
const rot = Math.atan2(b[1] - a[1], b[0] - a[0]);
const inward = [b[1] - a[1], -(b[0] - a[0])];
if (inward[1] > 0) inward.forEach((_, i) => (inward[i] *= -1));
const len = Math.hypot(...inward);
const cx = (a[0] + b[0]) / 2 + (inward[0] / len) * 6,
  cz = -((a[1] + b[1]) / 2 + (inward[1] / len) * 6);
block(customsGroup, cx, cz, 9, 9, 20.9, 17.5, stone, rot);
block(customsGroup, cx, cz, 10, 10, 38.4, 1.2, trim, rot);
block(customsGroup, cx, cz, 7, 7, 39.6, 5.1, stone, rot);
block(customsGroup, cx, cz, 7.8, 7.8, 44.7, 1.15, trim, rot);
// Four clock faces, schematic 3 m diameter. No photo textures or fabricated time.
for (let i = 0; i < 4; i++) {
  const side = rot + (i * Math.PI) / 2;
  const dial = add(
    customsGroup,
    new T.CylinderGeometry(1.5, 1.5, 0.2, 24),
    trim,
    cx + 4.52 * Math.cos(side),
    35,
    cz - 4.52 * Math.sin(side),
  );
  dial.quaternion.setFromUnitVectors(
    new T.Vector3(0, 1, 0),
    new T.Vector3(Math.cos(side), 0, -Math.sin(side)),
  );
}
for (let i = 0; i < 8; i++) {
  const t = 0.09 + (i * 0.82) / 7;
  add(
    customsGroup,
    new T.CylinderGeometry(0.55, 0.65, 10, 10),
    trim,
    a[0] + (b[0] - a[0]) * t,
    11,
    -(a[1] + (b[1] - a[1]) * t),
  );
}
await publish(
  "customs",
  "江汉关大楼",
  customsGroup,
  ca,
  "https://www.openstreetmap.org/way/128400530",
  "建筑基座相对 0 m；总高按 45.85 m 参考值示意",
  18.3,
  "保留 U 形院落，钟楼置北侧长立面中段",
  (scene) => customsDetail(scene, cRing, cx, cz, rot),
);

const bridgeGroup = new T.Group(),
  ba = [114.283, 30.552];
const roads = ["osm-28908192", "osm-455183575"].map((id) =>
  network.ways.find((w) => w.id === id),
);
// Both digitized axis lines are retained. Build a continuous strip around each.
// Widths derive from separation of the two axes, not a guessed construction gauge.
function nearestDistance(p, path) {
  return Math.min(
    ...path.slice(1).map((b, i) => {
      const a = path[i],
        d = b.clone().sub(a);
      const t = T.MathUtils.clamp(p.clone().sub(a).dot(d) / d.lengthSq(), 0, 1);
      return p.distanceTo(a.clone().addScaledVector(d, t));
    }),
  );
}
const axes = roads.map((w) =>
  w.coordinates.map((p) => new T.Vector2(...local(p, ba))),
);
for (const [r, path] of axes.entries()) {
  const left = [],
    right = [];
  path.forEach((p, i) => {
    const d = path[Math.min(i + 1, path.length - 1)]
      .clone()
      .sub(path[Math.max(0, i - 1)])
      .normalize();
    const across = new T.Vector2(-d.y, d.x).multiplyScalar(
      nearestDistance(p, axes[1 - r]) / 2,
    );
    left.push(p.clone().add(across).toArray());
    right.push(p.clone().sub(across).toArray());
  });
  prism(bridgeGroup, [...left, ...right.reverse()], -2.12, 2, asphalt);
  // Outer rail follows the right side of each directed axis.
  for (let i = 1; i < right.length; i++) {
    const p = right[i - 1],
      q = right[i];
    block(
      bridgeGroup,
      (p[0] + q[0]) / 2,
      -(p[1] + q[1]) / 2,
      Math.hypot(q[0] - p[0], q[1] - p[1]),
      0.4,
      -0.12,
      0.9,
      steel,
      Math.atan2(q[1] - p[1], q[0] - p[0]),
    );
  }
}
await publish(
  "bridge",
  "武汉长江大桥",
  bridgeGroup,
  ba,
  roads
    .map((w) => "https://www.openstreetmap.org/way/" + w.id.slice(4))
    .join(" "),
  "桥面为相对零面；桥墩平面来自 OSM，桁架、轨面和净空为示意",
  16.5,
  "保留两向全部原始折点与端点",
  (scene) =>
    bridgeDetail(
      scene,
      axes,
      environment
        .filter((e) => e.tags["bridge:support"])
        .map((e) => ({
          kind: e.tags["bridge:support"],
          points: e.coordinates.map((p) => local(p, ba)),
        })),
    ),
);
fs.writeFileSync(
  "src/map/sandbox/landmarks.json",
  JSON.stringify(metadata, null, 2) + "\n",
);

// Separate 3D view of the same published polygons. The original 2D file stays untouched.
const buildings = ways.filter(
  (w) =>
    w.tags.building &&
    w.coordinates.length >= 4 &&
    JSON.stringify(w.coordinates[0]) === JSON.stringify(w.coordinates.at(-1)),
);
const extra = json("scripts/city-sandbox/bank-footprints.json").ways;
const relations = json(
  "scripts/city-sandbox/building-relations.json",
).relations;
const members = new Set(
  relations.flatMap((r) => r.members.map((m) => String(m.id))),
);
const features = [
  ...new Map([...extra, ...buildings].map((w) => [String(w.id), w])).values(),
]
  .filter((w) => w.id !== customs.id && !members.has(String(w.id)))
  .map((w) => ({
    type: "Feature",
    id: w.id,
    geometry: { type: "Polygon", coordinates: [w.coordinates] },
    properties: classifyBlock(w),
  }));
features.push(...relations.flatMap(relationFeatures));
annotatePassage(features,network.ways);
const reviewed = json("scripts/city-sandbox/p0-osm-review.json").ways;
const unresolved = {
  "1490035692": "OSM layer=1；与相邻建筑重叠，部件归属与底部标高待核验",
  "683637442": "与 layer=1 的建筑轮廓重叠，垂直关系待核验",
  "614353287": "OSM layer=1；下方有道路，建筑净空待核验",
  "1313911146": "生活道路穿过轮廓，通廊和垂直关系待核验",
};
for (const f of features) {
  const record = reviewed[f.id];
  if (!record || !unresolved[f.id]) continue;
  if (!record.publishedCoordinatesMatch) throw Error("复核对象坐标已变化");
  Object.assign(f.properties, {
    spatial_review: unresolved[f.id],
    osm_layer: record.tags.layer ?? null,
    osm_review_version: record.version,
  });
}
fs.writeFileSync(
  out + "blocks.geojson",
  JSON.stringify({ type: "FeatureCollection", features }),
);
const tiles = new Map(),
  manifest = [];
fs.mkdirSync(out + "districts", { recursive: true });
for (const f of features) {
  if (f.properties.spatial_review) continue; // Unverified vertical arrangement: retain the source polygon as a footprint.
  const key = tileKey(f);
  if (!tiles.has(key)) tiles.set(key, []);
  tiles.get(key).push(f);
}
for (const [key, items] of tiles) {
  const vertices = items.flatMap((f) => f.geometry.coordinates.flat());
  const anchor = midpoint(vertices),
    bounds = [
      ...[0, 1].map((i) => Math.min(...vertices.map((p) => p[i]))),
      ...[0, 1].map((i) => Math.max(...vertices.map((p) => p[i]))),
    ];
  const { medium, near } = blockMeshes(items, anchor, local);
  const url = "/geo/city-sandbox/districts/" + key;
  const roofBytes = await writeGLB(medium, "districts/" + key + "-roof.glb");
  const faceBytes = await writeFacade(key, items, anchor, near);
  manifest.push({
    key,
    anchor,
    bounds,
    url,
    roofBytes,
    faceBytes,
    count: items.length,
  });
}
fs.writeFileSync("src/map/sandbox/districts.json", JSON.stringify(manifest));
const envScene = new T.Scene();
landscape(envScene, environment, local, ba, network.ways, features);
await writeGLB(envScene, "woodland.glb");
const parks = environment
  .filter(
    (e) =>
      e.tags.leisure === "park" &&
      e.type === "way" &&
      JSON.stringify(e.coordinates[0]) === JSON.stringify(e.coordinates.at(-1)),
  )
  .map((e) => ({
    type: "Feature",
    id: e.id,
    properties: { source: "OSM way", name: e.tags.name || "" },
    geometry: { type: "Polygon", coordinates: [e.coordinates] },
  }));
fs.writeFileSync(
  out + "parks.geojson",
  JSON.stringify({ type: "FeatureCollection", features: parks }),
);
