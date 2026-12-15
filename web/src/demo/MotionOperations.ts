import type { Operation, TripSegment } from "../contracts";
import type { Motion } from "./DemoOdSchedule";
import { clipSegment } from "../traffic/engine";
import { pathKm } from "../emissions/DemoEmissionProvider";
// Acceleration in m/s²; hysteresis ignores tiny changes in digitized curvature.
export const modeThreshold = { enter: 0.12, leave: 0.08 };
export function motionModes(motion: Motion) {
  const runs: { start: number; end: number; operation: Operation }[] = [];
  let mode: Operation = "Cruise";
  for (let i = 0; i < motion.times.length - 1; i++) {
    const start = motion.times[i],
      end = motion.times[i + 1];
    const acceleration =
      (motion.speeds[i + 1] - motion.speeds[i]) / (end - start);
    mode =
      acceleration >= modeThreshold.enter ||
      (mode === "Accel" && acceleration > modeThreshold.leave)
        ? "Accel"
        : acceleration <= -modeThreshold.enter ||
            (mode === "Decel" && acceleration < -modeThreshold.leave)
          ? "Decel"
          : "Cruise";
    if (runs.at(-1)?.operation === mode) runs.at(-1)!.end = end;
    else runs.push({ start, end, operation: mode });
  }
  return runs;
}
/** Partition existing anchors, never regenerate motion. A mode transition is not
 * another road entry: only the slice containing the original entry owns it. */
export function splitMotionOperations(
  parts: TripSegment[],
  motion: Motion,
  stageStart: number,
) {
  const modes = motionModes(motion);
  return parts.flatMap((part) =>
    modes.flatMap((run, index) => {
      const start = Math.max(part.start, stageStart + run.start),
        end = Math.min(part.end, stageStart + run.end);
      if (end - start < 1e-9) return [];
      const clipped = clipSegment(part, start, end);
      return [
        {
          ...part,
          ...clipped,
          render_id: `${part.render_id}:mode${index}`,
          operation: run.operation,
          speed: (3.6 * pathKm(clipped.path) * 1000) / (end - start),
          event_time:
            part.event_time >= start && part.event_time < end
              ? part.event_time
              : -1,
        },
      ];
    }),
  );
}
