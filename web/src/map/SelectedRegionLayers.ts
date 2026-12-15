import { booleanIntersects } from "@turf/boolean-intersects";
import type { FeatureCollection, Geometry } from "geojson";
import type { ExpressionSpecification, GeoJSONSource, LayerSpecification, Map as GLMap } from "maplibre-gl";
import type { RegionFeature } from "../contracts";
import type { DisplayStyle } from "../stores/displaySettings";
import { isArea, regionDisplayFeatures } from "./RegionGeometry";

export type RegionDisplaySettings = Pick<DisplayStyle, "regions" | "selectedRegionFill" | "regionFillOpacity">;
type DisplayProperties = RegionFeature["properties"] & { display_fill_fraction?: number };
type DisplayData = FeatureCollection<Geometry, DisplayProperties>;
const none = ["in", ["get", "code"], ["literal", []]] as ExpressionSpecification;
const area = ["==", ["geometry-type"], "Polygon"] as ExpressionSpecification;
const boundary = ["in", ["geometry-type"], ["literal", ["Polygon", "LineString"]]] as ExpressionSpecification;
const point = ["==", ["geometry-type"], "Point"] as ExpressionSpecification;

/** Faces render below buildings/traffic; outlines render as an independent
 * analysis overlay. MapLibre keeps polygon rings, holes and components intact. */
export const regionFillLayers: LayerSpecification[] = [
  { id: "region-fill", type: "fill", source: "regions", filter: area,
    paint: { "fill-color": "#7967BF", "fill-opacity": 0.025, "fill-antialias": false } },
  { id: "selected-fill", type: "fill", source: "regions", filter: ["all", area, none],
    paint: { "fill-color": "#7967BF", "fill-opacity": 0.12, "fill-antialias": false } },
];
export const regionOverlayLayers: LayerSpecification[] = [
  { id: "region-boundary", type: "line", source: "regions", filter: boundary,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-color": "#9B8BBE", "line-width": 1.1, "line-opacity": 0.4 } },
  { id: "region-points", type: "circle", source: "regions", filter: point,
    paint: { "circle-radius": 4, "circle-color": "#9B8BBE", "circle-opacity": 0.5 } },
  { id: "selected-line-casing", type: "line", source: "regions", filter: ["all", boundary, none],
    layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-color": "#101426", "line-width": ["interpolate", ["linear"], ["zoom"], 10, 4.6, 14, 5, 18, 5.5], "line-opacity": 0.96 } },
  { id: "selected-line", type: "line", source: "regions", filter: ["all", boundary, none],
    layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-color": "#C8B1FF", "line-width": ["interpolate", ["linear"], ["zoom"], 10, 2.2, 14, 2.7, 18, 3.2], "line-opacity": 0.96 } },
  { id: "selected-point", type: "circle", source: "regions", filter: ["all", point, none],
    paint: { "circle-radius": 6, "circle-color": "#7967BF", "circle-stroke-color": "#C8B1FF", "circle-stroke-width": 2 } },
];

/** Normalize only intersecting selected faces to bound cumulative tint. This
 * is a display weight, never a geometry union, region identity or statistic. */
export function regionDisplayData(regions: RegionFeature[], selectedCodes: string[]): DisplayData {
  const selected = new Set(selectedCodes);
  const faces = regions.filter(r => selected.has(r.properties.code) && isArea(r.geometry));
  const parent = faces.map((_, i) => i);
  const root = (i: number): number => parent[i] === i ? i : (parent[i] = root(parent[i]));
  for (let i = 0; i < faces.length; i++)
    for (let j = 0; j < i; j++)
      if (booleanIntersects(faces[i], faces[j])) parent[root(i)] = root(j);
  const sizes = new Map<number, number>();
  faces.forEach((_, i) => sizes.set(root(i), (sizes.get(root(i)) || 0) + 1));
  const fractions = new Map(faces.map((f, i) => [f.properties.code, 1 / sizes.get(root(i))!]));
  return { type: "FeatureCollection", features: regionDisplayFeatures(regions).map(r => ({
    ...r, properties: { ...r.properties, display_fill_fraction: fractions.get(r.properties.code) || 1 },
  })) };
}

const cache = new WeakMap<GLMap, { regions: RegionFeature[]; selected: string; source: GeoJSONSource; data: DisplayData }>();

/** Idempotently restore after style.load, or apply a selection/settings update.
 * No camera, query, road or simulation state is changed here. */
export function restoreRegionLayers(map: GLMap, regions: RegionFeature[], selectedCodes: string[], settings: RegionDisplaySettings) {
  if (!map.getStyle()?.layers) return;
  if (!map.getSource("regions")) map.addSource("regions", { type: "geojson", data: {type:"FeatureCollection", features:[]} });
  const source = map.getSource("regions") as GeoJSONSource;
  const selected = [...new Set(selectedCodes)].sort();
  const key = selected.join("|");
  const previous = cache.get(map);
  if (!previous || previous.regions !== regions || previous.selected !== key || previous.source !== source) {
    const data = previous?.regions === regions && previous.selected === key ? previous.data : regionDisplayData(regions, selected);
    source.setData(data);
    cache.set(map, { regions, selected: key, source, data });
  }
  const firstBuilding = map.getStyle().layers.find(l => l.type === "fill-extrusion")?.id;
  for (const layer of regionFillLayers) {
    if (!map.getLayer(layer.id)) map.addLayer(structuredClone(layer), firstBuilding);
    else if (firstBuilding) map.moveLayer(layer.id, firstBuilding);
  }
  for (const layer of regionOverlayLayers) {
    if (!map.getLayer(layer.id)) map.addLayer(structuredClone(layer));
    else map.moveLayer(layer.id);
  }
  const selection: ExpressionSpecification = ["in", ["get", "code"], ["literal", selected]];
  for (const [id, geometry] of [["selected-fill",area],["selected-line-casing",boundary],["selected-line",boundary],["selected-point",point]] as const) {
    map.setFilter(id, ["all", geometry, selection]);
    map.setLayoutProperty(id,"visibility",id === "selected-fill" && !settings.selectedRegionFill ? "none" : "visible");
  }
  for (const [id, geometry] of [["region-fill",area],["region-boundary",boundary],["region-points",point]] as const) {
    map.setFilter(id, ["all", geometry, ["!",selection]]);
    map.setLayoutProperty(id,"visibility",settings.regions ? "visible" : "none");
  }
  const opacity = Math.max(0.06, Math.min(0.18, settings.regionFillOpacity));
  map.setPaintProperty("selected-fill", "fill-opacity", ["-",1,["^",1-opacity,["coalesce",["get","display_fill_fraction"],1]]]);
}
