import type { Map as GLMap, ExpressionSpecification } from "maplibre-gl";
import { localStyle } from "./style";
/** Local geometry is WGS84. height is metres, and its provenance is retained.
 * OSM levels × 3 is an estimate, never a measured height. */
export function buildingHeight(illustrative: boolean): ExpressionSpecification {
  const original:ExpressionSpecification = [
    "case",
    [
      "all",
      ["==", ["get", "height_source"], "OSM height"],
      [">", ["to-number", ["get", "height"], 0], 0],
    ],
    ["min", 500, ["max", 1, ["to-number", ["get", "height"], 18]]],
    illustrative
      ? ["min", 200, ["max", 12, ["to-number", ["get", "height"], 18]]]
      : 0,
  ];
  return illustrative?["case",["has","visual_eave"],["to-number",["get","visual_eave"]],original]:original;
}
export function restoreBuildings(
  map: GLMap,
  settings: {
    buildings: boolean;
    buildingOpacity: number;
    illustrativeBuildings: boolean;
  },
) {
  if (!map.getStyle()?.layers) return;
  if (!map.getSource("buildings"))
    map.addSource("buildings", localStyle.sources.buildings);
  if (!map.getLayer("buildings")) {
    const layer = localStyle.layers.find((l) => l.id === "buildings")!;
    map.addLayer(layer);
  }
  map.setPaintProperty(
    "buildings",
    "fill-extrusion-height",
    buildingHeight(settings.illustrativeBuildings),
  );
  map.setPaintProperty(
    "buildings",
    "fill-extrusion-opacity",
    settings.buildingOpacity,
  );
  const base:ExpressionSpecification = settings.illustrativeBuildings
    ? ['coalesce',['get','visual_base'],['get','base'],0] : ['coalesce',['get','base'],0];
  map.setPaintProperty('buildings','fill-extrusion-base',['min',buildingHeight(settings.illustrativeBuildings),['max',0,['to-number',base,0]]]);
  map.setLayoutProperty(
    "buildings",
    "visibility",
    settings.buildings ? "visible" : "none",
  );
  if (map.getLayer("base-buildings")) {
    map.setLayoutProperty(
      "base-buildings",
      "visibility",
      settings.buildings ? "visible" : "none",
    );
    map.setPaintProperty(
      "base-buildings",
      "fill-extrusion-opacity",
      settings.buildingOpacity * 0.75,
    );
    map.setPaintProperty("base-buildings", "fill-extrusion-height", [
      "case",
      [">", ["to-number", ["get", "render_height"], 0], 0],
      ["min", 500, ["to-number", ["get", "render_height"], 0]],
      settings.illustrativeBuildings ? 18 : 0,
    ]);
  }
}
