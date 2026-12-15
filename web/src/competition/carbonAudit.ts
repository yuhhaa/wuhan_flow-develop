import type { Request } from "./planner";
import type { Assessment } from "./assessment";
import { outcomeStatus, statusLabels, type BatchResult } from "./customBatch";
import { csvCell } from "./download";

export const auditRule = "wuhan-planner-carbon-audit-v1";
const valid = (x: unknown): x is number =>
  typeof x === "number" && Number.isFinite(x) && x >= 0;
const value = (x: unknown) => (valid(x) ? x : null);
const close = (a: number, b: number) =>
  Math.abs(a - b) <= 1e-8 * Math.max(1, Math.abs(a), Math.abs(b));
type Nullable = number | null;
type Measurement = {
  km: Nullable;
  driveS: Nullable;
  waitS: Nullable;
  energy: Nullable;
  kg: Nullable;
  waitEnergy: Nullable;
  routeHash: string | null;
  status: string;
  completed: boolean;
};
type Task = { id: string; request: Request; outcomes: Measurement[] };
type Context = {
  source: string;
  experiment: string;
  variant: string;
  model: string;
  network: string;
  provenance: object;
};
const ids = ["S0", "S1", "S2"] as const;
const pairings = [
  [0, 1],
  [1, 2],
  [0, 2],
] as const;

export function archiveInput(report: Assessment, variant: string) {
  const group = report.variants[variant];
  return {
    context: {
      source: "固定合成任务归档",
      experiment: Object.values(report.sourceSha256).join("/"),
      variant: group.label,
      model: report.model,
      network: report.network,
      provenance: {
        sourceSha256: report.sourceSha256,
        variant,
        pairs: report.pairs,
      },
    },
    tasks: Object.entries(group.tasks).map(([id, t]) => ({
      id,
      request: t.request,
      outcomes: t.outcomes.map((p) => ({
        km: value(p?.km),
        driveS: value(p?.driveS),
        waitS: value(p?.waitS),
        energy: value(
          t.request.energy === "electric"
            ? p?.electricKwh
            : t.request.energy === "fuel"
              ? p?.fuelL
              : null,
        ),
        kg: value(p?.kg),
        waitEnergy:
          p && valid(p.waitS) && valid(t.request.idleRate)
            ? (p.waitS * t.request.idleRate) / 3600
            : null,
        routeHash: null,
        status: p ? "已完成" : "归档未记录失败原因",
        completed: !!p,
      })),
    })),
  };
}
export function batchInput(batch: BatchResult, variant: number) {
  const group = batch.variants[variant];
  return {
    context: {
      source: "自定义合成运输实验",
      experiment: batch.fingerprint,
      variant: group.label,
      model: batch.model,
      network: batch.network,
      provenance: {
        spec: batch.spec,
        policyVersion: batch.policyVersion,
        networkSource: batch.networkSource,
        regionSource: batch.regionSource,
      },
    },
    tasks: group.rows.map((row) => ({
      id: row.id,
      request: row.request,
      outcomes: row.outcomes.map((o) => ({
        km: value(o.plan?.distanceKm),
        driveS: value(o.plan?.driveS),
        waitS: value(o.plan?.waitS),
        energy: value(o.plan?.energy),
        kg: value(o.plan?.kg),
        waitEnergy: value(o.plan?.waitEnergy),
        routeHash: o.routeHash,
        completed: !!o.plan,
        status: [statusLabels[outcomeStatus(o)], ...o.reasons].join(" / "),
      })),
    })),
  };
}
function exclusion(q: Request, p: Measurement, unit: string | null) {
  if (!p.completed) return p.status;
  if (!unit) return "能源单位未知";
  if (!valid(q.carbonFactor)) return "缺少有效排放因子";
  if (!valid(p.energy)) return "缺少能耗";
  if (!valid(q.baseRate) || !valid(q.idleRate) || !valid(q.speedPenalty))
    return "缺少参考能耗参数";
  if (!valid(p.km) || !valid(p.driveS) || !valid(p.waitS))
    return "缺少行程里程或时间";
  if (!valid(p.kg)) return "缺少原始排放结果";
  return close(p.energy * q.carbonFactor, p.kg)
    ? ""
    : "原始排放与能耗乘因子不符，待核验";
}
function entry(task: Task, p: Measurement, index: number, context: Context) {
  const q = task.request,
    factor = value(q.carbonFactor),
    energy = value(p.energy),
    reportedKg = value(p.kg);
  const unit =
    q.energy === "fuel" ? "L" : q.energy === "electric" ? "kWh" : null;
  const reason = exclusion(q, p, unit);
  const kg = reason ? null : reportedKg;
  const knownModel =
    /^competition-finite-plans-v2(?:-(?:custom-time-v1|event-v1|event-label-v[23]))?$/.test(
      context.model,
    );
  let distanceKg: Nullable = null,
    speedMixKg: Nullable = null,
    waitKg: Nullable = null;
  if (
    kg !== null &&
    energy !== null &&
    factor !== null &&
    knownModel &&
    valid(p.km) &&
    valid(q.baseRate) &&
    valid(q.speedPenalty) &&
    valid(q.idleRate) &&
    valid(p.waitS) &&
    valid(p.waitEnergy) &&
    close(p.waitEnergy, (p.waitS * q.idleRate) / 3600) &&
    p.waitEnergy <= energy + 1e-9 &&
    (energy - p.waitEnergy >= (p.km * q.baseRate) / 100 ||
      close(energy - p.waitEnergy, (p.km * q.baseRate) / 100))
  ) {
    distanceKg = ((p.km * q.baseRate) / 100) * factor;
    waitKg = p.waitEnergy * factor;
    // Algebraic remainder of the known edge-speed multiplier; keep full numeric precision.
    speedMixKg = (energy - p.waitEnergy) * factor - distanceKg;
  }
  return {
    taskId: task.id,
    scenario: ids[index],
    completed: p.completed,
    status: p.status,
    accounting: kg === null ? "排除" : "已核算",
    reason,
    vehicleClass: q.vehicleClass,
    energyType: q.energy,
    km: p.km,
    driveS: p.driveS,
    waitS: p.waitS,
    energy,
    unit,
    reportedKg,
    kg,
    factor,
    factorUnit: unit ? "kg CO₂/" + unit : null,
    baseRate: value(q.baseRate),
    idleRate: value(q.idleRate),
    speedPenalty: value(q.speedPenalty),
    departureRequestedS: q.departure,
    departureS: valid(p.waitS) ? q.departure + p.waitS : null,
    waitEnergy: p.waitEnergy,
    routeHash: p.routeHash,
    distanceKg,
    speedMixKg,
    waitKg,
    attributionStatus: distanceKg === null ? "分项依据不足" : "模型内可对账",
    rule: auditRule,
    factorSource: "运输请求 carbonFactor · 参考假设",
    factorVersion: context.variant + " / " + context.experiment,
  };
}
function total(numbers: Nullable[]) {
  if (!numbers.length || numbers.some((n) => n === null)) return null;
  return (numbers as number[]).reduce((a, b) => a + b, 0);
}
const rate = (a: number, b: number) => (b ? a / b : null);

export function carbonAudit(
  { context, tasks }: { context: Context; tasks: Task[] },
  classFilter = "all",
) {
  const selected = tasks.filter(
    (t) => classFilter === "all" || t.request.vehicleClass === classFilter,
  );
  const groups = selected.map((task) =>
    task.outcomes.map((o, i) => entry(task, o, i, context)),
  );
  const ledger = groups.flat();
  const scenarios = ids.map((scenario) => {
    const rows = ledger.filter((r) => r.scenario === scenario),
      done = rows.filter((r) => r.completed),
      accounted = done.filter((r) => r.kg !== null);
    const energy = (unit: string) =>
      total(done.filter((r) => r.unit === unit).map((r) => r.energy));
    return {
      scenario,
      demand: rows.length,
      completed: done.length,
      accounted: accounted.length,
      completionRate: rate(done.length, rows.length),
      coverage: rate(accounted.length, rows.length),
      coverageOfCompleted: rate(accounted.length, done.length),
      km: total(done.map((r) => r.km)),
      driveS: total(done.map((r) => r.driveS)),
      waitS: total(done.map((r) => r.waitS)),
      fuelL: energy("L"),
      electricKwh: energy("kWh"),
      kg: total(accounted.map((r) => r.kg)),
    };
  });
  const comparisons = pairings.map(([a, b]) => {
    const common = groups.filter((row) => row[a].completed && row[b].completed);
    const counted = common.filter(
      (row) => row[a].kg !== null && row[b].kg !== null,
    );
    const baselineKg = total(counted.map((row) => row[a].kg)),
      candidateKg = total(counted.map((row) => row[b].kg));
    const reductionKg =
      baselineKg === null || candidateKg === null
        ? null
        : baselineKg - candidateKg;
    const delta = (key: "km" | "driveS" | "waitS") =>
      total(
        common.map((row) => {
          const x = row[a][key],
            y = row[b][key];
          return x === null || y === null ? null : y - x;
        }),
      );
    const contribution = (key: "distanceKg" | "speedMixKg" | "waitKg") =>
      total(
        counted.map((row) => {
          const x = row[a][key],
            y = row[b][key];
          return x === null || y === null ? null : x - y;
        }),
      );
    const distanceKg = contribution("distanceKg"),
      speedMixKg = contribution("speedMixKg"),
      waitKg = contribution("waitKg");
    return {
      pair: ids[b] + "−" + ids[a],
      baseline: ids[a],
      candidate: ids[b],
      demand: selected.length,
      common: common.length,
      accounted: counted.length,
      coverage: rate(counted.length, selected.length),
      coverageOfCommon: rate(counted.length, common.length),
      baselineKg,
      candidateKg,
      reductionKg,
      reductionRate:
        baselineKg && reductionKg !== null ? reductionKg / baselineKg : null,
      rateReason:
        baselineKg === 0
          ? "基准合计为零"
          : !counted.length
            ? "无双侧可核算任务"
            : "",
      kmChange: delta("km"),
      driveChangeS: delta("driveS"),
      waitChangeS: delta("waitS"),
      distanceKg,
      speedMixKg,
      waitKg,
      attributed: counted.filter(
        (row) => row[a].distanceKg !== null && row[b].distanceKg !== null,
      ).length,
    };
  });
  return {
    rule: auditRule,
    ...context,
    classFilter,
    sourceTasks: tasks.length,
    units: {
      kg: "kg CO₂",
      km: "km",
      driveS: "s",
      waitS: "s",
      fuelL: "L",
      electricKwh: "kWh",
    },
    directions: {
      reduction: "基准排放减方案排放；正值减少",
      activity: "方案减基准",
      coverage: "可核算任务 / 筛选后的全部需求",
      pairRate: "减少量 / 同批双侧可核算任务基准合计",
    },
    requests: selected.map((t) => ({ taskId: t.id, request: t.request })),
    scenarios,
    comparisons,
    ledger,
  };
}
export type CarbonAudit = ReturnType<typeof carbonAudit>;

export function auditCsv(audit: CarbonAudit) {
  const { requests, scenarios, comparisons, ledger, ...metadata } = audit;
  const rows: unknown[][] = [["section", "id", "field", "value"]];
  const append = (section: string, id: string, record: object) => {
    for (const [field, v] of Object.entries(record)) {
      if (v === undefined) continue; // JSON omits optional request fields.
      rows.push([
        section,
        id,
        field,
        v !== null && typeof v === "object" ? JSON.stringify(v) : v,
      ]);
    }
  };
  append("experiment", audit.variant, metadata);
  for (const r of requests) append("request", r.taskId, r.request);
  for (const s of scenarios) append("scenario", s.scenario, s);
  for (const p of comparisons) append("comparison", p.pair, p);
  for (const e of ledger) append("entry", e.taskId + "/" + e.scenario, e);
  return "\uFEFF" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
}
