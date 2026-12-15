import type { Arc, Graph } from "../demo/DemoOdSchedule";
import { estimatedRoadSpeed } from "../od/router";
import { cachedInterior, type JourneyRule } from "../simulation/policy";
import type { Plan, Request } from "./planner";

type Interval = [number, number];
const day = 86400;

// Build calendar intervals in Shanghai seconds from the request date. This
// verifier does not call the searcher's point-in-time or edge admissibility test.
function calendar(rule: JourneyRule, q: Request, arrival: number): Interval[] {
  const origin = Date.parse(q.date + "T00:00:00Z");
  const intervals: Interval[] = [];
  const onDay = (n: number) => {
    const date = new Date(origin + n * day * 1000);
    const iso = date.toISOString().slice(0, 10);
    return (
      iso >= rule.effectiveFrom &&
      iso <= rule.effectiveTo &&
      (!("coverage" in rule) || rule.weekdays.includes(date.getUTCDay()))
    );
  };
  const last = Math.floor(arrival / day) + 1;
  for (let n = -2; n <= last; n++) {
    const base = n * day;
    for (const [a, b] of rule.prohibitedTimeWindows) {
      if (a < b) {
        if (onDay(n)) intervals.push([base + a, base + b]);
      } else {
        if (onDay(n)) intervals.push([base + a, base + day]);
        const openingDay = "coverage" in rule || !!q.searchVersion;
        if (onDay(openingDay ? n : n + 1) && b > 0)
          intervals.push([base + day, base + day + b]);
      }
    }
    if (rule.allowedTimeWindows.length && onDay(n)) {
      const cuts = [
        ...new Set([0, day, ...rule.allowedTimeWindows.flat()]),
      ].sort((a, b) => a - b);
      for (let i = 1; i < cuts.length; i++) {
        const t = (cuts[i - 1] + cuts[i]) / 2;
        if (
          !rule.allowedTimeWindows.some(([a, b]) =>
            a < b ? t >= a && t < b : t >= a || t < b,
          )
        )
          intervals.push([base + cuts[i - 1], base + cuts[i]]);
      }
    }
  }
  const closed: Interval[] = [];
  for (const [start, end] of intervals.sort((a, b) => a[0] - b[0])) {
    const effectiveEnd = end + (q.releaseMarginS ?? 0),
      prev = closed.at(-1);
    if (prev && start <= prev[1]) prev[1] = Math.max(prev[1], effectiveEnd);
    else closed.push([start, effectiveEnd]);
  }
  return closed;
}
const graphIndex = new WeakMap<Graph, Map<string, Arc>>();
export function certifyRoute(
  graph: Graph,
  plan: Plan,
  q: Request,
  rules: JourneyRule[],
  origin: string,
  destination: string,
) {
  const errors: string[] = [];
  const edges: {
    id: string;
    road: string;
    enter: number;
    leave: number;
    decision: string;
    zones: {
      rule: string;
      zone: string;
      fraction: Interval;
      enter: number;
      leave: number;
      decision: string;
    }[];
  }[] = [];
  const latest = q.departure + q.deadline * 60;
  if (
    !Number.isFinite(plan.arrive) ||
    plan.arrive > latest ||
    !(plan.arrive > plan.depart) ||
    plan.depart < q.departure ||
    plan.depart > q.departure + q.window * 60 ||
    plan.depart - q.departure !== plan.waitS
  )
    errors.push("起点等待或到达时限不符");
  const policies = rules.map((rule) => ({
    rule: rule.policyId,
    zone: rule.zoneId,
    mode: rule.roadRestriction,
    prohibited: rule.prohibitedTimeWindows,
    allowed: rule.allowedTimeWindows,
    closed: calendar(rule, q, latest),
    margin: q.releaseMarginS ?? 0,
    exempt: rule.exceptions.includes(q.energy),
    applies:
      rule.vehicleClass.includes(q.vehicleClass) &&
      rule.energyType.includes(q.energy) &&
      rule.vehicleBodyType.includes("box"),
  }));
  let index = graphIndex.get(graph);
  if (!index) {
    index = new Map(graph.arcs.map((a) => [a.id, a]));
    graphIndex.set(graph, index);
  }
  const eq = (p: number[] | undefined, b: number[]) =>
    p?.length === b.length && p.every((x, i) => Math.abs(x - b[i]) < 1e-12);
  const covered = (r: JourneyRule, a: Arc) =>
    "coverage" in r ? (r.coverage.get(a.id) ?? []) : cachedInterior(r, a);
  if (
    !plan.edgeIds.length ||
    plan.timestamps.length !== plan.edgeIds.length + 1 ||
    plan.path.length !== plan.timestamps.length ||
    plan.depart !== plan.timestamps[0] ||
    plan.arrive !== plan.timestamps.at(-1)
  )
    errors.push("路线几何或通行时刻数量不一致");
  let previous: Arc | undefined;
  for (const [i, id] of plan.edgeIds.entries()) {
    const arc = index.get(id),
      enter = plan.timestamps[i],
      leave = plan.timestamps[i + 1];
    if (!arc) {
      errors.push("未登记有向边 " + id);
      break;
    }
    const row: (typeof edges)[number] = {
      id,
      road: arc.way,
      enter,
      leave,
      decision: "通过",
      zones: [],
    };
    if (
      !eq(plan.path[i], arc.a) ||
      !eq(plan.path[i + 1], arc.b) ||
      (previous?.to ?? origin) !== arc.from ||
      !graph.allowed(previous, arc) ||
      !(leave > enter) ||
      Math.abs(
        leave - enter - (arc.meters * 3.6) / estimatedRoadSpeed(arc.level),
      ) > 1e-7
    ) {
      errors.push(id + " 的几何、方向、转向或通行时刻不符");
      row.decision = "验证失败";
    }
    for (const [j, r] of rules.entries()) {
      const policy = policies[j];
      for (const [lo, hi] of covered(r, arc)) {
        const start = enter + (leave - enter) * lo,
          end = enter + (leave - enter) * hi;
        const continuation =
          r.roadRestriction === "entry" &&
          lo === 0 &&
          previous &&
          !r.excludedRoadIds.includes(previous.way) &&
          covered(r, previous).some(([, v]) => v === 1);
        const decision = r.excludedRoadIds.includes(arc.way)
          ? "道路排除"
          : policy.exempt
            ? "车辆豁免"
            : !policy.applies
              ? "车型或能源不适用"
              : continuation
                ? "区内延续"
                : policy.closed.some(([a, b]) =>
                      r.roadRestriction === "entry"
                        ? a <= start && start < b
                        : start < b && end > a,
                    )
                  ? "违反禁令"
                  : "放行时段";
        row.zones.push({
          rule: r.policyId,
          zone: r.zoneId,
          fraction: [lo, hi],
          enter: start,
          leave: end,
          decision,
        });
        if (decision === "违反禁令") {
          row.decision = decision;
          errors.push(id + " / " + r.policyId + " 复核发现禁行冲突");
        }
      }
    }
    if (!row.zones.length && row.decision === "通过")
      row.decision = rules.length ? "未进入约束范围" : "无启用约束";
    edges.push(row);
    previous = arc;
  }
  if (previous?.to !== destination) errors.push("终点不一致");
  return { policies, edges, errors };
}
