import { writeFileSync, readFileSync, mkdirSync } from "node:fs";
import { expect, it } from "vitest";
import { generateDailyPair, defaultDailyInput } from "../src/simulation/daily";
import { stateAt } from "../src/demo/DemoOdSchedule";
import { zoomTraffic, type ZoomParticle } from "../src/traffic/zoomTraffic";
import type { Roads } from "../src/contracts";
const read = (f: string) => JSON.parse(readFileSync("public/geo/" + f, "utf8"));
it("distributes real daily activity independently and records deterministic LOD budgets", () => {
  const roads: Roads = {
    type: "FeatureCollection",
    features: [
      ...new Map(
        [
          ...read("roads.geojson").features,
          ...read("demo-region-roads.geojson").features,
        ].map((r) => [r.properties.edge_id, r]),
      ).values(),
    ] as Roads["features"],
  };
  const input = {
    ...defaultDailyInput,
    fleet: process.env.FLOW_MEASURE ? Number(process.env.FLOW_MEASURE) : 48,
  };
  const start = performance.now(),
    pair = generateDailyPair(
      read("demo-network.json"),
      roads,
      read("demo-region-networks.json"),
      read("regions.geojson").features,
      input,
    ),
    schedule = pair.policy;
  const samples = [
    0, 19800, 28860, 28890, 28920, 32400, 43200, 57600, 72000, 84600,
  ].map((time) => {
    const states = schedule.vehicles.map((v) => stateAt(v, time)!);
    const particles: ZoomParticle[] = states.map((s) => ({
      id: s.id,
      pathId: s.stage.tripId,
      edgeId: s.segment.edge_id,
      energy: s.segment.energy,
      operation: s.segment.operation,
      vehicleClass: s.segment.vehicle_class,
      weight: 1,
      path: s.segment.path,
      timestamps: s.segment.timestamps,
      start: s.segment.start,
      end: s.segment.end,
      speed: s.speed,
    }));
    const overview = zoomTraffic(
        particles,
        13,
        time,
        4,
        "daily",
        "baseline-measure",
      ),
      detail = zoomTraffic(particles, 17, time, 4, "daily", "baseline-measure");
    return {
      time,
      moving: states.filter((s) => s.speed > 0.5).length,
      waiting: states.filter((s) => s.speed <= 0.5).length,
      overview: overview.heads.length,
      detail: detail.heads.length,
      byRegion: Object.fromEntries(
        [...new Set(schedule.segments.flatMap((s) => s.region_ids))].map(
          (code) => [
            code,
            states.filter(
              (s) => s.segment.region_ids.includes(code) && s.speed > 0.5,
            ).length,
          ],
        ),
      ),
    };
  });
  const result = {
    version: schedule.version,
    fleet: input.fleet,
    demands: schedule.daily!.demands.length,
    trips: schedule.daily!.trips.length,
    completed: schedule.daily!.trips.filter((t) => t.status === "completed")
      .length,
    segments: schedule.segments.length,
    generationMs: performance.now() - start,
    samples,
  };
  if (process.env.FLOW_MEASURE) {
    mkdirSync("../docs/screenshots/region-geometry-traffic-flow", {
      recursive: true,
    });
    writeFileSync(
      `../docs/screenshots/region-geometry-traffic-flow/flow-scale-${input.fleet}.json`,
      JSON.stringify(result, null, 2),
    );
  }
  expect(schedule.vehicles).toHaveLength(input.fleet);
  expect(schedule.daily!.demands).toEqual(pair.baseline.daily!.demands);
  expect(schedule.daily!.simulationVersion).toContain("v2.0.2-citywide");
  const morning = samples.filter((s) => s.time >= 28860 && s.time <= 32400);
  expect(morning.every((s) => s.moving > 0)).toBe(true);
  expect(morning.every((s) => s.waiting > 0)).toBe(true);
  expect(
    new Set(schedule.daily!.demands.map((d) => d.departureTime % 900)).size,
  ).toBeGreaterThan(input.fleet);
  expect(
    new Set(schedule.daily!.demands.map((d) => d.stopDuration)).size,
  ).toBeGreaterThan(input.fleet);
  expect(
    new Set(schedule.daily!.demands.map((d) => d.factor)).size,
  ).toBeGreaterThan(12);
}, 120000);
it("bounds drawn density by viewport while keeping business weight and road positions", () => {
  const particles: ZoomParticle[] = Array.from({ length: 900 }, (_, i) => ({
    id: `v-${i}`,
    pathId: `trip-${i}`,
    edgeId: `road-${i}:f`,
    vehicleClass: "heavy",
    energy: "fuel",
    operation: "Cruise",
    speed: 30,
    weight: 1,
    start: 0,
    end: 100,
    path: [
      [114.3, 30.6],
      [114.301, 30.6],
    ],
    timestamps: [0, 100],
  }));
  const far = zoomTraffic(particles, 13, 30, 4, "daily", "same-query", {
    pixelArea: 1440 * 900,
  });
  const near = zoomTraffic(particles, 17, 30, 4, "daily", "same-query", {
    pixelArea: 1440 * 900,
  });
  expect(far.heads.length).toBeGreaterThan(near.heads.length);
  expect(far.heads.length).toBeLessThanOrEqual(far.overviewBudget);
  expect(near.heads.length).toBeLessThanOrEqual(near.detailBudget);
  expect(far.represented).toBe(900);
  expect(near.represented).toBe(900);
  expect(
    zoomTraffic(particles, 13, 30, 4, "daily", "same-query", {
      pixelArea: 640 * 480,
    }).heads.length,
  ).toBeLessThan(far.heads.length);
  expect(new Set(far.heads.map((p) => p.representativeId)).size).toBe(
    far.heads.length,
  );
  expect(
    far.heads.every(
      (p) =>
        p.position?.[0] === 114.30030000000001 ||
        Math.abs(p.position![0] - 114.3003) < 1e-10,
    ),
  ).toBe(true);
});
