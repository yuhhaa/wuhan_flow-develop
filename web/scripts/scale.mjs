import { createServer } from "vite";
import fs from "node:fs";
const server = await createServer({
  configFile: false,
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true },
  appType: "custom",
});
try {
  const { DemoDataProvider, initialFilter } = await server.ssrLoadModule(
    "/src/providers/DemoDataProvider.ts",
  );
  const { aggregate, weightedParticles } = await server.ssrLoadModule(
    "/src/traffic/engine.ts",
  );
  const roads = JSON.parse(fs.readFileSync("public/geo/roads.geojson", "utf8"));
  const regions = JSON.parse(
    fs.readFileSync("public/geo/regions.geojson", "utf8"),
  );
  const provider = new DemoDataProvider(roads, regions.features);
  const q = await provider.query(initialFilter, "scale-check");
  const p = weightedParticles(aggregate(q.events, initialFilter), 5);
  const t = 1320,
    trail = 18;
  const current = p.filter(
    (p) =>
      p.start <= (Math.floor(t / 30) + 1) * 30 &&
      p.end + trail >= Math.floor(t / 30) * 30,
  );
  const result = {
    segments: q.segments.length,
    vehicles: q.stats.vehicles.value,
    passages: q.events.length,
    trajectoryVertices: q.segments.reduce((n, s) => n + s.path.length, 0),
    aggregateParticlesFullHour: p.length,
    aggregateWeightSum: p.reduce((n, p) => n + p.weight, 0),
    currentBucketParticles: current.length,
    currentBucketVertices: current.reduce((n, p) => n + p.path.length, 0),
    activeParticles: p.filter((p) => p.start <= t && p.end > t).length,
    playbackSecond: t,
    weight: 5,
    roadVertices: roads.features.reduce(
      (n, r) => n + r.geometry.coordinates.length,
      0,
    ),
    buildingFootprints: 548,
  };
  fs.writeFileSync(
    new URL("../../docs/demo-scale.json", import.meta.url),
    JSON.stringify(result, null, 2),
  );
  console.log(result);
} finally {
  await server.close();
}
