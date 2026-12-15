import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { regionalSchedule } from "../src/demo/RegionalSchedule";
import {
  createVehiclePool,
  updateVehiclePool,
} from "../src/demo/VehicleInstancePool";
import {
  createMovingUnits,
  updateMovingUnits,
} from "../src/demo/SyntheticGroups";
import { stateAt } from "../src/demo/DemoOdSchedule";
import { migrateDisplay, displayRecord } from "../src/stores/displaySettings";
const read = (f: string) => JSON.parse(readFileSync("public/geo/" + f, "utf8"));
const roads = {
  ...read("roads.geojson"),
  features: [
    ...new Map(
      [
        ...read("demo-region-roads.geojson").features,
        ...read("roads.geojson").features,
      ].map((r) => [r.properties.edge_id, r]),
    ).values(),
  ],
};
const schedule = regionalSchedule(
  read("demo-network.json"),
  roads,
  read("demo-region-networks.json"),
);
it("52 independent moving units represent the 208 source-route members including both bridge fleets", () => {
  const pool = createVehiclePool(schedule),
    units = createMovingUnits(pool, 4);
  expect(schedule.vehicles).toHaveLength(208);
  expect(units).toHaveLength(52);
  expect(units.reduce((n, p) => n + p.weight, 0)).toBe(208);
  expect(new Set(units.flatMap((p) => p.members.map((m) => m.id))).size).toBe(
    208,
  );
  for (const [code, count] of [["SD-01", 16], ["SD-02", 24]] as const) {
    const members = units.flatMap(p => p.members).filter(p => p.id.startsWith(`SYN-${code}-`));
    expect(members).toHaveLength(count);
  }
  for (const p of units)
    for (const t of [0, 30, 100, 250, 450, 800, 1799]) {
      const states = p.members.map((m) => stateAt(m.vehicle, t)!);
      for (const s of states) {
        expect(s.position).toEqual(states[0].position);
        expect(s.phase).toBe(states[0].phase);
        expect(s.speed).toBe(states[0].speed);
        expect(s.segment.energy).toBe(states[0].segment.energy);
        expect(s.segment.vehicle_class).toBe(states[0].segment.vehicle_class);
        expect(s.segment.operation).toBe(states[0].segment.operation);
      }
    }
  expect(new Set(units.map((p) => p.spawnDelay)).size).toBeGreaterThan(30);
  expect(new Set(units.map((p) => p.speedFactor)).size).toBeGreaterThan(30);
});
it("seeking and partition preferences retain stable pools, aligned heads and exact representative weights", () => {
  const pool = createVehiclePool(schedule),
    units = createMovingUnits(pool, 4),
    ids = units.map((p) => p.id);
  for (const t of [0, 160, 350, 160]) {
    updateVehiclePool(pool, t, true);
    updateMovingUnits(units);
    expect(units.map((p) => p.id)).toEqual(ids);
    expect(units.every((p) => p.alpha === 1)).toBe(true);
    expect(units.reduce((n, p) => n + p.weight, 0)).toBe(208);
  }
  expect(createMovingUnits(pool, 2)).toHaveLength(104);
  expect(createMovingUnits(pool, 1)).toHaveLength(208);
});
it("migrates stock cyan particle palettes once, retaining custom colors and other preferences", () => {
  const next = migrateDisplay({
    visualVersion: 4,
    particleDisplayScale: 1.5,
    roadLightingMode: "manual",
    weight: 5,
    energyColors: { electric: "#4FE0BB", fuel: "#123456" },
    carbonVisible: false,
  });
  expect(next.energyColors).toMatchObject({
    electric: "#FFD166",
    fuel: "#123456",
  });
  expect(next).toMatchObject({
    particleDisplayScale: 1.5,
    roadLightingMode: "manual",
    weight: 5,
    carbonVisible: false,
  });
  expect(migrateDisplay(displayRecord(next))).toEqual(next);
});
