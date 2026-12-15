import type { RoadLightingMode } from "../stores/displaySettings";
import type { CapabilityState } from "../contracts";
export function roadLightingVisible(
  mode: RoadLightingMode,
  playing: boolean,
  hasGeometry: boolean,
  status: CapabilityState,
) {
  return (
    hasGeometry &&
    (status === "ready" || status === "partial" || status === "empty") &&
    (mode === "manual" || (mode === "playing" && playing))
  );
}
export { particleHeadStyle } from "../map/ParticleScalePolicy";
