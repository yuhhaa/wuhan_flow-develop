import type { Geometry } from "geojson";
import type { RegionFeature, TripSegment } from "../contracts";
import { createRegionMatcher, regionSemantic } from './RegionMembership';
import type { DemoSchedule } from "../demo/DemoOdSchedule";
export type Bounds = [number, number, number, number];
// Coverage of the acquired local OSM assets, independent of research boundaries.
export const basemapCoverage: Bounds = [114.282, 30.574, 114.312, 30.598];
export const labelPolicy = {
  mainRoadZoom: 15.1,
  detailZoom: 16.5,
  separation: 100,
};
export function coordinates(g: Geometry): number[][] {
  if (g.type === "GeometryCollection") return g.geometries.flatMap(coordinates);
  const result: number[][] = [];
  const walk = (v: unknown) => {
    if (Array.isArray(v)) {
      if (typeof v[0] === "number") result.push(v as number[]);
      else v.forEach(walk);
    }
  };
  walk(g.coordinates);
  return result;
}
export function boundsOf(points: number[][]): Bounds | null {
  const valid = points.filter(
    (p) =>
      p.length >= 2 &&
      p.slice(0, 2).every(Number.isFinite) &&
      Math.abs(p[0]) <= 180 &&
      Math.abs(p[1]) <= 90,
  );
  if (!valid.length) return null;
  return valid.reduce<Bounds>(
    (b, p) => [
      Math.min(b[0], p[0]),
      Math.min(b[1], p[1]),
      Math.max(b[2], p[0]),
      Math.max(b[3], p[1]),
    ],
    [180, 90, -180, -90],
  );
}
/** Camera only: retain peripheral traffic in the world while framing the
 * central 90% of actual OD endpoints on first city overview. */
export function activityOverviewBounds(schedule?: DemoSchedule): Bounds | null {
  const points=schedule?.vehicles.flatMap(v=>[v.originPosition,v.destinationPosition]) || [];
  if(points.length<20)return boundsOf(points);
  const x=points.map(p=>p[0]).sort((a,b)=>a-b),y=points.map(p=>p[1]).sort((a,b)=>a-b);
  const lo=Math.floor(points.length*.05),hi=Math.min(points.length-1,Math.ceil(points.length*.95));
  return [x[lo],y[lo],x[hi],y[hi]];
}
/** A partial policy road outline has no reliable area centre. For an explicit
 * synthetic group selection, frame its source routes rather than long boundary
 * roads outside acquired coverage. This is camera-only, never query membership. */
export function demoGroupBounds(schedule: DemoSchedule | undefined, codes: string[]): Bounds | null {
  if(!schedule || !codes.length) return null;
  return boundsOf(schedule.vehicles.filter(v=>v.demoRegions?.some(code=>codes.includes(code)))
    .flatMap(v=>[...v.outbound,...v.inbound].flatMap(a=>[a.a,a.b])));
}
export function polygonRegions(regions: RegionFeature[]) {
  return regions.filter(
    (r) => r.geometry.type === "Polygon" || r.geometry.type === "MultiPolygon",
  );
}
export function assignRegions(
  segments: TripSegment[],
  regions: RegionFeature[],
): TripSegment[] {
  let compiled=membershipCache.get(regions);
  if(!compiled){compiled={match:createRegionMatcher(regions),paths:new Map()};membershipCache.set(regions,compiled);}
  return segments.map((s) => {
    const key = JSON.stringify(s.path);
    let ids = compiled.paths.get(key);
    if (!ids) {
      ids = compiled.match(s.path);
      // Bound long-session memory; source geometry and trips remain untouched.
      if(compiled.paths.size>60000)compiled.paths.clear();
      compiled.paths.set(key, ids);
    }
    return { ...s, region_ids: ids };
  });
}
const membershipCache=new WeakMap<RegionFeature[],{match:ReturnType<typeof createRegionMatcher>;paths:Map<string,string[]>}>();
export function coverageLabel(
  code: string,
  regions: RegionFeature[],
  segments: TripSegment[],
) {
  const region = regions.find((r) => r.properties.code === code);
  if(!region||regionSemantic(region)==='area_missing')
    return "仅定位查看";
  return segments.some((s) => s.region_ids.includes(code))
    ? regionSemantic(region)==='corridor' ? "通道覆盖" : "部分覆盖"
    : "未覆盖";
}
