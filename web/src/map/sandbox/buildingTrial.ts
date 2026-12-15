// Only isolated preview builds read the version-matched manifest supplied by the local server.
export type BuildingTrial = {
  release:
    | "geometry"
    | "attributes"
    | "combined-2a"
    | "materials"
    | "materials-2a"
    | "city-2a"
    | "flat-2a";
  materials: string[];
  stableGrid?: boolean;
  compactBuffers?: boolean;
  integerPaint?: boolean;
  profiles?: Record<string, unknown>[];
  occupied: Record<string, Record<string, number[]>>;
};
declare global {
  interface Window {
    wuhanBuildingTrial?: BuildingTrial;
  }
}
export const buildingTrial =
  import.meta.env.VITE_LOD1_BATCH2 === "1"
    ? window.wuhanBuildingTrial
    : undefined;
export const hasBatch2A = buildingTrial?.release.endsWith("-2a") ?? false;
