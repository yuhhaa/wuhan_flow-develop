import { expect, it } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { buildGraph } from "../src/demo/DemoOdSchedule";
import { dailyRules, defaultDailyInput } from "../src/simulation/daily";
import {
  newRequest,
  planScenarios,
  type Request,
} from "../src/competition/planner";
const read = (p: string) => JSON.parse(readFileSync(p, "utf8"));
it("replays archived distance, time, energy and edge hashes on all 192 reference requests", () => {
  const ref = read("../docs/algorithm-correction/evidence/experiment.json");
  const net = read("public/geo/citywide-network.json"),
    g = buildGraph(net, read("public/geo/citywide-roads.geojson"));
  const rules = dailyRules(
    read("public/geo/regions.geojson").features,
    defaultDailyInput,
  );
  expect(net.sourceSha256).toBe(ref.sourceSha256);
  expect(ref.records).toHaveLength(192);
  for (const row of ref.records) {
    const r = planScenarios(g, row.input, rules, net.version);
    r.outcomes.forEach(({ plan }, i) => {
      const old = row.baseline[i];
      if (!old) {
        expect(plan).toBeNull();
        return;
      }
      expect(plan).not.toBeNull();
      expect(
        createHash("sha256")
          .update(JSON.stringify(plan!.edgeIds))
          .digest("hex"),
      ).toBe(old.edgeHash);
      expect([
        plan!.distanceKm,
        plan!.depart,
        plan!.arrive,
        plan!.driveS + plan!.waitS,
        plan!.kg,
        plan!.energy,
      ]).toEqual([
        old.km,
        old.depart,
        old.arrive,
        old.seconds,
        old.kg,
        old.usage,
      ]);
    });
  }
  for (const algorithm of ["astar", "dijkstra"] as const) {
    const q: Request = {
      ...newRequest(),
      algorithm,
      destination: "4513931652",
    };
    expect(
      planScenarios(g, q, rules, net.version).outcomes.map((r) => r.status),
    ).toEqual(Array(3).fill("unreachable_static"));
  }
}, 180000);
