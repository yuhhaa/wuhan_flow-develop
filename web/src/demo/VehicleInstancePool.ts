import { stateAt, type DemoSchedule, type DemoVehicle } from "./DemoOdSchedule";
import type { Particle } from "../traffic/engine";

export type InstanceState =
  | "pending"
  | "moving"
  | "arrived"
  | "returning"
  | "idle-recycle";
export interface VehicleInstance extends Particle {
  vehicleId: string;
  daily: boolean;
  pathId: string;
  startTime: number;
  duration: number;
  speedFactor: number;
  spawnDelay: number;
  pauseAtEnd: number;
  returnDelay: number;
  state: InstanceState;
  alpha: number;
  vehicle: DemoVehicle;
}
export const smoothFade = (t: number) => {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
};
/** Allocate once per dataset, never at a frame, color change, pause or seek. */
export function createVehiclePool(schedule: DemoSchedule): VehicleInstance[] {
  return schedule.vehicles.map((vehicle) => {
    const s = vehicle.stages[0].segments[0],
      first = vehicle.stages.find((s)=>s.motion) || vehicle.stages[0];
    return {
      id: vehicle.id,
      vehicleId: vehicle.id,
      daily: !!schedule.daily,
      vehicle,
      pathId: first.tripId!,
      startTime: first.start,
      duration: first.end - first.start,
      speedFactor: vehicle.factor,
      spawnDelay: first.start,
      pauseAtEnd: vehicle.destinationDwell,
      returnDelay: vehicle.destinationDwell,
      state: "pending",
      alpha: 1,
      path: s.path,
      timestamps: s.timestamps,
      start: s.start,
      end: s.end,
      weight: 1,
      energy: s.energy,
      operation: s.operation,
      speed: 0,
    };
  });
}
/** Pure time lookup, with deterministic updates to stable rendering instances. */
export function updateVehiclePool(
  pool: VehicleInstance[],
  time: number,
  continuous: boolean,
) {
  const states = new Map<string, NonNullable<ReturnType<typeof stateAt>>>();
  for (const p of pool) {
    const s = stateAt(p.vehicle, time);
    if (!s) {
      p.alpha = 0;
      continue;
    }
    states.set(p.id, s);
    const pending = continuous && time < p.spawnDelay;
    p.state = pending
      ? "pending"
      : s.phase === "outbound"
        ? "moving"
        : s.phase === "inbound"
          ? "returning"
          : s.phase === "destination_dwell"
            ? "arrived"
            : "idle-recycle";
    p.alpha = 1;
    if (p.daily && !s.stage.motion) {
      // Long depot stops leave the drawing after arrival and reappear before
      // the next departure. Keep the underlying vehicle and its entire dwell.
      const since = time - s.stage.start, until = s.stage.end - time;
      const arriving = s.stage.start > 0 ? smoothFade((45-since)/15) : 0;
      const departing = s.stage.end < 86400 ? smoothFade((30-until)/15) : 0;
      p.alpha = Math.max(arriving,departing);
    }
    p.pathId = s.stage.tripId || `${p.id}:${s.stage.start}:${s.phase}`;
    p.path = s.segment.path;
    p.timestamps = s.segment.timestamps;
    p.start = s.segment.start;
    p.end = s.segment.end;
    p.operation = s.segment.operation;
    p.speed = s.speed;
    p.edgeId = s.segment.edge_id;
    p.vehicleClass = s.segment.vehicle_class;
  }
  return states;
}
