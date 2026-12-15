import { describe, it, expect } from "vitest";
import {
  compilePolicy,
  defaultPolicy,
  validatePolicy,
  fingerprint,
} from "../src/competition/customPolicy";
import {
  compact,
  paired,
  summarize,
  tasks,
  referenceSpec,
} from "../src/competition/customBatch";
import { defaults, pairs, planScenarios } from "../src/competition/planner";
import { policyViolation } from "../src/simulation/policy";
import type { Arc, Graph, RoutingNetwork } from "../src/demo/DemoOdSchedule";
import type { RegionFeature } from "../src/contracts";
const date = "2026-10-18",
  midnight = Date.parse(date + "T00:00:00+08:00");
const { origin, destination } = pairs[0];
function arc(
  id: number,
  from: string,
  to: string,
  meters: number,
  x: number,
  y: number,
): Arc {
  return {
    id: "a" + id,
    from,
    to,
    way: "osm-" + id,
    a: [x, 0],
    b: [y, 0],
    meters,
    reverse: false,
    oneway: true,
    level: "primary",
    regions: [],
  };
}
const first = arc(1, origin, "x", 100, -2, -1),
  through = arc(2, "x", destination, 1100, -1, 2);
const bridge = arc(3, origin, "y", 900, -2, 0),
  last = arc(4, "y", destination, 950, 0, 2),
  arcs = [first, through, bridge, last];
const graph: Graph = {
  arcs,
  outgoing: new Map([
    [origin, [first, bridge]],
    ["x", [through]],
    ["y", [last]],
  ]),
  allowed: (a, b) => !a || a.to === b.from,
  rejected: [],
};
const net: RoutingNetwork = {
  version: "fixture",
  sourceSha256: "",
  restrictionCoverage: "",
  restrictions: [],
  ways: arcs.map((a): RoutingNetwork["ways"][number] => ({
    id: a.way,
    nodes: [a.from, a.to],
    coordinates: [a.a, a.b],
    tags: a === bridge || a === last ? { layer: "1", bridge: "yes" } : {},
  })),
};
const regions = [
  {
    properties: { code: "LT-01" },
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [0, -1],
          [1, -1],
          [1, 1],
          [0, 1],
          [0, -1],
        ],
      ],
    },
  },
] as RegionFeature[];
const fuel = {
  energyType: "fuel",
  vehicleClass: "medium",
  vehicleBodyType: "box",
} as const;
const cfg = () => defaultPolicy(date);
const compile = (p = cfg()) => compilePolicy(p, graph, net, regions, "v-test");
describe("user hypotheses on directed edges", () => {
  it("clips a through crossing; a grade-separated road needs its exact way and direction", () => {
    const p = cfg();
    let out = compile(p);
    expect(out.rules[0].coverage.get(through.id)).toEqual([[1 / 3, 2 / 3]]);
    expect(out.rules[0].coverage.has(bridge.id)).toBe(false);
    Object.assign(p.rules[0], {
      scope: "way",
      target: bridge.way,
      direction: "forward",
    });
    out = compile(p);
    expect([...out.rules[0].coverage.keys()]).toEqual([bridge.id]);
    p.rules[0].direction = "reverse";
    expect(() => compile(p)).toThrow("方向");
    p.rules[0].target = "osm-999";
    expect(() => compile(p)).toThrow("未登记");
  });
  it("entry before, during and after; occupancy crossing the switch; exempt energy", () => {
    const p = cfg();
    Object.assign(p.rules[0], {
      scope: "way",
      target: through.way,
      start: 420,
      end: 421,
      access: "entry",
    });
    const check = (
      start: number,
      end: number,
      vehicle: {
        energyType: "fuel" | "electric";
        vehicleClass: "medium";
        vehicleBodyType: string;
      } = fuel,
    ) =>
      policyViolation(
        { arc: through, start, end },
        first,
        vehicle,
        midnight,
        compile(p).rules,
      );
    expect(check(25199, 25220)).toBeNull();
    expect(check(25200, 25220)).toContain("R1");
    expect(check(25260, 25300)).toBeNull();
    expect(check(25200, 25220, { ...fuel, energyType: "electric" })).toBeNull();
    p.rules[0].access = "occupancy";
    expect(check(25199, 25280)).toContain("R1");
  });
  it("opening weekday owns the night after the effective end date; reports only effective overlaps", () => {
    const p = cfg();
    Object.assign(p.rules[0], { weekdays: [0], start: 1380, end: 30 });
    const monday = {
      ...p.rules[0],
      id: "R2",
      from: "2026-10-19",
      to: "2026-10-19",
      weekdays: [1],
      start: 0,
      end: 10,
    };
    p.rules.push(monday);
    const check = (t: number) =>
      policyViolation(
        { arc: through, start: t, end: t + 1 },
        first,
        fuel,
        midnight,
        compile(p).rules,
      );
    expect(check(86400 + 600)).toContain("R1");
    expect(check(86400 + 1800)).toBeNull();
    expect(compile(p).overlaps).toHaveLength(1);
    monday.start = 40;
    monday.end = 50;
    expect(compile(p).overlaps).toHaveLength(0);
    monday.enabled = false;
    expect(compile(p).rules).toHaveLength(1);
    p.rules[1].id = "R1";
    expect(() => validatePolicy(p)).toThrow("重复");
  });
  it("same OD detours, waits at depot, misses deadline or travels unrestricted after editing", async () => {
    const p = cfg();
    p.rules[0].start = 420;
    p.rules[0].end = 425;
    const q = {
      ...defaults,
      customPolicy: p,
      departure: 25200,
      window: 10,
      idleRate: 0.1,
    };
    const solve = (request = q) =>
      planScenarios(graph, request, compile(p).rules, net.version);
    const result = solve(),
      [s0, s1, s2] = result.outcomes.map((o) => o.plan!);
    expect(s1.distanceKm).toBeGreaterThan(s0.distanceKm);
    expect(s2.waitS).toBe(300);
    expect(s2.waitEnergy).toBeCloseTo((0.1 * 300) / 3600);
    expect(s2.edgeIds).toEqual(s0.edgeIds);
    expect(await compact(solve(), fingerprint)).toEqual(
      await compact(result, fingerprint),
    );
    const limited = solve({ ...q, deadline: 1 });
    expect(limited.outcomes.every((o) => !o.plan)).toBe(true);
    expect(limited.outcomes[1].reasons.join()).toContain("时限");
    const restricted = solve({ ...q, maxDetour: 0, window: 0 });
    const a = await compact(result, fingerprint),
      b = await compact(restricted, fingerprint);
    expect(summarize([a, b]).completed).toEqual([2, 1, 1]);
    expect(paired([a, b], 0, 1).n).toBe(1);
    expect(paired([a, b], 0, 1).totals!.kg).toBeCloseTo(s1.kg - s0.kg);
    expect(paired([b], 0, 1).totals).toBeNull();
    const rescued = await compact(solve({ ...q, maxDetour: 0 }), fingerprint);
    expect(rescued.outcomes[1].plan).toBeNull();
    expect(rescued.outcomes[2].plan?.waitS).toBe(300);
    expect(paired([rescued], 1, 2).totals).toBeNull();
    p.rules[0].enabled = false;
    expect(solve().outcomes[1].plan?.edgeIds).toEqual(s0.edgeIds);
    expect(tasks(referenceSpec(p, date))).toHaveLength(4);
  });
});
