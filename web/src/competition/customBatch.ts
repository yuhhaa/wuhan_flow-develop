import {
  defaults,
  endpoints,
  pairs,
  validateRequest,
  type Request,
  type Experiment,
  type Plan,
} from "./planner";
import { searchMeaning, type SearchStatus } from "./noWaitSearch";
import { validatePolicy, type Policy } from "./customPolicy";
import { accountingCoverage } from "./accountingCoverage";
import { plannerPolicy } from "./presentation";
export const linkedPair = -1;
export interface BatchSpec {
  inheritedDailyPolicy?: boolean;
  policy: Policy;
  pairs: number[];
  classes: Request["vehicleClass"][];
  times: number[];
  base: Request;
}
export type Metrics = Pick<
  Plan,
  | "kg"
  | "distanceKm"
  | "driveS"
  | "waitS"
  | "waitEnergy"
  | "energy"
  | "depart"
  | "arrive"
>;
export type Row = {
  id: string;
  request: Request;
  outcomes: {
    status?: SearchStatus;
    plan: Metrics | null;
    reasons: string[];
    routeHash: string | null;
  }[];
};
export const statusLabels = {
  feasible: "成功完成",
  proved_infeasible: "约束范围内已证明不可行",
  unreachable_static: "当前有向路网不可达",
  timeout: "搜索超时，可行性未定",
  candidate_exhausted_unproven: "候选搜索未找到方案，仍可能可行",
  unknown: "未得到方案，原因未记录",
} as const;
export function outcomeStatus(outcome: Row["outcomes"][number]): keyof typeof statusLabels {
  if (outcome.plan) return "feasible";
  return outcome.status && outcome.status !== "feasible" && Object.hasOwn(statusLabels, outcome.status)
    ? outcome.status : "unknown";
}
export function statusBreakdown(rows: Row[]) {
  return [0, 1, 2].map(i => {
    const counts = { feasible: 0, proved_infeasible: 0, unreachable_static: 0, timeout: 0,
      candidate_exhausted_unproven: 0, unknown: 0 };
    for (const row of rows) counts[outcomeStatus(row.outcomes[i])]++;
    return counts;
  });
}
export const referenceSpec = (policy: Policy, date: string): BatchSpec => ({
  policy,
  pairs: [0, 3],
  classes: ["medium"],
  times: [67500, 69000],
  base: { ...defaults, date },
});
export function batchFromRequest(q: Request): BatchSpec {
  validateRequest(q);
  return {
    policy: plannerPolicy(q), pairs: [q.origin || q.destination ? linkedPair : q.pair],
    classes: [q.vehicleClass], times: [q.departure], base: {...q,customPolicy:undefined},
    ...(!q.customPolicy ? {inheritedDailyPolicy:true} : {}),
  };
}
export function tasks(s: BatchSpec) {
  validatePolicy(s.policy);
  const daily = s.inheritedDailyPolicy && JSON.stringify(s.policy) === JSON.stringify(plannerPolicy({...s.base,customPolicy:undefined}));
  if (
    !s.pairs.length ||
    s.pairs.some((i) => i === linkedPair ? !s.base.origin && !s.base.destination : !Number.isInteger(i) || !pairs[i]) ||
    !s.classes.length ||
    s.classes.some((c) => !["light", "medium", "heavy", "unknown"].includes(c)) ||
    !s.times.length ||
    s.times.some((t) => !Number.isInteger(t) || t < 0 || t >= 86400) ||
    [s.times, s.pairs, s.classes].some(
      (a) => new Set<unknown>(a).size !== a.length,
    ) ||
    s.times.length * s.pairs.length * s.classes.length > 96
  )
    throw Error("请选择 1–96 个不重复的 OD、车型和发车组合");
  const out: Request[] = [];
  const seen = new Set<string>();
  for (const pair of s.pairs)
    for (const vehicleClass of s.classes)
      for (const departure of s.times) {
        const q = {
          ...s.base,
          origin: pair === linkedPair ? s.base.origin : undefined,
          destination: pair === linkedPair ? s.base.destination : undefined,
          pair: pair === linkedPair ? s.base.pair : pair,
          vehicleClass,
          departure,
          customPolicy: daily ? undefined : s.policy,
        };
        validateRequest(q);
        const {origin,destination} = endpoints(q);
        const key=JSON.stringify([origin,destination,vehicleClass,departure]);
        if(seen.has(key)) throw Error("规划页起终点与已选运输任务重复，请保留其中一项");
        seen.add(key);
        validateRequest({ ...q, baseRate: q.baseRate * 1.2 });
        out.push(q);
      }
  return out;
}
export function paired(rows: Row[], from: number, to: number) {
  const diffs = rows.flatMap((row) => {
    const a = row.outcomes[from].plan,
      b = row.outcomes[to].plan;
    return a && b
      ? [
          {
            kg: b.kg - a.kg,
            km: b.distanceKm - a.distanceKm,
            elapsed: b.driveS + b.waitS - a.driveS - a.waitS,
            wait: b.waitS - a.waitS,
            waitEnergy: b.waitEnergy - a.waitEnergy,
            energy: b.energy - a.energy,
          },
        ]
      : [];
  });
  return {
    n: diffs.length,
    totals: diffs.length
      ? diffs.reduce((a, b) => ({
          kg: a.kg + b.kg,
          km: a.km + b.km,
          elapsed: a.elapsed + b.elapsed,
          wait: a.wait + b.wait,
          waitEnergy: a.waitEnergy + b.waitEnergy,
          energy: a.energy + b.energy,
        }))
      : null,
  };
}
export function summarize(rows: Row[]) {
  const extended = rows[0]?.request.searchVersion === "event-label-v3";
  return {
    tasks: rows.length,
    completed: [0, 1, 2].map(
      (i) => rows.filter((r) => r.outcomes[i].plan).length,
    ),
    policy: paired(rows, 0, 1),
    optimization: paired(rows, 1, 2),
    ...(extended ? {
      statusCounts: statusBreakdown(rows),
      coverage: [0,1].map(i => accountingCoverage(rows.map(r=>r.outcomes.map(o=>o.plan)),i,i+1)),
    } : {}),
  };
}
export async function compact(
  result: Experiment,
  hash: (x: unknown) => Promise<string>,
): Promise<Row> {
  const q = result.request;
  return {
    id: [q.origin || q.destination ? [q.pair,q.origin ?? "",q.destination ?? ""].join(":") : q.pair, q.vehicleClass, q.energy, q.departure].join("/"),
    request: q,
    outcomes: await Promise.all(
      result.outcomes.map(async (o) => {
        if (!o.plan)
          return {
            plan: null,
            ...((q.searchVersion==="event-label-v2" || q.searchVersion==="event-label-v3") ? {status:o.status} : {}),
            reasons: (q.searchVersion==="event-label-v2" || q.searchVersion==="event-label-v3")?[searchMeaning[o.status],...o.reasons]:o.reasons.length
              ? o.reasons
              : ["当前候选路网未找到连通路径"],
            routeHash: null,
          };
        const {
          kg,
          distanceKm,
          driveS,
          waitS,
          waitEnergy,
          energy,
          depart,
          arrive,
        } = o.plan;
        return {
          plan: {
            kg,
            distanceKm,
            driveS,
            waitS,
            waitEnergy,
            energy,
            depart,
            arrive,
          },
          reasons: [],
          routeHash: await hash(o.plan.edgeIds),
        };
      }),
    ),
  };
}
export interface BatchResult {
  schema: "wuhan-custom-batch-v1";
  spec: BatchSpec;
  policyVersion: string;
  model: string;
  network: string;
  networkSource: string;
  regionSource: string;
  variants: {
    label: string;
    rows: Row[];
    summary: ReturnType<typeof summarize>;
  }[];
  fingerprint: string;
  overlaps: string[];
}
