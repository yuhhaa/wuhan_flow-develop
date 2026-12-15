import type { StyleSpecification } from "maplibre-gl";
import { regionFillLayers, regionOverlayLayers } from "./SelectedRegionLayers";
import { BASEMAP_URL } from "./BasemapRecovery";
export const localStyle: StyleSpecification = {
  version: 8,
  sources: {
    basemap: { type: "vector", url: BASEMAP_URL },
    water: { type: "geojson", data: "/geo/water.geojson" },
    green: { type: "geojson", data: "/geo/green.geojson" },
    // This licensed local OSM extract is independent of analysis selection.
    // It is a road fallback, not a claim of complete offline city geography.
    roads: { type: "geojson", data: "/geo/citywide-roads.geojson" },
    buildings: { type: "geojson", data: "/geo/buildings.geojson" },
    regions: { type: "geojson", data: "/geo/regions.geojson" },
  },
  light: {
    anchor: "viewport",
    color: "#fffaf1",
    intensity: 0.5,
    position: [1.5, 130, 50],
  },
  layers: [
    {
      id: "ground",
      type: "background",
      paint: { "background-color": "#f6f6f4" },
    },
    {
      id: "base-landuse",
      type: "fill",
      source: "basemap",
      "source-layer": "landuse",
      paint: { "fill-color": "#ecece9", "fill-opacity": 0.8 },
    },
    {
      id: "base-landcover",
      type: "fill",
      source: "basemap",
      "source-layer": "landcover",
      paint: { "fill-color": "#dce6db", "fill-opacity": 0.55 },
    },
    {
      id: "base-park",
      type: "fill",
      source: "basemap",
      "source-layer": "park",
      paint: { "fill-color": "#cddfce", "fill-opacity": 0.65 },
    },
    {
      id: "base-water",
      type: "fill",
      source: "basemap",
      "source-layer": "water",
      paint: { "fill-color": "#b5d5e5" },
    },
    {
      id: "base-waterway",
      type: "line",
      source: "basemap",
      "source-layer": "waterway",
      paint: { "line-color": "#86b4c9", "line-width": 1.4 },
    },
    {
      id: "base-buildings",
      type: "fill-extrusion",
      source: "basemap",
      "source-layer": "building",
      minzoom: 13,
      paint: {
        "fill-extrusion-color": "#e4ded3",
        "fill-extrusion-height": [
          "max",
          18,
          ["to-number", ["get", "render_height"], 18],
        ],
        "fill-extrusion-base": 0,
        "fill-extrusion-opacity": 0.45,
      },
    },
    {
      id: "base-road-casing",
      type: "line",
      source: "basemap",
      "source-layer": "transportation",
      filter: ["!=", ["get", "class"], "rail"],
      paint: {
        "line-color": "#aaaeb1",
        "line-width": [
          "interpolate",
          ["linear"],
          ["zoom"],
          11,
          1.5,
          14,
          4,
          17,
          12,
        ],
      },
    },
    {
      id: "base-roads",
      type: "line",
      source: "basemap",
      "source-layer": "transportation",
      filter: ["!=", ["get", "class"], "rail"],
      paint: {
        "line-color": [
          "match",
          ["get", "class"],
          ["motorway", "trunk", "primary"],
          "#ffffff",
          "#fdfcf9",
        ],
        "line-width": [
          "interpolate",
          ["linear"],
          ["zoom"],
          11,
          0.6,
          14,
          2,
          17,
          7,
        ],
      },
    },
    {
      id: "green",
      type: "fill",
      source: "green",
      paint: { "fill-color": "#d3e3d6", "fill-opacity": 0.7 },
    },
    {
      id: "water",
      type: "fill",
      source: "water",
      paint: { "fill-color": "#b5d5e5" },
    },
    {
      id: "water-edge",
      type: "line",
      source: "water",
      paint: { "line-color": "#91bbce", "line-width": 1 },
    },
    ...regionFillLayers,
    {
      id: "road-casing",
      type: "line",
      source: "roads",
      paint: {
        "line-color": "#a4abae",
        "line-width": [
          "interpolate",
          ["linear"],
          ["zoom"],
          12,
          2,
          16,
          13,
          18,
          24,
        ],
      },
    },
    {
      id: "roads",
      type: "line",
      source: "roads",
      paint: {
        "line-color": [
          "match",
          ["get", "highway"],
          ["motorway", "trunk", "primary"],
          "#ffffff",
          ["secondary", "tertiary"],
          "#fffefc",
          "#fafaf8",
        ],
        "line-width": [
          "interpolate",
          ["linear"],
          ["zoom"],
          12,
          1,
          16,
          [
            "match",
            ["get", "highway"],
            ["primary", "secondary", "trunk"],
            9,
            5,
          ],
          18,
          16,
        ],
      },
    },
    {
      id: "road-center",
      type: "line",
      source: "roads",
      minzoom: 15,
      paint: {
        "line-color": "#d9d6cd",
        "line-opacity": 0.32,
        "line-width": 0.6,
      },
    },
    {
      id: "buildings",
      type: "fill-extrusion",
      source: "buildings",
      minzoom: 13,
      paint: {
        "fill-extrusion-color": "#e9e3d8",
        "fill-extrusion-height": ["get", "height"],
        "fill-extrusion-base": 0,
        "fill-extrusion-opacity": 0.65,
        "fill-extrusion-vertical-gradient": true,
      },
    },
    ...regionOverlayLayers,
  ],
};

export function trafficMapStyle(localOnly: boolean): StyleSpecification {
  if (!localOnly) return localStyle;
  const offline = structuredClone(localStyle);
  delete offline.sources.basemap;
  offline.layers = offline.layers.filter(
    (l) => !("source" in l && l.source === "basemap"),
  );
  return offline;
}
