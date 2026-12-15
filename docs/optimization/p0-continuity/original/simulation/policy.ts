import booleanPointInPolygon from "@turf/boolean-point-in-polygon";
import type { Polygon, MultiPolygon } from "geojson";
import type { Energy, VehicleClass } from "../contracts";
import {knotIndex,type Arc,type Graph,type Motion} from "../demo/DemoOdSchedule";

export interface PolicyRule {
  policyId: string;
  policyVersion: string;
  effectiveFrom: string;
  effectiveTo: string;
  zoneId: string;
  geometry: Polygon | MultiPolygon;
  roadRestriction: "occupancy" | "entry";
  vehicleClass: VehicleClass[];
  energyType: Energy[];
  vehicleBodyType: string[];
  allowedTimeWindows: [number, number][];
  prohibitedTimeWindows: [number, number][];
  exceptions: string[];
  sourceReference: string;
  verificationStatus: "demo_assumption";
  excludedRoadIds: string[];
}
export interface IndexedRule extends Omit<PolicyRule,"geometry"> {
  coverage: Map<string,[number,number][]>;
  weekdays: number[];
}
export type JourneyRule = PolicyRule | IndexedRule;
export interface PolicyVehicle {
  vehicleClass: VehicleClass;
  energyType: Energy;
  vehicleBodyType: string;
}
const cross = (a: number[], b: number[]) => a[0] * b[1] - a[1] * b[0];
/** Split at every boundary crossing, then test interiors. Touching a boundary
 * alone is not entering. Handles holes, through crossings and multipart zones. */
export function interiorIntervals(
  a: number[],
  b: number[],
  geometry: Polygon | MultiPolygon,
): [number, number][] {
  const cuts = [0, 1],
    d = [b[0] - a[0], b[1] - a[1]];
  const rings =
    geometry.type === "Polygon"
      ? geometry.coordinates
      : geometry.coordinates.flat();
  for (const ring of rings)
    for (let i = 1; i < ring.length; i++) {
      const c = ring[i - 1],
        e = [ring[i][0] - c[0], ring[i][1] - c[1]],
        den = cross(d, e);
      if (Math.abs(den) < 1e-16) continue;
      const q = [c[0] - a[0], c[1] - a[1]],
        t = cross(q, e) / den,
        u = cross(q, d) / den;
      if (t > 0 && t < 1 && u >= 0 && u <= 1) cuts.push(t);
    }
  const sorted = [...new Set(cuts)].sort((x, y) => x - y),
    intervals: [number, number][] = [];
  for (let i = 1; i < sorted.length; i++) {
    const x = sorted[i - 1],
      y = sorted[i],
      m = (x + y) / 2;
    if (
      booleanPointInPolygon([a[0] + d[0] * m, a[1] + d[1] * m], geometry, {
        ignoreBoundary: true,
      })
    )
      intervals.push([x, y]);
  }
  return intervals;
}
export function windowContains(seconds: number, windows: [number, number][]) {
  const t = ((seconds % 86400) + 86400) % 86400;
  return windows.some(([a, b]) => (a < b ? t >= a && t < b : t >= a || t < b));
}
function nominalDeniedAt(
  rule: JourneyRule,
  vehicle: PolicyVehicle,
  absoluteMs: number,
  openingDayWindows = false,
) {
  if ("coverage" in rule) {
    if (!rule.vehicleClass.includes(vehicle.vehicleClass) || !rule.energyType.includes(vehicle.energyType)) return false;
    const local = new Date(absoluteMs + 8 * 3600000);
    const seconds = local.getUTCHours()*3600 + local.getUTCMinutes()*60 + local.getUTCSeconds();
    return rule.prohibitedTimeWindows.some(([start,end]) => {
      if (!windowContains(seconds, [[start,end]])) return false;
      const opening = start > end && seconds < end ? new Date(+local-86400000) : local;
      const date = opening.toISOString().slice(0,10);
      return date >= rule.effectiveFrom && date <= rule.effectiveTo && rule.weekdays.includes(opening.getUTCDay());
    });
  }
  const day = new Date(absoluteMs + 8 * 3600000).toISOString().slice(0, 10);
  const inDate = day >= rule.effectiveFrom && day <= rule.effectiveTo;
  if (!openingDayWindows && !inDate) return false;
  // Unknown attributes never acquire an exception.
  const hasUnknown =
    vehicle.energyType === "unknown" ||
    vehicle.vehicleClass === "unknown" ||
    vehicle.vehicleBodyType === "unknown";
  if (!hasUnknown && rule.exceptions.includes(vehicle.energyType)) return false;
  const applicable =
    (vehicle.vehicleClass === "unknown" ||
      rule.vehicleClass.includes(vehicle.vehicleClass)) &&
    (hasUnknown || rule.energyType.includes(vehicle.energyType)) &&
    (vehicle.vehicleBodyType === "unknown" ||
      rule.vehicleBodyType.includes(vehicle.vehicleBodyType));
  if (!applicable) return false;
  const seconds = absoluteMs / 1000 + 8 * 3600;
  if (openingDayWindows) {
    return (inDate && rule.allowedTimeWindows.length > 0 && !windowContains(seconds, rule.allowedTimeWindows)) ||
      rule.prohibitedTimeWindows.some(([start,end]) => {
        if (!windowContains(seconds, [[start,end]])) return false;
        const afterMidnight = start > end && ((seconds % 86400 + 86400) % 86400) < end;
        const opening = afterMidnight ? new Date(absoluteMs + 8*3600000 - 86400000).toISOString().slice(0,10) : day;
        return opening >= rule.effectiveFrom && opening <= rule.effectiveTo;
      });
  }
  return (
    (rule.allowedTimeWindows.length > 0 &&
      !windowContains(seconds, rule.allowedTimeWindows)) ||
    windowContains(seconds, rule.prohibitedTimeWindows)
  );
}
/** The margin extends the end of each applicable closed interval. A vehicle
 * may use a road at t only when [t-margin, t] contains no prohibited instant. */
export function deniedAt(rule: JourneyRule, vehicle: PolicyVehicle, ms: number, openingDay = false, margin = 0) {
  if (nominalDeniedAt(rule, vehicle, ms, openingDay)) return true;
  if (!margin) return false;
  const start = ms - margin * 1000;
  if (nominalDeniedAt(rule, vehicle, start, openingDay)) return true;
  // A short closure may lie entirely between these endpoints. Shanghai dates
  // and weekday/effective-date changes can switch the rule at midnight too.
  const dayMs = 86400000, offset = 8 * 3600000;
  const switches = [0, ...rule.allowedTimeWindows.flat(), ...rule.prohibitedTimeWindows.flat()];
  for (let day = Math.floor((start+offset)/dayMs); day <= Math.floor((ms+offset)/dayMs); day++)
    for (const second of switches) {
      const cut = day * dayMs - offset + second * 1000;
      if (start < cut && cut < ms && nominalDeniedAt(rule, vehicle, cut, openingDay)) return true;
    }
  return false;
}
export interface ArcUse {
  arc: Arc;
  start: number;
  end: number;
  timeAtFraction?: (fraction:number)=>number;
}
const zoneCache = new WeakMap<PolicyRule["geometry"], WeakMap<Arc, [number, number][]>>();
const graphCache = new WeakMap<Graph, Map<string, Arc>>();
// Split graphs may give different pieces the same textual edge ID.
export function cachedInterior(rule: PolicyRule, arc: Arc) {
  let cache = zoneCache.get(rule.geometry);
  if (!cache) {cache=new WeakMap(); zoneCache.set(rule.geometry,cache);}
  let spans=cache.get(arc);
  if (!spans) { spans=interiorIntervals(arc.a,arc.b,rule.geometry); cache.set(arc,spans); }
  return spans;
}
export function policyViolation(
  use: ArcUse,
  previous: Arc | undefined,
  vehicle: PolicyVehicle,
  originMs: number,
  rules: JourneyRule[],
  checkPreviousInterval = false,
  onViolation?: (rule: JourneyRule, from: number, to: number, at: number) => void,
  margin = 0,
) {
  for (const rule of rules) {
    if (rule.excludedRoadIds.includes(use.arc.way)) continue;
    const spans = "coverage" in rule ? rule.coverage.get(use.arc.id) : cachedInterior(rule,use.arc);
    if (!spans) continue;
    for (const [lo, hi] of spans) {
      if (rule.roadRestriction === "entry" && lo === 0 && previous &&
        ("coverage" in rule ? rule.coverage.get(previous.id)?.some(([,end])=>end===1) :
          checkPreviousInterval ? !rule.excludedRoadIds.includes(previous.way) && cachedInterior(rule,previous).some(([,end])=>end===1) :
          booleanPointInPolygon(previous.a,rule.geometry,{ignoreBoundary:true}))) continue;
      const from = use.timeAtFraction ? use.timeAtFraction(lo) : use.start + lo * (use.end - use.start),
        to = use.timeAtFraction ? use.timeAtFraction(hi) : use.start + hi * (use.end - use.start);
      const cuts = [from, Math.max(from, to - 1e-6)];
      if (rule.roadRestriction === "occupancy") {
        // Evaluate both sides of all time switches, including cross-midnight runs.
        for (
          let day = Math.floor(from / 86400) - 1;
          day <= Math.floor(to / 86400) + 1;
          day++
        )
          for (const w of [
            ...rule.allowedTimeWindows,
            ...rule.prohibitedTimeWindows,
          ])
            for (const t of w)
              if (day * 86400 + t > from && day * 86400 + t < to)
                cuts.push(day * 86400 + t);
      }
      if (margin && rule.roadRestriction === "occupancy") {
        const midnight = (Math.floor(from / 86400) + 1) * 86400;
        if (midnight < to) cuts.push(midnight);
      }
      const violation = (rule.roadRestriction === "entry" ? [from] : cuts).find(t =>
        deniedAt(rule,vehicle,originMs+t*1000,checkPreviousInterval,margin));
      if(violation!==undefined) {
        onViolation?.(rule, from, to, violation);
        return `${rule.policyId}: ${use.arc.id} @ ${("coverage" in rule ? violation : from).toFixed(1)}s`;
      }
    }
  }
  return null;
}
export function arcUses(
  arcs: Arc[],
  motion: Motion,
  departure: number,
): ArcUse[] {
  let distance = 0;
  return arcs.map((arc) => {
    const beginDistance=distance;
    const start = motion.times[knotIndex(motion.distances,distance)];
    distance += arc.meters;
    const end = motion.times[knotIndex(motion.distances,distance)];
    const timeAtFraction=(fraction:number)=>{
      const target=beginDistance+arc.meters*fraction;
      let lo=0,hi=motion.distances.length-1;
      while(lo+1<hi){const mid=(lo+hi)>>1;if(motion.distances[mid]<=target)lo=mid;else hi=mid;}
      const dt=motion.times[lo+1]-motion.times[lo],v=motion.speeds[lo],a=(motion.speeds[lo+1]-v)/dt,ds=Math.max(0,target-motion.distances[lo]);
      const t=ds===0?0:Math.abs(a)<1e-10?ds/Math.max(v,1e-10):2*ds/(v+Math.sqrt(Math.max(0,v*v+2*a*ds)));
      return departure+motion.times[lo]+Math.min(dt,t);
    };
    return { arc, start: departure + start, end: departure + end,timeAtFraction };
  });
}
/** Independent validator, used after generation and in tests. Never repairs a path. */
export function validateJourney(
  graph: Graph,
  uses: ArcUse[],
  vehicle: PolicyVehicle,
  originMs: number,
  rules: JourneyRule[],
  previous?: Arc,
  checkPreviousInterval = false,
  margin = 0,
) {
  const errors: string[] = [];
  let validArcs = graphCache.get(graph);
  if (!validArcs) {
    validArcs = new Map(graph.arcs.map((a) => [a.id, a]));
    graphCache.set(graph, validArcs);
  }
  for (let i = 0; i < uses.length; i++) {
    const use = uses[i],
      prev = i ? uses[i - 1].arc : previous;
    const source = validArcs.get(use.arc.id);
    if (!source || source!==use.arc && JSON.stringify(source) !== JSON.stringify(use.arc))
      errors.push(`unknown or altered arc ${use.arc.id}`);
    if (!graph.allowed(prev, use.arc))
      errors.push(`disconnected/turn restriction ${use.arc.id}`);
    if (
      !(use.end > use.start) ||
      (i && Math.abs(uses[i - 1].end - use.start) > 0.01)
    )
      errors.push(`invalid time ${use.arc.id}`);
    const error = policyViolation(use, prev, vehicle, originMs, rules, checkPreviousInterval, undefined, margin);
    if (error) errors.push(error);
  }
  return errors;
}
