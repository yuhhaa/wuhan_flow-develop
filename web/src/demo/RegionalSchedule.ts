import type { Roads, RegionFeature } from "../contracts";
import { generateSchedule, type RoutingNetwork } from "./DemoOdSchedule";
import { generateSyntheticGroups } from "./SyntheticGroups";
import { corridorSchedules } from './CorridorSchedule';
export interface RegionalNetwork {
  code: string;
  bbox: [number, number, number, number];
  network: RoutingNetwork;
}
/** Fixed regional fleets share the same finite replay window and stateAt logic.
 * Failed candidates are reported rather than fabricated or reversed. */
export function regionalSchedule(
  base: RoutingNetwork,
  roads: Roads,
  areas: RegionalNetwork[],
  regions: RegionFeature[] = [],
) {
  const result = generateSchedule(base, roads, 20260927, 1800, true);
  result.vehicles.forEach((v) => (v.demoRegions = ["LT-01", "LS-01"]));
  for (let i = 0; i < areas.length; i++) {
    const area = areas[i];
    try {
      const schedule = generateSchedule(
        area.network,
        roads,
        20261010 + i * 991,
        1800,
        true,
        { bbox: area.bbox, fleet: 12, pairs: 2, prefix: `SYN-${area.code}` },
      );
      schedule.vehicles.forEach((v) => (v.demoRegions = [area.code]));
      result.vehicles.push(...schedule.vehicles);
      result.segments.push(...schedule.segments);
      result.diagnostics.arcs += schedule.diagnostics.arcs;
      result.diagnostics.generationMs += schedule.diagnostics.generationMs;
      result.diagnostics.excluded.push(...schedule.diagnostics.excluded);
    } catch {
      result.diagnostics.excluded.push(
        `${area.code}: loaded directed network cannot support selected round trips`,
      );
    }
  }
  const combined={...base,ways:[...new Map([base,...areas.map(a=>a.network)].flatMap(n=>n.ways).map(w=>[w.id,w])).values()],restrictions:[base,...areas.map(a=>a.network)].flatMap(n=>n.restrictions)};
  for(const item of corridorSchedules(combined,roads,regions)){
    if(!item.schedule){result.diagnostics.excluded.push(`${item.code}: ${item.reason}`);continue;}
    result.vehicles.push(...item.schedule.vehicles);
    result.segments.push(...item.schedule.segments);
  }
  generateSyntheticGroups(result);
  result.version = `continuous-v6-corridors-regions-${areas.length + 3}-fleet${result.vehicles.length}-seed-20261010-window-1800`;
  result.networkVersion = "osm-hankou-20260922-regions-20261010";
  result.sourceSha256 = [
    base.sourceSha256,
    ...areas.map((a) => a.network.sourceSha256),
  ].join(":");
  return result;
}
