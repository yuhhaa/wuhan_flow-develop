import type { Arc } from "../demo/DemoOdSchedule";
import { cachedInterior, type JourneyRule } from "../simulation/policy";

// Constant road-class speeds are required: each offset from the depot is then independent of departure.
export function candidateDepartures(
  paths: Iterable<Arc[]>,
  rules: JourneyRule[],
  planned: number,
  windowSeconds: number,
  deadlineSeconds: number,
  seconds: (a: Arc) => number,
  margin = 0,
) {
  const waits = new Set<number>([0, windowSeconds]);
  for (let w = 300; w < windowSeconds; w += 300) waits.add(w);
  function addBoundary(w: number) {
    // Both neighbours are needed for a half-open restriction. Search precision is one second here.
    for (const t of [Math.ceil(w) - 1, Math.ceil(w), Math.floor(w) + 1])
      if (t >= 0 && t <= windowSeconds) waits.add(t);
  }
  for (const path of paths) {
    let elapsed = 0;
    for (const arc of path) {
      const duration = seconds(arc);
      for (const rule of rules) {
        if (rule.excludedRoadIds.includes(arc.way)) continue;
        const spans =
          "coverage" in rule
            ? rule.coverage.get(arc.id)
            : cachedInterior(rule, arc);
        for (const [lo, hi] of spans ?? []) {
          for (const fraction of rule.roadRestriction === "entry"
            ? [lo]
            : [lo, hi]) {
            const first = planned + elapsed + duration * fraction;
            for (
              let day = Math.floor(first / 86400) - 1;
              day <= Math.floor((first + windowSeconds) / 86400) + 1;
              day++
            ) {
              for (const t of [
                0,
                ...rule.allowedTimeWindows.flat(),
                ...rule.prohibitedTimeWindows.flat(),
              ]) {
                addBoundary(day * 86400 + t - first);
                if (margin) addBoundary(day * 86400 + t + margin - first);
              }
            }
          }
        }
      }
      elapsed += duration;
    }
    addBoundary(deadlineSeconds - elapsed);
  }
  return [...waits].sort((a, b) => a - b);
}
