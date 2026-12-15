import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { generateSchedule, stateAt } from "../src/demo/DemoOdSchedule";
import {
  createVehiclePool,
  updateVehiclePool,
} from "../src/demo/VehicleInstancePool";
import { particleHeadStyle } from "../src/map/ParticleScalePolicy";
import { roadWidth } from "../src/map/RoadHierarchyPolicy";
import {
  odConfiguration,
  DemoOdDataProvider,
} from "../src/demo/DemoOdDataProvider";
import { configurationFilter } from "../src/datasets/configuration";
const schedule = generateSchedule(
  JSON.parse(readFileSync("public/geo/demo-network.json", "utf8")),
  JSON.parse(readFileSync("public/geo/roads.geojson", "utf8")),
  20260927,
  1800,
  true,
);
it("creates 48 fixed vehicles with distinct departures on six independently routed OD pairs", () => {
  expect(schedule.vehicles).toHaveLength(48);
  expect(new Set(schedule.vehicles.map((v) => v.origin)).size).toBe(6);
  expect(new Set(schedule.vehicles.map((v) => v.originDwell)).size).toBe(48);
  expect(new Set(schedule.vehicles.map((v) => v.factor)).size).toBe(48);
  for (const v of schedule.vehicles)
    expect(v.inbound.map((a) => a.id)).not.toEqual(
      [...v.outbound].reverse().map((a) => a.id),
    );
});
it("pending heads remain visible before departure, persist through all stops, and pool object identities survive seeks", () => {
  const pool = createVehiclePool(schedule),
    refs = [...pool];
  updateVehiclePool(pool, 0, true);
  expect(pool.every((v) => v.state === "pending" && v.alpha === 1)).toBe(true);
  for (const v of pool) {
    updateVehiclePool(pool, v.spawnDelay + 3, true);
    expect(v.alpha).toBe(1);
    expect(v.state).toBe("moving");
    for (const stage of v.vehicle.stages.slice(2, 5)) {
      updateVehiclePool(pool, stage.start + 0.001, true);
      expect(v.alpha).toBe(1);
      expect(v.speed).toBeCloseTo(
        stateAt(v.vehicle, stage.start + 0.001)!.speed,
      );
    }
  }
  const sample = () =>
    pool.map((v) => ({
      id: v.id,
      path: v.pathId,
      state: v.state,
      alpha: v.alpha,
      speed: v.speed,
    }));
  updateVehiclePool(pool, 300, true);
  const a = sample();
  for (let t = 0; t < 1500; t += 17.7) updateVehiclePool(pool, t, true);
  updateVehiclePool(pool, 300, true);
  expect(sample()).toEqual(a);
  pool.forEach((p, i) => expect(p).toBe(refs[i]));
});
it("continuous fleet gets independent dataset/statistics; original version is retained", async () => {
  const config = odConfiguration(schedule, []),
    provider = new DemoOdDataProvider(config);
  expect(config.manifest.dataset_id).toBe("demo_wuhan_continuous_v2");
  const q = await provider.query(
    configurationFilter(config),
    "continuous-test",
  );
  expect(q.stats.vehicles.value).toBe(48);
  expect(q.stats.passages.value).toBeGreaterThan(525);
  expect(schedule.version).toContain("fleet48-od6");
});
it("world symbols are bigger with a tiny far-view guard and an explicit optional screen-size mode", () => {
  expect(particleHeadStyle(1)).toMatchObject({
    radiusUnits: "meters",
    getRadius: 16,
    radiusMinPixels: 1,
  });
  expect(particleHeadStyle(2, false)).toMatchObject({
    radiusUnits: "pixels",
    getRadius: 8,
  });
  // Width curve remains varying at far and near zooms instead of an almost invisible /64 endpoint.
  const w = roadWidth(2.6, 1);
  expect(w).toContain(2.6 * 0.38);
  expect(w).toContain(2.6 * 3);
});
