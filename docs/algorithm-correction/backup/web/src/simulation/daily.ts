import type {
  QueryFilter,
  RegionFeature,
  Roads,
  TripSegment,
} from "../contracts";
import {
  buildGraph,
  motionFor,
  knotIndex,
  route,
  searchGraph,
  seeded,
  type Arc,
  type DemoSchedule,
  type DemoVehicle,
  type Graph,
  type Motion,
  type RoutingNetwork,
  type Stage,
} from "../demo/DemoOdSchedule";
import { splitMotionOperations } from "../demo/MotionOperations";
import { type RegionalNetwork } from "../demo/RegionalSchedule";
import { citywideOdCatalog } from './CitywideDemand';
import {
  arcUses,
  policyViolation,
  validateJourney,
  type PolicyRule,
  type PolicyVehicle,
} from "./policy";
import { matches, clipSegment } from "../traffic/engine";
import { pathKm } from "../emissions/DemoEmissionProvider";
import { assignRegions } from "../map/geography";
import { REGION_MEMBERSHIP_VERSION } from '../map/RegionMembership';
import { booleanPointInPolygon } from '@turf/boolean-point-in-polygon';
import { deniedAt } from './policy';

export const DAILY_DATASET = "demo_wuhan_daily_v1";
export const SIMULATION_VERSION = "daily-v2.0.2-citywide-independent-demand";
export const METHOD_VERSION = "daily-query-v1-clipped-activity";
export const FACTOR_VERSION = "demo-energy-co2-v2";
export const demandPeriods = [
  { start: 0, end: 5, weight: 0.5, speed: 1.05 },
  { start: 5, end: 7, weight: 1.1, speed: 0.96 },
  { start: 7, end: 9, weight: 1.6, speed: 0.72 },
  { start: 9, end: 11.5, weight: 1.1, speed: 0.95 },
  { start: 11.5, end: 14, weight: 0.8, speed: 0.9 },
  { start: 14, end: 17, weight: 1.3, speed: 0.92 },
  { start: 17, end: 19, weight: 1.4, speed: 0.75 },
  { start: 19, end: 22, weight: 1, speed: 1 },
  { start: 22, end: 24, weight: 0.6, speed: 1.05 },
];
export interface DailyInput {
  date: string;
  fleet: number;
  seed: number;
  policyStart: number;
  policyEnd: number;
  restriction: "occupancy" | "entry";
}
export const defaultDailyInput: DailyInput = {
  date: "2026-10-18",
  fleet: 2000,
  seed: 20261018,
  policyStart: 7,
  policyEnd: 19,
  restriction: "occupancy",
};
export interface Demand extends PolicyVehicle {
  id: string;
  vehicleId: string;
  originNodeId: string;
  destinationNodeId: string;
  departureTime: number;
  stopDuration: number;
  factor: number;
  returnFactor: number;
  regions: string[];
}
export interface DailyTrip {
  tripId: string;
  demandId: string;
  vehicleId: string;
  originNodeId: string;
  destinationNodeId: string;
  requestedDeparture: number;
  departureTime: number;
  arrivalTime: number | null;
  pathEdgeIds: string[];
  distanceKm: number;
  waitingSeconds: number;
  returnTripId?: string;
  status: "completed" | "infeasible";
  reason?: string;
  vehicle: PolicyVehicle;
  regions: string[];
  returnJourney: boolean;
}
export interface DailyMetadata {
  input: DailyInput;
  scenario: "baseline" | "policy";
  datasetId: string;
  demandVersion: string;
  demands: Demand[];
  trips: DailyTrip[];
  policyVersion: string;
  simulationVersion: string;
  originMs: number;
  validationErrors: string[];
  regionMembershipVersion?: string;
}
export interface DailyPair {
  baseline: DemoSchedule;
  policy: DemoSchedule;
  rules: PolicyRule[];
  input: DailyInput;
}
export function validateInput(input: DailyInput) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(input.date) ||
    !Number.isFinite(Date.parse(`${input.date}T00:00:00+08:00`)) ||
    new Date(Date.parse(`${input.date}T00:00:00+08:00`) + 8 * 3600000)
      .toISOString()
      .slice(0, 10) !== input.date
  )
    throw Error("模拟日期无效");
  if (!Number.isInteger(input.fleet) || input.fleet < 24 || input.fleet > 5000)
    throw Error("交通规模需为 24—5000 辆整数");
  if (
    !Number.isInteger(input.seed) ||
    input.seed < 0 ||
    input.seed > 2147483647
  )
    throw Error("随机种子需为 0—2147483647 整数");
  if (
    ![input.policyStart, input.policyEnd].every(
      (v) => Number.isFinite(v) && v >= 0 && v <= 24,
    ) ||
    input.policyStart === input.policyEnd
  )
    throw Error("通行限制时间需在 0—24 小时内且不相等");
  if (!["entry", "occupancy"].includes(input.restriction))
    throw Error("规则检查方式无效");
}
export function dailyRules(
  regions: RegionFeature[],
  input: DailyInput,
): PolicyRule[] {
  const zone = regions.find(
    (r) =>
      r.properties.code === "LT-01" &&
      ["Polygon", "MultiPolygon"].includes(r.geometry.type),
  );
  if (
    !zone ||
    (zone.geometry.type !== "Polygon" && zone.geometry.type !== "MultiPolygon")
  )
    throw Error("缺少 LT-01 参考闭合面，无法创建演示政策");
  return [
    {
      policyId: "demo-green-access",
      policyVersion: `demo-policy-v1-${input.date}-${input.policyStart}-${input.policyEnd}-${input.restriction}`,
      effectiveFrom: input.date,
      effectiveTo: input.date,
      zoneId: "LT-01",
      geometry: zone.geometry,
      roadRestriction: input.restriction,
      vehicleClass: ["light", "medium", "heavy", "unknown"],
      energyType: ["fuel", "unknown"],
      vehicleBodyType: ["box", "unknown"],
      allowedTimeWindows: [],
      prohibitedTimeWindows: [
        [input.policyStart * 3600, input.policyEnd * 3600],
      ],
      exceptions: ["electric"],
      excludedRoadIds: [],
      sourceReference:
        "演示假设：LT-01 参考轮廓内燃油及属性未知货车受限；新能源豁免仅用于演示。边界取工程参考面，不代表武汉现行政策。边界接触道路不限制，桥隧未另获官方豁免。",
      verificationStatus: "demo_assumption",
    },
  ];
}
const unrestrictedRoutes = new WeakMap<Graph, Map<string, Arc[] | null>>();
const staticPolicyRoutes = new WeakMap<Graph, Map<string,Arc[]>>();
function stablePolicySignature(rules:PolicyRule[],vehicle:PolicyVehicle,originMs:number,departure:number){
  const states:string[]=[];
  for(const rule of rules){
    const checks=[departure,departure+7200];
    for(let day=Math.floor(departure/86400);day<=Math.floor((departure+7200)/86400);day++)
      for(const switchTime of [0,...rule.allowedTimeWindows.flat(),...rule.prohibitedTimeWindows.flat()]){
        const time=day*86400+switchTime;if(time>departure&&time<departure+7200)checks.push(time-1e-5,time+1e-5);
      }
    const values=checks.map(time=>deniedAt(rule,vehicle,originMs+time*1000));
    if(values.some(value=>value!==values[0]))return undefined;
    states.push(`${rule.policyVersion}:${values[0]}`);
  }
  return states.join(',');
}
function timeRoute(
  graph: Graph,
  origin: string,
  destination: string,
  departure: number,
  vehicle: PolicyVehicle,
  originMs: number,
  rules: PolicyRule[],
  factor: number,
  previous?: Arc,
  excluded = new Set<string>(),
): Arc[] | null {
  const originPosition=graph.outgoing.get(origin)?.[0]?.a;
  const destinationPosition=graph.outgoing.get(destination)?.[0]?.a;
  for(const rule of rules){
    if(rule.roadRestriction!=='occupancy'||rule.excludedRoadIds.length)continue;
    // Every first edge leaving an interior node is occupied immediately.
    // Detect that impossibility before searching every other city road.
    if(originPosition&&booleanPointInPolygon(originPosition,rule.geometry,{ignoreBoundary:true})&&deniedAt(rule,vehicle,originMs+departure*1000))return null;
    if(destinationPosition&&booleanPointInPolygon(destinationPosition,rule.geometry,{ignoreBoundary:true})){
      const checks=[departure,departure+7200];
      for(let day=Math.floor(departure/86400);day<=Math.floor((departure+7200)/86400);day++){
        for(const switchTime of [0,...rule.allowedTimeWindows.flat(),...rule.prohibitedTimeWindows.flat()]){
          const time=day*86400+switchTime;if(time>departure&&time<departure+7200)checks.push(time+1e-5);
        }
      }
      if(checks.every(time=>deniedAt(rule,vehicle,originMs+time*1000)))return null;
    }
  }
  if (!excluded.size) {
    let cache = unrestrictedRoutes.get(graph);
    if (!cache) { cache = new Map(); unrestrictedRoutes.set(graph, cache); }
    const key = `${origin}|${destination}|${previous?.id || ''}`;
    let ordinary = cache.get(key);
    if (ordinary === undefined) { ordinary = route(graph, origin, destination, previous, 28000); cache.set(key,ordinary); }
    let elapsed = departure;
    if (!rules.length || ordinary && !ordinary.some((arc, i) => {
      const start = elapsed; elapsed += arc.meters / (5 * factor);
      return policyViolation({arc,start,end:elapsed},i ? ordinary![i-1] : previous,vehicle,originMs,rules);
    })) return ordinary;
  }
  const target = graph.outgoing.get(destination)?.[0]?.a;
  const signature=stablePolicySignature(rules,vehicle,originMs,departure);
  let staticCache=staticPolicyRoutes.get(graph);
  if(!staticCache){staticCache=new Map();staticPolicyRoutes.set(graph,staticCache);}
  const staticKey=signature===undefined?undefined:[origin,destination,previous?.id,signature,...excluded].join('|');
  const cached=staticKey?staticCache.get(staticKey):undefined;
  // Only reuse a path when every enabled rule keeps the same permission over
  // the complete search horizon. Exact motion-time validation still follows.
  if(cached&&cached.reduce((n,a)=>n+a.meters/(5*factor),0)<=7200)return cached;
  const result=searchGraph(graph, origin, destination, previous, 7200, (next, prev, elapsed) => {
      if (excluded.has(next.id)) return null;
      const duration = next.meters / (5 * factor);
      if (
        policyViolation(
          { arc: next, start: departure + elapsed, end: departure + elapsed + duration },
          prev,
          vehicle,
          originMs,
          rules,
        )
      )
        return null;
      return duration;
  }, target ? arc=>pathKm([arc.b,target])*1000/(13*factor) : undefined);
  if(result&&staticKey)staticCache.set(staticKey,result);
  return result;
}
export function generateDailyPair(
  network: RoutingNetwork,
  roads: Roads,
  areas: RegionalNetwork[],
  regions: RegionFeature[],
  input: DailyInput,
  progress?: (state:{scenario:'baseline'|'policy';done:number;total:number})=>void,
): DailyPair {
  validateInput(input);
  const begin = performance.now();
  const ways = [
    ...new Map(
      [network, ...areas.map((a) => a.network)]
        .flatMap((n) => n.ways)
        .map((w) => [w.id, w]),
    ).values(),
  ];
  const combined: RoutingNetwork = {
    ...network,
    ways,
    restrictions: [network, ...areas.map((a) => a.network)].flatMap(
      (n) => n.restrictions,
    ),
  };
  const graph = buildGraph(combined, roads),
    rules = dailyRules(regions, input),
    originMs = Date.parse(`${input.date}T00:00:00+08:00`);
  const channels = combined.ways.filter(w=>w.tags.tunnel==='yes' || w.tags.bridge==='yes')
    .sort((a,b)=>(a.tags.tunnel==='yes'?-1:0)-(b.tags.tunnel==='yes'?-1:0))
    .map(w=>({from:w.nodes[0],to:w.nodes.at(-1)!}));
  const catalog = citywideOdCatalog(graph, input.seed, Math.min(112, Math.max(28, Math.ceil(input.fleet / 20))), channels);
  const templates = catalog.vehicles;
  const vehicles: DemoVehicle[] = [],
    demands: Demand[] = [];
  for (let i = 0; i < input.fleet; i++) {
    const t = templates[i % templates.length],
      rng = seeded(input.seed + i * 997),
      id = `SYN-DAY-${String(i + 1).padStart(4, "0")}`;
    const v = {
      ...t,
      id,
      seed: input.seed + i * 997,
      factor: 0.78 + Math.floor(rng() * 12) * 0.04,
      stages: [],
      displayGroupId: undefined,
    };
    vehicles.push(v);
    // Attribute draws use the independent vehicle seed. Catalog lengths often
    // divide four; assigning i%4 would accidentally lock each OD to one class.
    const vehicleClass=(["light","medium","heavy","unknown"] as const)[Math.floor(rng()*4)];
    const energyType=(["electric","fuel","fuel","unknown"] as const)[Math.floor(rng()*4)];
    // Independent opportunities over the day. Each must finish a legal return
    // before the next departure; missed opportunities are recorded as infeasible.
    for (let slot = 0; slot < 12; slot++) {
      const base = slot * 7200,
        departureTime = base + rng() * 7160,
        period = demandPeriods.find(
          (p) => departureTime / 3600 >= p.start && departureTime / 3600 < p.end,
        )!;
      if (rng() > Math.min(0.75, period.weight * 0.42)) continue;
      // Independent continuous departures, short loading stops and modest
      // per-trip differences are part of this versioned synthetic demand.
      // Quantized speed multipliers keep reusable motion profiles bounded.
      const factor =
        Math.round(v.factor * period.speed * (0.94 + rng() * 0.12) * 50) / 50;
      demands.push({
        id: `${id}-D${slot}`,
        vehicleId: id,
        originNodeId: v.origin,
        destinationNodeId: v.destination,
        departureTime,
        stopDuration: 180 + rng() * 720,
        factor,
        returnFactor: Math.round(factor * (0.94 + rng() * 0.12) * 50) / 50,
        regions: t.demoRegions || [],
        vehicleClass,
        energyType,
        vehicleBodyType: vehicleClass === 'unknown' ? "unknown" : "box",
      });
    }
  }
  const motionCache = new Map<string, Motion>();
  const routeCache = new Map<string, Arc[] | null>();
  const demandsByVehicle = new Map<string, Demand[]>();
  for (const demand of demands) {
    const list = demandsByVehicle.get(demand.vehicleId) || [];
    list.push(demand); demandsByVehicle.set(demand.vehicleId, list);
  }
  const calculate = (scenario: "baseline" | "policy"): DemoSchedule => {
    const selectedRules = scenario === "policy" ? rules : [],
      trips: DailyTrip[] = [],
      allVehicles: DemoVehicle[] = [],
      validationErrors: string[] = [];
    for (const base of vehicles) {
      const v: DemoVehicle = { ...base, stages: [] };
      let available = 0,
        position = v.originPosition,
        node = v.origin,
        previous: Arc | undefined;
      const attrs = {
        vehicle_token: v.id,
        energy:
          demandsByVehicle.get(v.id)?.[0]?.energyType ||
          ("unknown" as const),
        vehicle_class:
          demandsByVehicle.get(v.id)?.[0]?.vehicleClass ||
          ("unknown" as const),
        operation_mode_raw: null,
        operation_match_status: "not_checked" as const,
        acceleration_mps2: null,
      };
      const dwell = (end: number, phase: Stage["phase"]) => {
        if (end <= available) return;
        const s: TripSegment = {
          ...attrs,
          render_id: `${v.id}:wait:${available}`,
          edge_id: `node-${node}`,
          region_ids: base.demoRegions || [],
          start: available,
          end,
          path: [position, position],
          timestamps: [available, end],
          operation: "Idle",
          speed: 0,
          event_time: -1,
        };
        v.stages.push({
          phase,
          start: available,
          end,
          position,
          segments: [s],
        });
        available = end;
      };
      for (const d of demandsByVehicle.get(v.id) || []) {
        let failed = false;
        for (const returning of [false, true]) {
          const factor = returning ? d.returnFactor : d.factor;
          const requested = returning
              ? Math.max(d.departureTime, available) + d.stopDuration
              : d.departureTime,
            tripId = `${d.id}:${returning ? "return" : "out"}`;
          const record: DailyTrip = {
            tripId,
            demandId: d.id,
            vehicleId: v.id,
            originNodeId: returning ? v.destination : v.origin,
            destinationNodeId: returning ? v.origin : v.destination,
            requestedDeparture: requested,
            departureTime: requested,
            arrivalTime: null,
            pathEdgeIds: [],
            distanceKm: 0,
            waitingSeconds: 0,
            status: "infeasible",
            vehicle: d,
            regions: [],
            returnJourney: returning,
          };
          trips.push(record);
          if (
            (!returning && (node !== v.origin || requested < available)) ||
            failed
          ) {
            record.reason = "上一行程或合法返程未完成，车辆仍在原位置";
            failed = true;
            continue;
          }
          let planned: {
            arcs: Arc[];
            motion: Motion;
            departure: number;
          } | null = null;
          const excluded = new Set<string>();
          // Waiting is at configured synthetic roadside endpoints only. It is
          // an explicit demo assumption, not a real parking permission.
          for (let wait = 0; wait <= 4 * 3600 && !planned; wait += 900) {
            const departure = requested + wait;
            if (departure >= 86400) break;
            for (let retry = 0; retry < 3; retry++) {
              const routeKey = [
                record.originNodeId,
                record.destinationNodeId,
                previous?.id,
                scenario,
                selectedRules.length
                  ? Math.floor(departure / 900)
                  : "unrestricted",
                selectedRules.length ? d.energyType : "all-energy",
                selectedRules.length ? d.vehicleClass : "all-class",
                ...excluded,
              ].join("|");
              let arcs = routeCache.get(routeKey);
              if (arcs === undefined) {
                arcs = timeRoute(
                  graph,
                  record.originNodeId,
                  record.destinationNodeId,
                  departure,
                  d,
                  originMs,
                  selectedRules,
                  factor,
                  previous,
                  excluded,
                );
                routeCache.set(routeKey, arcs);
              }
              if (!arcs) break;
              const key = `${arcs.map((a) => a.id).join(",")}@${factor}`;
              let motion = motionCache.get(key);
              if (!motion) {
                // Keep all original directed road vertices and acceleration
                // knots; additional interpolation anchors are at four seconds,
                // rather than duplicating a whole day at one-second density.
                motion = motionFor(arcs, factor, 30, Infinity);
                motionCache.set(key, motion);
              }
              const uses = arcUses(arcs, motion, departure),
                bad = uses.filter((use, i) =>
                  policyViolation(
                    use,
                    i ? arcs[i - 1] : previous,
                    d,
                    originMs,
                    selectedRules,
                  ),
                );
              if (bad.length) {
                bad.forEach((use) => excluded.add(use.arc.id));
                continue;
              }
              const errors = validateJourney(
                graph,
                uses,
                d,
                originMs,
                selectedRules,
                previous,
              );
              if (errors.length) {
                validationErrors.push(...errors);
                break;
              }
              planned = { arcs, motion, departure };
              break;
            }
            excluded.clear();
          }
          if (!planned) {
            record.reason = `${scenario === "policy" ? "政策窗口/有向路网" : "有向路网"}无合法路径（最多等待4小时或超过当日）`;
            failed = true;
            continue;
          }
          const { arcs, motion, departure } = planned;
          dwell(departure, returning ? "destination_dwell" : "origin_dwell");
          // Keep one contiguous source-way geometry instead of materializing
          // every OSM vertex as a separate data record. Independent legality
          // validation above still examines every directed arc and its times.
          const parts: TripSegment[] = [];
          const arcDistances = [0];
          arcs.forEach((a) =>
            arcDistances.push(arcDistances.at(-1)! + a.meters),
          );
          for (let index = 0; index < arcs.length; ) {
            let lastArc = index + 1;
            while (
              lastArc < arcs.length &&
              arcs[lastArc].way === arcs[index].way &&
              arcs[lastArc].reverse === arcs[index].reverse
            )
              lastArc++;
            const t0 =
              motion.times[knotIndex(motion.distances,arcDistances[index])];
            const t1 =
              motion.times[knotIndex(motion.distances,arcDistances[lastArc])];
            const first = knotIndex(motion.pathTimes,t0),
              last = knotIndex(motion.pathTimes,t1);
            const arc = arcs[index];
            parts.push({
              ...attrs,
              render_id: `${tripId}:${index}`,
              trip_id: tripId,
              edge_id: `${arc.way}-${arc.reverse ? "reverse" : "forward"}`,
              region_ids: d.regions,
              start: departure + t0,
              end: departure + t1,
              path: motion.path.slice(first, last + 1),
              timestamps: motion.pathTimes
                .slice(first, last + 1)
                .map((t) => departure + t),
              operation: "Cruise" as const,
              speed:
                ((arcDistances[lastArc] - arcDistances[index]) / (t1 - t0)) *
                3.6,
              event_time: departure + t0,
            });
            index = lastArc;
          }
          const stage: Stage = {
            phase: returning ? "inbound" : "outbound",
            start: departure,
            end: departure + motion.duration,
            tripId,
            arcs,
            motion,
            segments: splitMotionOperations(parts, motion, departure),
          };
          v.stages.push(stage);
          available = stage.end;
          node = arcs.at(-1)!.to;
          position = arcs.at(-1)!.b;
          previous = arcs.at(-1);
          Object.assign(record, {
            status: "completed",
            departureTime: departure,
            arrivalTime: available,
            pathEdgeIds: arcs.map((a) => a.id),
            distanceKm: motion.length / 1000,
            waitingSeconds: departure - requested,
            returnTripId: returning ? undefined : `${d.id}:return`,
          });
        }
      }
      dwell(
        Math.max(86400, available + 1),
        node === v.origin ? "origin_dwell" : "destination_dwell",
      );
      allVehicles.push(v);
      if(allVehicles.length%200===0 || allVehicles.length===vehicles.length)
        progress?.({scenario,done:allVehicles.length,total:vehicles.length});
    }
    if (validationErrors.length)
      throw Error(`独立行程校验失败：${validationErrors[0]}`);
    // Membership belongs to actual geometry, not the OD template label. Tag
    // waiting nodes and each driven fragment, then share those exact records
    // with stateAt, the query provider, statistics and emissions.
    const assigned = assignRegions(
      allVehicles.flatMap((v) => v.stages.flatMap((s) => s.segments)),
      regions,
    );
    // A 2D buffer is only a candidate for a bridge/tunnel. Count a driven
    // fragment in SD corridors only when the original directed source way is
    // actually one of the corridor's bridge/tunnel ways. A road underneath (or
    // a waiting node at the same lon/lat) does not become bridge traffic.
    const channelSets = regions.filter(r=>r.properties.code.startsWith('SD-'))
      .map(r=>({code:r.properties.code, ways:new Set(r.properties.source_way_ids || [])}));
    const sourceWays = new Map(combined.ways.map(w=>[w.id,w]));
    for (const segment of assigned) {
      const wayId = segment.edge_id.match(/^(osm-\d+)(?:-|:|$)/)?.[1];
      const way = wayId ? sourceWays.get(wayId) : undefined;
      segment.region_ids = segment.region_ids.filter(id=>!id.startsWith('SD-'));
      if (way && (way.tags.bridge && way.tags.bridge !== 'no' || way.tags.tunnel && way.tags.tunnel !== 'no'))
        for (const channel of channelSets) if (channel.ways.has(way.id)) segment.region_ids.push(channel.code);
    }
    const byId = new Map(assigned.map((s) => [s.render_id, s]));
    for (const v of allVehicles)
      for (const stage of v.stages)
        stage.segments = stage.segments.map((s) => byId.get(s.render_id)!);
    const tripRegions = new Map<string, Set<string>>();
    for (const s of assigned)
      if (s.trip_id) {
        const ids = tripRegions.get(s.trip_id) || new Set<string>();
        s.region_ids.forEach((id) => ids.add(id));
        tripRegions.set(s.trip_id, ids);
      }
    for (const trip of trips)
      if (trip.status === "completed")
        trip.regions = [...(tripRegions.get(trip.tripId) || [])];
    const selectedSegments = assigned.filter((s) => s.start < 86400);
    return {
      presentation: "continuous-v2",
      version: `${SIMULATION_VERSION}-${input.date}-${input.seed}-${input.fleet}-${scenario}-${rules[0].policyVersion}`,
      seed: input.seed,
      coverageEnd: 86400,
      vehicles: allVehicles,
      segments: selectedSegments,
      networkVersion: combined.version,
      sourceSha256: combined.sourceSha256,
      diagnostics: {
        arcs: graph.arcs.length,
        candidateRejections: 0,
        excluded: [...graph.rejected, `OD catalog:${templates.length}; weak components:${catalog.componentSizes.join(',')}; node-ID topology only`],
        generationMs: performance.now() - begin,
      },
      daily: {
        input,
        scenario,
        datasetId: DAILY_DATASET,
        demandVersion: `demand-v2.0.2-citywide-multishift-${input.date}-${input.seed}-${input.fleet}`,
        demands,
        trips,
        policyVersion:
          scenario === "policy"
            ? rules[0].policyVersion
            : "baseline-no-green-rule",
        simulationVersion: SIMULATION_VERSION,
        originMs,
        validationErrors,
        regionMembershipVersion: REGION_MEMBERSHIP_VERSION,
      },
    };
  };
  return {
    baseline: calculate("baseline"),
    policy: calculate("policy"),
    rules,
    input,
  };
}
/** Illustrative kg CO₂ per kilometre in the daily transport model. */
export function dailyCarbonFactor(energy: PolicyVehicle["energyType"], category: PolicyVehicle["vehicleClass"]){
  if(energy==="unknown" || category==="unknown")return null;
  return energy==="electric" ? {light:0.12,medium:0.26,heavy:0.48}[category] : {light:0.32,medium:0.68,heavy:1.05}[category];
}
export function dailyMetrics(schedule: DemoSchedule, filter: QueryFilter) {
  const daily = schedule.daily;
  if (!daily) throw Error("当前数据没有全天行程需求，无法政策重算");
  const selected = schedule.segments.filter((s) => matches(s, filter));
  const selectedTrips = new Set(
    selected.flatMap((s) => (s.trip_id ? [s.trip_id] : [])),
  );
  const fullDay = filter.start === 0 && filter.end === 86400;
  const trips = daily.trips.filter(
    (t) =>
      filter.classes.includes(t.vehicle.vehicleClass) &&
      filter.energies.includes(t.vehicle.energyType) &&
      (t.status === "infeasible"
        ? !filter.regions.length &&
          (fullDay ||
            (t.requestedDeparture >= filter.start &&
              t.requestedDeparture < filter.end))
        : selectedTrips.has(t.tripId)),
  );
  let distance = 0,
    driving = 0,
    emissions = 0,
    includedKm = 0;
  for (const s of selected)
    if (s.trip_id) {
      const clipped = clipSegment(s, filter.start, filter.end),
        km = pathKm(clipped.path);
      distance += km;
      driving += clipped.end - clipped.start;
      const factor=dailyCarbonFactor(s.energy,s.vehicle_class);
      if(factor===null)continue;
      includedKm += km;
      // Explicit illustrative operational energy boundary: diesel tailpipe CO2,
      // electric grid CO2 (not CO2e, not full life cycle, not all NEVs).
      emissions += km * factor;
    }
  const hourly = Array.from(
    { length: 24 },
    (_, hour) =>
      selected.filter(
        (s) =>
          s.event_time >= Math.max(filter.start, hour * 3600) &&
          s.event_time < Math.min(filter.end, (hour + 1) * 3600),
      ).length,
  );
  return {
    trips: trips.length,
    completed: trips.filter((t) => t.status === "completed").length,
    infeasible: trips.filter((t) => t.status === "infeasible").length,
    distanceKm: distance,
    drivingHours: driving / 3600,
    waitingHours:
      trips.reduce(
        (n, t) =>
          n +
          Math.max(
            0,
            Math.min(t.departureTime, filter.end) -
              Math.max(t.requestedDeparture, filter.start),
          ),
        0,
      ) / 3600,
    passages: selected.filter(
      (s) => s.event_time >= filter.start && s.event_time < filter.end,
    ).length,
    emissionsKg: includedKm ? emissions : distance ? null : 0,
    includedKm,
    hourly,
    vehicles: new Set(selected.map((s) => s.vehicle_token)).size,
  };
}
