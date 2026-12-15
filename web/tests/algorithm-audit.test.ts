import { accountingCoverage } from "../src/competition/accountingCoverage";
import { sparseMatch } from "../../tools/competition/sparse_match";
import { describe, expect, it } from "vitest";
import {
  defaults,
  planScenarios,
  pairs,
  shortest,
} from "../src/competition/planner";
import { defaultPolicy } from "../src/competition/customPolicy";
import {
  integrateEdge,
  profileEstimate,
} from "../src/competition/profileAccounting";
import { searchGraph } from "../src/demo/DemoOdSchedule";
import { policyViolation, type PolicyRule } from "../src/simulation/policy";
import type { Graph, Arc } from "../src/demo/DemoOdSchedule";

const { origin: o, destination: d } = pairs[0],
  originMs = Date.parse("2026-10-18T00:00:00+08:00");
const truck = {
  energyType: "fuel",
  vehicleClass: "medium",
  vehicleBodyType: "box",
} as const;
function arc(
  id: string,
  from: string,
  to: string,
  meters: number,
  x: number,
  y: number,
): Arc {
  return {
    id,
    way: id,
    from,
    to,
    meters,
    a: [x, 0],
    b: [y, 0],
    level: "secondary",
    regions: [],
    reverse: false,
    oneway: true,
  };
}
function graph(arcs: Arc[], forbidden: string[] = []): Graph {
  const outgoing = new Map<string, Arc[]>();
  for (const a of arcs)
    outgoing.set(a.from, [...(outgoing.get(a.from) ?? []), a]);
  return {
    arcs,
    outgoing,
    rejected: [],
    allowed: (p, n) =>
      !p || (p.to === n.from && !forbidden.includes(p.id + "/" + n.id)),
  };
}
const rule: PolicyRule = {
  policyId: "test",
  policyVersion: "fixture",
  effectiveFrom: "2026-10-18",
  effectiveTo: "2026-10-20",
  zoneId: "test",
  geometry: {
    type: "Polygon",
    coordinates: [
      [
        [-0.0001, -1],
        [0.01, -1],
        [0.01, 1],
        [-0.0001, 1],
        [-0.0001, -1],
      ],
    ],
  },
  roadRestriction: "entry",
  vehicleClass: ["medium"],
  energyType: ["fuel"],
  vehicleBodyType: ["box"],
  allowedTimeWindows: [],
  prohibitedTimeWindows: [[25200, 68400]],
  exceptions: [],
  sourceReference: "hypothesis",
  verificationStatus: "demo_assumption",
  excludedRoadIds: [],
};
// Reference enumerates simple paths independently using explicit directed endpoints and turn pairs.
function enumerate(
  edges: Arc[],
  forbidden: string[],
  node: string = o,
  path: Arc[] = [],
): Arc[][] {
  if (node === d) return [path];
  return edges
    .filter(
      (a) =>
        a.from === node &&
        !path.some((p) => p.from === a.to) &&
        !forbidden.includes(path.at(-1)?.id + "/" + a.id),
    )
    .flatMap((a) => enumerate(edges, forbidden, a.to, [...path, a]));
}
describe("audit reference", () => {
  it("matches exhaustive directed paths and respects a forbidden turn, a disconnected crossing and reversed OD", () => {
    const edges = [
      arc("a", o, "n", 100, 0, 0.0002),
      arc("b", "n", d, 100, 0.0002, 0.0004),
      arc("c", o, "m", 155, 0, 0.0001),
      arc("e", "m", d, 155, 0.0001, 0.0004),
      arc("fly", "elevated", d, 1, 0.0002, 0.0004),
      arc("back", d, "sink", 1, 0.0004, 0.00041),
    ];
    for (const banned of [[], ["a/b"]]) {
      const g = graph(edges, banned),
        routes = enumerate(edges, banned);
      for (const algorithm of ["astar", "dijkstra"] as const)
        for (const target of ["distance", "time", "energy"] as const) {
          const found = shortest(
            g,
            o,
            d,
            target,
            { ...defaults, algorithm },
            new Set(),
          );
          expect(found?.reduce((s, a) => s + a.meters, 0)).toBe(
            Math.min(...routes.map((r) => r.reduce((s, a) => s + a.meters, 0))),
          );
          expect(
            shortest(g, d, o, target, { ...defaults, algorithm }, new Set()),
          ).toBeNull();
        }
    }
  });
  it("checks independent half-open expected decisions for both access types", () => {
    const a = arc("a", o, d, 500, 0, 0.001);
    for (const t of [25199, 25200, 25201, 68399, 68400, 68401])
      for (const mode of ["entry", "occupancy"] as const) {
        const expected =
          mode === "entry"
            ? t >= 25200 && t < 68400
            : t < 68400 && t + 2 > 25200;
        expect(
          !!policyViolation(
            { arc: a, start: t, end: t + 2 },
            undefined,
            truck,
            originMs,
            [{ ...rule, roadRestriction: mode }],
          ),
        ).toBe(expected);
      }
  });
  it("reproduces a false re-entry for the original geometry branch", () => {
    const previous = arc("approach", o, "n", 500, -0.001, 0.001),
      inside = arc("inside", "n", d, 500, 0.001, 0.002);
    // Crosses x=-.0001 at 06:59:46.25 and remains inside across the shared node.
    expect(
      policyViolation(
        { arc: previous, start: 25175, end: 25200 },
        undefined,
        truck,
        originMs,
        [rule],
      ),
    ).toBeNull();
    expect(
      policyViolation(
        { arc: inside, start: 25200, end: 25230 },
        previous,
        truck,
        originMs,
        [rule],
      ),
    ).not.toBeNull();
    expect(
      policyViolation(
        { arc: inside, start: 25200, end: 25230 },
        previous,
        truck,
        originMs,
        [rule],
        true,
      ),
    ).toBeNull();
  });
  it("reproduces the 5-minute grid missing a legal one-minute delay", () => {
    const a = arc("only", o, d, 500, 0, 0.001),
      g = graph([a]);
    const q = {
      ...defaults,
      departure: 68340,
      window: 5,
      deadline: 3,
      customPolicy: defaultPolicy("2026-10-18"),
      idleRate: 1,
    };
    const old = planScenarios(g, q, [rule], "tiny");
    // Independent integer-second reference: 500m at 30km/h takes 60s. Wait only at origin.
    const legal = Array.from({ length: 301 }, (_, wait) => wait).filter(
      (w) => 68340 + w >= 68400 && w + 60 <= 180,
    );
    expect(legal[0]).toBe(60);
    expect(legal.at(-1)).toBe(120);
    expect(old.outcomes.map((v) => !!v.plan)).toEqual([true, false, false]);
    const newer = planScenarios(
      g,
      { ...q, searchVersion: "event-v1" },
      [rule],
      "tiny",
    );
    expect(newer.outcomes[2].plan?.waitS).toBe(legal[0]);
    expect(newer.outcomes[2].plan?.waitEnergy).toBeCloseTo(1 / 60);
    expect(newer.outcomes.slice(0, 2)).toEqual(old.outcomes.slice(0, 2));
  });
});

it("integrates the unfinished distance after a speed switch, including midnight", () => {
  const bands = [
    { end: 3600, speedKmh: 36 },
    { end: 86400, speedKmh: 18 },
  ];
  // 100m before the switch; the remaining 100m need 20s.
  expect(integrateEdge(200, 3590, bands).end).toBe(3620);
  expect(integrateEdge(200, 86380, bands).end).toBe(86410);
  const p = {
    id: "fixture",
    speeds: { secondary: bands },
    rates: [
      {
        energy: "electric",
        vehicleClass: "medium",
        road: "secondary",
        minKmh: 0,
        maxKmh: 50,
        per100km: 100,
      },
    ],
    idlePerHour: 2,
    factor: null,
  };
  const result = profileEstimate(
    [{ meters: 200, level: "secondary" }],
    "medium",
    "electric",
    3590,
    1800,
    p,
  );
  expect(result.energy).toBeCloseTo(1.2);
  expect(result.kg).toBeNull();
  expect(result.unit).toBe("kWh");
});
it("validates opening-day ownership against an explicit multi-day calendar", () => {
  const a = arc("only", o, d, 500, 0, 0.001);
  const indexed = {
    ...rule,
    coverage: new Map([[a.id, [[0, 1] as [number, number]]]]),
    weekdays: [0, 1],
    prohibitedTimeWindows: [[23 * 3600, 2 * 3600] as [number, number]],
    effectiveTo: "2026-10-19",
  };
  for (const day of [0, 1, 2, 3])
    for (const sec of [7199, 7200, 82799, 82800, 82801]) {
      const time = day * 86400 + sec;
      const expected =
        ((day === 0 || day === 1) && sec >= 82800) ||
        ((day === 1 || day === 2) && sec < 7200);
      expect(
        !!policyViolation(
          { arc: a, start: time, end: time + 1 },
          undefined,
          truck,
          originMs,
          [indexed],
        ),
      ).toBe(expected);
    }
});
it("exhibits failure of earliest-label dominance under a no-wait closure", () => {
  const edges = [
    arc("fast", o, "join", 1, 0, 0.001),
    arc("slow", o, "mid", 3, 0, 0.001),
    arc("more", "mid", "join", 2, 0.001, 0.002),
    arc("shared", "join", "gate", 1, 0.002, 0.003),
    arc("exit", "gate", d, 1, 0.003, 0.004),
  ];
  const feasible = enumerate(edges, []).filter(
    (r) => r.slice(0, -1).reduce((s, e) => s + e.meters, 0) >= 5,
  );
  expect(feasible.map((r) => r.map((a) => a.id))).toEqual([
    ["slow", "more", "shared", "exit"],
  ]);
  expect(
    searchGraph(graph(edges), o, d, undefined, 20, (a, _prev, t) =>
      a.id === "exit" && t < 5 ? null : a.meters,
    ),
  ).toBeNull();
});

it("preserves a raw polygon restriction from its final opening date to the next morning in event-v1", () => {
  const a = arc("overnight", o, d, 100, 0, 0.001),
    windowRule = {
      ...rule,
      effectiveTo: rule.effectiveFrom,
      prohibitedTimeWindows: [[82800, 7200] as [number, number]],
    };
  for (const [start, expected] of [
    [3600, false],
    [82800, true],
    [90000, true],
    [93600, false],
  ] as const) {
    expect(
      !!policyViolation(
        { arc: a, start, end: start + 1 },
        undefined,
        truck,
        originMs,
        [windowRule],
        true,
      ),
    ).toBe(expected);
  }
  expect(
    policyViolation(
      { arc: a, start: 90000, end: 90001 },
      undefined,
      truck,
      originMs,
      [windowRule],
    ),
  ).toBeNull();
});
it("separates non-completion, missing factors and genuine zero emissions", () => {
  const rows = [
    [{ kg: 2 }, { kg: 0 }],
    [{ kg: 3 }, null],
    [{ kg: null }, { kg: 4 }],
  ];
  expect(accountingCoverage(rows, 0, 1)).toEqual({
    common: 2,
    bothEstimated: 1,
    shareOfAll: 1 / 3,
    shareOfCommon: 0.5,
    differenceKg: -2,
  });
  expect(accountingCoverage(rows.slice(2), 0, 1).differenceKg).toBeNull();
});
it("matches all three scenarios to an independent integral-time state expansion", () => {
  const edges = [
    arc("direct", o, d, 500, 0, 0.001),
    arc("detour-a", o, "j", 600, 0, 0.0004),
    arc("detour-b", "j", d, 600, 0.0004, 0.001),
  ];
  const q = {
    ...defaults,
    departure: 68340,
    window: 5,
    deadline: 3,
    idleRate: 1,
    maxDetour: 200,
    customPolicy: defaultPolicy("2026-10-18"),
  };
  const indexed = {
    ...rule,
    roadRestriction: "occupancy" as const,
    weekdays: [0],
    coverage: new Map([["direct", [[0, 1] as [number, number]]]]),
  };
  const result = planScenarios(
    graph(edges),
    { ...q, searchVersion: "event-v1" },
    [indexed],
    "integral-fixture",
  );
  // Independent road table: (endpoints, integer seconds, metres); no production cost or policy helper.
  const roads = [
    { id: "direct", from: o, to: d, seconds: 60, meters: 500 },
    { id: "detour-a", from: o, to: "j", seconds: 72, meters: 600 },
    { id: "detour-b", from: "j", to: d, seconds: 72, meters: 600 },
  ];
  for (const [scenario, outcome] of result.outcomes.entries()) {
    type State = {
      node: string;
      wait: number;
      traveled: number;
      meters: number;
      path: string[];
    };
    const layers: State[][] = Array.from({ length: 181 }, () => []);
    const finished: State[] = [];
    layers[0].push({ node: o, wait: 0, traveled: 0, meters: 0, path: [] });
    for (let time = 0; time < layers.length; time++) {
      for (const state of layers[time]) {
        if (state.node === d) {
          finished.push(state);
          continue;
        }
        if (
          scenario === 2 &&
          state.node === o &&
          !state.path.length &&
          time < 180 &&
          state.wait < 300
        )
          layers[time + 1].push({ ...state, wait: state.wait + 1 });
        for (const road of roads) {
          if (
            road.from !== state.node ||
            time + road.seconds > 180 ||
            (scenario !== 0 && road.id === "direct" && time < 60)
          )
            continue;
          layers[time + road.seconds].push({
            ...state,
            node: road.to,
            meters: state.meters + road.meters,
            traveled: state.traveled + road.seconds,
            path: [...state.path, road.id],
          });
        }
      }
    }
    const kg = (s: State) =>
      ((s.meters / 100000) * 24 * (1 + 0.00065 * 25) + s.wait / 3600) * 2.65;
    const score = (s: State) => (scenario === 2 ? kg(s) : s.meters);
    const best = finished.sort(
      (a, b) =>
        score(a) - score(b) || a.traveled + a.wait - (b.traveled + b.wait),
    )[0];
    expect(outcome.plan?.edgeIds).toEqual(best.path);
    expect(outcome.plan?.waitS).toBe(best.wait);
    expect(outcome.plan?.arrive).toBeCloseTo(
      q.departure + best.wait + best.traveled,
    );
    expect(outcome.plan?.kg).toBeCloseTo(kg(best));
  }
});
it("rejects indistinguishable sparse matches, reverse traversal and gaps", () => {
  const a = arc("one", o, d, 100, 0, 0.001),
    b = arc("parallel", "other", "other-end", 100, 0, 0.001);
  const g = graph([a, b]),
    pts = [
      [0.1, 0],
      [0.8, 0],
    ],
    times = [0, 10000000];
  const snaps = (p: number[], edges: Arc[]) =>
    edges.map((edge) => ({ arc: edge, u: p[0], distance: 0 }));
  const match = (points: number[][], t: number[], edges: Arc[]) =>
    sparseMatch(
      g,
      points,
      t,
      (p) => snaps(p, edges),
      () => 70,
    );
  expect(match(pts, times, [a]).status).toBe("candidate");
  expect(match(pts, times, [a, b]).status).toBe("ambiguous");
  expect(match([...pts].reverse(), times, [a]).status).toBe(
    "no_supported_path",
  );
  expect(match(pts, [0, 181000000], [a]).status).toBe("gap");
});
