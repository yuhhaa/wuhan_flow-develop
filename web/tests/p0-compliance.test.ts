import { expect, it } from "vitest";
import { buildGraph, type Arc, type Graph } from "../src/demo/DemoOdSchedule";
import { dailyRules, defaultDailyInput } from "../src/simulation/daily";
import {
  interiorIntervals,
  policyViolation,
  type PolicyRule,
} from "../src/simulation/policy";
import {
  evaluate,
  newRequest,
  pairs,
  planScenarios,
} from "../src/competition/planner";
import { certifyRoute } from "../src/competition/routeCertificate";
import { readFileSync } from "node:fs";
import { shanghaiOrigin } from "../src/od/aggregate";

const q = newRequest(),
  o = pairs[0].origin,
  d = pairs[0].destination;
const read = (p: string) => JSON.parse(readFileSync("public/geo/" + p, "utf8"));
const box = (lo: number, hi: number): PolicyRule["geometry"] => ({
  type: "Polygon",
  coordinates: [
    [
      [lo, -1],
      [hi, -1],
      [hi, 1],
      [lo, 1],
      [lo, -1],
    ],
  ],
});
const rules = dailyRules(read("regions.geojson").features, defaultDailyInput);
const rule = { ...rules[0], geometry: box(8, 9) };
const arc: Arc = {
  id: "f",
  from: o,
  to: d,
  way: "road",
  a: [0, 0],
  b: [10, 0],
  meters: (1000 * 30) / 3.6,
  level: "secondary",
  reverse: false,
  oneway: false,
  regions: [],
};
const graph = (a: Arc): Graph => ({
  arcs: [a],
  outgoing: new Map([[a.from, [a]]]),
  allowed: () => true,
  rejected: [],
});
const vehicle = {
  energyType: q.energy,
  vehicleClass: q.vehicleClass,
  vehicleBodyType: "box",
};

// Each edge takes exactly 1,000 seconds. Its rectangle covers seconds 800–900
// forward and 100–200 backward. Expected values below are analytical constants.
it.each([
  ["A 18:45 departure", 67500, false, "fuel", false],
  ["C entry 18:59:59", 67599, false, "fuel", false],
  ["D entry 19:00:00", 67600, false, "fuel", true],
  ["E reverse entry 18:48:20", 67600, true, "fuel", false],
  ["F electric exception", 67500, false, "electric", true],
  [
    "G only the initial 800 seconds outside precede release",
    67601,
    false,
    "fuel",
    true,
  ],
] as const)("%s", (label, depart, reverse, energy, expected) => {
  const a = reverse
    ? { ...arc, id: "r", from: d, to: o, reverse: true, a: arc.b, b: arc.a }
    : arc;
  const req = { ...q, departure: depart, energy };
  const g = graph(a);
  const base = evaluate(g, [a], req, depart, [], a.from, a.to).plan!;
  const proof = certifyRoute(g, base, req, [rule], a.from, a.to);
  expect(!proof.errors.length, label).toBe(expected);
  expect(proof.edges[0].zones[0].fraction).toEqual(
    reverse ? [0.1, 0.2] : [0.8, 0.9],
  );
  expect(
    !policyViolation(
      { arc: a, start: depart, end: depart + 1000 },
      undefined,
      { ...vehicle, energyType: energy },
      shanghaiOrigin(q.date),
      [rule],
      true,
    ),
  ).toBe(expected);
});
it("B checks the fixed S1 departure and delayed S2 independently", () => {
  const result = planScenarios(graph(arc), q, [rule], "fixture");
  expect(result.outcomes.map((x) => x.plan?.waitS ?? null)).toEqual([
    0,
    null,
    100,
  ]);
  expect(result.outcomes[2].certificate?.edges[0].zones[0].enter).toBe(68400);
});
it("H checks the opening weekday after midnight, overlapping bans and a ban wholly inside traversal", () => {
  const req = { ...q, departure: 86000 };
  const g = graph(arc);
  const base = evaluate(g, [arc], req, req.departure, [], o, d).plan!;
  const overnight: PolicyRule = {
    ...rule,
    geometry: box(0, 10),
    prohibitedTimeWindows: [[85800, 1800]],
  };
  const nextDay: PolicyRule = {
    ...overnight,
    policyId: "two",
    effectiveFrom: "2026-10-19",
    effectiveTo: "2026-10-19",
    prohibitedTimeWindows: [[60, 90]],
  };
  const proof = certifyRoute(g, base, req, [overnight, nextDay], o, d);
  expect(proof.errors).toHaveLength(2);
  for (const r of [overnight, nextDay])
    expect(
      policyViolation(
        { arc, start: 86000, end: 87000 },
        undefined,
        vehicle,
        shanghaiOrigin(req.date),
        [r],
        true,
      ),
    ).toBeTruthy();
});
it("I excludes tangencies and boundary-only travel and retains interior crossings on either side of a hole", () => {
  expect(interiorIntervals([7, 0], [8, 1], rule.geometry)).toEqual([]);
  expect(interiorIntervals([7, 1], [10, 1], rule.geometry)).toEqual([]);
  expect(
    interiorIntervals([7, 1 + 1e-9], [10, 1 + 1e-9], rule.geometry),
  ).toEqual([]);
  expect(
    interiorIntervals([7, 1 - 1e-9], [10, 1 - 1e-9], rule.geometry),
  ).toEqual([[1 / 3, 2 / 3]]);
  expect(
    interiorIntervals([0, 0], [10, 0], {
      type: "Polygon",
      coordinates: [
        [
          [2, -2],
          [8, -2],
          [8, 2],
          [2, 2],
          [2, -2],
        ],
        [
          [4, -1],
          [4, 1],
          [6, 1],
          [6, -1],
          [4, -1],
        ],
      ],
    }),
  ).toEqual([
    [0.2, 0.4],
    [0.6, 0.8],
  ]);
});
it("rejects a substituted display coordinate or altered edge time even when the route is unrestricted", () => {
  const g = graph(arc),
    p = evaluate(g, [arc], q, q.departure, [], o, d).plan!;
  expect(
    certifyRoute(g, { ...p, path: [p.path[0], [9, 0]] }, q, [], o, d).errors
      .length,
  ).toBeGreaterThan(0);
  expect(
    certifyRoute(g, { ...p, timestamps: [p.depart, p.arrive - 1] }, q, [], o, d)
      .errors.length,
  ).toBeGreaterThan(0);
});

it("checks a date-only midnight switch inside an occupied edge at zero release margin",()=>{
  const next:PolicyRule={...rule,geometry:box(0,10),effectiveFrom:"2026-10-19",effectiveTo:"2026-10-19",
    allowedTimeWindows:[[200,400]],prohibitedTimeWindows:[]};
  // Entry is on the previous date. Exit is inside the following day's allowed
  // window. Only the internal occupation from midnight to 00:03:20 is illegal.
  expect(policyViolation({arc,start:86399,end:86700},undefined,vehicle,shanghaiOrigin(q.date),[next],true)).toBeTruthy();
});
it("verifies the actual 18:45 trip, including the orange route and its first partial edge", () => {
  const net = read("citywide-network.json");
  const result = planScenarios(
    buildGraph(net, read("citywide-roads.geojson")),
    q,
    rules,
    net.version,
  );
  const zones = result.outcomes.map((x) =>
    x.certificate!.edges.flatMap((e) => e.zones),
  );
  expect(zones[1]).toHaveLength(81);
  expect(zones[1][0].enter).toBeCloseTo(68612.701984, 5);
  expect(zones[2][0].enter).toBeCloseTo(68400.256022, 5);
  expect(result.outcomes.every((o) => o.certificate?.errors.length === 0)).toBe(
    true,
  );
});
