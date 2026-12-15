import fs from "node:fs";
import { booleanIntersects } from "@turf/boolean-intersects";
const dir = new URL("../public/geo/", import.meta.url);
const read = (name) =>
  JSON.parse(
    fs.readFileSync(new URL(name, dir), "utf8").replace(/^\uFEFF/, ""),
  );
const write = (name, features) =>
  fs.writeFileSync(
    new URL(name, dir),
    JSON.stringify({ type: "FeatureCollection", features }),
  );
// The legacy sparse research shapes remain archived, never replace policy roads.
const policyFile = new URL("policy-regions.geojson", dir);
const source = read(fs.existsSync(policyFile) ? "policy-regions.geojson" : "zones-source.geojson");
const regions = [];
function flatten(g, properties) {
  if (g.type === "GeometryCollection")
    g.geometries.forEach((sub) => flatten(sub, properties));
  else regions.push({ type: "Feature", properties, geometry: g });
}
for (const f of source.features) {
  const p = f.properties;
  if (p.policy_id) {
    flatten(f.geometry, p);
    continue;
  }
  flatten(f.geometry, {
    code: p.area_code || p.name,
    name: p.area_name || p.name,
    alias: [p.name],
    type: p.type,
    source_version: "research-main-retrieved-2026-09-22",
    verification: "pending",
    parent_code: p.area_code || p.name,
  });
}
write("regions.geojson", regions);
const roads = [],
  buildings = [],
  water = [],
  green = [],
  labels = [];
for (const w of JSON.parse(
  fs
    .readFileSync(
      new URL("../../tools/geo-source/osm-ways.json", import.meta.url),
      "utf8",
    )
    .replace(/^\uFEFF/, ""),
)) {
  const t = w.tags,
    c = w.coordinates;
  if (c.length < 2) continue;
  const line = {
    type: "Feature",
    properties: {},
    geometry: { type: "LineString", coordinates: c },
  };
  if (
    t.highway &&
    ![
      "footway",
      "path",
      "steps",
      "cycleway",
      "pedestrian",
      "construction",
      "proposed",
      "platform",
    ].includes(t.highway) &&
    t.access !== "private" &&
    t.motor_vehicle !== "no"
  ) {
    const length = c
      .slice(1)
      .reduce(
        (s, p, i) =>
          s + 111320 * Math.hypot((p[0] - c[i][0]) * 0.861, p[1] - c[i][1]),
        0,
      );
    const region_ids = [
      ...new Set(
        regions
          .filter((r) => booleanIntersects(line, r))
          .map((r) => r.properties.code),
      ),
    ];
    roads.push({
      ...line,
      properties: {
        edge_id: `osm-${w.id}`,
        name: t["name:zh"] || t.name || "",
        highway: t.highway,
        oneway: t.oneway || "no",
        length,
        region_ids,
      },
    });
    if (
      t.name &&
      length > 260 &&
      ["primary", "secondary", "tertiary", "trunk"].includes(t.highway)
    )
      labels.push({
        type: "Feature",
        properties: { name: t["name:zh"] || t.name },
        geometry: { type: "Point", coordinates: c[Math.floor(c.length / 2)] },
      });
  }
  if (c.length >= 4 && JSON.stringify(c[0]) === JSON.stringify(c.at(-1))) {
    const poly = {
      type: "Feature",
      properties: {},
      geometry: { type: "Polygon", coordinates: [c] },
    };
    if (t.building) {
      const explicit = parseFloat(t.height),
        levels = parseFloat(t["building:levels"]);
      buildings.push({
        ...poly,
        properties: {
          height: Number.isFinite(explicit)
            ? Math.min(400, explicit)
            : Number.isFinite(levels)
              ? levels * 3
              : 18,
          height_source: Number.isFinite(explicit)
            ? "OSM height"
            : Number.isFinite(levels)
              ? "OSM levels × 3m"
              : "示意高度 18m",
        },
      });
    }
    if (t.natural === "water" || t.waterway === "riverbank") water.push(poly);
    if (t.landuse === "grass" || t.leisure === "park") green.push(poly);
  }
}
write("roads.geojson", roads);
write("buildings.geojson", buildings);
write("water.geojson", water);
write("green.geojson", green);
write("labels.geojson", [
  ...new Map(labels.map((f) => [f.properties.name, f])).values(),
]);
fs.writeFileSync(
  new URL("asset-manifest.json", dir),
  JSON.stringify(
    {
      source: "© OpenStreetMap contributors",
      license: "ODbL 1.0",
      retrieved: "2026-09-22",
      bbox: [114.282, 30.574, 114.312, 30.598],
      roads: roads.length,
      buildings: buildings.length,
      water: water.length,
      regions: new Set(regions.map((r) => r.properties.code)).size,
      vertices: roads.reduce((s, r) => s + r.geometry.coordinates.length, 0),
      heightSources: buildings.reduce(
        (a, b) => (
          (a[b.properties.height_source] =
            (a[b.properties.height_source] || 0) + 1),
          a
        ),
        {},
      ),
    },
    null,
    2,
  ),
);
console.log({
  roads: roads.length,
  buildings: buildings.length,
  water: water.length,
  regions: regions.length,
});
