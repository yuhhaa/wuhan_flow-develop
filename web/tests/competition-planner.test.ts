import { describe, it, expect } from "vitest";
import { readFileSync, writeFileSync } from "node:fs";
import {
  buildGraph,
  type Arc,
  type Graph,
  type RoutingNetwork,
} from "../src/demo/DemoOdSchedule";
import { dailyRules, defaultDailyInput } from "../src/simulation/daily";
import {
  defaults,
  evaluate,
  pairs,
  planScenarios,
  shortest,
  type Request,
} from "../src/competition/planner";
import type { RegionFeature, Roads } from "../src/contracts";
const read = (p: string) => JSON.parse(readFileSync("public/geo/" + p, "utf8"));
const net: RoutingNetwork = read("citywide-network.json"),
  roads: Roads = read("citywide-roads.geojson"),
  regions: RegionFeature[] = read("regions.geojson").features;
const graph = buildGraph(net, roads);
function rules(q: Request) {
  const r = dailyRules(regions, {
    ...defaultDailyInput,
    date: q.date,
    policyStart: q.startHour,
    policyEnd: q.endHour,
  });
  if (q.applicability === "heavy") r[0].vehicleClass = ["heavy"];
  return r;
}
const solve = (q: Request) => planScenarios(graph, q, rules(q), net.version);
describe("P0 directed graph and independent validation", () => {
  it("manual graph has distance 7; algorithms agree; isolated reverse has no route", () => {
    const make = (from: string, to: string, meters: number): Arc => ({
      from,
      to,
      meters,
      a: [0, 0],
      b: [0, 0],
      id: from + to,
      level: "primary",
      oneway: true,
      reverse: false,
      regions: [],
      way: from + to,
    });
    const arcs = [make("a", "b", 3), make("b", "c", 4), make("a", "c", 12)];
    const g: Graph = {
      arcs,
      rejected: [],
      allowed: (p, n) => !p || p.to === n.from,
      outgoing: new Map([
        ["a", [arcs[0], arcs[2]]],
        ["b", [arcs[1]]],
      ]),
    };
    for (const algorithm of ["dijkstra", "astar"] as const) {
      const p = shortest(
        g,
        "a",
        "c",
        "distance",
        { ...defaults, algorithm },
        new Set(),
      );
      expect(p?.map((a) => a.id)).toEqual(["ab", "bc"]);
      expect(
        shortest(
          g,
          "c",
          "a",
          "distance",
          { ...defaults, algorithm },
          new Set(),
        ),
      ).toBeNull();
    }
  });
  it("A* and Dijkstra match on actual graph for distance and time", () => {
    const { origin, destination } = pairs[0];
    for (const objective of ["distance", "time"] as const) {
      const a = shortest(
          graph,
          origin,
          destination,
          objective,
          defaults,
          new Set(),
        )!,
        b = shortest(
          graph,
          origin,
          destination,
          objective,
          { ...defaults, algorithm: "dijkstra" },
          new Set(),
        )!;
      const score = (p: Arc[]) =>
        evaluate(
          graph,
          p,
          { ...defaults, deadline: 240 },
          defaults.departure,
          [],
          origin,
          destination,
        ).plan!;
      expect(
        score(a)[objective === "time" ? "driveS" : "distanceKm"],
      ).toBeCloseTo(
        score(b)[objective === "time" ? "driveS" : "distanceKm"],
        7,
      );
      expect(
        evaluate(
          graph,
          [...a].reverse(),
          defaults,
          defaults.departure,
          [],
          origin,
          destination,
        ).plan,
      ).toBeNull();
    }
  });
});
describe("P1 entry time and admission", () => {
  it("daytime requires a real legal detour for the fixed synthetic OD", () => {
    const q = { ...defaults, departure: 9 * 3600 },
      r = solve(q);
    expect(r.outcomes[1].plan!.distanceKm).toBeGreaterThan(
      r.outcomes[0].plan!.distanceKm,
    );
    expect(r.outcomes[1].plan!.edgeIds).not.toEqual(
      r.outcomes[0].plan!.edgeIds,
    );
    expect(r.outcomes[1].plan!.checked).toBe(true);
    const exempt = solve({ ...q, applicability: "heavy" });
    expect(exempt.outcomes[0].plan!.distanceKm).toEqual(
      exempt.outcomes[1].plan!.distanceKm,
    );
  });
  it("vehicle and missing information, deadline and cross-midnight", () => {
    expect(() => solve({ ...defaults, energy: "unknown" })).toThrow("缺少");
    expect(
      solve({ ...defaults, deadline: 1 }).outcomes.every(
        (r) => r.plan === null,
      ),
    ).toBe(true);
    const night = solve({
      ...defaults,
      departure: 86300,
      startHour: 22,
      endHour: 6,
    });
    expect(night.outcomes[0].plan!.arrive).toBeGreaterThan(86400);
  });
});
it("面内终点按到达时刻准入，允许在区外场站延迟发车", () => {
  const blocked = solve({
    ...defaults,
    pair: 3,
    departure: 9 * 3600,
    window: 0,
  });
  expect(blocked.outcomes[0].plan).not.toBeNull();
  expect(blocked.outcomes[1].plan).toBeNull();
  const delayed = solve({
    ...defaults,
    pair: 3,
    departure: 18 * 3600 + 30 * 60,
    window: 45,
  });
  expect(delayed.outcomes[1].plan).toBeNull();
  expect(delayed.outcomes[2].plan!.waitS).toBeGreaterThan(0);
});
describe("P2 dispatch and estimates", () => {
  it("computes feasible options on the same demand, checks factors and stores reproducible evidence", () => {
    const scenarios = [
      defaults,
      { ...defaults, departure: 9 * 3600 },
      { ...defaults, departure: 18 * 3600 + 30 * 60 },
      { ...defaults, pair: 1, vehicleClass: "heavy" as const, baseRate: 32 },
      {
        ...defaults,
        pair: 2,
        energy: "electric" as const,
        baseRate: 100,
        carbonFactor: 0.55,
      },
      { ...defaults, window: 0 },
      { ...defaults, algorithm: "dijkstra" as const },
    ];
    const results = scenarios.map(solve);
    for (const r of results) {
      const [base, policy, eco] = r.outcomes.map((o) => o.plan);
      expect(base).not.toBeNull();
      for (const p of [base, policy, eco])
        if (p) {
          expect(p.energy * r.request.carbonFactor).toBeCloseTo(p.kg, 8);
          expect(p.path.length).toBe(p.edgeIds.length + 1);
          expect(p.arrive).toBeLessThanOrEqual(
            r.request.departure + r.request.deadline * 60,
          );
        }
      if (policy) expect(eco!.kg).toBeLessThanOrEqual(policy.kg + 1e-8);
    }
    expect(results.some((r) => (r.outcomes[2].plan?.waitS || 0) > 0)).toBe(
      true,
    );
    expect(results[5].outcomes[2].plan!.waitS).toBe(0);
    if (process.env.WF_RECORD_EXPERIMENT === "1")
      writeFileSync(
        "../docs/competition-upgrade/routing-experiment.json",
        JSON.stringify(
          {
            at: new Date().toISOString(),
            graph: {
              version: net.version,
              ways: net.ways.length,
              directedEdges: graph.arcs.length,
              nodes: new Set(graph.arcs.flatMap((a) => [a.from, a.to])).size,
              turnRelations: net.restrictions.length,
              coverage: net.restrictionCoverage,
            },
            results,
          },
          null,
          2,
        ),
      );
  }, 120000);
});
