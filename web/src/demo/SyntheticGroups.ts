import type { DemoSchedule, DemoVehicle } from "./DemoOdSchedule";
import { vehicleClasses } from "../filters/dictionaries";
import type { VehicleInstance } from "./VehicleInstancePool";

/** Explicit new data generation, not arbitrary clustering of real trajectories.
 * Keep fleet size and lawful source routes; each group has four identical
 * synthetic member scripts, and groups keep independent seeded departures. */
export function generateSyntheticGroups(schedule: DemoSchedule) {
  const fleets = new Map<string, DemoVehicle[]>();
  for (const v of schedule.vehicles) {
    const key = v.demoRegions?.join(",") || "core";
    fleets.set(key, [...(fleets.get(key) || []), v]);
  }
  const vehicles: DemoVehicle[] = [];
  let unit = 0;
  for (const fleet of fleets.values()) {
    const count = Math.ceil(fleet.length / 4);
    for (let g = 0; g < count; g++, unit++) {
      const source = fleet[g],
        group = `SYN-GROUP-${String(unit + 1).padStart(2, "0")}`;
      for (
        let member = 0;
        member < 4 && g * 4 + member < fleet.length;
        member++
      ) {
        const id = fleet[g * 4 + member].id;
        const replace = (s: string) => id + s.slice(source.id.length);
        const stages = source.stages.map((stage) => ({
          ...stage,
          tripId: stage.tripId ? replace(stage.tripId) : undefined,
          segments: stage.segments.map((s) => ({
            ...s,
            vehicle_token: id,
            render_id: replace(s.render_id),
            trip_id: s.trip_id ? replace(s.trip_id) : undefined,
            vehicle_class: vehicleClasses[unit % vehicleClasses.length],
            energy: (["electric", "fuel", "unknown"] as const)[unit % 3],
          })),
        }));
        vehicles.push({ ...source, id, displayGroupId: group, stages });
      }
    }
  }
  schedule.vehicles = vehicles;
  schedule.segments = vehicles.flatMap((v) =>
    v.stages
      .flatMap((s) => s.segments)
      .filter((s) => s.start < schedule.coverageEnd),
  );
}

export interface MovingUnit extends VehicleInstance {
  members: VehicleInstance[];
}
/** Stable rendering pool, partitioned only by declared compatible synthetic
 * membership. Colors, camera and time never alter membership or statistics. */
export function createMovingUnits(
  pool: VehicleInstance[],
  maxWeight: number,
): MovingUnit[] {
  const groups = new Map<string, VehicleInstance[]>();
  for (const p of pool) {
    const key = p.vehicle.displayGroupId || p.id;
    groups.set(key, [...(groups.get(key) || []), p]);
  }
  const units: MovingUnit[] = [];
  for (const [key, members] of groups)
    for (
      let i = 0;
      i < members.length;
      i += Math.max(1, Math.floor(maxWeight))
    ) {
      const part = members.slice(i, i + Math.max(1, Math.floor(maxWeight)));
      units.push({
        ...part[0],
        id: `${key}/${i}`,
        weight: part.length,
        members: part,
      });
    }
  return units;
}
export function updateMovingUnits(units: MovingUnit[]) {
  for (const unit of units) {
    const { id, weight, members } = unit;
    Object.assign(unit, members[0], { id, weight, members });
  }
}
