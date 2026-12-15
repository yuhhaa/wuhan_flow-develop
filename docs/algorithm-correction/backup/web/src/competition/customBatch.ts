import {
  defaults,
  pairs,
  validateRequest,
  type Request,
  type Experiment,
  type Plan,
} from "./planner";
import { validatePolicy, type Policy } from "./customPolicy";
export interface BatchSpec {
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
    plan: Metrics | null;
    reasons: string[];
    routeHash: string | null;
  }[];
};
export const referenceSpec = (policy: Policy, date: string): BatchSpec => ({
  policy,
  pairs: [0, 3],
  classes: ["medium"],
  times: [67500, 69000],
  base: { ...defaults, date },
});
export function tasks(s: BatchSpec) {
  validatePolicy(s.policy);
  if (
    !s.pairs.length ||
    s.pairs.some((i) => !Number.isInteger(i) || !pairs[i]) ||
    !s.classes.length ||
    s.classes.some((c) => !["light", "medium", "heavy"].includes(c)) ||
    !s.times.length ||
    s.times.some((t) => !Number.isInteger(t) || t < 0 || t >= 86400) ||
    [s.times, s.pairs, s.classes].some(
      (a) => new Set<unknown>(a).size !== a.length,
    ) ||
    s.times.length * s.pairs.length * s.classes.length > 96
  )
    throw Error("请选择 1–96 个不重复的 OD、车型和发车组合");
  const out: Request[] = [];
  for (const pair of s.pairs)
    for (const vehicleClass of s.classes)
      for (const departure of s.times) {
        const q = {
          ...s.base,
          origin: undefined,
          destination: undefined,
          pair,
          vehicleClass,
          departure,
          customPolicy: s.policy,
        };
        validateRequest(q);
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
  return {
    tasks: rows.length,
    completed: [0, 1, 2].map(
      (i) => rows.filter((r) => r.outcomes[i].plan).length,
    ),
    policy: paired(rows, 0, 1),
    optimization: paired(rows, 1, 2),
  };
}
export async function compact(
  result: Experiment,
  hash: (x: unknown) => Promise<string>,
): Promise<Row> {
  const q = result.request;
  return {
    id: [q.pair, q.vehicleClass, q.energy, q.departure].join("/"),
    request: q,
    outcomes: await Promise.all(
      result.outcomes.map(async (o) => {
        if (!o.plan)
          return {
            plan: null,
            reasons: o.reasons.length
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
