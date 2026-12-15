// Build display-only miniatures from the same OSM ways and study polygons as the map.
import fs from "node:fs/promises";
import path from "node:path";
import { createServer } from "vite";
const web = path.resolve(import.meta.dirname, "..");
const geo = (name) =>
  fs
    .readFile(path.join(web, "public/geo", name + ".geojson"), "utf8")
    .then(JSON.parse);
const [roads, zones] = await Promise.all([
  geo("citywide-roads"),
  geo("regions"),
]);
const server = await createServer({
  root: web,
  server: { middlewareMode: true, hmr: false },
  appType: "custom",
});
try {
  const { areas, ways } = await server.ssrLoadModule(
    "/src/competition/presentation.ts",
  );
  const atlas = {};
  for (const [key] of [...areas, ...ways]) {
    const area = zones.features.find((f) => f.properties.code === key);
    const g = area?.geometry;
    const lines =
      g?.type === "Polygon"
        ? g.coordinates
        : g?.type === "MultiPolygon"
          ? g.coordinates.flat()
          : roads.features
              .filter((f) => f.properties.edge_id === key)
              .flatMap((f) =>
                f.geometry.type === "MultiLineString"
                  ? f.geometry.coordinates
                  : [f.geometry.coordinates],
              );
    if (!lines.length) continue;
    const pts = lines.flat(),
      xs = pts.map((p) => p[0]),
      ys = pts.map((p) => p[1]);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2,
      cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    const cos = Math.cos((cy * Math.PI) / 180);
    const scale = Math.min(
      260 / Math.max(1e-6, (Math.max(...xs) - Math.min(...xs)) * cos),
      88 / Math.max(1e-6, Math.max(...ys) - Math.min(...ys)),
    );
    const project = ([x, y]) => [
      Math.round(160 + (x - cx) * cos * scale),
      Math.round(54 - (y - cy) * scale),
    ];
    function draw(line) {
      const coords = line
        .map(project)
        .filter(
          ([x, y], i, vs) => !i || x !== vs[i - 1][0] || y !== vs[i - 1][1],
        );
      return coords.length < 2
        ? ""
        : "M" + coords.map((p) => p.join(",")).join("L");
    }
    const streets = roads.features
      .filter((f) =>
        ["motorway", "trunk", "primary", "secondary"].includes(
          f.properties.highway,
        ),
      )
      .filter(
        (f) =>
          f.geometry.type === "LineString" &&
          f.geometry.coordinates.some((pt) => {
            const [x, y] = project(pt);
            return x >= 0 && x <= 320 && y >= 0 && y <= 108;
          }),
      )
      .map((f) => draw(f.geometry.coordinates))
      .join("");
    atlas[key] = {
      area: !!g,
      shape: lines.map((l) => draw(l) + (g ? "Z" : "")).join(""),
      streets,
    };
  }
  await fs.writeFile(
    path.join(web, "public/competition/policy-previews.json"),
    JSON.stringify(atlas),
  );
} finally {
  await server.close();
}
