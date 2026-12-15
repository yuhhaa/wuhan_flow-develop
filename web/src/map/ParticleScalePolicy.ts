/** Geographic demonstration symbol, deliberately larger than a vehicle body. */
export const particleScale = {
  radiusMeters: 16,
  haloRatio: 1.3,
  trailMeters: 3,
  maxRadiusPixels: 32,
  // Only a 2 CSS-pixel diameter floor for the very distant city view. Normal
  // region/detail zooms use geographic projection, not this visibility guard.
  minRadiusPixels: 1,
};
/** Bounded symbol weight, not a literal truck footprint or an extra stat multiplier. */
export const particleWeightScale = (weight: number) =>
  1 + 0.08 * Math.log2(Math.max(1, Math.min(20, weight)));
export const clampParticleScale = (scale: number) =>
  Math.max(0.5, Math.min(3, scale));
export function particleHeadStyle(scale: number, followMap = true) {
  return {
    radiusUnits: followMap ? ("meters" as const) : ("pixels" as const),
    radiusScale: 1,
    getRadius:
      (followMap ? particleScale.radiusMeters : 4) * clampParticleScale(scale),
    radiusMinPixels: particleScale.minRadiusPixels,
    radiusMaxPixels: particleScale.maxRadiusPixels,
    billboard: false,
    stroked: true,
    lineWidthUnits: followMap ? ("meters" as const) : ("pixels" as const),
    getLineWidth: 0.7 * clampParticleScale(scale),
    lineWidthMinPixels: 0,
    lineWidthMaxPixels: 2,
    getLineColor: [232, 255, 255, 225] as [number, number, number, number],
  };
}
