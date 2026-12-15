import fs from "node:fs";
const source = new URL(
  "../../tools/geo-source/river-ways.json",
  import.meta.url,
);
const ways = JSON.parse(fs.readFileSync(source, "utf8").replace(/^\uFEFF/, ""));
const same = (a, b) => a[0] === b[0] && a[1] === b[1];
const rings = [];
for (const role of ["outer", "inner"]) {
  const pending = ways.filter((w) => w.role === role).map((w) => w.coordinates);
  while (pending.length) {
    let path = pending.shift();
    let attempts = 0;
    while (!same(path[0], path.at(-1)) && pending.length) {
      const i = pending.findIndex(
        (p) => same(p[0], path.at(-1)) || same(p.at(-1), path.at(-1)),
      );
      if (i < 0) throw Error("Incomplete river ring; do not invent closure");
      let p = pending.splice(i, 1)[0];
      if (!same(p[0], path.at(-1))) p = p.toReversed();
      path = path.concat(p.slice(1));
      if (attempts++ > 1000) throw Error("Ring limit");
    }
    if (!same(path[0], path.at(-1))) throw Error("Open shoreline");
    rings.push({ role, path });
  }
}
const target = new URL("../public/geo/water.geojson", import.meta.url);
const data = JSON.parse(fs.readFileSync(target, "utf8"));
data.features = data.features.filter(
  (f) => f.properties.source !== "OSM relation 14069780",
);
const outers = rings.filter((r) => r.role === "outer"),
  inners = rings.filter((r) => r.role === "inner");
if (outers.length !== 1 && inners.length)
  throw Error("Need explicit hole allocation");
for (const r of outers)
  data.features.push({
    type: "Feature",
    properties: {
      source: "OSM relation 14069780",
      name: "长江",
      method: "stitched exact relation members",
    },
    geometry: {
      type: "Polygon",
      coordinates: [r.path, ...inners.map((i) => i.path)],
    },
  });
fs.writeFileSync(target, JSON.stringify(data));
console.log({
  outerRings: outers.length,
  innerRings: inners.length,
  vertices: rings.reduce((n, r) => n + r.path.length, 0),
});

const mUrl = new URL("../public/geo/asset-manifest.json", import.meta.url);
const manifest = JSON.parse(fs.readFileSync(mUrl, "utf8"));
manifest.water = data.features.length;
manifest.river = {
  relation: 14069780,
  outerRings: outers.length,
  innerRings: inners.length,
  vertices: rings.reduce((n, r) => n + r.path.length, 0),
};
fs.writeFileSync(mUrl, JSON.stringify(manifest, null, 2));
