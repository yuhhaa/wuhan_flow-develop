import {readableError} from '../components/terminology';
import { stateAt } from "../demo/DemoOdSchedule";
import { odAggregateFrame } from '../traffic/odRouteTraffic';
import { useDemoWindow, startWindowReplay, replayResourceDiagnostics } from '../simulation/prebuiltReplay';
import { restoreBuildings } from './Buildings';
import { useCitySandbox } from './sandbox/useCitySandbox';
import { BuildingControls } from './sandbox/BuildingControls';
import {NatureControls} from './nature/NatureControls';
import {trialNature, defaultNature} from './nature/layers';
import './nature/controls.css';
import {useLocation} from 'react-router-dom';
import { activityClients } from '../demo/DemoOdDataProvider';
import landmarks from './sandbox/landmarks.json';
import { attachBasemapRecovery } from './BasemapRecovery';
import { headTransitions, zoomTraffic, zoomRadius, type ZoomParticle } from '../traffic/zoomTraffic';
import {d3Source,groundChanged,d3Maps,terrainD3} from './nature/terrainD3';
import {roadSurfaces} from './nature/roadSurfaceD3';
import {elevationVersion,lakeBounds,lakeTerrain,landformTrial} from './nature/landform';
import { DemoDatasetSwitch } from "../demo/DemoDatasetSwitch";
import {
  createVehiclePool,
  updateVehiclePool,
  smoothFade,
} from "../demo/VehicleInstancePool";
import type { StructuralGeometry } from "./StructuralRoads";
import type { RoutingNetwork } from "../demo/DemoOdSchedule";
import { enableCameraGestures } from "./CameraGestureController";
import { particleScale, particleWeightScale } from "./ParticleScalePolicy";
import { createMovingUnits, updateMovingUnits } from "../demo/SyntheticGroups";
import { isArea } from "./RegionGeometry";
import { restoreRegionLayers } from "./SelectedRegionLayers";
import { WorkspaceRoute, usePlannedOverlay } from "../competition/WorkspaceRoute";
import { createRegionMatcher, regionSemantic } from './RegionMembership';
import { corridorFocusBounds } from './CorridorFocus';
import {
  useEffect,
  useRef,
  useState,
  useMemo,
  useSyncExternalStore,
} from "react";
import * as maplibregl from "maplibre-gl";
import type { Map as GLMap } from "maplibre-gl";
import "./maplibreWorker";
import { MapLibreOverlay } from "@deck.gl/maplibre";
import { TripsLayer } from "@deck.gl/geo-layers";
import { PathLayer, ScatterplotLayer, TextLayer } from "@deck.gl/layers";
import { Plus, Minus, LocateFixed, RotateCcw, Layers } from "lucide-react";
import { bindOrientation, readOrientation } from "./orientation";
import {
  DimensionButton,
  MapControlButtons,
  MapControlPopover,
  useMapControlPanel,
} from "./MapControls";
import {
  roadLightingVisible,
  particleHeadStyle,
} from "../traffic/displayPolicy";
import { trafficMapStyle } from "./style";
import { validateCamera, focusCamera } from "./camera";
import {
  basemapCoverage,
  boundsOf,
  coordinates,
  demoGroupBounds,
  labelPolicy,
  activityOverviewBounds,
} from "./geography";
import { useApp, type DisplayStyle } from "../stores/app";
import { clock } from "../timeline/clock";
import {
  aggregate,
  weightedParticles,
  clipSegment,
  positionAt,
  matches,
  type Particle,
} from "../traffic/engine";

import { paintRoadGlow, uploadRoadGeometry } from "./RoadGlowLayer";
import { glowPalettes } from "../traffic/visualPresets";
const home = {
  center: [114.2945, 30.5865] as [number, number],
  zoom: 15.8,
  pitch: 0,
  bearing: 0,
};
let rememberedCamera: {configurationId:string; camera:{center:[number,number];zoom:number;pitch:number;bearing:number}} | null = null;

function rgb(hex: string, brightness: number): [number, number, number] {
  return [1, 3, 5].map((i) =>
    Math.min(255, parseInt(hex.slice(i, i + 2), 16) * brightness),
  ) as [number, number, number];
}
function color(p: Particle, s: DisplayStyle) {
  if (s.colorBy === 'class') return ({light:[255,220,130],medium:[255,160,100],heavy:[219,159,255],unknown:[210,217,230]}[p.vehicleClass||'unknown']||[210,217,230]) as [number,number,number];
  if (s.colorBy === "volume")
    return [255, 226, 155] as [number, number, number];
  return rgb(
    s.colorBy === "operation"
      ? s.modeColors[p.operation]
      : s.colorBy === "speed"
        ? p.speed < 15
          ? "#DEE3EF"
          : p.speed < 32
            ? "#FFD166"
            : "#FF8A72"
        : s.energyColors[p.energy],
    s.brightness,
  );
}
const subscribePlaying = (listener: () => void) => clock.subscribe(listener);
const getPlaying = () => clock.playing;
import {operationLabels} from "../filters/dictionaries";
import {useObservationDisplay} from '../datasets/LocalObservationPanel';
export function TrafficMap() {
  const restoredFocus=useRef<number|null>(null);
  const cameraConfigurationId=useRef<string|null>(null);
  const playing = useSyncExternalStore(subscribePlaying, getPlaying);
  const [controlPanel, setControlPanel] = useMapControlPanel();
  const container = useRef<HTMLDivElement>(null),
    map = useRef<GLMap | null>(null),
    overlay = useRef<MapLibreOverlay | null>(null);
  const [ready, setReady] = useState(false),
    [failure, setFailure] = useState(""),
    [retry, setRetry] = useState(0),
    [scale, setScale] = useState("片区总览"),
    [basemapState, setBasemapState] = useState("底图加载中"),
    [mapNotice, setMapNotice] = useState("");
  const [basemapCanRetry,setBasemapCanRetry]=useState(false);
  const basemapRecovery=useRef<ReturnType<typeof attachBasemapRecovery>|null>(null);
  const style = useApp((s) => s.style),
    options = useApp((s) => s.options),
    snapshot = useApp((s) => s.worldSnapshot),
    focusVersion = useApp((s) => s.focusVersion),
    regions = useApp((s) => s.regions);
  const configurationId=useApp((s)=>s.active?.id);
  const configuration=useApp((s)=>s.active);
  const observedMode=configuration?.sourceType==='local_real_gps';
  const [nature,setNature]=useState(defaultNature);
  const onWorkspace=useLocation().pathname.replace(/\/+$/,'')==='/workspace';
  const sceneStyle=useMemo(()=>trialNature?{...style,landmarks:nature.landmarks,vegetation:nature.vegetation}:style,[style,nature.landmarks,nature.vegetation]);
  const city=useCitySandbox(ready ? map.current : null,sceneStyle);
  const pickLandmark=city.pick;
  const showObservedPoints=useObservationDisplay(s=>s.points);
  const routeMode=!!snapshot?.odAggregateGroups;
  const replayWindow=useDemoWindow();
  useEffect(()=>configuration ? startWindowReplay(configuration) : undefined,[configuration]);
  useEffect(()=>{cameraConfigurationId.current=configurationId||null;},[configurationId]);
  const selectedRegions = useApp((s) => s.filter.regions);
  const [network, setNetwork] = useState<RoutingNetwork>();
  const networkRef=useRef<RoutingNetwork|undefined>(undefined);
  useEffect(()=>{networkRef.current=network;},[network]);
  const [geometry,setGeometry]=useState<StructuralGeometry|null>(null);
  useEffect(() => {
    const abort = new AbortController();
    fetch('/geo/citywide-road-glow.geojson',{signal:abort.signal}).then(r=>{
      if(!r.ok)throw Error('道路结构资源不可用');return r.json() as Promise<StructuralGeometry>;
    }).then(data=>{if(!abort.signal.aborted)setGeometry(data);}).catch(()=>{});
    return ()=>abort.abort();
  },[]);
  const needsCorridorTopology=regions.some(r=>selectedRegions.includes(r.properties.code)&&regionSemantic(r)==='corridor');
  useEffect(() => {
    if(!needsCorridorTopology || networkRef.current)return;
    const abort = new AbortController();
    fetch("/geo/demo-network.json", { signal: abort.signal })
      .then((r) => r.json())
      .then(async (n: RoutingNetwork) => {
        const areas = await fetch("/geo/demo-region-networks.json", {
          signal: abort.signal,
        }).then((r) => r.json());
        const ways = new Map(n.ways.map((w) => [w.id, w]));
        for (const area of areas)
          for (const way of area.network.ways)
            if (!ways.has(way.id)) ways.set(way.id, way);
        if (!abort.signal.aborted) {
          setNetwork({ ...n, ways: [...ways.values()] });
        }
      })
      .catch(() => {}); // Without verified topology no connector is promoted.
    return () => abort.abort();
  }, [needsCorridorTopology]);
  const odSchedule = replayWindow.configId===configurationId
    ? replayWindow.schedule ?? undefined : snapshot?.odSchedule;
  const vehiclePool = useMemo(
    () => (odSchedule ? createVehiclePool(odSchedule) : []),
    [odSchedule],
  );
  const movingUnits = useMemo(
    () =>
      odSchedule?.daily ? [] : createMovingUnits(
        vehiclePool,
        odSchedule || style.representation === "aggregate" ? style.weight : 1,
      ),
    [vehiclePool, style.representation, style.weight, odSchedule],
  );
  const roadLit = roadLightingVisible(
    style.roadLightingMode,
    playing,
    !!geometry?.features.length,
    "ready",
  );
  const labelData = useRef<{ position: number[]; text: string }[]>([]);
  useEffect(() => {
    if (!container.current) return;
    setBasemapState("底图加载中");
    setFailure("");
    let m: GLMap;
    try {
      // Initial dataset focus is authoritative. Old unversioned camera snapshots
      // are not restored over it; style and filter preferences remain intact.
      m = new maplibregl.Map({
        container: container.current,
        style: trafficMapStyle(!!import.meta.env.VITE_LOCAL_GPS_TEST),
        ...home,
        ...readOrientation(),
        ...(rememberedCamera && rememberedCamera.configurationId===useApp.getState().active?.id ? rememberedCamera.camera : {}),
        maxPitch: 60,
        dragRotate: true,
        pitchWithRotate: true,
        touchZoomRotate: true,
        touchPitch: true,
        attributionControl: false,
        trackResize: false,
        canvasContextAttributes: { antialias: true },
        maxZoom: 19,
          minZoom: import.meta.env.VITE_LOD1_BATCH2 === "1" && ["city-2a","flat-2a"].includes(window.wuhanBuildingTrial?.release ?? "") ? 7 : 10,
      });
      map.current = m;
      cameraConfigurationId.current=useApp.getState().active?.id||null;
      if(rememberedCamera?.configurationId===useApp.getState().active?.id)restoredFocus.current=useApp.getState().focusVersion;
      if (import.meta.env.DEV)
        Object.assign(m.getContainer(), {
          __wuhanMap: m,
          __wuhanApp: useApp,
          __wuhanClock: clock,
          __wuhanWindow: useDemoWindow,
          __wuhanReplayDiagnostics: ()=>replayResourceDiagnostics(useApp.getState().active || undefined),
        });
    } catch {
      setFailure("WebGL 初始化失败：请启用浏览器硬件加速后重试。");
      return;
    }
    const unbindCamera = bindOrientation(m);
    const unbindGestures = enableCameraGestures(m);
    const o = new MapLibreOverlay({ interleaved: true, layers: [] });
    overlay.current = o;
    if (import.meta.env.DEV)
      Object.assign(m.getContainer(), { __wuhanOverlay: o });
    m.addControl(o);
    m.on("load", () => {
      setReady(true);
      if(m.getContainer().clientWidth && m.getContainer().clientHeight)m.resize();
    });
    m.on('style.load',()=>{
      if(!performance.getEntriesByName('flow:map-style-ready').length)performance.mark('flow:map-style-ready');
      setReady(true);
      const current=useApp.getState();
      restoreBuildings(m,current.style);
      restoreRegionLayers(m,current.regions,current.filter.regions,current.style);
    });
    const recovery=import.meta.env.VITE_LOCAL_GPS_TEST
      ? {dispose(){},retry(){}}
      : attachBasemapRecovery(m,state=>{setBasemapState(state.label);setBasemapCanRetry(state.canRetry);});
    if(import.meta.env.VITE_LOCAL_GPS_TEST)setBasemapState("本机测试 · 仅本地道路参考 · 在线底图关闭");
    basemapRecovery.current=recovery;
    m.on("error", (e) => {
      // Optional sprites/fonts, tile requests and custom layers do not destroy
      // a usable basemap or cover it with a blocking error panel.
      if ('sourceId' in e && ['water','green','roads','buildings'].includes(String(e.sourceId)))
        setMapNotice('部分本地叠加资源不可用 · 基础地图继续可操作');
    });
    let resizeFrame=0;
    const resizeObserver = new ResizeObserver(entries => {
      const bounds=entries[0]?.contentRect;
      // A retained workspace has no layout while hidden. Keep the last valid
      // transform; resize once after it becomes visible or its viewport changes.
      if(!bounds?.width || !bounds.height || resizeFrame)return;
      resizeFrame=requestAnimationFrame(()=>{resizeFrame=0;if(m.getContainer().clientWidth && m.getContainer().clientHeight)m.resize();});
    });
    resizeObserver.observe(container.current);
    let active = true;
    fetch("/geo/labels.geojson")
      .then((r) => r.json())
      .then((d) => {
        if (active)
          labelData.current = d.features.map(
            (f: {
              geometry: { coordinates: number[] };
              properties: { name: string };
            }) => ({
              position: f.geometry.coordinates,
              text: f.properties.name,
            }),
          );
      })
      .catch(() => {});
    const click = (e: maplibregl.MapMouseEvent) => {
      if(pickLandmark(e.point))return;
      const hit = m.queryRenderedFeatures(e.point, {
        layers: ["selected-fill", "selected-line", "selected-point", "region-fill", "region-points", "region-boundary"].filter(id=>m.getLayer(id)),
      })[0];
      if (hit?.properties?.code) {
        useApp.getState().setFilter({ regions: [hit.properties.code] });
        useApp.getState().focus(hit.properties.code);
      }
    };
    m.on("click", click);
    const popup = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
      offset: 10,
    });
    m.on("mousemove", (e) => {
      if (!m.isStyleLoaded()) return;
      const hit = m.queryRenderedFeatures(e.point, {
        layers: [
          "selected-line",
          "selected-point",
          "region-boundary",
          "region-points",
        ].filter(id=>m.getLayer(id)),
      })[0];
      if (hit?.properties?.name)
        popup
          .setLngLat(e.lngLat)
          .setText(
            `${hit.properties.name} · ${hit.properties.code} · ${hit.properties.accuracy_note || "闭合范围未取得，仅定位参考"}`,
          )
          .addTo(m);
      else popup.remove();
    });
    m.on("moveend", () => {
      if(useApp.getState().active?.sourceType==='local_real_gps')return;
      const c = m.getCenter();
      if (import.meta.env.DEV)
        m.getContainer().dataset.camera = JSON.stringify({
          center: [c.lng, c.lat],
          zoom: m.getZoom(),
          pitch: m.getPitch(),
          bearing: m.getBearing(),
          padding: m.getPadding(),
          container: [
            m.getContainer().clientWidth,
            m.getContainer().clientHeight,
          ],
        });
      const saved = validateCamera({
        center: [c.lng, c.lat],
        zoom: m.getZoom(),
        pitch: m.getPitch(),
        bearing: m.getBearing(),
      });
      if (saved)
        localStorage.setItem("wuhan-flow-camera", JSON.stringify(saved));
    });
    return () => {
      recovery.dispose();
      basemapRecovery.current=null;
      resizeObserver.disconnect();
      cancelAnimationFrame(resizeFrame);
      active = false;
      setReady(false);
      unbindCamera();
      unbindGestures();
      o.finalize();
      popup.remove();
      const id=cameraConfigurationId.current;
      if(id)rememberedCamera={configurationId:id,camera:{center:m.getCenter().toArray() as [number,number],zoom:m.getZoom(),pitch:m.getPitch(),bearing:m.getBearing()}};
      m.remove();
      map.current = null;
      overlay.current = null;
    };
  }, [retry,pickLandmark]);
  useEffect(()=>{
    const m=map.current;
    if(!m || !ready)return;
    const restoreObservations=()=>{
    for(const id of ["local-observation-points","local-observation-lines"])if(m.getLayer(id))m.removeLayer(id);
    if(m.getSource("local-observations"))m.removeSource("local-observations");
    if(!configuration?.localObservations)return;
    const observations=configuration.localObservations.observations;
    m.addSource("local-observations",{type:"geojson",data:{type:"FeatureCollection",features:[
      ...observations.map(p=>({type:"Feature" as const,properties:{kind:"point",vehicle:p.vehicle_token},geometry:{type:"Point" as const,coordinates:[p.longitude,p.latitude]}})),
      ...configuration.segments.map(p=>({type:"Feature" as const,properties:{kind:"line"},geometry:{type:"LineString" as const,coordinates:p.path}})),
    ]}});
    m.addLayer({id:"local-observation-lines",source:"local-observations",type:"line",filter:["==",["get","kind"],"line"],paint:{"line-color":"#6bbde3","line-width":1.5,"line-opacity":.5}});
    m.addLayer({id:"local-observation-points",source:"local-observations",type:"circle",filter:["==",["get","kind"],"point"],layout:{visibility:showObservedPoints?"visible":"none"},paint:{"circle-color":"#e5c38d","circle-radius":3,"circle-stroke-width":1,"circle-stroke-color":"#263537"}});
    };
    restoreObservations();
    m.on('style.load',restoreObservations);
    return ()=>{m.off('style.load',restoreObservations);};
  },[configuration,ready,showObservedPoints]);
  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    const restore = () => restoreBuildings(m,useApp.getState().style);
    restore();
    m.on('style.load',restore);
    return () => { m.off('style.load',restore); };
  }, [ready, style.buildingOpacity, style.buildings, style.illustrativeBuildings]);
  useEffect(()=>{
    const m=map.current;
    if(!ready||!m)return;
    const restore=()=>{
      const current=useApp.getState();
      restoreRegionLayers(m,current.regions,current.filter.regions,current.style);
    };
    restore();
    m.on('style.load',restore);
    return ()=>{m.off('style.load',restore);};
  },[ready,regions,selectedRegions,style.regions,style.selectedRegionFill,style.regionFillOpacity]);
  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    const { filter, focusCode, regions, active, snapshot:currentSnapshot } = useApp.getState();
    if(restoredFocus.current===focusVersion){restoredFocus.current=null;return;}
    const trafficBounds = useApp.getState().trafficCoverage || basemapCoverage;
    const selected = regions
      .filter(
        (r) => filter.regions.includes(r.properties.code) && isArea(r.geometry),
      )
      .flatMap((r) => coordinates(r.geometry));
    const corridors=regions.filter(r=>filter.regions.includes(r.properties.code)&&regionSemantic(r)==='corridor');
    const controller=new AbortController();
    const applyFocus=(scores?:Map<string,number>)=>{
    if(controller.signal.aborted)return;
    const corridorBounds=(corridors.length?corridorFocusBounds(regions,filter.regions,networkRef.current,currentSnapshot?.segments||[],clock.time,scores):null)||boundsOf(corridors.flatMap(r=>coordinates(r.geometry)));
    const groupBounds =
      focusCode === "__detail" ||
      regions.some(
        (r) =>
          filter.regions.includes(r.properties.code) && !isArea(r.geometry),
      )
        ? demoGroupBounds(active?.odSchedule, focusCode==='__detail' && !filter.regions.length && active?.odSchedule?.daily ? ['LT-01'] : filter.regions)
        : null;
    let bounds = boundsOf(selected) || corridorBounds || groupBounds || (!filter.regions.length ? activityOverviewBounds(active?.odSchedule) : null) || trafficBounds;
    if(focusCode==='__detail' && active?.odSchedule?.daily){
      const focusMatcher=createRegionMatcher(regions.filter(r=>filter.regions.includes(r.properties.code)));
      const candidates=active.odSchedule.vehicles.map((v)=>stateAt(v,clock.time)).filter((s)=>s && filter.energies.includes(s.segment.energy) && filter.classes.includes(s.segment.vehicle_class) && filter.operations.includes(s.segment.operation) && (filter.regions.length ? focusMatcher([s.position]).length>0 : s.segment.region_ids.includes('LT-01')));
      const representative=candidates.find((s)=>s!.phase==='outbound'||s!.phase==='inbound')||candidates[0];
      if(representative){const p=representative.position;bounds=[p[0]-.004,p[1]-.004,p[0]+.004,p[1]+.004];}
    }
    focusCamera(m, bounds, focusCode === "__detail", focusCode || "dataset");
    cameraConfigurationId.current=active?.id||null;
    setScale(
      corridors.length ? '通道总览 · 全组统计' : focusCode === "__overview"
        ? "片区总览"
        : focusCode === "__detail"
          ? "街区细览"
          : filter.regions.length
            ? "研究选区"
            : "当前数据覆盖",
    );
    };
    const remote=active && activityClients.get(active);
    if(corridors.length && currentSnapshot?.workerRows && remote && networkRef.current)
      void remote.request<Map<string,number>>({kind:'scores',filter:currentSnapshot.filter,selected:filter.regions,time:clock.time},controller.signal).then(applyFocus,()=>applyFocus());
    else applyFocus();
    return ()=>controller.abort();
  }, [focusVersion, ready]);
  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    const restore = () => {
      uploadRoadGeometry(m, geometry);
      const current = useApp.getState().style;
      paintRoadGlow(
        m,
        current,
        roadLightingVisible(
          current.roadLightingMode,
          clock.playing,
          !!geometry?.features.length,
          "ready",
        ),
      );
    };
    restore();
    const onStyle = () => {
      if (!m.getSource("query-road-glow") && m.isStyleLoaded()) restore();
    };
    m.on("styledata", onStyle);
    m.on('style.load',restore);
    return () => {
      m.off("styledata", onStyle);
      m.off('style.load',restore);
    };
  }, [ready, geometry]);
  useEffect(() => {
    if (ready && map.current)
      paintRoadGlow(
        map.current,
        {
          glowPalette: style.glowPalette,
          glowIntensity: style.glowIntensity,
          roadOpacity: style.roadOpacity,
          roadWidth: style.roadWidth,
          highlightScope: style.highlightScope,
        },
        roadLit,
      );
  }, [
    ready,
    style.glowPalette,
    style.glowIntensity,
    style.roadOpacity,
    style.roadWidth,
    style.highlightScope,
    roadLit,
  ]);
  const data = useMemo(() => {
    let data: Particle[] = [];
    if(snapshot?.odAggregateGroups)return data; // Safe groups use the shared frame clock below.
    // A requested daily window is never replaced by generic bucket particles
    // or by the first window while its own immutable activity is loading.
    if(snapshot?.odSchedule?.daily && !odSchedule)return data;
    if (
      snapshot &&
      (snapshot.status === "ready" || snapshot.status === "partial" || snapshot.status === "empty")
    ) {
      data =
        !observedMode && !odSchedule && style.representation === "aggregate"
          ? weightedParticles(aggregate(snapshot.events,snapshot.filter), style.weight)
          : (odSchedule?.daily ? odSchedule.segments : snapshot.segments)
              .filter((s) => (!odSchedule || !!s.trip_id) && matches(s,snapshot.filter))
              .map((s) => {
                const clipped = clipSegment(
                  s,
                  snapshot.filter.start,
                  snapshot.filter.end,
                );
                return {
                  id: observedMode ? s.vehicle_token : s.render_id,
                  vehicleId: s.vehicle_token,
                  path: clipped.path,
                  timestamps: clipped.timestamps,
                  start: clipped.start,
                  end: clipped.end,
                  weight: 1,
                  energy: s.energy,
                  operation: s.operation,
                  speed: s.speed,
                  vehicleClass:s.vehicle_class,
                  edgeId:s.edge_id,
                };
              });
    }
    if (odSchedule && !odSchedule.daily) {
      const byMember = new Map(
        movingUnits.flatMap((unit) =>
          unit.members.map((p) => [p.id, unit] as const),
        ),
      );
      const grouped = new Map<string, Particle>();
      for (const p of data) {
        const token = p.id.split(":")[0],
          unit = byMember.get(token);
        if (!unit) continue;
        const id = unit.id + p.id.slice(token.length);
        if (!grouped.has(id))
          grouped.set(id, { ...p, id, weight: unit.weight });
      }
      return [...grouped.values()];
    }
    return data;
  }, [
    snapshot,
    style.representation,
    style.weight,
    odSchedule,
    movingUnits,
    observedMode,
  ]);
  const buckets = useMemo(() => {
    const bins = new Map<number, Particle[]>(),
      trailBins = new Map<number, Particle[]>();
    for (const p of data) {
      for (let b = Math.floor(p.start / 30); b <= Math.floor(p.end / 30); b++) {
        const list = bins.get(b) || [];
        list.push(p);
        bins.set(b, list);
      }
      for (
        let b = Math.floor(p.start / 30);
        b <= Math.floor((p.end + style.trail) / 30);
        b++
      ) {
        const list = trailBins.get(b) || [];
        list.push(p);
        trailBins.set(b, list);
      }
    }
    return { bins, trailBins };
  }, [data, style.trail]);
  useEffect(() => {
    if (!ready || !overlay.current) return;
    const o = overlay.current;
    const { bins, trailBins } = buckets;
    // Explicit rendering budget; no silent truncation. Query statistics always remain complete.
    const overBudget = !odSchedule?.daily && data.length > 40000;
    if (overBudget) setMapNotice("绘制预算不足：请增大粒子比例或缩小查询范围");
    else setMapNotice("");
    const transitionHeads=headTransitions();
    let lastDisplay = 0;
    let routeData: {path:number[][];edgeIds?:string[]}[]=[];
    const render = (time: number) => {
      if (!map.current || !ready) return;
      const stateMap = updateVehiclePool(vehiclePool, time, !!odSchedule?.presentation);
      const states = [...stateMap.values()].filter((s)=>snapshot && matches(s.segment,snapshot.filter));
      if(!odSchedule?.daily) updateMovingUnits(movingUnits);
      const allowedVehicles = new Set(states.map((s) => s!.id));
      let active: ZoomParticle[] = odSchedule
        ? movingUnits.filter((p) =>
            p.members.every((m) => allowedVehicles.has(m.id)),
          )
        : (bins.get(Math.floor(time / 30)) || []).filter(
            (p) => p.start <= time && p.end > time,
          );
      const zoom=map.current.getZoom();
      if (odSchedule?.daily) {
        active=vehiclePool.filter((p)=>allowedVehicles.has(p.id));
        const visibleBounds=map.current.getBounds();
        active=active.filter((p)=>visibleBounds.contains(positionAt(p,time) as [number,number]));
      }
      const odFrame=snapshot?.odAggregateGroups ? odAggregateFrame(snapshot.odAggregateGroups,time,zoom,style.weight) : null;
      const zoomResult=odFrame ? {...odFrame,blend:0,sample:0} : odSchedule?.daily ? zoomTraffic(active,zoom,time,style.weight,snapshot!.dataset_id,snapshot!.query_id,{pixelArea:map.current.getCanvas().clientWidth*map.current.getCanvas().clientHeight}) : null;
      if(zoomResult) active=odSchedule?.daily && !odFrame ? transitionHeads(zoomResult.heads,active,time,clock.speed,clock.playing) : zoomResult.heads;
      if(odFrame){const bounds=map.current.getBounds();active=active.filter(p=>bounds.contains(p.position as [number,number]));}
      const terrainMap=landformTrial&&lakeTerrain.has(map.current)?map.current:undefined;
      const m=map.current;
      const d3=terrainD3&&d3Maps.has(m);
      const road=d3?roadSurfaces.get(m):undefined;
      const planned=road?usePlannedOverlay.getState().route:null;
      if(planned!== (routeData[0]??null))routeData=planned?[planned]:[];
      const native=d3&&m.getTerrain()?.source===d3Source;
      const revision=[native,elevationVersion.get(m)??0,road?.revision??-1];
      const drape=(pos:number[],edge?:string,next?:number[])=>{
        if(road)return road.at(pos,edge,next);
        const [x,y]=pos;
        if(!terrainMap||x<lakeBounds[0]||x>lakeBounds[2]||y<lakeBounds[1]||y>lakeBounds[3])return pos as [number,number];
        return [x,y,(terrainMap.queryTerrainElevation([x,y])??0)+(pos[2]??0)] as [number,number,number];
      };
      const headPosition = (p: ZoomParticle) => drape(p.position ?? positionAt(p, time),p.edgeId,p.path.at(-1));
      const representatives=new Set(zoomResult?.heads.filter((p)=>p.representativeId && p.speed>0).map((p)=>p.representativeId));
      const individualIds=new Set(zoomResult?.heads.filter(p=>!p.representativeId).map(p=>p.id));
      const trailAlpha=(p:ZoomParticle)=>odFrame || !zoomResult ? 1 : Math.max(
        representatives.has(p.vehicleId) ? .4*(1-zoomResult.blend) : 0,
        individualIds.has(p.vehicleId ?? "") ? zoomResult.blend : 0,
      );
      const alpha = (p: Particle) =>
        p.alpha ??
        (snapshot?.source_kind === "synthetic"
          ? smoothFade(Math.min(time - p.start, p.end - time) / 2)
          : 1);
      const headColor = (p: Particle): [number, number, number, number] => [
        ...color(p, style),
        Math.round(255 * alpha(p)),
      ];
      if (!clock.playing || performance.now() - lastDisplay > 200) {
        if (import.meta.env.DEV)
          map.current.getContainer().dataset.particles = JSON.stringify({
            scale: style.particleDisplayScale,
            radiusMeters:
              particleScale.radiusMeters * style.particleDisplayScale,
            active: active.length,
            represented: zoomResult?.represented ?? active.reduce((n, p) => n + p.weight, 0),
            zoomMode:zoomResult?.mode,
            blend:zoomResult?.blend,
            units: active.map((p) => ({
              id: p.id,
              weight: p.weight,
              operation: p.operation,
            })),
            // A small, bounded development sample follows the actual submitted
            // positions. It is never rendered as a customer diagnostics panel.
            motion: active.filter((p)=>p.speed>0).slice(0,6).map((p)=>({
              id:p.id, representativeId:p.representativeId, pathId:p.pathId,
              state:'state' in p ? p.state : undefined,
              progress:(time-p.start)/Math.max(.001,p.end-p.start),
              position:headPosition(p), screen:(()=>{const [lng,lat]=headPosition(p);const point=map.current!.project([lng,lat]);return [point.x,point.y];})(),
            })),
            dataset_id:snapshot?.dataset_id, query_id:snapshot?.query_id,
            time_origin:useApp.getState().manifest.time_origin_ms,
            bucket:Math.floor(time/300)*300, playing:clock.playing,
            visible: active.filter((p) => alpha(p) > 0).length,
            instances: vehiclePool.slice(0,12).map((p) => ({
              id: p.id,
              state: p.state,
              alpha: p.alpha,
              pathId: p.pathId,
            })),
            total: data.length,
            time,
            firstPosition: active[0] ? positionAt(active[0], time) : null,
            billboard: false,
              mode: odFrame ? 'candidate-od-directional-aggregate' : odSchedule ? "od-cycles" : style.representation,
            od: states.slice(0,12).map((s) => ({
              id: s!.id,
              phase: s!.phase,
              speed: s!.speed,
              position: s!.position,
              segment: s!.segment.render_id,
            })),
          });
        lastDisplay = performance.now();
      }
      o.setProps({
        layers: [
          ...(road&&nature.roads?[new PathLayer<(typeof road.rows)[number],{beforeId:string}>({
            id:'d3-elevated-roads',data:road.rows,
            getPath:r=>r[3]&&nature.landmarks?[]:r[2].map(p=>[p[0],p[1],native?p[2]:p[3]] as [number,number,number]),
            getWidth:r=>['motorway','trunk','primary'].includes(r[1])?8:5,widthUnits:'meters',widthMinPixels:1,
            getColor:[85,88,86],updateTriggers:{getPath:[native,nature.landmarks]},beforeId:'buildings',
          })]:[]),
          ...(road&&routeData.length?[new PathLayer<{path:number[][];edgeIds?:string[]}>({
            id:'d3-planned-route',data:routeData,
            getPath:r=>road.route(r.path,r.edgeIds),
            getWidth:4,widthUnits:'pixels',getColor:[255,205,135],updateTriggers:{getPath:revision},
          })]:[]),
          new TripsLayer<Particle, { beforeId: string }>({
            id: "traffic-trails",
            data:
              overBudget || !style.particles
                ? []
                : odFrame ? active : (trailBins.get(Math.floor(time / 30)) || []).filter((p)=>!odSchedule?.daily||trailAlpha(p)>.002),
            getPath: (p) => terrainMap||road?p.path.map((v,i)=>drape(v,p.edgeId,p.path[i+1]??p.path[i-1])):p.path as [number, number][],
            getTimestamps: (p) => p.timestamps,
            getColor: (p) => [...color(p, style), Math.round(255*trailAlpha(p))],
            updateTriggers: {
              getTimestamps: routeMode ? time : undefined,
              getPath:revision,
              getColor: [
                time,
                style.colorBy,
                style.energyColors,
                style.modeColors,
                style.brightness,
              ],
            },
            currentTime: time,
            trailLength: style.trail,
            widthUnits: style.particleFollowMap ? "meters" : "pixels",
            getWidth:
              (style.particleFollowMap ? particleScale.trailMeters : 1.5) *
              style.particleDisplayScale,
            widthMinPixels: odSchedule?.daily || routeMode ? 0.7 * style.particleDisplayScale : 0,
            widthMaxPixels: 10,
            opacity: style.opacity * style.trailIntensity,
            capRounded: true,
            jointRounded: true,
            beforeId: "buildings",
            parameters: {
              depthCompare: "less-equal",
              depthWriteEnabled: false,
            },
          }),
          new ScatterplotLayer<ZoomParticle, { beforeId: string }>({
            id: "traffic-head-halo",
            data: overBudget || !style.particles ? [] : active,
            getPosition: headPosition,
            getFillColor: headColor,
            radiusUnits: style.particleFollowMap ? "meters" : "pixels",
            getRadius: (p) =>
              (odSchedule?.daily || routeMode ? zoomRadius(zoom,1,p.weight) : style.particleFollowMap ? particleScale.radiusMeters : 4) *
              style.particleDisplayScale *
              particleScale.haloRatio *
              particleWeightScale(p.weight),
            radiusMinPixels: (odSchedule?.daily || routeMode ? 1.5*style.particleDisplayScale : particleScale.minRadiusPixels) * particleScale.haloRatio,
            radiusMaxPixels: (odSchedule?.daily || routeMode ? Math.min(10,7*style.particleDisplayScale) : particleScale.maxRadiusPixels) * particleScale.haloRatio,
            billboard: false,
            opacity: 0.12,
            updateTriggers: {
              getPosition: [time,...revision],
              getRadius: [style.particleDisplayScale, style.particleFollowMap],
              getFillColor: [
                time,
                style.colorBy,
                style.energyColors,
                style.modeColors,
                style.brightness,
              ],
            },
            beforeId: "buildings",
            parameters: {
              depthCompare: "less-equal",
              depthWriteEnabled: false,
            },
          }),
          new ScatterplotLayer<ZoomParticle, { beforeId: string }>({
            id: "traffic-heads",
            pickable: false,
            data: overBudget || !style.particles ? [] : active,
            getPosition: headPosition,
            getFillColor: headColor,
            ...particleHeadStyle(
              style.particleDisplayScale,
              style.particleFollowMap,
            ),
            getRadius: (p) =>
              (odSchedule?.daily || routeMode ? zoomRadius(zoom,1,p.weight) : style.particleFollowMap ? particleScale.radiusMeters : 4) *
              style.particleDisplayScale *
              particleWeightScale(p.weight),
            radiusMinPixels: odSchedule?.daily || routeMode ? 1.5*style.particleDisplayScale : particleScale.minRadiusPixels,
            radiusMaxPixels: odSchedule?.daily || routeMode ? Math.min(10,7*style.particleDisplayScale) : particleScale.maxRadiusPixels,
            getLineColor: (p) => [232, 255, 255, Math.round(225 * alpha(p))],
            opacity: Math.max(0.85, style.opacity),
            updateTriggers: {
              getPosition: [time,...revision],
              getRadius: [style.particleDisplayScale, style.particleFollowMap],
              getLineColor: time,
              getFillColor: [
                time,
                style.colorBy,
                style.energyColors,
                style.modeColors,
                style.brightness,
              ],
            },
            beforeId: "buildings",
            parameters: {
              depthCompare: "less-equal",
              depthWriteEnabled: false,
            },
          }),
          new TextLayer({
            id: "road-labels",
            data: (() => {
              const m = map.current!;
              if (m.getZoom() < labelPolicy.mainRoadZoom) return [];
              const occupied: { x: number; y: number }[] = [];
              return labelData.current.filter((d) => {
                const p = m.project(d.position as [number, number]);
                if (
                  p.x < 0 ||
                  p.y < 0 ||
                  p.x > m.getContainer().clientWidth ||
                  p.y > m.getContainer().clientHeight
                )
                  return false;
                if (
                  occupied.some(
                    (q) =>
                      Math.abs(q.x - p.x) < labelPolicy.separation &&
                      Math.abs(q.y - p.y) < 35,
                  )
                )
                  return false;
                occupied.push(p);
                return true;
              });
            })(),
            getPosition: (d) => drape(d.position),
            getText: (d) => d.text,
            getSize: 12,
            getColor: [178, 195, 211],
            characterSet: "auto",
            fontFamily: "Microsoft YaHei, sans-serif",
            fontWeight: 400,
            outlineWidth: 1,
            outlineColor: [18, 29, 46, 200],
            billboard: true,
            sizeUnits: "pixels",
            getPixelOffset: [0, -8],
            visible: (map.current.getZoom() || 0) >= labelPolicy.mainRoadZoom,
            parameters: { depthCompare: "always" },
          }),
        ],
      });
    };
    render(clock.time);
    const unsubscribe = clock.subscribe(render);
    const move = () => render(clock.time);
    const m = map.current;
    m?.on("move", move);
    const elevationReady=(event:{sourceId?:string,isSourceLoaded?:boolean})=>{
      if(m&&(event.sourceId==='nature-dem'||event.sourceId===d3Source)&&event.isSourceLoaded){elevationVersion.set(m,(elevationVersion.get(m)??0)+1);move();}
    };
    const unsubRoute=terrainD3?usePlannedOverlay.subscribe(move):undefined;
    if(terrainD3)for(const event of [groundChanged,'d3-road-ready'])m?.getContainer().addEventListener(event,move);
    if(landformTrial)m?.on('sourcedata',elevationReady);
    return () => {
      unsubRoute?.();
      if(terrainD3)for(const event of [groundChanged,'d3-road-ready'])m?.getContainer().removeEventListener(event,move);
      unsubscribe();
      m?.off("move", move);
      if(landformTrial)m?.off('sourcedata',elevationReady);
    };
  }, [
    ready,
    vehiclePool,
    movingUnits,
    snapshot,
    nature.roads,
    nature.landmarks,
    data,
    buckets,
    style,
    odSchedule,
    routeMode,
  ]);
  const gestureHint = style.gestureHint && (
        <div className="gesture-hint">
          右键 / Ctrl 拖动旋转与俯仰
          <button
            aria-label="关闭手势提示"
            onClick={() => useApp.getState().setStyle({ gestureHint: false })}
          >
            ×
          </button>
        </div>
  );
  return (
    <>
      <div
        ref={container}
        className="map-canvas"
        aria-label="武汉真实地理交互地图"
      />
      {!city.enabled && gestureHint}
      <div className="map-heading">
        <h1>{city.enabled ? '武汉城市沙盘' : '武汉车流'}</h1>
        <WorkspaceRoute map={ready ? map.current : null} />
        {trialNature&&onWorkspace&&<NatureControls map={ready?map.current:null} three={city.enabled} enter={city.toggle} filter={city.buildingFilter} prefs={nature} change={setNature}/>}
        <span>{scale}{city.enabled && (landformTrial?' · 磨山为 GLO-90 相对地表，建筑外观与树冠为示意':' · 林地起伏与建筑外观为示意')}</span>
        {city.enabled && <>
          <div className="map-tabs" aria-label="沙盘取景">
            <button onClick={()=>city.view('river')}>两岸鸟瞰</button>
            <button onClick={()=>city.view('street')}>沿江街区</button>
            <button onClick={()=>city.view('hanyang')}>汉阳桥头</button>
            {landmarks.map(a=><button key={a.key} onClick={()=>city.focus(a)}>{a.name}</button>)}
          </div>
          {city.identified && <small className="city-datum">{city.identified.name} · {city.identified.datum}</small>}
          {city.hasLod1 && <BuildingControls value={city.buildingFilter} onChange={city.setBuildingFilter} frame={city.frameBuildings} />}
        </>}
        <div className="map-tabs">
          <button onClick={() => useApp.getState().focus("__overview")}>
            片区总览
          </button>
          <button onClick={() => useApp.getState().focus("__detail")}>
            街区细览
          </button>
        </div>
        {city.enabled && gestureHint}
      </div>
      <div className="map-tools">
        <DimensionButton enabled={city.enabled} toggle={city.toggle} />
        <button aria-label="放大" onClick={() => map.current?.zoomIn()}>
          <Plus />
        </button>
        <button aria-label="缩小" onClick={() => map.current?.zoomOut()}>
          <Minus />
        </button>
        <button
          aria-label="恢复视角"
          onClick={() => useApp.getState().focus("__detail")}
        >
          <RotateCcw />
        </button>
        <button
          aria-label="回到选区"
          onClick={() =>
            useApp
              .getState()
              .focus(useApp.getState().filter.regions[0] || "__coverage")
          }
        >
          <LocateFixed />
        </button>
        <button
          aria-label="图层设置"
          onClick={() => useApp.setState({ drawer: "settings" })}
        >
          <Layers />
        </button>
        <MapControlButtons
          onOpen={(p) => {
            if (window.matchMedia("(max-width:1150px)").matches)
              useApp.setState({ drawer: null });
            setControlPanel((old) => (old === p ? null : p));
          }}
        />
      </div>
      {controlPanel && (
        <MapControlPopover
          panel={controlPanel}
          onClose={() => setControlPanel(null)}
        />
      )}
      <div className="map-legend">
        {
          <div
            className="road-glow-legend"
            style={{ display: roadLit ? undefined : "none" }}
          >
            <span>
              <i
                className="road-context-key"
                style={{
                  background: glowPalettes[style.glowPalette].high,
                }}
              />
              {style.highlightScope === "major"
                ? "主要道路结构"
                : "主要及次要道路结构"}
            </span>
            <small>全路网道路结构 · 非流量指标</small>
          </div>
        }
        {style.colorBy !== "volume" && (
          <div className="legend-items">
            {Object.entries(
              style.colorBy === "operation"
                ? style.modeColors
                : style.colorBy === 'class' ? {轻型:'#ffdc82',中型:'#ffa064',重型:'#db9fff',未知:'#d2d9e6'}
                : style.colorBy === "speed"
                  ? { 低于15: "#DEE3EF", "15–32": "#FFD166", 高于32: "#FF8A72" }
                  : style.energyColors,
            )
              .filter(
                ([key]) =>
                  style.colorBy !== "energy" ||
                  options.energies.includes(
                    key as keyof typeof style.energyColors,
                  ),
              )
              .map(([key, value]) => (
                <span key={key}>
                  <i style={{ background: value }} />
                  {(
                    {
                      ...operationLabels,
                      electric: "新能源",
                      fuel: "燃油",
                      unknown: "未知",
                    } as Record<string, string>
                  )[key] || key}
                  {style.colorBy === "speed" ? routeMode ? ' 估计 km/h' : " km/h" : ""}
                </span>
              ))}
          </div>
        )}
        <p>
          {observedMode ? '本地真实GPS · 相邻观测直线插值' : routeMode ? '候选起终点（OD）推演 · 合成样例 · 符号代表同方向同时段的通过记录' : odSchedule?.daily ? '地图符号随缩放合并，一个点可代表多辆模拟车辆。' : odSchedule
            ? `合成分组示意 · 1粒子代表1–${Math.min(4, style.weight)}辆`
            : style.representation === "aggregate"
              ? `1粒子最多代表${style.weight}次片段事件，余量另计`
              : "每个移动点表示一个合成片段"}{" "}
        </p>
        {!observedMode && !odSchedule && !routeMode && <DemoDatasetSwitch />}
        <small>{observedMode ? '历史观测 · 坐标基准未核验 · 本地文件' : routeMode ? '符号重复移动仅示意方向；不累计新增事件，不代表真实单车时间链。' : '全路网车流 · 右侧为选区统计；合成模拟，非真实观测'}</small>
      </div>
      <div className="map-status">
        {city.status && <span role="status">{city.status}</span>}
        {failure
          ? "部分地理资源不可用 · 已加载图层保留"
          : mapNotice || basemapState}{" "}
        <span>道路 / 建筑来源：OSM</span>
        {replayWindow.configId===configurationId&&replayWindow.status==='loading'&&<span>回放窗口读取中</span>}
        {replayWindow.configId===configurationId&&replayWindow.status==='failed'&&<span role="alert">{readableError(replayWindow.error || '','回放时段加载失败，请重试。') || '回放时段加载失败，请重试。'}</span>}
        {basemapCanRetry&&<button onClick={()=>basemapRecovery.current?.retry()}>恢复在线底图</button>}
      </div>
      <div className="map-attribution">
        <a
          href="https://www.openstreetmap.org/copyright"
          target="_blank"
          rel="noreferrer"
        >
          © OpenStreetMap contributors · ODbL
        </a>{" "}
        <a href="https://openfreemap.org/" target="_blank" rel="noreferrer">
          OpenFreeMap
        </a>{" "}
        <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">
          © OpenMapTiles
        </a>{" "}
        <span>MapLibre / deck.gl</span>
      </div>
      {!ready && !failure && (
        <div className="map-error">正在载入武汉地理图层…</div>
      )}
      {failure && (
        <div className="map-error" role="alert">
          {failure}
          <button onClick={() => setRetry((v) => v + 1)}>重试地图</button>
        </div>
      )}
    </>
  );
}
