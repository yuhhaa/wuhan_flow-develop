import { booleanPointInPolygon } from "@turf/boolean-point-in-polygon";
import type {
  FeatureCollection,
  LineString,
  MultiLineString,
  Polygon,
  MultiPolygon,
  Feature,
} from "geojson";
import type { RegionFeature, RoadProperties } from "../contracts";
import type { RoutingNetwork } from "../demo/DemoOdSchedule";
import { roadClass } from "./RoadHierarchyPolicy";
import { singleRoadHighlight } from "./SingleRoadHighlight";
import { boundsOf, coordinates } from "./geography";
export type StructuralGeometry = FeatureCollection<
  LineString,
  { edges: string[]; roadClass: string; connector: boolean }
>;
type Area = Feature<Polygon | MultiPolygon>;
const same = (a: number[], b: number[]) => a[0] === b[0] && a[1] === b[1];
/** Clip original primitives to the polygon union, retaining bends and holes.
 * No snapping, bridging of gaps, or inference of topology from 2D crossings. */
export function clipRoad(line: number[][], areas: Area[]): number[][][] {
  if (!areas.length) return [line];
  const rings = areas.flatMap((a) =>
    a.geometry.type === "Polygon"
      ? a.geometry.coordinates
      : a.geometry.coordinates.flat(),
  );
  const result: number[][][] = [];
  let run: number[][] = [];
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1],
      b = line[i],
      dx = b[0] - a[0],
      dy = b[1] - a[1];
    const cuts = [0, 1];
    for (const ring of rings)
      for (let j = 1; j < ring.length; j++) {
        const c = ring[j - 1],
          d = ring[j],
          ex = d[0] - c[0],
          ey = d[1] - c[1],
          det = dx * ey - dy * ex;
        if (Math.abs(det) < 1e-20) continue;
        const t = ((c[0] - a[0]) * ey - (c[1] - a[1]) * ex) / det;
        const u = ((c[0] - a[0]) * dy - (c[1] - a[1]) * dx) / det;
        if (t > 0 && t < 1 && u >= 0 && u <= 1) cuts.push(t);
      }
    const sorted = [...new Set(cuts)].sort((x, y) => x - y);
    const at = (t: number) =>
      t === 0 ? a : t === 1 ? b : [a[0] + dx * t, a[1] + dy * t];
    for (let j = 1; j < sorted.length; j++) {
      const start = at(sorted[j - 1]),
        end = at(sorted[j]);
      if (
        areas.some((area) =>
          booleanPointInPolygon(at((sorted[j - 1] + sorted[j]) / 2), area),
        )
      ) {
        if (run.length && !same(run.at(-1)!, start)) {
          result.push(run);
          run = [];
        }
        if (!run.length) run.push(start);
        if (!same(start, end)) run.push(end);
      } else if (run.length) {
        result.push(run);
        run = [];
      }
    }
  }
  if (run.length) result.push(run);
  return result.filter((r) => r.length > 1);
}
/** The only inputs are network geometry, verified source topology and area.
 * Time, vehicle classes, modes, energy and query results cannot truncate roads. */
export function structuralRoads(
  roads: FeatureCollection<LineString | MultiLineString, RoadProperties>,
  regions: RegionFeature[],
  selected: string[],
  network?: RoutingNetwork,
): StructuralGeometry {
  const areas = regions.filter(
    (r) =>
      selected.includes(r.properties.code) &&
      ["Polygon", "MultiPolygon"].includes(r.geometry.type),
  ) as Area[];
  const selectedLines = regions.filter(
    (r) => selected.includes(r.properties.code) && r.properties.boundary_status,
  );
  const selectedWayIds = new Set(
    selectedLines.flatMap((r) => [
      ...(r.properties.source_way_ids || []),
      ...(r.properties.demo_road_ids || []),
    ]),
  );
  if (selected.length && !areas.length && !selectedWayIds.size)
    return { type: "FeatureCollection", features: [] };
  const loaded = new Map(roads.features.map((r) => [r.properties.edge_id, r]));
  const verified =
    network?.ways.filter(
      (w) =>
        JSON.stringify(loaded.get(w.id)?.geometry.coordinates) ===
        JSON.stringify(w.coordinates),
    ) || [];
  const majorNodes = new Set(
    verified
      .filter((w) =>
        ["motorway", "trunk", "primary", "secondary"].includes(
          roadClass(w.tags),
        ),
      )
      .flatMap((w) => w.nodes),
  );
  const features: StructuralGeometry["features"] = [];
  const boxes = areas.map((a) => boundsOf(coordinates(a.geometry))!);
  const candidates = boxes.length
    ? {
        ...roads,
        features: roads.features.filter((r) => {
          const b = boundsOf(coordinates(r.geometry))!;
          return boxes.some(
            (a) => b[0] <= a[2] && b[2] >= a[0] && b[1] <= a[3] && b[3] >= a[1],
          );
        }),
      }
    : roads;
  const displayRoads = candidates.features.every(
    (r) => r.geometry.type === "LineString",
  )
    ? singleRoadHighlight(candidates as import("../contracts").Roads, network)
    : candidates;
  const verifiedById = new Map(verified.map((w) => [w.id, w]));
  for (const road of displayRoads.features) {
    if (
      selected.length &&
      !areas.length &&
      !selectedWayIds.has(road.properties.edge_id)
    )
      continue;
    const level = roadClass({ ...road.properties });
    const link = [
      "motorway_link",
      "trunk_link",
      "primary_link",
      "secondary_link",
    ].includes(level);
    const way = verifiedById.get(road.properties.edge_id);
    const connector = !!(
      link &&
      way &&
      majorNodes.has(way.nodes[0]) &&
      majorNodes.has(way.nodes.at(-1)!)
    );
    if (
      !["motorway", "trunk", "primary", "secondary"].includes(level) &&
      !connector
    )
      continue;
    const lines =
      road.geometry.type === "LineString"
        ? [road.geometry.coordinates]
        : road.geometry.coordinates;
    for (const line of lines)
      for (const coordinates of clipRoad(line, areas))
        features.push({
          type: "Feature",
          id: features.length,
          properties: {
            edges: [road.properties.edge_id],
            roadClass: level,
            connector,
          },
          geometry: { type: "LineString", coordinates },
        });
  }
  return { type: "FeatureCollection", features };
}
