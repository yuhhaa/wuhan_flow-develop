import fs from "node:fs";
import path from "node:path";
const root = path.resolve("dist");
const files = [];
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p);
    else files.push(p);
  }
}
walk(root);
const forbidden = [
  "csv-diagnostic",
  "source-contracts",
  "CSV_SYNTAX_ERROR",
  "synthetic-row",
  "99999999999999999991",
  "SYNTHETIC-PLATE",
];
for (const file of files) {
  if (/\.(?:js|json|html|geojson|mjs)$/.test(file)) {
    const text = fs.readFileSync(file, "utf8");
    for (const marker of forbidden)
      if (text.includes(marker))
        throw Error(`Controlled-tool marker in client build: ${marker}`);
  }
  if (/osm-source|osm-ways|river-ways|\.osm$/.test(file))
    throw Error("Raw OSM metadata must stay outside customer build");
}
const worker = files.some((f) => /maplibre-gl-worker.*\.(mjs|js)$/.test(f));
if (!worker) throw Error("MapLibre worker missing from build");
console.log(
  JSON.stringify(
    {
      status: "passed",
      files: files.length,
      controlledToolsInCustomerBuild: false,
      maplibreWorkerBundled: worker,
      scope:
        "Known controlled-tool and synthetic identity sentinels; explicit DTO allowlists separately tested",
    },
    null,
    2,
  ),
);
