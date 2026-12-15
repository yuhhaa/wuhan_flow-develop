import fs from "node:fs";
import path from "node:path";
import { VectorTile } from "@mapbox/vector-tile";
import Pbf from "pbf";
for (const rel of ["materials", "materials-2a"]) {
  const root = "../tmp/lod1-batch2-assets/geo/lod1/" + rel;
  const hints = {};
  for (const file of fs
    .readdirSync(root, { recursive: true })
    .filter((f) => f.endsWith(".pbf"))) {
    const layers = new VectorTile(
      new Pbf(fs.readFileSync(path.join(root, file))),
    ).layers;
    for (const [id, l] of Object.entries(layers)) {
      if (l.length < 128) continue;
      const counts = (hints[file.replaceAll("\\", "/").slice(0, -4)] ??= {});
      let points = 0;
      for (let i = 0; i < l.length; i++)
        for (const ring of l.feature(i).loadGeometry()) points += ring.length;
      counts[id] = points;
    }
  }
  fs.writeFileSync(
    "../tmp/lod1-2a-input/" + rel + "-hints.json",
    JSON.stringify(hints),
  );
}
