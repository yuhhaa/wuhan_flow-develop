import { useEffect } from "react";
import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { Link } from "react-router-dom";
import {
  LngLatBounds,
  type Map as GLMap,
  type GeoJSONSource,
} from "maplibre-gl";

import {terrainD3,d3Maps,groundChanged} from '../map/nature/terrainD3';
import {roadSurfaces} from '../map/nature/roadSurfaceD3';
type Overlay = { label: string; path: number[][]; edgeIds: string[]; timestamps: number[]; policyVersion:string; plannerUrl: string };
export const usePlannedOverlay = create<{ route: Overlay | null }>()(
  persist(
    (): { route: Overlay | null } => ({
      route: null,
    }),
    {
      name: "wuhan-flow-synthetic-planner-overlay-v1",
      version: 1,
      migrate: () => ({route:null}), // A pre-certificate session must solve again.
      storage: createJSONStorage(() => sessionStorage),
    },
  ),
);
const id = "competition-synthetic-route";
export function WorkspaceRoute({ map }: { map: GLMap | null }) {
  const route = usePlannedOverlay((s) => s.route);
  const focus = () => {
    if (!route || !map) return;
    const b = new LngLatBounds();
    route.path.forEach((p) => b.extend([p[0], p[1]]));
    const wide = map.getContainer().clientWidth > 1000;
    map.fitBounds(b, {
      padding: {
        left: wide ? 285 : 48,
        right: wide ? 325 : 48,
        top: 105,
        bottom: 140,
      },
      duration: 0,
      maxZoom: 15,
    });
  };
  useEffect(() => {
    if (!map || !route) return;
    const data: GeoJSON.Feature<GeoJSON.LineString> = {
      type: "Feature",
      geometry: { type: "LineString", coordinates: route.path },
      properties: {},
    };
    const draw = () => {
      const source = map.getSource(id) as GeoJSONSource | undefined;
      if (source) source.setData(data);
      else map.addSource(id, { type: "geojson", data });
      if (!map.getLayer(id))
        map.addLayer({
          id,
          type: "line",
          source: id,
          layout: { "line-cap": "round", "line-join": "round" },
          paint: {
            "line-width": 4,
            "line-color": "#ffcd87",
            "line-opacity": 0.96,
          },
        });
    };
    const ownership=()=>{if(terrainD3&&map.getLayer(id))map.setLayoutProperty(id,'visibility',d3Maps.has(map)&&roadSurfaces.has(map)?'none':'visible');};
    const restore=()=>{draw();ownership();};
    restore();
    if(terrainD3)for(const e of [groundChanged,'d3-road-ready'])map.getContainer().addEventListener(e,ownership);
    map.on("style.load", restore);
    return () => {
      map.off("style.load", restore);
      if(terrainD3)for(const e of [groundChanged,'d3-road-ready'])map.getContainer().removeEventListener(e,ownership);
      if (map.getLayer(id)) map.removeLayer(id);
      if (map.getSource(id)) map.removeSource(id);
    };
  }, [map, route]);
  if (!route) return null;
  return (
    <div className="map-tabs">
      <span>合成规划 {route.label}</span>
      <Link to={route.plannerUrl} title="查看这笔合成运输的路线与能耗">
        查看路线能耗
      </Link>
      <button disabled={!map} onClick={focus}>
        定位路线
      </button>
      <button onClick={() => usePlannedOverlay.setState({ route: null })}>
        清除路线
      </button>
    </div>
  );
}
