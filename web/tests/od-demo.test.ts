import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Roads } from "../src/contracts";
import {
  generateSchedule,
  buildGraph,
  route,
  stateAt,
  motionFor,
  type RoutingNetwork,
} from "../src/demo/DemoOdSchedule";
import {
  DemoOdDataProvider,
  odConfiguration,
  isGeneratedOd,
} from "../src/demo/DemoOdDataProvider";
import { configurationFilter } from "../src/datasets/configuration";
import {
  demoEmissionSummary,
  pathKm,
} from "../src/emissions/DemoEmissionProvider";
import { buildRoadActivity } from "../src/traffic/roadActivity";
import { roadClass, hierarchyWeight } from "../src/map/RoadHierarchyPolicy";
import { migrateDisplay, displayRecord } from "../src/stores/displaySettings";
import { PlaybackClock } from "../src/timeline/clock";
const roads: Roads = JSON.parse(
  readFileSync("public/geo/roads.geojson", "utf8"),
);
const network: RoutingNetwork = JSON.parse(
  readFileSync("public/geo/demo-network.json", "utf8"),
);
const schedule = generateSchedule(network, roads);
const config = odConfiguration(schedule, []),
  provider = new DemoOdDataProvider(config),
  filter = configurationFilter(config);
const convergence = schedule.vehicles.slice(0, 3).flatMap((v) =>
  [v.outbound, v.inbound].map((arcs) => {
    const coarse = motionFor(arcs, v.factor, 5),
      fine = motionFor(arcs, v.factor, 2.5);
    return {
      vehicle: v.id,
      coarseSeconds: coarse.duration,
      fineSeconds: fine.duration,
      relativeError: Math.abs(coarse.duration - fine.duration) / fine.duration,
    };
  }),
);
describe("independent seeded directed OD schedule", () => {
  it("generates a bounded fleet on independent legal outbound/inbound routes", () => {
    const graph = buildGraph(network, roads);
    expect(schedule.vehicles).toHaveLength(12);
    for (const v of schedule.vehicles) {
      expect(v.outbound[0].from).toBe(v.origin);
      expect(v.outbound.at(-1)!.to).toBe(v.destination);
      expect(v.inbound[0].from).toBe(v.destination);
      expect(v.inbound.at(-1)!.to).toBe(v.origin);
      expect(v.inbound.map((a) => a.id)).not.toEqual(
        [...v.outbound].reverse().map((a) => a.id),
      );
      for (const arcs of [v.outbound, v.inbound])
        for (let i = 0; i < arcs.length; i++) {
          expect(graph.arcs.some((a) => a.id === arcs[i].id)).toBe(true);
          if (i) expect(graph.allowed(arcs[i - 1], arcs[i])).toBe(true);
          if (arcs[i].oneway)
            expect(
              graph.arcs.find(
                (a) =>
                  a.way === arcs[i].way &&
                  a.from === arcs[i].to &&
                  a.to === arcs[i].from,
              ),
            ).toBeUndefined();
        }
    }
    expect(schedule.diagnostics.candidateRejections).toBeGreaterThan(0);
  });
  it("honors node turn restrictions and fails unreachable routes instead of reversing", () => {
    const graph = buildGraph(network, roads),
      v = schedule.vehicles[0];
    const turn = v.outbound.findIndex(
      (a, i) => i > 0 && a.way !== v.outbound[i - 1].way,
    );
    const a = v.outbound[turn - 1],
      b = v.outbound[turn];
    const restricted = structuredClone(network);
    restricted.restrictions.push({
      id: "fixture",
      tags: { restriction: "no_right_turn" },
      members: [
        { type: "way", role: "from", ref: a.way.slice(4) },
        { type: "way", role: "to", ref: b.way.slice(4) },
        { type: "node", role: "via", ref: a.to },
      ],
    });
    expect(buildGraph(restricted, roads).allowed(a, b)).toBe(false);
    expect(route(graph, v.origin, "unloaded-node")).toBeNull();
    expect(graph.allowed({ ...a, to: "different-bridge-node" }, b)).toBe(false);
  });
  it("retains the same head through every phase and road boundary with zero dwell speed", () => {
    for (const v of schedule.vehicles) {
      expect(stateAt(v, 0)?.phase).toBe("origin_dwell");
      for (const stage of v.stages) {
        if (stage.start >= schedule.coverageEnd) break;
        const a = stateAt(v, stage.start),
          b = stateAt(v, stage.start - 1e-5);
        expect(a?.id).toBe(v.id);
        if (b)
          expect(pathKm([a!.position, b.position]) * 1000).toBeLessThan(0.002);
        if (!stage.motion)
          expect(stateAt(v, (stage.start + stage.end) / 2)?.speed).toBe(0);
        for (const seg of stage.segments.slice(1)) {
          const before = stateAt(v, seg.start - 1e-5)!,
            after = stateAt(v, seg.start)!;
          expect(pathKm([before.position, after.position]) * 1000).toBeLessThan(
            0.002,
          );
          expect(after.id).toBe(before.id);
        }
      }
    }
  });
  it("integrates monotone geographic distance and time, bounded acceleration and convergence", () => {
    for (const v of schedule.vehicles.slice(0, 3))
      for (const stage of v.stages.slice(0, 4)) {
        const m = stage.motion;
        if (!m) continue;
        for (let i = 1; i < m.times.length; i++) {
          expect(m.times[i]).toBeGreaterThan(m.times[i - 1]);
          expect(m.distances[i]).toBeGreaterThan(m.distances[i - 1]);
          expect(
            Math.abs(
              (m.speeds[i] - m.speeds[i - 1]) / (m.times[i] - m.times[i - 1]),
            ),
          ).toBeLessThanOrEqual(1.00001);
        }
        expect(m.speeds[0]).toBe(0);
        expect(m.speeds.at(-1)).toBe(0);
        expect(pathKm(m.path) * 1000).toBeCloseTo(m.length, 1);
      }
    const v = schedule.vehicles[0],
      fine = motionFor(v.outbound, v.factor, 2.5),
      normal = motionFor(v.outbound, v.factor);
    expect(
      Math.abs(fine.duration - normal.duration) / fine.duration,
    ).toBeLessThan(0.015);
    // Same OD and road geometry, different deterministic vehicle factors and travel times.
    expect(schedule.vehicles[0].factor).not.toBe(schedule.vehicles[3].factor);
    expect(
      schedule.vehicles[0].stages[1].end - schedule.vehicles[0].stages[1].start,
    ).not.toBe(
      schedule.vehicles[3].stages[1].end - schedule.vehicles[3].stages[1].start,
    );
  });
  it("is reproducible on seeks and independent of frame count, with no global modulo", () => {
    const again = generateSchedule(network, roads);
    expect(again.vehicles).toEqual(schedule.vehicles);
    for (const v of schedule.vehicles.slice(0, 3)) {
      const expected = stateAt(v, 250);
      for (let t = 0; t < 250; t += 1 / 60) stateAt(v, t);
      expect(stateAt(v, 250)).toEqual(expected);
      expect(stateAt(v, 20)).toEqual(
        stateAt(again.vehicles.find((a) => a.id === v.id)!, 20),
      );
      expect(stateAt(v, 1800)?.phase).not.toBeUndefined();
    }
    const c = new PlaybackClock();
    c.range(0, 1800);
    c.loop = false;
    c.seek(1799);
    c.play();
    c.tick(0);
    c.tick(1000);
    expect(c.playing).toBe(false);
    expect(c.time).toBeCloseTo(1799.999);
    c.tick(2000);
    expect(c.time).toBeCloseTo(1799.999);
  });
  it("derives events, trips, query windows and CO2 from the new schedule, excluding dwell energy", async () => {
    const all = await provider.query(filter, "all"),
      left = await provider.query({ ...filter, end: 300 }, "left"),
      right = await provider.query({ ...filter, start: 300 }, "right");
    expect(all.dataset_id).toBe("demo_wuhan_od_cycles_v1");
    expect(all.stats.vehicles.value).toBe(12);
    expect(all.events.some((s) => s.trip_id?.includes("inbound"))).toBe(true);
    expect(left.events.length + right.events.length).toBe(all.events.length);
    expect(
      new Set([...left.events, ...right.events].map((s) => s.render_id)).size,
    ).toBe(all.events.length);
    expect(all.stats.trend.reduce((a, b) => a + b, 0)).toBe(all.events.length);
    expect(all.stats.trips!.value).toBe(
      new Set(all.segments.map((s) => s.trip_id).filter(Boolean)).size,
    );
    const a = demoEmissionSummary(all, config.manifest),
      l = demoEmissionSummary(left, config.manifest),
      r = demoEmissionSummary(right, config.manifest);
    expect(a.baseline_value).toBeCloseTo(
      l.baseline_value! + r.baseline_value!,
      7,
    );
    expect(a.scenario_value).toBeCloseTo(
      l.scenario_value! + r.scenario_value!,
      7,
    );
    const dwell = await provider.query({ ...filter, end: 5 }, "dwell");
    expect(dwell.stats.passages.value).toBe(0);
    expect(demoEmissionSummary(dwell, config.manifest).baseline_value).toBe(0);
    const activity = buildRoadActivity(all, roads);
    expect(activity.skipped).toBe(0);
    expect(activity.geometry.features.length).toBeGreaterThan(0);
    expect(isGeneratedOd(config)).toBe(true);
    expect(isGeneratedOd({ ...config })).toBe(false);
    mkdirSync("../docs/screenshots/aerial-od", { recursive: true });
    writeFileSync(
      "../docs/screenshots/aerial-od/schedule-report.json",
      JSON.stringify(
        {
          version: schedule.version,
          diagnostics: schedule.diagnostics,
          convergence,
          segments: schedule.segments.length,
          vertices: schedule.segments.reduce(
            (sum, s) => sum + s.path.length,
            0,
          ),
          stats: all.stats,
          emissions: a,
          vehicles: schedule.vehicles.map((v) => ({
            id: v.id,
            factor: v.factor,
            origin: v.origin,
            destination: v.destination,
            firstCycle: v.stages
              .slice(0, 5)
              .map((s) => ({ phase: s.phase, start: s.start, end: s.end })),
            outbound: [...new Set(v.outbound.map((a) => a.way))],
            inbound: [...new Set(v.inbound.map((a) => a.way))],
          })),
        },
        null,
        2,
      ),
    );
  });
  it("preserves unknown coverage rather than reporting zero, and verifies same-road speed differences", async () => {
    const missing = await provider.query(
      { ...filter, regions: ["no-coverage"] },
      "unknown",
    );
    for (const metric of [
      missing.stats.vehicles,
      missing.stats.passages,
      missing.stats.meanSpeed,
      missing.stats.trips!,
    ])
      expect(metric).toMatchObject({ value: null, status: "unconfigured" });
    const a = motionFor(
        schedule.vehicles[0].outbound,
        schedule.vehicles[0].factor,
      ),
      b = motionFor(schedule.vehicles[3].outbound, schedule.vehicles[3].factor);
    expect(a.distances).toEqual(b.distances);
    expect(a.speeds.some((v, i) => Math.abs(v - b.speeds[i]) > 0.3)).toBe(true);
    expect(Math.max(...convergence.map((c) => c.relativeError))).toBeLessThan(
      0.015,
    );
  });
});
it("explicit road categories never promote missing, unclassified, small roads or bridges", () => {
  expect(roadClass({ name: "某大道", bridge: "yes" })).toBe("unknown");
  expect(roadClass({ highway: "unclassified" })).toBe("unclassified");
  expect(roadClass({ class: "primary" }, "openmaptiles")).toBe("primary");
  for (const z of [10, 13, 14, 15, 17, 19])
    for (const level of [
      "unknown",
      "unclassified",
      "residential",
      "living_street",
      "service",
      "tertiary",
      "primary_link",
    ])
      expect(hierarchyWeight(level, z, "secondary")).toBe(0);
  expect(hierarchyWeight("secondary", 11.5, "secondary")).toBe(0);
  expect(hierarchyWeight("secondary", 17, "major")).toBe(0.6);
  expect(hierarchyWeight("secondary", 17, "secondary")).toBe(0.8);
});
it("migrates px preference once to world scale while retaining lighting, cards and colors", () => {
  const s = migrateDisplay({
    visualVersion: 3,
    particleDiameterPx: 20,
    roadLightingMode: "playing",
    weight: 5,
    carbonVisible: false,
    carbonCardPosition: { x: 0.2, y: 0.6 },
  });
  expect(s.particleDisplayScale).toBe(1);
  expect(s.roadLightingMode).toBe("playing");
  expect(s.weight).toBe(5);
  expect(s.carbonCardPosition).toEqual({ x: 0.2, y: 0.6 });
  expect(
    migrateDisplay(displayRecord({ ...s, particleDisplayScale: 2.3 }))
      .particleDisplayScale,
  ).toBe(2.3);
});
