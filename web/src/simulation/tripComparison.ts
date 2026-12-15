import type { QueryFilter } from "../contracts";
import { dailyCarbonFactor, type DailyTrip, type DailyPair } from "./daily";

export function pairProblem(pair: DailyPair, originMs: number) {
  const base = pair.baseline.daily, policy = pair.policy.daily;
  if (!base || !policy || base.originMs !== originMs || policy.originMs !== originMs ||
      base.demandVersion !== policy.demandVersion || pair.baseline.networkVersion !== pair.policy.networkVersion)
    return "两侧日期、运输需求版本或路网不一致";
  if (base.trips.length !== policy.trips.length) return "两侧行程总数不同";
  const ids = new Map(base.trips.map(t=>[t.tripId,t.demandId]));
  if (ids.size !== base.trips.length) return "基准存在重复行程 ID";
  for(const t of policy.trips){
    if (!ids.has(t.tripId) || ids.get(t.tripId)!==t.demandId) return "行程 ID 重复、缺失或所属需求不同";
    ids.delete(t.tripId);
  }
  return "";
}

// Select departures and region membership on the policy side, matching the historical detour cohort.
export function compareTrips(
  baseTrips: DailyTrip[],
  policyTrips: DailyTrip[],
  filter: QueryFilter,
  includeDetails = false,
) {
  const base = new Map(baseTrips.map((t) => [t.tripId, t]));
  let common = 0,
    longerKm = 0,
    netKm = 0,
    elapsedSeconds = 0,
    timed = 0,
    kg = 0,
    withFactors = 0;
  const details: {tripId:string; baselineStatus:string; policyStatus:string; baselineKg:number|null; policyKg:number|null; exclusion:string}[] = [];
  let total = 0, baseCompleted = 0, policyCompleted = 0, baselineKg = 0;
  let newlyFailed = 0,
    restored = 0;
  for (const t of policyTrips) {
    const b = base.get(t.tripId);
    if (
      !b ||
      t.requestedDeparture < filter.start ||
      t.requestedDeparture >= filter.end ||
      !filter.classes.includes(t.vehicle.vehicleClass) ||
      !filter.energies.includes(t.vehicle.energyType) ||
      (filter.regions.length &&
        !filter.regions.some((r) => t.regions.includes(r)))
    )
      continue;
    total++;
    if (b.status === "completed") baseCompleted++;
    if (t.status === "completed") policyCompleted++;
    if (b.status === "completed" && t.status === "infeasible") newlyFailed++;
    if (b.status === "infeasible" && t.status === "completed") restored++;
    if (b.status !== "completed" || t.status !== "completed") {
      if (includeDetails) details.push({tripId:t.tripId,baselineStatus:b.status,policyStatus:t.status,baselineKg:null,policyKg:null,exclusion:"两侧未共同完成"});
      continue;
    }
    common++;
    const km = t.distanceKm - b.distanceKm;
    netKm += km;
    longerKm += Math.max(0, km);
    if (t.arrivalTime !== null && b.arrivalTime !== null) {
      elapsedSeconds +=
        t.arrivalTime -
        t.requestedDeparture -
        (b.arrivalTime - b.requestedDeparture);
      timed++;
    }
    const a = dailyCarbonFactor(b.vehicle.energyType, b.vehicle.vehicleClass),
      z = dailyCarbonFactor(t.vehicle.energyType, t.vehicle.vehicleClass);
    if (a !== null && z !== null) {
      kg += t.distanceKm * z - b.distanceKm * a;
      baselineKg += b.distanceKm * a;
      withFactors++;
    }
    if (includeDetails) details.push({tripId:t.tripId,baselineStatus:b.status,policyStatus:t.status,baselineKg:a===null?null:b.distanceKm*a,policyKg:z===null?null:t.distanceKm*z,exclusion:a===null || z===null?"车型或能源无排放因子":""});
  }
  return {
    common,
    netKm: common ? netKm : null,
    longerKm: common ? longerKm : null,
    elapsedHours: common && timed === common ? elapsedSeconds / 3600 : null,
    kg: withFactors ? kg : null,
    withFactors,
    total, baseCompleted, policyCompleted,
    reductionRate: withFactors && baselineKg > 0 ? -kg / baselineKg : null,
    ...(includeDetails ? {details} : {}),
    newlyFailed: filter.regions.length ? null : newlyFailed,
    restored: filter.regions.length ? null : restored,
  };
}
