import type { RegionFeature } from "../contracts";
import type { Graph, RoutingNetwork } from "../demo/DemoOdSchedule";
import { interiorIntervals, type IndexedRule } from "../simulation/policy";

export const policySchema = "wuhan-hypothesis-v1";
export const storageKey = "wuhan-flow.hypothetical-policy.v1";
export type Rule = {
  id: string;
  enabled: boolean;
  scope: "region" | "way";
  target: string;
  direction: "both" | "forward" | "reverse";
  from: string;
  to: string;
  weekdays: number[];
  start: number;
  end: number;
  classes: ("light" | "medium" | "heavy")[];
  energies: ("fuel" | "electric")[];
  access: "entry" | "occupancy";
};
export interface Policy {
  schema: typeof policySchema;
  rules: Rule[];
}
export function defaultPolicy(date: string): Policy {
  return {
    schema: policySchema,
    rules: [
      {
        id: "R1",
        enabled: true,
        scope: "region",
        target: "LT-01",
        direction: "both",
        from: date,
        to: date,
        weekdays: [1, 2, 3, 4, 5, 6, 0],
        start: 420,
        end: 1140,
        classes: ["light", "medium", "heavy"],
        energies: ["fuel"],
        access: "occupancy",
      },
    ],
  };
}
function validDate(v: string) {
  const ms = Date.parse(v + "T00:00:00Z");
  return (
    /^\d{4}-\d\d-\d\d$/.test(v) &&
    Number.isFinite(ms) &&
    new Date(ms).toISOString().slice(0, 10) === v
  );
}
function subset<T>(list: T[], options: T[]) {
  return (
    Array.isArray(list) &&
    list.length > 0 &&
    new Set(list).size === list.length &&
    list.every((x) => options.includes(x))
  );
}
export function validatePolicy(p: Policy) {
  if (
    !p ||
    p.schema !== policySchema ||
    !Array.isArray(p.rules) ||
    p.rules.length > 12
  )
    throw Error("假设政策格式无效，最多支持 12 条规则");
  const ids = new Set<string>();
  for (const r of p.rules) {
    if (
      !r ||
      typeof r.id !== "string" ||
      !/^[-\w]{1,32}$/.test(r.id) ||
      ids.has(r.id)
    )
      throw Error("规则标识无效或重复");
    ids.add(r.id);
    if (
      typeof r.enabled !== "boolean" ||
      !["region", "way"].includes(r.scope) ||
      typeof r.target !== "string" ||
      !(r.scope === "way" ? /^osm-\d+$/ : /^[A-Z]+-\d+$/).test(r.target) ||
      !["both", "forward", "reverse"].includes(r.direction) ||
      (r.scope === "region" && r.direction !== "both") ||
      !["entry", "occupancy"].includes(r.access) ||
      !validDate(r.from) ||
      !validDate(r.to) ||
      r.from > r.to ||
      !subset(r.weekdays, [0, 1, 2, 3, 4, 5, 6]) ||
      !subset(r.classes, ["light", "medium", "heavy"]) ||
      !subset(r.energies, ["fuel", "electric"]) ||
      !Number.isInteger(r.start) ||
      !Number.isInteger(r.end) ||
      r.start < 0 ||
      r.start >= 1440 ||
      r.end < 0 ||
      r.end > 1440 ||
      r.start === r.end
    )
      throw Error(r.id + " 的范围、日期、时段或车辆选择无效");
  }
}
export async function fingerprint(data: unknown) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify(data)),
  );
  return Array.from(new Uint8Array(bytes), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
}
function schedulesOverlap(a: Rule, b: Rule) {
  const start = (r: Rule) => Date.parse(r.from + "T00:00:00Z") / 86400000;
  const end = (r: Rule) => Date.parse(r.to + "T00:00:00Z") / 86400000;
  for (const shift of [-1, 0, 1]) {
    const lo = Math.max(start(a), start(b) - shift),
      hi = Math.min(end(a), end(b) - shift);
    const bStart = shift * 1440 + b.start,
      bEnd = shift * 1440 + b.end + (b.end < b.start ? 1440 : 0);
    if (
      Math.min(a.end + (a.end < a.start ? 1440 : 0), bEnd) <=
      Math.max(a.start, bStart)
    )
      continue;
    for (let d = lo; d <= Math.min(hi, lo + 6); d++)
      if (
        a.weekdays.includes(new Date(d * 86400000).getUTCDay()) &&
        b.weekdays.includes(new Date((d + shift) * 86400000).getUTCDay())
      )
        return true;
  }
  return false;
}
export function compilePolicy(
  p: Policy,
  graph: Graph,
  net: RoutingNetwork,
  regions: RegionFeature[],
  revision: string,
) {
  validatePolicy(p);
  const ways = new Map(net.ways.map((w) => [w.id, w.tags]));
  const active = p.rules.filter((r) => r.enabled);
  const segments = new Map<string, number[][]>();
  const rules: IndexedRule[] = active.map((r) => {
    const geometry = regions.find(
      (f) => f.properties.code === r.target,
    )?.geometry;
    if (
      r.scope === "region" &&
      geometry?.type !== "Polygon" &&
      geometry?.type !== "MultiPolygon"
    )
      throw Error(r.id + " 缺少已登记面几何");
    if (r.scope === "way" && !ways.has(r.target))
      throw Error(r.id + " 道路未登记于本版路网");
    const poly =
      r.scope === "region" &&
      (geometry?.type === "Polygon" || geometry?.type === "MultiPolygon")
        ? geometry
        : null;
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    if (poly)
      for (const point of poly.type === "Polygon"
        ? poly.coordinates.flat()
        : poly.coordinates.flat(2)) {
        box[0] = Math.min(box[0], point[0]);
        box[1] = Math.min(box[1], point[1]);
        box[2] = Math.max(box[2], point[0]);
        box[3] = Math.max(box[3], point[1]);
      }
    const coverage: IndexedRule["coverage"] = new Map();
    for (const a of graph.arcs) {
      let spans: [number, number][];
      if (poly) {
        if (
          Math.max(a.a[0], a.b[0]) < box[0] ||
          Math.min(a.a[0], a.b[0]) > box[2] ||
          Math.max(a.a[1], a.b[1]) < box[1] ||
          Math.min(a.a[1], a.b[1]) > box[3]
        )
          continue;
        const tags = ways.get(a.way);
        if (
          !tags ||
          (tags.layer && tags.layer !== "0") ||
          (tags.level && tags.level !== "0") ||
          (tags.bridge && tags.bridge !== "no") ||
          (tags.tunnel && tags.tunnel !== "no")
        )
          continue;
        spans = interiorIntervals(a.a, a.b, poly);
      } else {
        if (
          a.way !== r.target ||
          (r.direction !== "both" && (r.direction === "reverse") !== a.reverse)
        )
          continue;
        spans = [[0, 1]];
      }
      if (!spans.length) continue;
      coverage.set(a.id, spans);
      for (const [lo, hi] of spans) {
        const line = [lo, hi].map((t) => [
          a.a[0] + (a.b[0] - a.a[0]) * t,
          a.a[1] + (a.b[1] - a.a[1]) * t,
        ]);
        segments.set(
          [
            a.way,
            ...line.map((pt) => pt.map((n) => n.toFixed(8)).join(",")).sort(),
          ].join("/"),
          line,
        );
      }
    }
    if (!coverage.size)
      throw Error(r.id + " 在所选层级或方向没有已登记可路由道路");
    return {
      policyId: r.id,
      policyVersion: revision,
      zoneId: r.target,
      weekdays: r.weekdays,
      coverage,
      effectiveFrom: r.from,
      effectiveTo: r.to,
      roadRestriction: r.access,
      vehicleClass: r.classes,
      energyType: r.energies,
      vehicleBodyType: ["box"],
      allowedTimeWindows: [],
      prohibitedTimeWindows: [[r.start * 60, r.end * 60]],
      exceptions: [],
      excludedRoadIds: [],
      sourceReference: "用户假设政策",
      verificationStatus: "demo_assumption",
    };
  });
  const overlaps: string[] = [];
  for (let i = 0; i < active.length; i++)
    for (let j = 0; j < i; j++) {
      const a = active[i],
        b = active[j];
      if (
        a.classes.some((c) => b.classes.includes(c)) &&
        a.energies.some((e) => b.energies.includes(e)) &&
        schedulesOverlap(a, b) &&
        [...rules[i].coverage].some(([id, spans]) =>
          spans.some(([x, y]) =>
            rules[j].coverage
              .get(id)
              ?.some(([v, w]) => Math.max(x, v) < Math.min(y, w)),
          ),
        )
      )
        overlaps.push(a.id + " 与 " + b.id + " 重叠，任一禁令命中即限制");
    }
  return { rules, overlaps, lines: [...segments.values()] };
}
