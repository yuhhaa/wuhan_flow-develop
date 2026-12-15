import type { QueryFilter, TripSegment } from "../contracts";
import { pathKm } from "../emissions/DemoEmissionProvider";
import { clipSegment } from "../traffic/engine";

/** Decoded synthetic trips share immutable road shapes even at different times. */
export function queryDistanceKm(filter: QueryFilter) {
  const fullShapes = new WeakMap<number[][], number>();
  return (segment: TripSegment) => {
    const times = segment.timestamps;
    const last = times.length - 1;
    const complete = filter.start <= segment.start && filter.end >= segment.end
      && times[0] === segment.start && times[last] === segment.end
      && times[1] > times[0] && times[last] > times[last - 1];
    if (complete) {
      const cached = fullShapes.get(segment.path);
      if (cached !== undefined) return cached;
    }
    const km = pathKm(clipSegment(segment, filter.start, filter.end).path);
    if (complete) fullShapes.set(segment.path, km);
    return km;
  };
}
