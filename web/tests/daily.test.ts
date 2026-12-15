import { describe, it, expect } from "vitest";
import fs from "node:fs";
import type { RegionFeature, Roads } from "../src/contracts";
import {
  generateDailyPair,
  defaultDailyInput,
  dailyMetrics,
  validateInput,
} from "../src/simulation/daily";
import {
  arcUses,
  deniedAt,
  interiorIntervals,
  policyViolation,
  validateJourney,
  type PolicyRule,
} from "../src/simulation/policy";
import {
  buildGraph,
  stateAt,
  type RoutingNetwork,
} from "../src/demo/DemoOdSchedule";
import { zoomTraffic, zoomRadius } from "../src/traffic/zoomTraffic";
import { createRegionMatcher } from "../src/map/RegionMembership";
import { configurationFilter } from "../src/datasets/configuration";
import {
  odConfiguration,
  DemoOdDataProvider,
} from "../src/demo/DemoOdDataProvider";
const json = (file: string) =>
  JSON.parse(
    fs.readFileSync(new URL("../public/geo/" + file, import.meta.url), "utf8"),
  );
const network: RoutingNetwork = json("demo-network.json"),
  areas = json("demo-region-networks.json");
const roads: Roads = {
  type: "FeatureCollection",
  features: [
    ...new Map(
      [
        ...json("roads.geojson").features,
        ...json("demo-region-roads.geojson").features,
      ].map((r) => [r.properties.edge_id, r]),
    ).values(),
  ] as Roads["features"],
};
const regions: RegionFeature[] = json("regions.geojson").features;
const vehicle = {
  vehicleClass: "heavy" as const,
  energyType: "fuel" as const,
  vehicleBodyType: "box",
};
const square = {
  type: "Polygon" as const,
  coordinates: [
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
      [0, 0],
    ],
  ],
};
const rule: PolicyRule = {
  policyId: "test",
  policyVersion: "v1",
  effectiveFrom: "2026-10-18",
  effectiveTo: "2026-10-19",
  zoneId: "demo",
  geometry: square,
  roadRestriction: "occupancy",
  vehicleClass: ["heavy"],
  energyType: ["fuel", "unknown"],
  vehicleBodyType: ["box", "unknown"],
  allowedTimeWindows: [],
  prohibitedTimeWindows: [[7 * 3600, 19 * 3600]],
  exceptions: ["electric"],
  sourceReference: "test fixture",
  verificationStatus: "demo_assumption",
  excludedRoadIds: [],
};
const origin = Date.parse("2026-10-18T00:00:00+08:00");
describe("independent policy checks", () => {
  it("detects outside endpoints crossing interior, ignores boundary-only contact and holes", () => {
    expect(interiorIntervals([-1, 0.5], [2, 0.5], square)).toEqual([
      [1 / 3, 2 / 3],
    ]);
    expect(interiorIntervals([-1, 0], [2, 0], square)).toEqual([]);
    const holes = {
      ...square,
      coordinates: [
        ...square.coordinates,
        [
          [0.2, 0.2],
          [0.8, 0.2],
          [0.8, 0.8],
          [0.2, 0.8],
          [0.2, 0.2],
        ],
      ],
    };
    expect(interiorIntervals([0.3, 0.5], [0.7, 0.5], holes)).toEqual([]);
  });
  it("checks whole occupancy across a time switch, with separate entry semantics", () => {
    const arc = {
      id: "cross",
      way: "x",
      from: "a",
      to: "b",
      a: [0.2, 0.5],
      b: [0.8, 0.5],
      meters: 100,
      level: "primary",
      oneway: true,
      reverse: false,
      regions: [],
    };
    const use = { arc, start: 6 * 3600 + 59 * 60, end: 7 * 3600 + 10 };
    expect(policyViolation(use, undefined, vehicle, origin, [rule])).toContain(
      "test",
    );
    expect(
      policyViolation(use, undefined, vehicle, origin, [
        { ...rule, roadRestriction: "entry" },
      ]),
    ).toBeNull();
  });
  it("honors unknown attributes, electric exception, class, date, allowed windows and midnight", () => {
    expect(deniedAt(rule, vehicle, origin + 8 * 3600000)).toBe(true);
    expect(
      deniedAt(
        rule,
        { ...vehicle, energyType: "unknown" },
        origin + 8 * 3600000,
      ),
    ).toBe(true);
    expect(
      deniedAt(
        rule,
        { ...vehicle, energyType: "electric" },
        origin + 8 * 3600000,
      ),
    ).toBe(false);
    expect(
      deniedAt(
        rule,
        { ...vehicle, energyType: "electric", vehicleClass: "unknown" },
        origin + 8 * 3600000,
      ),
    ).toBe(true);
    expect(
      deniedAt(
        rule,
        { ...vehicle, vehicleClass: "light" },
        origin + 8 * 3600000,
      ),
    ).toBe(false);
    expect(
      deniedAt(
        { ...rule, prohibitedTimeWindows: [[0, 86400]] },
        vehicle,
        origin,
      ),
    ).toBe(true);
    expect(
      deniedAt(
        {
          ...rule,
          prohibitedTimeWindows: [],
          allowedTimeWindows: [[22 * 3600, 5 * 3600]],
        },
        vehicle,
        origin + 24 * 3600000,
      ),
    ).toBe(false);
    expect(
      deniedAt(
        {
          ...rule,
          prohibitedTimeWindows: [],
          allowedTimeWindows: [[22 * 3600, 5 * 3600]],
        },
        vehicle,
        origin + 8 * 3600000,
      ),
    ).toBe(true);
    expect(deniedAt(rule, vehicle, origin - 86400000 + 8 * 3600000)).toBe(
      false,
    );
  });
});
describe("daily deterministic integration", () => {
  it("rejects invalid inputs without silently relaxing them", () => {
    expect(() => validateInput({ ...defaultDailyInput, fleet: 1 })).toThrow();
    expect(() =>
      validateInput({ ...defaultDailyInput, date: "2026-02-30" }),
    ).toThrow();
  });
  it("generates real full-day schedules, legal returns, comparable demands and consistent providers", async () => {
    const input = { ...defaultDailyInput, fleet: 24 };
    const pair = generateDailyPair(network, roads, areas, regions, input);
    const again = generateDailyPair(network, roads, areas, regions, input);
    expect(pair.policy.daily!.trips).toEqual(again.policy.daily!.trips);
    expect(pair.policy.daily!.demands).toEqual(pair.baseline.daily!.demands);
    const combined = {
      ...network,
      ways: [
        ...new Map(
          [network, ...areas.map((a: { network: RoutingNetwork }) => a.network)]
            .flatMap((n) => n.ways)
            .map((w) => [w.id, w]),
        ).values(),
      ],
      restrictions: [
        network,
        ...areas.map((a: { network: RoutingNetwork }) => a.network),
      ].flatMap((n) => n.restrictions),
    };
    const graph = buildGraph(combined, roads);
    for (const v of pair.policy.vehicles) {
      let previous;
      for (const stage of v.stages)
        if (stage.motion) {
          const attrs = pair.policy.daily!.demands.find(
            (d) => d.vehicleId === v.id,
          )!;
          expect(
            validateJourney(
              graph,
              arcUses(stage.arcs!, stage.motion, stage.start),
              attrs,
              origin,
              pair.rules,
              previous,
            ),
          ).toEqual([]);
          previous = stage.arcs!.at(-1);
        }
      expect(v.stages.at(-1)!.end).toBeGreaterThanOrEqual(86400);
    }
    for (const hour of [0, 5.5, 8, 9, 12, 16, 20, 23.5]) {
      const states = pair.policy.vehicles.map((v) => stateAt(v, hour * 3600));
      expect(states.every(Boolean)).toBe(true);
      expect(states.every((s) => s!.position.every(Number.isFinite))).toBe(
        true,
      );
    }
    const c = odConfiguration(pair.policy, regions),
      filter = configurationFilter(c);
    const snapshot = await new DemoOdDataProvider(c).query(
      filter,
      "daily-test",
    );
    const m = dailyMetrics(pair.policy, filter);
    const electric = dailyMetrics(pair.baseline, {
      ...filter,
      classes: ["light"],
      energies: ["electric"],
    });
    expect(electric.distanceKm).toBeGreaterThan(0);
    expect(electric.emissionsKg).toBeCloseTo(electric.distanceKm * 0.12, 8);
    const unknown = dailyMetrics(pair.baseline, {
      ...filter,
      energies: ["unknown"],
    });
    expect(unknown.distanceKm).toBeGreaterThan(0);
    expect(unknown.includedKm).toBe(0);
    expect(unknown.emissionsKg).toBeNull();
    const corridorFilter = { ...filter, regions: ["SD-01"] };
    const corridor = await new DemoOdDataProvider(c).query(
      corridorFilter,
      "corridor-coverage",
    );
    const corridorMatch = createRegionMatcher(
      regions.filter((r) => r.properties.code === "SD-01"),
    );
    // A small citywide fleet is not assigned a quota in every analysis area.
    // Corridor membership, when present, must still come from the actual path.
    expect(
      corridor.segments.every((s) => corridorMatch(s.path).includes("SD-01")),
    ).toBe(true);
    if (corridor.segments.length) expect(corridor.stats.trips?.value).toBe(
      dailyMetrics(pair.policy, corridorFilter).completed,
    );
    else expect(corridor.status).toBe('empty');
    const noCoverage = await new DemoOdDataProvider(c).query(
      { ...filter, regions: ["QA-MISSING-COVERAGE"] },
      "no-coverage",
    );
    expect(noCoverage.stats.vehicles.value).toBeNull();
    expect(snapshot.stats.trips?.value).toBe(m.completed);
    expect(snapshot.stats.passages.value).toBe(m.passages);
    expect(
      pair.policy.daily!.trips.some(
        (t) => t.waitingSeconds > 0 || t.status === "infeasible",
      ),
    ).toBe(true);
    expect(
      pair.policy.daily!.demands.some((d) => d.departureTime > 23.5 * 3600),
    ).toBe(true);
    console.log(
      JSON.stringify({
        scale: 24,
        segments: pair.policy.segments.length,
        trips: pair.policy.daily!.trips.length,
        generationMs: pair.policy.diagnostics.generationMs,
        metrics: m,
      }),
    );
  }, 120000);
});
it("zoom aggregation preserves weight, stable sampling and actual road positions", () => {
  const p = Array.from({ length: 20 }, (_, i) => ({
    id: "v" + i,
    path: [
      [1, 2],
      [2, 3],
    ],
    timestamps: [0, 100],
    start: 0,
    end: 100,
    weight: 1,
    energy: "fuel" as const,
    operation: "Cruise" as const,
    speed: 20,
    edgeId: "road-f",
  }));
  const far = zoomTraffic(p, 12, 10, 4, "dataset", "query");
  expect(far.heads).toHaveLength(5);
  expect(zoomTraffic(p, 12, 10, 1, "dataset", "query").heads).toHaveLength(20);
  expect(far.represented).toBe(20);
  expect(far.heads.reduce((n, p) => n + p.weight, 0)).toBe(20);
  expect(zoomTraffic(p, 16, 10, 4, "dataset", "query")).toEqual(
    zoomTraffic(p, 16, 10, 4, "dataset", "query"),
  );
  expect(far.heads.every((h) => p.some((v) => v.path === h.path))).toBe(true);
  expect(zoomRadius(18, 1, 20)).toBeLessThan(10);
});
