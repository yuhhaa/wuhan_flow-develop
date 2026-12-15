import {writeFileSync} from "node:fs";
import { describe, it, expect } from "vitest";
import {
  defaults,
  pairs,
  planScenarios,
  evaluate,
  newRequest,
} from "../src/competition/planner";
import { defaultPolicy } from "../src/competition/customPolicy";
import { visitNoWaitPaths } from "../src/competition/noWaitSearch";
import { lowerBoundSeconds, maxReferenceSpeed } from "../src/od/router";
import type { Arc, Graph } from "../src/demo/DemoOdSchedule";
import type { IndexedRule, PolicyRule } from "../src/simulation/policy";
import { cachedInterior, deniedAt, policyViolation } from "../src/simulation/policy";
import { shanghaiOrigin } from "../src/od/aggregate";
import { compact, summarize } from "../src/competition/customBatch";

const { origin: o, destination: d } = pairs[0];
type Road = { id: string; u: string; v: string; seconds: number };
const date = "2026-10-18";
function testGraph(roads: Road[], ban: string): Graph {
  const arcs = roads.map((r) => ({
    id: r.id,
    way: r.id,
    from: r.u,
    to: r.v,
    a: [0, 0],
    b: [0, 0],
    meters: (r.seconds * 25) / 3,
    level: "secondary",
    regions: [],
    reverse: false,
    oneway: true,
  }));
  const outgoing = new Map<string, Arc[]>();
  for (const a of arcs)
    outgoing.set(a.from, [...(outgoing.get(a.from) ?? []), a]);
  return {
    arcs,
    outgoing,
    rejected: [],
    allowed: (p, n) => !p || (p.to === n.from && p.id + "/" + n.id !== ban),
  };
}
function restriction(close: number): IndexedRule {
  return {
    policyId: "gate",
    policyVersion: "fixture",
    effectiveFrom: date,
    effectiveTo: date,
    zoneId: "gate",
    weekdays: [0],
    roadRestriction: "occupancy",
    energyType: ["fuel"],
    vehicleClass: ["medium"],
    vehicleBodyType: ["box"],
    allowedTimeWindows: [],
    prohibitedTimeWindows: [[0, close]],
    coverage: new Map([["exit", [[0, 1]]]]),
    exceptions: [],
    excludedRoadIds: [],
    sourceReference: "synthetic",
    verificationStatus: "demo_assumption",
  };
}
// Layered by absolute integer road time. No production graph, permission, cost, or dominance calls.
function oracle(
  roads: Road[],
  ban: string,
  opening: number,
  mode: number,
  limit: number,
  deadline = 60,
) {
  type State = { node: string; prev: string; wait: number; drive: number };
  const layers: State[][] = Array.from({ length: deadline + 1 }, () => []);
  layers[0].push({ node: o, prev: "", wait: 0, drive: 0 });
  let best:
    | { cost: number; arrive: number; wait: number; kg: number }
    | undefined;
  for (let t = 0; t <= deadline; t++)
    for (const s of layers[t]) {
      if (s.node === d) {
        const kg =
          (((s.drive * 25) / 3 / 100000) * 24 * (1 + 0.00065 * 25) +
            s.wait / 3600) *
          2.65;
        const cost = mode === 2 ? kg : s.drive;
        if (
          !best ||
          cost < best.cost - 1e-9 ||
          (Math.abs(cost - best.cost) <= 1e-9 && t < best.arrive)
        )
          best = { cost, arrive: t, wait: s.wait, kg };
        continue;
      }
      if (mode === 2 && !s.prev && t < deadline)
        layers[t + 1].push({ ...s, wait: s.wait + 1 });
      for (const r of roads) {
        if (
          r.u !== s.node ||
          s.prev + "/" + r.id === ban ||
          t + r.seconds > deadline ||
          s.drive + r.seconds > limit ||
          (mode !== 0 && r.id === "exit" && (opening === 0 || t < opening))
        )
          continue;
        layers[t + r.seconds].push({
          node: r.v,
          prev: r.id,
          wait: s.wait,
          drive: s.drive + r.seconds,
        });
      }
    }
  return best;
}
const q = {
  ...newRequest(),
  departure: 0,
  deadline: 1,
  window: 1,
  idleRate: 1,
  maxDetour: 200,
  customPolicy: defaultPolicy(date),
};
const network = (n: number): Road[] => [
  { id: "fast", u: o, v: "join", seconds: 3 + 3 * (n % 3) },
  { id: "slow", u: o, v: "via", seconds: 9 + 3 * (n % 6) },
  { id: "link", u: "via", v: "join", seconds: 3 },
  { id: "shared", u: "join", v: "gate", seconds: 3 },
  { id: "exit", u: "gate", v: d, seconds: 3 + 3 * (n % 4) },
  ...(n % 3 === 1
    ? [{ id: "alternate", u: "via", v: d, seconds: 24 + 3 * (n % 5) }]
    : []),
];
describe("corrected no-wait planning", () => {
  it("applies the release margin through dispatch, deadlines and batch accounting", async () => {
    const graph = testGraph([{id:"exit",u:o,v:d,seconds:60}], "");
    const rules = [{...restriction(68400), prohibitedTimeWindows:[[25200,68400] as [number,number]]}];
    const rows=[];
    for (const margin of [0,30,60,120]) {
      const request={...q,departure:68340,window:5,deadline:3,releaseMarginS:margin};
      const result=planScenarios(graph,request,rules,"margin-fixture");
      const plan=result.outcomes[2].plan;
      if (margin <= 60) {
        expect(plan?.depart).toBe(68400+margin);
        expect(plan?.arrive).toBe(68460+margin);
        expect(plan?.waitEnergy).toBeCloseTo((60+margin)/3600);
      } else {
        expect(plan).toBeNull();
        expect(result.outcomes[2].status).toBe("proved_infeasible");
      }
      rows.push(await compact(result,async x=>JSON.stringify(x)));
    }
    expect(summarize(rows).completed).toEqual([4,0,3]);
    expect(summarize(rows).statusCounts?.[2].proved_infeasible).toBe(1);
  });
  it("distinguishes entry from occupancy and releases exactly at end + margin", () => {
    const g=testGraph([{id:"exit",u:o,v:d,seconds:60}], "");
    const rule={...restriction(12),prohibitedTimeWindows:[[10,12] as [number,number]]};
    const epoch=shanghaiOrigin(date), vehicle={energyType:"fuel",vehicleClass:"medium",vehicleBodyType:"box"} as const;
    function check(start:number,end:number,mode:"entry"|"occupancy") {
      return policyViolation({arc:g.arcs[0],start,end},undefined,vehicle,epoch,[{...rule,roadRestriction:mode}],true,undefined,30);
    }
    expect(check(9,50,"entry")).toBeNull();
    expect(check(9,50,"occupancy")).not.toBeNull();
    expect(check(41.999,60,"entry")).not.toBeNull();
    expect(check(42,60,"occupancy")).toBeNull();
    expect(deniedAt(rule,vehicle,epoch+25000,true,30)).toBe(true);
    expect(deniedAt(rule,{...vehicle,energyType:"electric"},epoch+25000,true,30)).toBe(false);
    const atMidnight={...rule,prohibitedTimeWindows:[[86398,86400] as [number,number]]};
    expect(deniedAt(atMidnight,vehicle,epoch+86429e3,true,30)).toBe(true);
    expect(deniedAt(atMidnight,vehicle,epoch+86430e3,true,30)).toBe(false);
  });
  it("isolates experimental budgets from requests and preserves inconclusive stops", () => {
    const g=testGraph(network(0), "");
    const search=(budget:number)=>planScenarios(g,q,[restriction(10)],"cap",{transitions:budget,milliseconds:5000}).outcomes[1];
    expect(search(0)).toMatchObject({status:"candidate_exhausted_unproven",labelSearch:{stopped:"budget"}});
    expect(search(1000).plan?.arrive).toBe(18);
    expect(planScenarios(g,q,[restriction(10)],"cap").outcomes[1].plan?.arrive).toBe(18);
  });
  it("charges the same empty DFS prefix to both budgets and keeps later departures", () => {
    const g=testGraph([{id:"exit",u:o,v:d,seconds:3}], "");
    const request={...q, window:1, deadline:1};
    const run=(transitions:number,milliseconds=5000)=>planScenarios(g,request,[restriction(10)],
      "prefix",{transitions,milliseconds}).outcomes;
    const exhausted=run(1);
    expect(exhausted[2]).toMatchObject({labelSearch:{reusedZeroDeparture:true,stopped:"budget",transitions:1}});
    const completed=run(1000);
    expect(completed[2].plan?.depart).toBe(10);
    expect(completed[2].labelSearch?.reusedZeroDeparture).toBe(true);
    expect(run(1000,0)[2].labelSearch?.reusedZeroDeparture).toBeUndefined();
    const reachable=planScenarios(g,{...request,departure:12},[restriction(10)],"prefix");
    expect(reachable.outcomes[2].labelSearch?.reusedZeroDeparture).toBeUndefined();
  });
  it("distinguishes successive road cuts with identical IDs and different polygons", () => {
    const base=testGraph([{id:"edge@1",u:o,v:d,seconds:3}],"").arcs[0];
    const geometry:PolicyRule["geometry"]={type:"Polygon",coordinates:[[[0,0],[1,0],[1,1],[0,1],[0,0]]]};
    const rule:PolicyRule={...restriction(10),geometry};
    const outside={...base,a:[-2,0.5],b:[-1,0.5]}, inside={...base,a:[0.2,0.5],b:[0.8,0.5]};
    expect(cachedInterior(rule,outside)).toEqual([]);
    expect(cachedInterior(rule,inside)).toEqual([[0,1]]);
    expect(cachedInterior({...rule,geometry:{type:"Polygon",coordinates:[[[3,3],[4,3],[4,4],[3,4],[3,3]]]}},inside)).toEqual([]);
  });
  it("checks the incumbent against the oracle even above 48 arcs", () => {
    const roads = [...network(0), {id:"bypass", u:o, v:d, seconds:24}];
    const expected = oracle(roads, "", 10, 1, 27)!.arrive;
    expect(expected).toBe(18);
    const padded = [...roads, ...Array.from({length:49-roads.length}, (_,i) =>
      ({id:"padding"+i, u:"island"+i, v:"end"+i, seconds:3}))];
    const historical = planScenarios(testGraph(padded, ""), {...q, searchVersion:"event-label-v2"},
      [restriction(10)], "padding").outcomes[1];
    expect(historical.labelSearch).toBeUndefined();
    expect(historical.plan?.arrive).toBe(24);
    for (const input of [roads, padded]) {
      const outcome = planScenarios(testGraph(input, ""), q, [restriction(10)], "padding").outcomes[1];
      expect(outcome.plan?.arrive).toBe(expected);
    }
  });
  it("restores a later approach on the same incoming edge", () => {
    const g = testGraph(network(0), ""),
      rules = [restriction(10)];
    const old = planScenarios(
        g,
        { ...q, searchVersion: "event-v1" },
        rules,
        "fork",
      ),
      fixed = planScenarios(g, q, rules, "fork");
    expect(old.outcomes[1].plan).toBeNull();
    expect(fixed.outcomes[1].plan?.edgeIds).toEqual([
      "slow",
      "link",
      "shared",
      "exit",
    ]);
    expect(fixed.outcomes[1].plan?.arrive).toBe(
      oracle(network(0), "", 10, 1, 27)?.arrive,
    );
  });
  it("retains a legal driving loop when the only exit opens later", () => {
    const roads=[{id:"approach",u:o,v:"gate",seconds:6},
      {id:"out",u:"gate",v:"a",seconds:3}, {id:"cross",u:"a",v:"b",seconds:3},
      {id:"back",u:"b",v:"gate",seconds:3}, {id:"exit",u:"gate",v:d,seconds:6}];
    const result=planScenarios(testGraph(roads,""),q,[restriction(15)],"driving-loop");
    expect(result.outcomes[1].plan?.edgeIds).toEqual(["approach","out","cross","back","exit"]);
    expect(result.outcomes[1].plan?.arrive).toBe(oracle(roads,"",15,1,36)?.arrive);
  });
  it("matches a full discrete oracle on 96 generated finite graphs and gate schedules", () => {
    const comparisons = [];
    for (let n = 0; n < 96; n++) {
      const roads = network(n),
        ban = n % 7 === 2 ? "fast/shared" : "",
        gate = (n * 17) % 85;
      const g = testGraph(roads, ban),
        result = planScenarios(g, q, [restriction(gate)], "generated-" + n);
      const base = oracle(roads, ban, 0, 0, Infinity)!;
      for (const [i, out] of result.outcomes.entries()) {
        const expected = oracle(roads, ban, gate, i, 3 * base.cost);
        comparisons.push({case:n,scenario:out.name,oracle:expected??null,actual:out.plan?{arrive:out.plan.arrive,kg:out.plan.kg}:null,status:out.status});
        expect(
          !!out.plan,
          JSON.stringify({ n, i, gate, ban, out, expected }),
        ).toBe(!!expected);
        if (expected) {
          expect(out.plan?.kg).toBeCloseTo(expected.kg, 8);
          expect(out.plan?.arrive).toBe(expected.arrive);
        } else expect(out.status).toBe("proved_infeasible");
      }
    }
    if(process.env.WF_WRITE_CORRECTION_ORACLE==="1") writeFileSync("../docs/algorithm-correction/evidence/oracle.json",JSON.stringify(comparisons,null,2));
  });
  it("recovers the first legal depot departure at 19:00",()=>{
    const g=testGraph([{id:"exit",u:o,v:d,seconds:60}],"");
    const request={...q,departure:68340,window:5,deadline:3};
    const policy={...restriction(68400),prohibitedTimeWindows:[[25200,68400] as [number,number]]};
    expect(planScenarios(g,{...request,searchVersion:undefined},[policy],"boundary").outcomes[2].plan).toBeNull();
    const result=planScenarios(g,request,[policy],"boundary");
    expect(result.outcomes[2].plan?.waitS).toBe(60);
    expect(result.outcomes[2].plan?.waitEnergy).toBeCloseTo(1/60);
    expect(result.searchScope.departureOffsetsSeconds).toHaveLength(301);
  });
  it("keeps disconnection, budget, and actual timeout distinct", () => {
    const g = testGraph(
      network(0).filter((r) => r.id !== "exit"),
      "",
    );
    expect(
      planScenarios(g, q, [restriction(10)], "isolated").outcomes.map(
        (x) => x.status,
      ),
    ).toEqual(Array(3).fill("unreachable_static"));
    const search = (limits: { transitions: number; stopAt: number }) =>
      visitNoWaitPaths(
        g,
        o,
        d,
        0,
        60,
        Infinity,
        () => 1,
        () => true,
        limits,
        () => {},
      );
    expect(search({ transitions: 0, stopAt: Infinity })).toBe("budget");
    expect(search({ transitions: 100, stopAt: -1 })).toBe("timeout");
    const large = testGraph(network(0), "");
    large.arcs.push(...Array.from({ length: 50 }, () => large.arcs[0]));
    expect(
      planScenarios(large, q, [restriction(90)], "large").outcomes[2].status,
    ).toBe("candidate_exhausted_unproven");
  });
  it("checks energy units and a certified upper speed independently", () => {
    const g = testGraph([{ id: "flat", u: o, v: d, seconds: 1200 }], "");
    g.arcs[0].level = "primary";
    for (const wait of [0, 3600]) {
      const p = evaluate(
        g,
        g.arcs,
        { ...defaults, departure: 0, deadline: 240, idleRate: 2 },
        wait,
        [],
        o,
        d,
      ).plan!;
      expect(p.energy).toBeCloseTo(wait ? 4.4 : 2.4);
      expect(p.kg).toBeCloseTo(wait ? 11.66 : 6.36);
    }
    for (const kmh of [12, 18, 25, 30, 35, 45])
      expect(lowerBoundSeconds(1000, maxReferenceSpeed)).toBeLessThanOrEqual(
        3600 / kmh,
      );
    expect(lowerBoundSeconds(1000, 90)).toBe(40);
    expect(lowerBoundSeconds(1000, null)).toBe(0);
  });
});
