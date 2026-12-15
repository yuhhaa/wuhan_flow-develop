import "../../src/map/maplibreWorker.ts";
import * as maplibregl from "maplibre-gl";
import {
  mountBuildings,
  buildingLayers,
  buildingSource,
  allBuildings,
} from "../../src/map/sandbox/lod1.ts";
const m = new maplibregl.Map({
  container: "map",
  style: {
    version: 8,
    sources: {},
    layers: [
      {
        id: "background",
        type: "background",
        paint: { "background-color": "#172839" },
      },
    ],
  },
  center: [114.296, 30.565],
  zoom: 13,
  pitch: 52,
  attributionControl: false,
});
Object.assign(window, {
  m,
  buildingSource,
  buildingLayers,
  filters: { ...allBuildings },
});
m.on("error", (e) => {
  window.mapErrors.push(e.error.message);
});
window.start = () =>
  (window.layer = mountBuildings(
    m,
    () => ({
      buildings: true,
      illustrativeBuildings: true,
      buildingOpacity: 0.92,
    }),
    () => window.filters,
    null,
    (s) => (window.failure = s),
  ));
m.on("load", () => {
  window.start();
  window.initialized = true;
});
