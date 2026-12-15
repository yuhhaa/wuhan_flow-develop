import {visitNoWaitPaths,type SearchStatus} from "./noWaitSearch";
import {candidateDepartures} from "./departureEvents";
import { certifyRoute } from "./routeCertificate";
import { validatePolicy, type Policy } from "./customPolicy";
import type { Arc, Graph } from "../demo/DemoOdSchedule";
import { searchGraph } from "../demo/DemoOdSchedule";
import { pathKm } from "../emissions/DemoEmissionProvider";
import { estimatedRoadSpeed, maxReferenceSpeed, lowerBoundSeconds } from "../od/router";
import { shanghaiOrigin } from "../od/aggregate";
import {
  deniedAt, cachedInterior,
  validateJourney,
  policyViolation,
  type JourneyRule,
  type PolicyVehicle,
} from "../simulation/policy";

import { isMapStop, stopNode } from "./mapAccess";
export const pairs = [
  { label: "跨区运输 · 去程", origin: "4739304773", destination: "1230843748" },
  { label: "跨区运输 · 返程", origin: "1230843748", destination: "4739304773" },
  { label: "短途通道", origin: "1589270156", destination: "1589270150" },
  {
    label: "区外场站至限行面内节点",
    origin: "4739304773",
    destination: "1877156670",
  },
  {
    label: "东湖附近 · 固定节点",
    origin: "1370793070",
    destination: "2401101706",
  },
  {
    label: "杨春湖附近 · 固定节点",
    origin: "13819742856",
    destination: "1192679546",
  },
  {
    label: "东西湖附近 · 固定节点",
    origin: "3589215666",
    destination: "3044755163",
  },
  {
    label: "江夏纸坊附近 · 固定节点",
    origin: "10000052101",
    destination: "4513931652",
  },
] as const;
// Public OSM nodes already used by the fixed competition tasks.
export const stops = [
  ["4739304773", "跨区去程起点"],
  ["1230843748", "跨区去程终点"],
  ["1589270156", "短途通道起点"],
  ["1589270150", "短途通道终点"],
  ["1877156670", "限行面内节点"],
  ["1370793070", "东湖附近 A"],
  ["2401101706", "东湖附近 B"],
  ["13819742856", "杨春湖附近 A"],
  ["1192679546", "杨春湖附近 B"],
  ["3589215666", "东西湖附近 A"],
  ["3044755163", "东西湖附近 B"],
  ["10000052101", "江夏纸坊附近 A"],
  ["4513931652", "江夏纸坊附近 B"],
] as const;
export type Objective = "distance" | "time" | "energy";
export interface Request {
  releaseMarginS?: number;
  searchVersion?: 'event-v1' | 'event-label-v2' | 'event-label-v3';
  customPolicy?: Policy;
  pair: number;
  origin?: string;
  destination?: string;
  date: string;
  departure: number;
  algorithm: "astar" | "dijkstra";
  objective: "distance" | "time";
  vehicleClass: "light" | "medium" | "heavy" | "unknown";
  energy: "fuel" | "electric" | "unknown";
  window: number;
  deadline: number;
  maxDetour: number;
  baseRate: number;
  carbonFactor: number;
  idleRate: number;
  speedPenalty: number;
  startHour: number;
  endHour: number;
  applicability: "all" | "heavy";
}
export const defaults: Request = {
  pair: 0,
  date: "2026-10-18",
  departure: 18 * 3600 + 45 * 60,
  algorithm: "astar",
  objective: "distance",
  vehicleClass: "medium",
  energy: "fuel",
  window: 30,
  deadline: 90,
  maxDetour: 60,
  baseRate: 24,
  carbonFactor: 2.65,
  idleRate: 0,
  speedPenalty: 0.00065,
  startHour: 7,
  endHour: 19,
  applicability: "all",
};
export const newRequest = ():Request => ({...defaults,searchVersion:"event-label-v3"});
export const version = "competition-finite-plans-v2";
export function endpoints(q: Request) {
  const preset = pairs[q.pair];
  return {
    origin: stopNode(q.origin ?? preset?.origin ?? ''),
    destination: stopNode(q.destination ?? preset?.destination ?? ''),
  };
}
export function validateRequest(q: Request) {
  if (![0, 30, 60, 120].includes(q.releaseMarginS ?? 0) || (q.releaseMarginS && q.searchVersion !== "event-label-v3"))
    throw Error("放行安全余量仅适用于 v3，可选 0、30、60 或 120 秒");
  if(q.searchVersion !== undefined && q.searchVersion !== 'event-v1' && q.searchVersion !== 'event-label-v2' && q.searchVersion !== 'event-label-v3') throw Error('未识别的规划版本');
  if (q.customPolicy !== undefined) validatePolicy(q.customPolicy);
  const { origin, destination } = endpoints(q);
  if (
    (!isMapStop(q.origin ?? '') && !stops.some(([id]) => id === origin)) ||
    (!isMapStop(q.destination ?? '') && !stops.some(([id]) => id === destination)) ||
    origin === destination
  )
    throw Error("请选择两个不同的已登记路网节点");
  if (
    !Number.isInteger(q.pair) ||
    !pairs[q.pair] ||
    !["astar", "dijkstra"].includes(q.algorithm) ||
    !["distance", "time"].includes(q.objective) ||
    !["all", "heavy"].includes(q.applicability) ||
    !["light", "medium", "heavy", "unknown"].includes(q.vehicleClass) ||
    !["fuel", "electric", "unknown"].includes(q.energy)
  )
    throw Error("请求枚举无效");
  const t = Date.parse(q.date + "T00:00:00Z");
  if (
    !/^\d{4}-\d\d-\d\d$/.test(q.date) ||
    !Number.isFinite(t) ||
    new Date(t).toISOString().slice(0, 10) !== q.date
  )
    throw Error("请选择有效日期");
  const limits: [number, number, number][] = [
    [q.departure, 0, 86399],
    [q.window, 0, 120],
    [q.deadline, 1, 240],
    [q.maxDetour, 0, 200],
    [q.baseRate, 0.01, 600],
    [q.carbonFactor, 0.001, 10],
    [q.idleRate, 0, 50],
    [q.speedPenalty, 0, 0.01],
    [q.startHour, 0, 23],
    [q.endHour, 0, 24],
  ];
  if (
    limits.some(([v, min, max]) => !Number.isFinite(v) || v < min || v > max) ||
    q.startHour === q.endHour
  )
    throw Error("情景参数超出范围或限行起止时刻相同");
}
// Explicit scenario assumptions. No measured fuel or electric fleet calibration.
const seconds = (a: Arc) => (a.meters * 3.6) / estimatedRoadSpeed(a.level);
function energyUse(a: Arc, q: Request) {
  const speed = estimatedRoadSpeed(a.level);
  const speedPenalty = 1 + q.speedPenalty * (speed - 35) ** 2;
  return (a.meters / 100000) * q.baseRate * speedPenalty;
}
export function shortest(
  graph: Graph,
  o: string,
  d: string,
  objective: Objective,
  q: Request,
  excluded: ReadonlySet<string>,
  previous?: Arc,
) {
  const to = graph.outgoing.get(d)?.[0]?.a;
  const scale =
    objective === "distance"
      ? 1
      : objective === "time"
        ? lowerBoundSeconds(1,maxReferenceSpeed)
        : q.baseRate / 100000;
  return searchGraph(
    graph,
    o,
    d,
    previous,
    Infinity,
    (a) =>
      excluded.has(a.id)
        ? null
        : objective === "distance"
          ? a.meters
          : objective === "time"
            ? seconds(a)
            : energyUse(a, q),
    q.algorithm === "astar" && to
      ? (a) => pathKm([a.b, to]) * 1000 * scale
      : undefined,
  );
}
export interface Plan {
  distanceKm: number;
  driveS: number;
  waitS: number;
  energy: number;
  waitEnergy: number;
  kg: number;
  interval: [number, number];
  depart: number;
  arrive: number;
  path: number[][];
  timestamps: number[];
  edgeIds: string[];
  checked: boolean;
}
export function evaluate(
  graph: Graph,
  arcs: Arc[],
  q: Request,
  depart: number,
  rules: JourneyRule[],
  o: string,
  d: string,
): { plan: Plan | null; reason: string } {
  if (!arcs.length || arcs[0].from !== o || arcs.at(-1)!.to !== d)
    return { plan: null, reason: "端点不一致" };
  let now = depart,
    meters = 0,
    energy = 0;
  const vehicle: PolicyVehicle = {
    energyType: q.energy,
    vehicleClass: q.vehicleClass,
    vehicleBodyType: "box",
  };
  const uses = arcs.map((arc) => {
    const start = now;
    now += seconds(arc);
    meters += arc.meters;
    energy += energyUse(arc, q);
    return { arc, start, end: now };
  });
  const errors = validateJourney(
    graph,
    uses,
    vehicle,
    shanghaiOrigin(q.date),
    rules,
    undefined,
    q.searchVersion !== undefined,
    q.releaseMarginS,
  );
  if (errors.length) return { plan: null, reason: errors[0] };
  if (now - q.departure > q.deadline * 60)
    return { plan: null, reason: "超出用户设定到达时限" };
  const waitEnergy = ((depart - q.departure) * q.idleRate) / 3600;
  energy += waitEnergy;
  const kg = energy * q.carbonFactor;
  return {
    plan: {
      distanceKm: meters / 1000,
      driveS: now - depart,
      waitS: depart - q.departure,
      energy,
      waitEnergy,
      kg,
      interval: [kg * 0.8, kg * 1.2],
      depart,
      arrive: now,
      path: [arcs[0].a, ...arcs.map((a) => a.b)],
      timestamps: [depart, ...uses.map((u) => u.end)],
      edgeIds: arcs.map((a) => a.id),
      checked: true,
    },
    reason: "",
  };
}
interface Catalog {
  base: Arc[] | null;
  candidates: Map<string, Arc[]>;
  geometryMs: number;
  timeBySearch: {
    target: Objective;
    avoid: boolean;
    ms: number;
    edges: number;
  }[];
}
const catalogs = new WeakMap<
  Graph,
  { key: string; geometries: object[]; catalog: Catalog }[]
>();
const identity = (r: JourneyRule) =>
  "coverage" in r ? r.coverage : r.geometry;
function candidateCatalog(
  graph: Graph,
  q: Request,
  rules: JourneyRule[],
  networkVersion: string,
  o: string,
  d: string,
) {
  // Only static path proposals are cached. Date, vehicle, waiting and arrival checks run for every request.
  const key = JSON.stringify([
    version,
    networkVersion,
    o,
    d,
    q.objective,
    q.algorithm,
    q.baseRate,
    q.speedPenalty,
    rules.map((r) => r.excludedRoadIds),
  ]);
  const entries = catalogs.get(graph) ?? [];
  const hit = entries.find(
    (e) =>
      e.key === key &&
      e.geometries.length === rules.length &&
      e.geometries.every((g, i) => g === identity(rules[i])),
  );
  if (hit)
    return { ...hit.catalog, geometryMs: 0, timeBySearch: [], cacheHit: true };
  const start = performance.now(),
    excluded = new Set<string>();
  for (const rule of rules) {
    if ("coverage" in rule) {
      for (const id of rule.coverage.keys()) excluded.add(id);
      continue;
    }
    const points =
      rule.geometry.type === "Polygon"
        ? rule.geometry.coordinates.flat()
        : rule.geometry.coordinates.flat(2);
    const box = points.reduce(
      (b, p) => [
        Math.min(b[0], p[0]),
        Math.min(b[1], p[1]),
        Math.max(b[2], p[0]),
        Math.max(b[3], p[1]),
      ],
      [Infinity, Infinity, -Infinity, -Infinity],
    );
    for (const arc of graph.arcs) {
      if (
        Math.max(arc.a[0], arc.b[0]) < box[0] ||
        Math.min(arc.a[0], arc.b[0]) > box[2] ||
        Math.max(arc.a[1], arc.b[1]) < box[1] ||
        Math.min(arc.a[1], arc.b[1]) > box[3]
      )
        continue;
      if (
        !rule.excludedRoadIds.includes(arc.way) &&
        cachedInterior(rule, arc).length
      )
        excluded.add(arc.id);
    }
  }
  const geometryMs = performance.now() - start;
  const candidates = new Map<string, Arc[]>(),
    timeBySearch: {
      target: Objective;
      avoid: boolean;
      ms: number;
      edges: number;
    }[] = [];
  let base: Arc[] | null = null;
  for (const avoid of [false, true])
    for (const target of [
      q.objective,
      ...(["distance", "time", "energy"] as const).filter(
        (k) => k !== q.objective,
      ),
    ]) {
      if (timeBySearch.length && !base) continue; // No legal static path under any positive weighting.
      const t = performance.now(),
        path = shortest(
          graph,
          o,
          d,
          target as Objective,
          q,
          avoid ? excluded : new Set(),
        );
      timeBySearch.push({
        target: target as Objective,
        avoid,
        ms: performance.now() - t,
        edges: path?.length || 0,
      });
      if (!avoid && target === q.objective) base = path;
      if (path?.length) candidates.set(path.map((a) => a.id).join("|"), path);
    }
  const catalog = { base, candidates, timeBySearch, geometryMs };
  entries.push({ key, geometries: rules.map(identity), catalog });
  if (entries.length > 64) entries.shift();
  catalogs.set(graph, entries);
  return { ...catalog, cacheHit: false };
}
export function planScenarios(
  graph: Graph,
  q: Request,
  rules: JourneyRule[],
  networkVersion: string,
  study?: {transitions: number; milliseconds: number; onExpand?: Parameters<typeof visitNoWaitPaths>[10]; onReject?: Parameters<typeof visitNoWaitPaths>[11]; onDeparture?: (scenario:string, departure:number)=>void},
) {
  validateRequest(q);
  const margin = q.releaseMarginS ?? 0;
  if (!rules.length && !q.customPolicy)
    throw Error("缺少演示政策，无法计算 S1/S2");
  if (q.vehicleClass === "unknown" || q.energy === "unknown")
    throw Error("缺少车型或能源；无法比较准入和排放");
  const { origin: o, destination: d } = endpoints(q);
  const start = performance.now();
  const { base, candidates: catalogRoutes, geometryMs, timeBySearch, cacheHit } =
    candidateCatalog(graph, q, rules, networkVersion, o, d);
  const candidates = new Map(catalogRoutes);
  const baseKm = base?.reduce((s, a) => s + a.meters / 1000, 0) ?? 0;
  const outcomes: {
    name: string;
    plan: Plan | null;
    attempts: number;
    reasons: string[];
    status: SearchStatus;
    certificate?: ReturnType<typeof certifyRoute>;
    labelSearch?: {complete:boolean; transitions:number; departures:number; scope:string; stopped:"complete"|"budget"|"timeout"; reusedZeroDeparture?:boolean};
  }[] = [];
  const timed = new Map<number, Arc[] | null>();
  const distinct = new Set(candidates.keys());
  function proposals(name: string, waitSeconds: number) {
    if (!base) return [];
    if (name === "S0") return [base];
    if (!q.customPolicy || !rules.length) return candidates.values();
    const depart = q.departure + waitSeconds;
    if (!timed.has(depart)) {
      const vehicle = {
        energyType: q.energy,
        vehicleClass: q.vehicleClass,
        vehicleBodyType: "box",
      };
      const origin = shanghaiOrigin(q.date),
        target = graph.outgoing.get(d)?.[0]?.a;
      const path = searchGraph(
        graph,
        o,
        d,
        undefined,
        q.deadline * 60 - waitSeconds,
        (arc, prev, elapsed) => {
          const duration = seconds(arc),
            start = depart + elapsed;
          return policyViolation(
            { arc, start, end: start + duration },
            prev,
            vehicle,
            origin,
            rules,
            q.searchVersion !== undefined, undefined, margin,
          )
            ? null
            : duration;
        },
        q.algorithm === "astar" && target
          ? (a) => lowerBoundSeconds(pathKm([a.b, target])*1000,maxReferenceSpeed)
          : undefined,
      );
      timed.set(depart, path);
    }
    const extra = timed.get(depart);
    if (!extra?.length) return candidates.values();
    const key = extra.map((a) => a.id).join("|");
    distinct.add(key);
    return candidates.has(key)
      ? candidates.values()
      : [...candidates.values(), extra];
  }
  const vehicle = {energyType:q.energy, vehicleClass:q.vehicleClass, vehicleBodyType:"box"};
  const midnight = shanghaiOrigin(q.date);
  function firstConflict(path: Arc[], depart: number, report?: Parameters<typeof policyViolation>[6]) {
    let time = depart;
    for (const [i, arc] of path.entries()) {
      const end = time + seconds(arc);
      if (policyViolation({arc, start:time, end}, path[i-1], vehicle, midnight, rules, true, report, margin)) return i;
      time = end;
    }
    return -1;
  }
  const improved = q.searchVersion === "event-label-v3";
  const grid = [0];
  for(let m=5;m<q.window;m+=5)grid.push(m*60);
  if(q.window>0)grid.push(q.window*60);
  // A legal bypass may still be driving around a zone after the restriction ends.
  // At the first downstream node after an actual release, check a new static suffix.
  if (improved && graph.arcs.length > 48) {
    for (const path of catalogRoutes.values()) {
      if (firstConflict(path, q.departure) >= 0) continue;
      let time = q.departure;
      for (const [i, arc] of path.entries()) {
        const end = time + seconds(arc);
        if (i + 1 < path.length && rules.some(rule =>
          deniedAt(rule, vehicle, midnight + time * 1000, true, margin) &&
          !deniedAt(rule, vehicle, midnight + end * 1000, true, margin))) {
          const suffix = shortest(graph, arc.to, d, q.objective, q, new Set(), arc);
          if (suffix) {
            const route = [...path.slice(0, i + 1), ...suffix];
            const key = route.map(a => a.id).join("|");
            candidates.set(key, route);
            distinct.add(key);
          }
        }
        time = end;
      }
    }
  }
  let dispatch = q.searchVersion !== undefined
    ? candidateDepartures(candidates.values(),rules,q.departure,q.window*60,q.deadline*60,seconds,margin)
    : grid;
  const examinedDepartures = new Set(dispatch);
  let selectedPath: Arc[] = [];
  // Fixed departure has identical DFS order and feasibility constraints in S1 and S2.
  // An empty target prefix carries no objective-specific results. Charge its original
  // transition count, so later S2 departures keep exactly the same expansion budget.
  let emptyPrefix: {stopped:"complete"|"budget"; transitions:number} | undefined;
  for (const name of ["S0", "S1", "S2"]) {
    let best: Plan | null = null;
    const reasons = new Set<string>();
    let attempts = 0;
    for (const waitSeconds of name === "S2" ? dispatch : [0])
      for (const arcs of proposals(name, waitSeconds)) {
        attempts++;
        // Dispatch flexibility means postponing at an assumed off-street depot.
        // No vehicle waits on a public edge or occupies a restricted road while parked.
        const { plan, reason } = evaluate(
          graph,
          arcs,
          q,
          q.departure + waitSeconds,
          name === "S0" ? [] : rules,
          o,
          d,
        );
        if (!plan) {
          reasons.add(reason);
          continue;
        }
        if (plan.distanceKm > baseKm * (1 + q.maxDetour / 100) + 1e-8) {
          reasons.add("超过绕行上限");
          continue;
        }
        const score = (p: Plan) =>
          name === "S2"
            ? p.kg
            : q.objective === "distance"
              ? p.distanceKm
              : p.driveS;
        if (
          !best ||
          score(plan) < score(best) - 1e-9 ||
          (Math.abs(score(plan) - score(best)) <= 1e-9 &&
            plan.arrive < best.arrive)
        ) {
          best = plan;
          selectedPath = arcs;
        }
      }
    let status:SearchStatus = best ? "feasible" : base ? "candidate_exhausted_unproven" : "unreachable_static";
    let labelSearch;
    if((improved || q.searchVersion==="event-label-v2") && base && name!=="S0"){
      const small = graph.arcs.length<=48;
      if(improved || small || !best){
        const cap=study?.transitions ?? (small?100000:5000),limits={transitions:cap,stopAt:performance.now()+(study?.milliseconds ?? (small?1800:120))};
        const integralWindow=Number.isInteger(q.window*60);
        const waits=name==="S1"?[0]:small?Array.from(new Set([...Array.from({length:Math.floor(q.window*60)+1},(_,i)=>i),q.window*60])):dispatch;
        const vehicle={energyType:q.energy,vehicleClass:q.vehicleClass,vehicleBodyType:"box"},origin=shanghaiOrigin(q.date);
        let stopped:"complete"|"budget"|"timeout"="complete",tried=0;
        let reusedZeroDeparture = false;
        for(const w of waits){
          tried++;
          study?.onDeparture?.(name,q.departure+w);
          if (name === "S2") examinedDepartures.add(w);
          if (name === "S2" && w === 0 && emptyPrefix) {
            reusedZeroDeparture = true;
            limits.transitions -= emptyPrefix.transitions;
            stopped = emptyPrefix.stopped;
            if (stopped === "budget") break;
            continue;
          }
          let reachedTarget = false;
          stopped=visitNoWaitPaths(graph,o,d,q.departure+w,q.departure+q.deadline*60,baseKm*1000*(1+q.maxDetour/100)+1e-5,seconds,
            (arc,previous,start,end)=>!policyViolation({arc,start,end},previous,vehicle,origin,rules,true,undefined,margin),limits,path=>{
              reachedTarget = true;
              attempts++;distinct.add(path.map(a=>a.id).join("|"));
              const p=evaluate(graph,path,q,q.departure+w,rules,o,d).plan;
              if(!p)return;
              const cost=(v:Plan)=>name==="S2"?v.kg:q.objective==="distance"?v.distanceKm:v.driveS;
              if(!best || cost(p)<cost(best)-1e-9 || (Math.abs(cost(p)-cost(best))<=1e-9 && p.arrive<best.arrive)) {
                best=p;
                selectedPath = path;
              }
            }, study?.onExpand, study?.onReject);
          if (improved && name === "S1" && !reachedTarget && stopped !== "timeout")
            emptyPrefix = {stopped, transitions:Math.min(cap,cap-limits.transitions)};
          if(stopped!=="complete")break;
        }
        const complete=stopped==="complete"&&(name==="S1" || small&&integralWindow);
        labelSearch={complete,stopped,transitions:Math.min(cap,cap-limits.transitions),departures:tried,scope:name==="S1"?"fixed departure":small?"integer-second depot offsets plus window end":"event candidates only", ...(reusedZeroDeparture ? {reusedZeroDeparture} : {})};
        status=best?"feasible":complete?"proved_infeasible":stopped==="timeout"?"timeout":"candidate_exhausted_unproven";
      }
    }
    const certificate=best ? certifyRoute(graph,best,q,name==="S0"?[]:rules,o,d) : undefined;
    if(certificate?.errors.length){
      for(const reason of certificate.errors)reasons.add(reason);
      best=null;
      status="candidate_exhausted_unproven";
    }
    if (improved && name === "S1" && best) {
      const key = best.edgeIds.join("|");
      if (!candidates.has(key)) {
        candidates.set(key, selectedPath);
        dispatch = [...new Set([...dispatch, ...candidateDepartures([selectedPath], rules,
          q.departure, q.window*60, q.deadline*60, seconds,margin)])].sort((a,b)=>a-b);
        for (const w of dispatch) examinedDepartures.add(w);
      }
    }
    outcomes.push({
      status,labelSearch,certificate,
      name,
      plan: best,
      attempts,
      reasons: [...new Set([...(certificate?.errors ?? []), ...reasons])].slice(0, 4),
    });
  }
  let timingEvidence: {edge:string; rule:string; mode:string; plannedEntry:number; shiftedEntry:number; release:number|null} | undefined;
  const delayed = outcomes[2].plan;
  if (delayed && delayed.waitS > 0 && q.searchVersion) {
    const path = selectedPath;
    const index = firstConflict(path, q.departure, (rule, from, _to, at) => {
      const shifted = from + delayed.waitS;
      const cuts = [...rule.prohibitedTimeWindows, ...rule.allowedTimeWindows].flat();
      let release: number | null = null;
      for (let day = Math.floor((at-margin) / 86400); day <= Math.floor(shifted / 86400); day++)
        for (const cut of [0, ...cuts]) {
          const t = day * 86400 + cut;
          if (t >= at-margin && t <= shifted && deniedAt(rule, vehicle, midnight+t*1000-1, true)
            && !deniedAt(rule, vehicle, midnight+t*1000, true)) release = t;
        }
      timingEvidence = {edge:"", rule:rule.policyId, mode:rule.roadRestriction, plannedEntry:from, shiftedEntry:shifted, release};
    });
    if (index >= 0 && timingEvidence) timingEvidence.edge = path[index].id;
  }
  return {
    cacheHit,
    timingEvidence,
    source: "synthetic_trip",
    method: q.searchVersion ? version+'-'+q.searchVersion : q.customPolicy ? version + "-custom-time-v1" : version,
    searchScope:{objective:'minimum-estimated-kg-among-enumerated-plans',gridStepSeconds:300,departureOffsetsSeconds:[...examinedDepartures].sort((a,b)=>a-b),uniqueRoutes:distinct.size,upperBoundKg:outcomes[2].plan?.kg??null,lowerBoundKg:0,boundNote:'非负能耗给出平凡下界；未穷举全部路网路径与连续发车时刻。'},
    networkVersion,
    policyVersion: q.customPolicy
      ? (rules[0]?.policyVersion ?? "custom-disabled")
      : rules.map((r) => r.policyVersion).join("+"),
    request: { ...q },
    outcomes,
    candidates: distinct.size,
    searchMs: performance.now() - start,
    geometryMs,
    timeBySearch,
  };
}
export type Experiment = ReturnType<typeof planScenarios> & {
  networkDiagnosis?: string;
  policyMap?: {
    lines: number[][][];
    overlaps: string[];
    nodes: (number[] | null)[];
  };
};
