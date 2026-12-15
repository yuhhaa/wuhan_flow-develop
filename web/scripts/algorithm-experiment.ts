import fs from "node:fs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { buildGraph } from "../src/demo/DemoOdSchedule";
import { defaultDailyInput, dailyRules } from "../src/simulation/daily";
import {
  planScenarios,
  type Request,
  endpoints,
} from "../src/competition/planner";
import {
  profileEstimate,
  type AccountingProfile,
} from "../src/competition/profileAccounting";
import { estimatedRoadSpeed } from "../src/od/router";
import { validateJourney } from "../src/simulation/policy";
import { shanghaiOrigin } from "../src/od/aggregate";
const read = (f: string) => JSON.parse(fs.readFileSync(f, "utf8")),
  hash = (x: unknown) =>
    createHash("sha256").update(JSON.stringify(x)).digest("hex");
const net = read("public/geo/citywide-network.json"),
  g = buildGraph(net, read("public/geo/citywide-roads.geojson")),
  regions = read("public/geo/regions.geojson").features;
const rows = read("../docs/competition-upgrade/round2/cohort.json").rows.filter(
  (r: { variant: string }) => r.variant === "reference",
);
const arcs = new Map(g.arcs.map((a) => [a.id, a])),
  levels = [...new Set(g.arcs.map((a) => a.level))];
const rules = dailyRules(regions, {
  ...defaultDailyInput,
  date: rows[0].request.date,
});
const correction=process.argv.includes("--correction");
const out = correction?"../docs/algorithm-correction/evidence/":"../docs/algorithm-audit/evidence/";
const routes: Record<string, string[]> = {};
const records = [],
  baseRows = [],
  evtRows = [];
const variants = [
  "reference",
  "wait:0",
  ...[
    "driving",
    "fuelRate",
    "electricRate",
    "speed",
    "factor",
    "wait",
    "loadProxy",
  ].flatMap((k) => [-20, -10, 10, 20].map((v) => k + ":" + v)),
];
type ScenarioMetrics = {
  kg: number | null;
  km: number;
  seconds: number;
  usage: number | null;
  energy: string;
};
type Cohort = Array<Array<ScenarioMetrics | null>>;
const sensitivity = new Map<string, Cohort>(variants.map((v) => [v, []]));
for (const row of rows) {
  const q: Request = row.request;
  const legacy = planScenarios(g, q, rules, net.version),
    next = planScenarios(
      g,
      { ...q, searchVersion: correction?"event-label-v2":"event-v1" },
      rules,
      net.version,
    );
  function compact(r: typeof legacy) {
    return r.outcomes.map((o) => {
      const p = o.plan;
      if (p) routes[hash(p.edgeIds)] = p.edgeIds;
      return p
        ? {
            edgeHash: hash(p.edgeIds),
            kg: p.kg,
            km: p.distanceKm,
            seconds: p.driveS + p.waitS,
            depart: p.depart,
            arrive: p.arrive,
            energy: q.energy,
            usage: p.energy,
          }
        : null;
    });
  }
  baseRows.push(compact(legacy));
  evtRows.push(compact(next));
  for (const [i, o] of legacy.outcomes.entries()) {
    const ref = row.outcomes[i];
    assert.equal(!!o.plan, !ref.unavailable);
    if (o.plan)
      for (const [k, v] of Object.entries({
        km: o.plan.distanceKm,
        kg: o.plan.kg,
        driveS: o.plan.driveS,
        waitS: o.plan.waitS,
      }))
        assert.ok(Math.abs(v - ref[k]) < 1e-6);
  }
  records.push({
    task: row.task,
    input: q,
    baselineMethod: legacy.method,
    eventMethod: next.method,
    od: endpoints(q),
    baseline: baseRows.at(-1),
    event: evtRows.at(-1),
    eventWaits: next.searchScope.departureOffsetsSeconds.length,
    legacyWaits: legacy.searchScope.departureOffsetsSeconds.length,
    candidates: next.candidates,
    policyVersion: next.policyVersion,
    oldMs: legacy.searchMs,
    eventMs: next.searchMs,
    ...(correction ? {statuses: next.outcomes.map(o=>o.status)} : {}),
    failures: next.outcomes.map((o) => (o.plan ? null : o.reasons)),
  });
  const paths = legacy.outcomes.map(
    (o) => o.plan?.edgeIds.map((id) => arcs.get(id)!) ?? null,
  );
  for (const v of variants) {
    const [param, raw] = v.split(":"),
      mult = 1 + (Number(raw) || 0) / 100;
    const speedScale = param === "speed" ? mult : 1;
    // Wait reference for the one-factor experiment is a nonzero scenario, not the archived engine-off assumption.
    const idle =
      param === "wait" ? (q.energy === "fuel" ? 2 : 4) * mult : q.idleRate;
    const rate =
      q.baseRate *
      (param === "driving" ||
      param === "loadProxy" ||
      (param === "fuelRate" && q.energy === "fuel") ||
      (param === "electricRate" && q.energy === "electric")
        ? mult
        : 1);
    const config: AccountingProfile = {
      id: "class-road-speed-audit-v1",
      speeds: {},
      rates: [],
      idlePerHour: idle,
      factor: {
        kgPerUnit: q.carbonFactor * (param === "factor" ? mult : 1),
        year: 2026,
        geography: "武汉合成情景",
        source: "竞赛参考假设，非本地官方年度因子",
        gas: "CO2",
      },
    };
    for (const road of levels) {
      const speed = estimatedRoadSpeed(road) * speedScale;
      config.speeds[road] = [{ end: 86400, speedKmh: speed }];
      config.rates.push({
        road,
        energy: q.energy,
        vehicleClass: q.vehicleClass,
        minKmh: Math.floor(speed),
        maxKmh: Math.floor(speed) + 1,
        per100km: rate * (1 + q.speedPenalty * (speed - 35) ** 2),
      });
    }
    const outcome = legacy.outcomes.map((o, i) => {
      const p = o.plan,
        path = paths[i];
      if (!p || !path) return null;
      const a = profileEstimate(
        path,
        q.vehicleClass,
        q.energy as "fuel" | "electric",
        p.depart,
        p.waitS,
        config,
      );
      if (a.arrive === undefined) throw Error("unexpected missing traversal");
      if (a.arrive > q.departure + q.deadline * 60) return null;
      if (param === "speed" && i > 0) {
        let t = p.depart;
        const uses = path.map((arc) => {
          const start = t;
          t +=
            (arc.meters * 3.6) / (estimatedRoadSpeed(arc.level) * speedScale);
          return { arc, start, end: t };
        });
        if (
          validateJourney(
            g,
            uses,
            {
              vehicleBodyType: "box",
              vehicleClass: q.vehicleClass,
              energyType: q.energy,
            },
            shanghaiOrigin(q.date),
            rules,
          ).length
        )
          return null;
      }
      if (v === "reference") assert.ok(Math.abs(a.kg! - p.kg) < 1e-6);
      return {
        kg: a.kg,
        km: p.distanceKm,
        seconds: a.arrive - q.departure,
        usage: a.energy,
        energy: q.energy,
      };
    });
    sensitivity.get(v)!.push(outcome);
  }
}
function summary(x: Cohort) {
  const total = x.length,
    complete = [0, 1, 2].map((i) => x.filter((r) => r[i]).length);
  return {
    total,
    complete,
    failed: complete.map((n) => total - n),
    paired: [0, 1].map((i) => {
      const common = x.flatMap((row) =>
        row[i] && row[i + 1] ? [[row[i]!, row[i + 1]!]] : [],
      );
      const accounted = common.filter(
        ([a, b]) => Number.isFinite(a.kg) && Number.isFinite(b.kg),
      );
      const diff = (
        arr: typeof common,
        k: "kg" | "seconds" | "km" | "usage",
      ) =>
        arr.length ? arr.reduce((n, [a, b]) => n + (b[k]! - a[k]!), 0) : null;
      return {
        common: common.length,
        accounted: accounted.length,
        shareOfCommon: common.length ? accounted.length / common.length : null,
        shareOfAll: accounted.length / total,
        kg: diff(accounted, "kg"),
        km: diff(common, "km"),
        seconds: diff(common, "seconds"),
        fuelL: diff(
          common.filter(
            ([a, b]) =>
              a.energy === "fuel" &&
              Number.isFinite(a.usage) &&
              Number.isFinite(b.usage),
          ),
          "usage",
        ),
        electricKwh: diff(
          common.filter(
            ([a, b]) =>
              a.energy === "electric" &&
              Number.isFinite(a.usage) &&
              Number.isFinite(b.usage),
          ),
          "usage",
        ),
      };
    }),
  };
}
const sensitivityOutput = Object.fromEntries(
  [...sensitivity].map(([k, x]) => [k, summary(x)]),
);
fs.writeFileSync(out + "routes.json", JSON.stringify(routes));
const comparison = read("../docs/user-terminology/after/comparison.json");
fs.writeFileSync(
  out + "experiment.json",
  JSON.stringify(
    {
      network: net.version,
      sourceSha256: net.sourceSha256,
      source: "synthetic_fixed_tasks",
      seed: null,
      taskHash: hash(rows.map((r: { request: Request }) => r.request)),
      model: "class-road-speed-audit-v1",
      policyGeometryHash: hash(rules[0].geometry),
      accountingAssumptions: {
        factorGeography: "武汉合成情景",
        factorYear: 2026,
        source: "竞赛参考参数，未经本地车队标定",
        gas: "CO2",
        waitControl: { fuelLPerHour: 2, electricKwhPerHour: 4 },
        speedReferenceKmh: 35,
      },
      legacy: summary(baseRows),
      event: summary(evtRows),
      sensitivity: sensitivityOutput,
      daily: comparison,
      records,
    },
    null,
    2,
  ),
);
console.log(
  "fixed tasks",
  records.length,
  "sensitivity cases",
  variants.length,
  "legacy/event",
  JSON.stringify([summary(baseRows), summary(evtRows)]),
);
