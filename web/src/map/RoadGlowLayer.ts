import { roadOpacity, roadWidth } from "./RoadHierarchyPolicy";
import type { Map, GeoJSONSource } from "maplibre-gl";
import type { StructuralGeometry } from "./StructuralRoads";
import type { DisplayStyle } from "../stores/app";
import { glowPalettes } from "../traffic/visualPresets";
const source = "query-road-glow";
const ids = [
  "query-road-context",
  "query-road-halo",
  "query-road-band",
  "query-road-core",
];
/** Structural road styling has no particle color or activity inputs. */
export type RoadGlowStyle = Pick<
  DisplayStyle,
  | "glowPalette"
  | "glowIntensity"
  | "roadOpacity"
  | "roadWidth"
  | "highlightScope"
>;
export function ensureRoadGlow(map: Map) {
  if (map.getSource(source)) return;
  map.addSource(source, {
    type: "geojson",
    data: { type: "FeatureCollection", features: [] },
  });
  for (const id of ids)
    map.addLayer(
      {
        id,
        type: "line",
        source,
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-opacity": 0 },
      },
      "buildings",
    );
}
export function uploadRoadGeometry(
  map: Map,
  geometry: StructuralGeometry | null,
) {
  ensureRoadGlow(map);
  map.removeFeatureState({ source });
  if (import.meta.env.DEV && !geometry)
    delete map.getContainer().dataset.roadActivity;
  (map.getSource(source) as GeoJSONSource).setData(
    geometry || { type: "FeatureCollection", features: [] },
  );
}
export function paintRoadGlow(
  map: Map,
  style: RoadGlowStyle,
  visible: boolean,
) {
  if (!map.getSource(source)) return;
  const palette = glowPalettes[style.glowPalette];
  const width = (near: number) => roadWidth(near, style.roadWidth);
  for (const id of ids)
    map.setLayoutProperty(id, "visibility", visible ? "visible" : "none");
  if (import.meta.env.DEV) map.getContainer().dataset.roadLit = String(visible);
  map.setPaintProperty(ids[0], "line-color", palette.low);
  map.setPaintProperty(ids[0], "line-width", width(1.25));
  map.setPaintProperty(
    ids[0],
    "line-opacity",
    roadOpacity(
      0.16 * style.roadOpacity * style.glowIntensity,
      style.highlightScope,
    ),
  );
  const specs = [
    { id: ids[1], width: 14, opacity: 0.4 * style.glowIntensity, blur: 4 },
    { id: ids[2], width: 6, opacity: 0.65 * style.glowIntensity, blur: 1 },
    { id: ids[3], width: 2.6, opacity: 0.98 * style.glowIntensity, blur: 0 },
  ];
  for (const s of specs) {
    map.setPaintProperty(
      s.id,
      "line-color",
      s.id === ids[3] ? palette.high : palette.low,
    );
    map.setPaintProperty(s.id, "line-width", width(s.width));
    map.setPaintProperty(s.id, "line-blur", s.blur);
    map.setPaintProperty(
      s.id,
      "line-opacity",
      roadOpacity(
        Math.min(0.95, s.opacity) * style.roadOpacity,
        style.highlightScope,
      ),
    );
    map.setPaintProperty(s.id, "line-opacity-transition", { duration: 0 });
    map.setPaintProperty(s.id, "line-color-transition", { duration: 0 });
  }
}
