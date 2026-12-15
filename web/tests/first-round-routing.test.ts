import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { buildGraph } from "../src/demo/DemoOdSchedule";
import { dailyRules, defaultDailyInput } from "../src/simulation/daily";
import { defaults, newRequest, planScenarios } from "../src/competition/planner";
import { statusBreakdown, type Row } from "../src/competition/customBatch";
import { accountingCoverage } from "../src/competition/accountingCoverage";

it("partitions mixed, unrecorded and all-unsolved tasks per scenario", () => {
  const plan = {kg: 3, distanceKm: 2, driveS: 4, waitS: 0, waitEnergy: 0, energy: 1, depart: 0, arrive: 4};
  const states = ["feasible", "proved_infeasible", "unreachable_static", "timeout",
    "candidate_exhausted_unproven", undefined] as const;
  const rows: Row[] = states.map((status, i) => ({
    id: String(i), request: defaults,
    outcomes: [status, undefined, status].map(s => ({
      plan: s === "feasible" ? plan : null, status:s, routeHash:null, reasons:[],
    })),
  }));
  const counts = statusBreakdown(rows);
  expect(Object.values(counts[0])).toEqual([1,1,1,1,1,1]);
  expect(counts[1].unknown).toBe(6);
  for (const c of counts) expect(Object.values(c).reduce((a,b)=>a+b)).toBe(rows.length);
  const plans = rows.map(r=>r.outcomes.map(o=>o.plan));
  expect(accountingCoverage(plans,0,1)).toMatchObject({common:0, differenceKg:null, shareOfCommon:null});
  expect(accountingCoverage(plans,0,2)).toMatchObject({common:1, bothEstimated:1, shareOfCommon:1, shareOfAll:1/6});
});

it("replays the archived boundary and verifies route geometry/time alignment", () => {
  const read = (file:string) => JSON.parse(readFileSync(file, "utf8"));
  const net = read("public/geo/citywide-network.json");
  const graph = buildGraph(net, read("public/geo/citywide-roads.geojson"));
  const rules = dailyRules(read("public/geo/regions.geojson").features, defaultDailyInput);
  const old = planScenarios(graph, {...defaults,searchVersion:"event-label-v2"}, rules, net.version);
  expect(old.timingEvidence).toMatchObject({edge:"osm-690674905:0:f", mode:"occupancy", release:68400});
  expect(old.timingEvidence!.shiftedEntry).toBeCloseTo(68400.256022, 5);
  const next = planScenarios(graph, newRequest(), rules, net.version);
  expect(next.outcomes[1].plan!.distanceKm).toBeLessThan(16.252);
  expect(next.outcomes[1].plan!.waitS).toBe(0);
  for (const outcome of next.outcomes) {
    const p = outcome.plan!;
    expect(p.timestamps).toHaveLength(p.path.length);
    expect(p.timestamps.length).toBe(p.edgeIds.length + 1);
    expect([p.timestamps[0], p.timestamps.at(-1)]).toEqual([p.depart, p.arrive]);
    expect(p.timestamps.slice(1).every((t,i)=>t > p.timestamps[i])).toBe(true);
  }
  const reference = read("../docs/algorithm-correction/evidence/experiment.json").records
    .find((r:{task:string})=>r.task==="0/medium/fuel/67500");
  old.outcomes.forEach(({plan},i) => {
    expect(createHash("sha256").update(JSON.stringify(plan!.edgeIds)).digest("hex")).toBe(reference.event[i].edgeHash);
  });
  if (process.env.WF_WRITE_FIRST_ROUND === "1") {
    writeFileSync("../docs/optimization/pair0-current.json", JSON.stringify({
      request:next.request, method:next.method, network:net.version, sourceSha256:net.sourceSha256,
      outcomes:next.outcomes.map(({plan,labelSearch})=>({km:plan!.distanceKm,depart:plan!.depart,edgeIds:plan!.edgeIds,labelSearch})),
    }, null, 2));
  }
}, 90000);
