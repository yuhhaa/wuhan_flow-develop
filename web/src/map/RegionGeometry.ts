import type { Geometry, Polygon, MultiPolygon } from "geojson";
import type { RegionFeature } from "../contracts";
import { boundsOf, coordinates } from "./geography";
import { booleanPointInPolygon } from "@turf/boolean-point-in-polygon";

const equal = (a: number[], b: number[]) => a[0] === b[0] && a[1] === b[1];
const cross = (a: number[], b: number[], c: number[]) =>
  (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
function intersect(a: number[], b: number[], c: number[], d: number[]) {
  const on = (p: number[], q: number[], r: number[]) =>
    Math.abs(cross(p, q, r)) < 1e-16 &&
    r[0] >= Math.min(p[0], q[0]) &&
    r[0] <= Math.max(p[0], q[0]) &&
    r[1] >= Math.min(p[1], q[1]) &&
    r[1] <= Math.max(p[1], q[1]);
  return (
    (cross(a, b, c) * cross(a, b, d) < 0 &&
      cross(c, d, a) * cross(c, d, b) < 0) ||
    on(a, b, c) ||
    on(a, b, d) ||
    on(c, d, a) ||
    on(c, d, b)
  );
}
/** Reject bad faces; never close open roads, flatten polygon components, or
 * connect holes with an auxiliary line. MapLibre renders each valid ring. */
export function areaGeometryIssue(g: Geometry): string | null {
  if (g.type !== "Polygon" && g.type !== "MultiPolygon") return "非面几何";
  const polygons = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
  if (!polygons.length) return "空面";
  for (const rings of polygons) {
    if (!rings.length) return "空环";
    for (const ring of rings) {
      if (ring.length < 4 || !equal(ring[0], ring.at(-1)!)) return "未闭合环";
      if (
        ring.some(
          (p) =>
            p.length < 2 ||
            !p.every(Number.isFinite) ||
            Math.abs(p[0]) > 180 ||
            Math.abs(p[1]) > 90,
        )
      )
        return "坐标无效";
      let area = 0;
      for (let i = 1; i < ring.length; i++) {
        if (equal(ring[i - 1], ring[i])) return "重复顶点";
        area += ring[i - 1][0] * ring[i][1] - ring[i][0] * ring[i - 1][1];
        for (let j = i + 2; j < ring.length; j++) {
          if (i === 1 && j === ring.length - 1) continue;
          if (intersect(ring[i - 1], ring[i], ring[j - 1], ring[j]))
            return "自交环";
        }
      }
      if (Math.abs(area) < 1e-12) return "退化环";
    }
    for (let h = 1; h < rings.length; h++) {
      if (
        !booleanPointInPolygon(
          rings[h][0],
          { type: "Polygon", coordinates: [rings[0]] },
          { ignoreBoundary: true },
        )
      )
        return "内环在外环之外";
      for (let r = 0; r < h; r++)
        for (let i = 1; i < rings[h].length; i++)
          for (let j = 1; j < rings[r].length; j++)
            if (
              intersect(
                rings[h][i - 1],
                rings[h][i],
                rings[r][j - 1],
                rings[r][j],
              )
            )
              return "内环相交";
    }
  }
  return null;
}
export const isArea = (g: Geometry): g is Polygon | MultiPolygon =>
  areaGeometryIssue(g) === null;
/** Valid linear/point controls retain their actual geometry. Only damaged
 * area faces degrade to a locator; an open road is never closed into a face. */
export function regionDisplayFeatures(
  regions: RegionFeature[],
): RegionFeature[] {
  return regions.flatMap((r) => {
    if (isArea(r.geometry)) return [r];
    if (["LineString", "MultiLineString", "Point", "MultiPoint"].includes(r.geometry.type))
      return [{ ...r, properties: { ...r.properties, display_issue: "线/点定位参考，无闭合面定义" } }];
    const box = boundsOf(coordinates(r.geometry));
    return box
      ? [
          {
            ...r,
            properties: {
              ...r.properties,
              display_issue: areaGeometryIssue(r.geometry),
            },
            geometry: {
              type: "Point" as const,
              coordinates: [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2],
            },
          },
        ]
      : [];
  });
}
