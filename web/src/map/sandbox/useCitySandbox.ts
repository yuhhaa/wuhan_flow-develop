import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import {isPlanning,unified} from '../../platform/engine'
import type {
  ExpressionSpecification,
  GeoJSONSource,
  Map as GLMap,
  Point,
} from "maplibre-gl";
import { setDimension } from "../orientation";
import type landmarks from "./landmarks.json";
import type { SceneSettings } from "./detailAssets";
import { allBuildings, buildingLayers, buildingWindows, describeBuilding, hasBuildingFilter, mountBuildings, type BuildingFilter } from "./lod1";

type Landmark = (typeof landmarks)[number];
type Identification = Pick<Landmark, "name" | "datum">;
// The Hankou extraction bounds and the pagoda anchor are in WGS84.
// Preserve online extrusions beyond the buildings replaced by this prototype.
const outsideLocalBuildings: ExpressionSpecification = [
  "all",
  ...[
    [114.29, 30.542, 114.303, 30.551],
    [114.267, 30.552, 114.28, 30.561],
  ].map(
    ([w, s, e, n]): ExpressionSpecification => [
      ">",
      [
        "distance",
        {
          type: "Polygon",
          coordinates: [
            [
              [w, s],
              [e, s],
              [e, n],
              [w, n],
              [w, s],
            ],
          ],
        },
      ],
      0,
    ],
  ),
  [
    ">",
    [
      "distance",
      {
        type: "Polygon",
        coordinates: [
          [
            [114.282, 30.574],
            [114.312, 30.574],
            [114.312, 30.598],
            [114.282, 30.598],
            [114.282, 30.574],
          ],
        ],
      },
    ],
    0,
  ],
  [
    ">",
    ["distance", { type: "Point", coordinates: [114.2970471, 30.54707765] }],
    0,
  ],
];
export function useCitySandbox(map: GLMap | null, settings: SceneSettings) {
  const [enabled, setEnabled] = useState(false),
    [status, setStatus] = useState("");
  const [identified, setIdentified] = useState<Identification>();
  const picker = useRef<((p: Point) => Identification | undefined) | undefined>(
    undefined,
  );
  const visible = useRef(settings);
  const [buildingFilter,setBuildingFilter]=useState<BuildingFilter>(allBuildings);
  const filters=useRef(buildingFilter);
  const {pathname,search}=useLocation()
  const onWorkspace=pathname.replace(/\/+$/,"")==="/workspace"||isPlanning(pathname,search);
  // A dataset redirect may normalize the URL on first entry.
  const [hasLod1]=useState(()=>!new URLSearchParams(window.location.search).has("p1-buildings"));
  const tiled=useRef<ReturnType<typeof mountBuildings> | undefined>(undefined);
  const [tileWarning,setTileWarning]=useState("");
  const resync = useRef<(() => void) | undefined>(undefined);
  useEffect(() => {
    visible.current = settings;
    filters.current = buildingFilter;
    for (const id of ['sandbox-review-fill','sandbox-review-outline'])
      if(map?.getLayer(id))map.setLayoutProperty(id,'visibility',settings.buildings?'visible':'none');
    if (enabled) {
      tiled.current?.sync();
      resync.current?.();
    }
  }, [settings, buildingFilter,enabled,map]);
  const toggle = useCallback(() => {
    if (map && !map.style) return;
    if(unified&&!enabled&&(!window.wuhanBuildingTrial||!map)){
      setStatus("三维资源未就绪，已保留二维工作台。")
      return
    }
    setStatus("");
    setTileWarning("");
    setIdentified(undefined);
    setDimension(!enabled);
    setEnabled(!enabled);
  }, [enabled,map]);
  useEffect(() => {
    if (!map || !enabled || !onWorkspace) return;
    let active = true;
    const id = "wuhan-city-landmarks";
    const fail = () => {
      if (!active || !map.style) return;
      setEnabled(false);
      setIdentified(undefined);
      setDimension(false);
      setStatus("沙盘资源不可用，已返回二维地图。可再次打开重试。");
    };
    const restore = async () => {
      try {
        const { createCityLayer } = await import("./cityLayer");
        if (!active || map.getLayer(id) || !map.getLayer("buildings")) return;
        setStatus("正在载入城市沙盘…");
        const city = createCityLayer(
          map,
          () => {
            if (active) setStatus("");
          },
          fail,
          () => ({...visible.current, illustrativeBuildings:visible.current.illustrativeBuildings && !tiled.current?.activeFilter(),
            factoryFilter:filters.current,lod1WaterReview:tiled.current?.available()}),
        );
        map.addLayer(city.layer, "road-center");
        picker.current = (point) => {
          const landmark = city.pick(point);
          if (landmark) return landmark;
          if (!visible.current.buildings || !map.getLayer("buildings")) return;
          if(import.meta.env.VITE_CITY_BLOCKS==='1'){
            const layers=['city-v1-sim-roof','city-v1-sim-cap','city-v1-sim-facade','city-v1-sim-volume','city-v1-real-volume'].filter(id=>map.getLayer(id));
            const p=layers.length?map.queryRenderedFeatures(point,{layers})[0]?.properties:undefined;
            if(p)return {name:String(p.uid).startsWith('sim-')?'程序生成街坊 · 整栋示意':'OSM 真实轮廓',datum:[p.d,p.uid,p.src??'模板示意高度',Number(p.total??p.h).toFixed(1)+' m'].join(' · ')};
          }
          const activeLayers=buildingLayers.filter(layer=>map.getLayer(layer));
          if(activeLayers.length){
            const f=map.queryRenderedFeatures(point,{layers:activeLayers})[0]?.properties;
            if(f?.uid)return describeBuilding(f);
          }
          const review=map.getLayer('sandbox-review-fill') && map.queryRenderedFeatures(point,{layers:['sandbox-review-fill']})[0]?.properties;
          if(review)return {name:'建筑轮廓 · 待核验',datum:review.spatial_review};
          const f = map.queryRenderedFeatures(point, {
            layers: ["buildings"],
          })[0]?.properties;
          if (
            !f?.osm_id ||
            (!visible.current.illustrativeBuildings &&
              f.height_status !== "source_height")
          )
            return;
          const types: Record<string, string> = {
            unknown: "普通建筑",
            office: "办公建筑",
            commercial: "商业建筑",
            industrial: "工业建筑",
            public: "公共建筑",
            residential: "住宅",
          };
          const source =
            f.visual_source === "OSM height"
              ? "OSM 标注高度"
              : f.visual_source === "分类示意高度"
                ? "分类示意高度"
                : `登记 ${f.levels_raw} 层 × 分类层高估算`;
          return {
            name: types[f.category] || "普通建筑",
            datum: `${f.osm_type}/${f.osm_id} · ${source} ${Number(f.visual_height).toFixed(1)} m` +
              (f.passage_roads ? " · 滨江大道两向楼下通道已登记，下层留空示意，净空待核验" : ""),
          };
        };
        resync.current = city.sync;
        if (!map.getSource("sandbox-parks"))
          map.addSource("sandbox-parks", {
            type: "geojson",
            data: "/geo/city-sandbox/parks.geojson",
          });
        if (!map.getLayer("sandbox-parks"))
          map.addLayer(
            {
              id: "sandbox-parks",
              type: "fill",
              source: "sandbox-parks",
              paint: { "fill-color": "#476956", "fill-opacity": 0.32 },
            },
            "water",
          );
        const source = map.getSource<GeoJSONSource>("buildings");
        source?.setData("/geo/city-sandbox/blocks.geojson");
        map.setFilter('buildings',['!', ['has','spatial_review']]);
        const layout={visibility:visible.current.buildings?'visible' as const:'none' as const};
        if(!map.getLayer('sandbox-review-fill'))map.addLayer({id:'sandbox-review-fill',type:'fill',source:'buildings',filter:['has','spatial_review'],layout,paint:{'fill-color':'#ecc68e','fill-opacity':0.12}},'road-center');
        if(!map.getLayer('sandbox-review-outline'))map.addLayer({id:'sandbox-review-outline',type:'line',source:'buildings',filter:['has','spatial_review'],layout,paint:{'line-color':'#ecc68e','line-dasharray':[3,2],'line-width':2}},'road-center');
        map.setPaintProperty("buildings", "fill-extrusion-color", [
          "coalesce",
          ["get", "color"],
          "#8293a6",
        ]);
        if (map.getLayer("base-buildings"))
          map.setFilter("base-buildings", outsideLocalBuildings);
        if(hasLod1){
          tiled.current=mountBuildings(map,()=>visible.current,()=>filters.current,outsideLocalBuildings,
            message=>{setTileWarning(message);city.sync();});
        }
      } catch {
        fail();
      }
    };
    const resourceError = (e: object) => {
      if ("sourceId" in e && (e.sourceId === "buildings" || unified&&/^(terrain-d3|city-v1-|nature-|industrial-)/.test(String(e.sourceId)))) fail();
    };
    map.on("error", resourceError);
    const reload=()=>{
      tiled.current?.remove();
      tiled.current=undefined;
      setTileWarning("");
      void restore();
    };
    // MapLibre has already destroyed its style at context loss. Changing
    // dimension here would tear down active layers against a null style.
    // Keep the user's mode and let the new style.load rebind the custom layer.
    const lost = () => {
      picker.current = undefined;
      resync.current = undefined;
      setIdentified(undefined);
      setStatus("地图图形上下文暂时不可用，正在等待浏览器恢复。");
    };
    map.on("style.load", reload);
    map.on("webglcontextlost", lost);
    void restore();
    return () => {
      active = false;
      picker.current = undefined;
      resync.current = undefined;
      map.off("style.load", reload);
      map.off("webglcontextlost", lost);
      map.off("error", resourceError);
      tiled.current?.remove();
      tiled.current=undefined;
      if (map.getLayer(id)) map.removeLayer(id);
      for(const layer of ['sandbox-review-fill','sandbox-review-outline'])
        if(map.getLayer(layer))map.removeLayer(layer);
      if (map.getLayer("sandbox-parks")) map.removeLayer("sandbox-parks");
      if (map.getSource("sandbox-parks")) map.removeSource("sandbox-parks");
      if (map.getLayer("base-buildings")) map.setFilter("base-buildings", null);
      if (map.getLayer("buildings")) {
        map.setFilter('buildings',null);
        map.setPaintProperty("buildings", "fill-extrusion-color", "#8293a6");
        map
          .getSource<GeoJSONSource>("buildings")
          ?.setData("/geo/buildings.geojson");
      }
    };
  }, [map, enabled,hasLod1,onWorkspace]);
  const pick = useCallback((p: Point) => {
    const hit = picker.current?.(p);
    setIdentified(hit);
    return !!hit;
  }, []);
  const focus = (a: Landmark) => {
    setIdentified(a);
    map?.easeTo({
      center: [a.anchor[0], a.anchor[1]],
      zoom: a.zoom,
      duration: 450,
    });
  };
  const view = (which: "river" | "street" | "hanyang") => {
    setIdentified(undefined);
    if (which === "river")
      map?.easeTo({
        center: [114.284, 30.56],
        zoom: 13.65,
        pitch: 52,
        bearing: 20,
        duration: 450,
      });
    else if (which === "hanyang")
      map?.easeTo({
        center: [114.2775, 30.5572], zoom: 17.8, pitch: 55, bearing: 20,
        duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 450,
      });
    else
      map?.easeTo({
        center: [114.2931, 30.5828],
        zoom: 17.7,
        pitch: 55,
        bearing: 30,
        duration: 450,
      });
  };
  const frameBuildings=(area:string)=>{
    const box=buildingWindows[area as keyof typeof buildingWindows];
    if(!box || !map)return;
    const city=area==="武汉全市（13区）";
    map.fitBounds([[box[0],box[1]],[box[2],box[3]]],{padding:city?35:65,pitch:city?0:48,duration:450});
  };
  return { enabled, toggle, status:tileWarning||status, identified, pick, focus, view, hasLod1,
    buildingFilter,setBuildingFilter,frameBuildings,filtered:hasBuildingFilter(buildingFilter) };
}
