import "../map/maplibreWorker";
import { Play, Pause } from "lucide-react";
import { names, secondClock } from "./presentation";
import { useEffect, useRef, useState } from "react";
import {
  Map as MapLibre,
  Marker,
  LngLatBounds,
  NavigationControl,
  type GeoJSONSource,
} from "maplibre-gl";
import type { Policy } from "./customPolicy";
import { positionAt } from "../traffic/engine";
import type { Experiment, Plan, Request } from "./planner";

import type { Point, RoadChoice } from "./mapAccess";
type End = "origin" | "destination";
const colors = ["#73c9f4", "#ffbd72", "#64e5ae"];
const layers = colors.map((_, i) => "planned-route-" + i);
export function RouteMap({
  plan,
  outcomes,
  selected,
  onSelect,
  policy,
  policyMap, busy, request, queryRoads, onUseRoad, onSwap, onUndo,
}: {
  busy: boolean;
  request: Request;
  queryRoads:(p:Point,signal:AbortSignal)=>Promise<RoadChoice[]>;
  onUseRoad:(end:End,id:string)=>void;
  onSwap:()=>void;
  onUndo? :()=>void;
  policy?: Policy;
  policyMap?: Experiment["policyMap"];
  plan: Plan | null;
  outcomes: Experiment["outcomes"];
  selected: number;
  onSelect: (i: number) => void;
}) {
  const element = useRef<HTMLDivElement>(null),
    map = useRef<MapLibre | null>(null),
    marker = useRef<Marker | null>(null);
  const frameBounds=useRef<LngLatBounds|null>(null);
  const detours=useRef<(LngLatBounds|null)[]>([]);
  const [ready, setReady] = useState(false),
    [play, setPlay] = useState(false),
    [time, setTime] = useState(plan?.depart ?? 0);
  const [picking,setPicking]=useState<End|null>(null);
  const [choices,setChoices]=useState<RoadChoice[]>([]);
  const [notice,setNotice]=useState("");
  const [choice,setChoice]=useState(0);
  const [confirmed,setConfirmed]=useState<Partial<Record<string,RoadChoice>>>({});
  const pending=useRef<AbortController|null>(null);
  const candidate=choices[choice];
  useEffect(()=>{
    if(!ready || !map.current)return;
    const m=map.current;
    const pins:Marker[]=[];
    for(const end of ["origin","destination"] as const){
      const road=confirmed[request[end] ?? ""];
      if(!plan && !policyMap?.nodes[end==="origin"?0:1] && road && request[end]===road.id && !(picking===end && candidate)){
        const tag=document.createElement("span");
        tag.className="route-endpoint";
        tag.textContent=end==="origin"?"已选起点":"已选终点";
        pins.push(new Marker({element:tag}).setLngLat(road.point).addTo(m));
      }
    }
    if(candidate)pins.push(new Marker({color:"#ffbd72"}).setLngLat(candidate.point).addTo(m));
    return ()=>{pins.forEach(pin=>pin.remove());};
  },[candidate,confirmed,picking,plan,policyMap,ready,request]);
  useEffect(()=>{
    pending.current?.abort();
    setPicking(null);setChoices([]);setChoice(0);setNotice("");
  },[request,busy]);
  useEffect(()=>()=>pending.current?.abort(),[]);
  function startPick(end:End|null){pending.current?.abort();setChoices([]);setChoice(0);setPicking(end);setNotice(end?"点击地图选择道路位置":"");}
  const [problem, setProblem] = useState("");
  useEffect(() => {
    if (!element.current) return;
    let m: MapLibre;
    try {
      m = new MapLibre({
        container: element.current,
        center: [114.29, 30.58],
        zoom: 12,
        style: {
          version: 8,
          sources: {
            roads: {
              type: "geojson",
              data: "/geo/citywide-roads.geojson",
              attribution: "© OpenStreetMap contributors",
            },
            water: { type: "geojson", data: "/geo/water.geojson" },
            zones: { type: "geojson", data: "/geo/regions.geojson" },
            constraints: {
              type: "geojson",
              data: { type: "FeatureCollection", features: [] },
            },
            route: {
              type: "geojson",
              data: { type: "FeatureCollection", features: [] },
            },
          },
          layers: [
            {
              id: "background",
              type: "background",
              paint: { "background-color": "#17242a" },
            },
            {
              id: "water",
              type: "fill",
              source: "water",
              paint: { "fill-color": "#163e4c" },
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
                  "#708087",
                  ["secondary", "tertiary"],
                  "#53666c",
                  "#394a51",
                ],
                "line-width": [
                  "interpolate",
                  ["linear"],
                  ["zoom"],
                  10,
                  0.6,
                  15,
                  2.2,
                ],
              },
            },
            {
              id: "zone",
              type: "fill",
              source: "zones",
              filter: ["==", ["get", "code"], "LT-01"],
              paint: {
                "fill-color": "#b39fe4",
                "fill-opacity": 0.15,
                "fill-outline-color": "#c9afff",
              },
            },
            {
              id: "zone-outline",
              type: "line",
              source: "zones",
              filter: ["==", ["get", "code"], "LT-01"],
              paint: { "line-color": "#c7b4ff", "line-width": 2.4 },
            },
            {
              id: "restricted-segments",
              type: "line",
              source: "constraints",
              paint: {
                "line-color": "#ea879e",
                "line-opacity": 0.66,
                "line-width": 1.7,
                "line-dasharray": [2, 2],
              },
            },
            {
              id: "detour",
              type: "line",
              source: "route",
              filter: ["==", ["get", "detour"], true],
              paint: {
                "line-color": "#fff0a8",
                "line-width": 8,
                "line-opacity": 0.6,
              },
            },
            ...colors.map((color, i) => ({
              id: layers[i],
              type: "line" as const,
              source: "route",
              filter: [
                "==",
                ["get", "scenario"],
                i,
              ] as import("maplibre-gl").FilterSpecification,
              layout: {
                "line-join": "round" as const,
                "line-cap": "round" as const,
              },
              paint: {
                "line-color": color,
                "line-width": 3,
                "line-offset": (i - 1) * 3.5,
              },
            })),
          ],
        },
      });
    } catch {
      setProblem("WebGL 地图初始化失败，路线计算结果仍可查看。");
      return;
    }
    map.current = m;
    m.addControl(new NavigationControl(), "top-left");
    m.on("movestart",e=>{if(e.originalEvent)frameBounds.current=null;});
    const sizeObserver = new ResizeObserver(() => {
      m.resize();
      if(frameBounds.current)m.fitBounds(frameBounds.current,{padding:45,maxZoom:16,duration:0});
    });
    sizeObserver.observe(element.current);
    m.on("load", () => setReady(true));
    m.on("error", () => setProblem("部分本地地图资源加载失败"));
    return () => {
      marker.current?.remove();
      marker.current = null;
      sizeObserver.disconnect();
      m.remove();
      map.current = null;
    };
  }, []);
  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    const features: GeoJSON.Feature<GeoJSON.LineString>[] = outcomes.flatMap(
      ({ plan: p }, i) =>
        p
          ? [
              {
                type: "Feature" as const,
                properties: { scenario: i },
                geometry: { type: "LineString" as const, coordinates: p.path },
              },
            ]
          : [],
    );
    const areaIds = policy
      ? policy.rules
          .filter((r) => r.enabled && r.scope === "region")
          .map((r) => r.target)
      : ["LT-01"];
    const filter: import("maplibre-gl").FilterSpecification = [
      "in",
      ["get", "code"],
      ["literal", areaIds],
    ];
    m.setFilter("zone", filter);
    m.setFilter("zone-outline", filter);
    (m.getSource("constraints") as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: policyMap?.lines.length
        ? [
            {
              type: "Feature",
              properties: {},
              geometry: {
                type: "MultiLineString",
                coordinates: policyMap.lines,
              },
            },
          ]
        : [],
    });
    outcomes.forEach(({ plan: p }, i) => {
      detours.current[i]=null;
      const baseEdges = new Set(outcomes[i-1]?.plan?.edgeIds);
      if (!baseEdges.size) return;
      const extent=new LngLatBounds();
      p?.edgeIds.forEach((id, index) => {
        if (!baseEdges.has(id)) {
          for (const pt of [p.path[index],p.path[index+1]]) extent.extend([pt[0],pt[1]]);
          features.push({
            type: "Feature",
            properties: { detour: i },
            geometry: {
              type: "LineString",
              coordinates: [p.path[index], p.path[index + 1]],
            },
          });
        }
      });
      if (!extent.isEmpty()) detours.current[i]=extent;
    });
    (m.getSource("route") as GeoJSONSource).setData({
      type: "FeatureCollection",
      features,
    });
    const bounds = new LngLatBounds();
    features.forEach((f) =>
      f.geometry.coordinates.forEach((p) => bounds.extend([p[0], p[1]])),
    );
    if (!features.length)
      policyMap?.nodes.forEach((p) => {
        if (p) bounds.extend([p[0], p[1]]);
      });
    if (!features.length)
      policyMap?.lines.forEach((line) =>
        line.forEach((p) => bounds.extend([p[0], p[1]])),
      );
    frameBounds.current=bounds.isEmpty()?null:bounds;
    if (!bounds.isEmpty())
      m.fitBounds(bounds, { padding: 45, maxZoom: 16, duration: 0 });
  }, [outcomes, ready, policy, policyMap]);
  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    const duration = matchMedia("(prefers-reduced-motion: reduce)").matches
      ? 0
      : 180;
    layers.forEach((id, i) => {
      m.setPaintProperty(id, "line-opacity-transition", { duration });
      m.setPaintProperty(id, "line-width-transition", { duration });
      m.setPaintProperty(id, "line-opacity", i === selected ? 1 : 0.46);
      m.setPaintProperty(id, "line-width", i === selected ? 4.5 : 2.6);
    });
    m.setFilter("detour", ["==", ["get", "detour"], selected]);
    m.moveLayer(layers[selected]);
  }, [ready, selected]);
  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    const click = (e: import("maplibre-gl").MapMouseEvent) => {
      if(picking && !busy){
        pending.current?.abort();
        const controller=new AbortController();
        pending.current=controller;
        setChoices([]);setChoice(0);setNotice("正在查找附近可通行道路…");
        void queryRoads([e.lngLat.lng,e.lngLat.lat],controller.signal).then(list=>{
          if(controller.signal.aborted)return;
          setChoices(list);setNotice(list.length?"确认下方道路及吸附距离":"75 米内没有可接入的登记货车道路，请重新选择。");
        }).catch((error:Error)=>{if(!controller.signal.aborted)setNotice(error.message);});
        return;
      }
      let hits = m.queryRenderedFeatures(e.point, { layers });
      if (!hits.length) {
        const { x, y } = e.point;
        hits = m.queryRenderedFeatures(
          [
            [x - 2, y - 2],
            [x + 2, y + 2],
          ],
          { layers },
        );
      }
      if (hits.length) onSelect(Number(hits[0].properties.scenario));
    };
    const hover = (e: import("maplibre-gl").MapMouseEvent) => {
      m.getCanvas().style.cursor = picking ? "crosshair" : m.queryRenderedFeatures(e.point, { layers })
        .length
        ? "pointer"
        : "";
    };
    m.on("click", click);
    m.on("mousemove", hover);
    return () => {
      m.off("click", click);
      m.off("mousemove", hover);
    };
  }, [ready, onSelect, picking, busy, queryRoads]);
  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    setTime(plan ? plan.depart - plan.waitS : 0);
    setPlay(false);
    const nodes = plan
      ? [plan.path[0], plan.path.at(-1)!]
      : (policyMap?.nodes ?? []);
    const stops = nodes.map((pt, i) => {
      if (!pt) return null;
      const tag = document.createElement("span");
      tag.className = "route-endpoint";
      tag.textContent = i ? "终点" : plan?.waitS ? "起点 · 场站等待" : "起点";
      return new Marker({ element: tag, anchor: "left", offset: [12, -6] })
        .setLngLat([pt[0], pt[1]])
        .addTo(m);
    });
    if (plan)
      marker.current = new Marker({
        element: Object.assign(document.createElement("span"), {
          className: "route-cursor",
        }),
        anchor: "center",
      })
        .setLngLat([plan.path[0][0], plan.path[0][1]])
        .addTo(m);
    return () => {
      marker.current?.remove();
      marker.current = null;
      stops.forEach((s) => s?.remove());
    };
  }, [ready, plan, policyMap]);
  useEffect(() => {
    if (!plan) return;
    const p = positionAt(plan, Math.max(time, plan.depart));
    marker.current?.setLngLat([p[0], p[1]]);
  }, [plan, time, ready]);
  useEffect(() => {
    if (!play || !plan) return;
    let last = performance.now();
    const t = setInterval(() => {
      const now = performance.now(),
        step = ((now - last) / 1000) * 20;
      last = now;
      setTime((v) => Math.min(v + step, plan.arrive));
    }, 50);
    return () => clearInterval(t);
  }, [play, plan]);
  useEffect(() => {
    if (plan && time >= plan.arrive) setPlay(false);
  }, [time, plan]);
  return (
    <section className="route-viewport">
      <div className="map-stop-controls" aria-label="地图选点">
        {(["origin","destination"] as const).map((end,i)=><button type="button" key={end} disabled={busy} aria-pressed={picking===end} onClick={()=>startPick(end)}>地图选{i?"终点":"起点"}</button>)}
        {picking && <button onClick={()=>startPick(null)}>取消选点</button>}
        <button type="button" onClick={onSwap}>交换起终点</button>
        <button type="button" disabled={!onUndo} onClick={onUndo}>撤销选点</button>
        {notice && <small role="status">{notice}</small>}
        {candidate && picking && <><select aria-label="吸附道路" value={choice} onChange={e=>setChoice(+e.target.value)}>{choices.map((c,i)=><option key={i} value={i}>{c.label} · {c.meters.toFixed(1)} 米</option>)}</select>
          <button onClick={()=>{onUseRoad(picking,candidate.id);setConfirmed(old=>({...old,[candidate.id]:candidate}));startPick(null);}}>使用此位置</button></>}
        {!picking && (["origin","destination"] as const).map(end=>{
          const road=confirmed[request[end] ?? ""];
          return road && request[end]===road.id && <small key={end}>{end==="origin"?"起点":"终点"} · {road.label} · 吸附 {road.meters.toFixed(1)} 米</small>;
        })}
      </div>
      <div className="route-legend" aria-label="路线图例">
        {outcomes.map(({ name, plan: p }, i) => (
          <button
            key={name}
            aria-label={
              (p ? "可行 · 查看 " :  "未找到方案 · 查看 ") + name + " 路线"
            }
            aria-pressed={selected === i}
            onClick={() => onSelect(i)}
          >
            <i style={{ background: colors[i] }} />
            <small>{name}</small> {names[i]}
            {p ? "" : "（未找到方案）"}
          </button>
        ))}
      </div>
      <div
        ref={element}
        className="route-map"
        aria-label="武汉路网与推演方案地图"
      />
      {plan && (
        <div className="route-transport">
          <button
            disabled={!ready}
            onClick={() => {
              if (time >= plan.arrive) setTime(plan.depart - plan.waitS);
              setPlay(!play);
            }}
          >
            {play ? <Pause size={14} /> : <Play size={14} />}{" "}
            {play ? "暂停路线" : "播放路线"}
          </button>
          <input
            aria-label="路线回放进度"
            type="range"
            min={plan.depart - plan.waitS}
            max={plan.arrive}
            step=".1"
            value={time}
            onChange={(e) => {
              setPlay(false);
              setTime(+e.target.value);
            }}
          />
          <output>
            {secondClock(time)} ·{" "}
            {time >= plan.arrive ? "已送达" : time < plan.depart ? "场站等待" : "行驶"} ·{" "}
            {(time - plan.depart + plan.waitS).toFixed(1)} 秒 /{" "}
            {(plan.driveS + plan.waitS).toFixed(0)} 秒 · 20×
          </output>
        </div>
      )}
      <details className="map-key">
        <summary>
          路线图例与政策范围
        </summary>
        {plan && selected>0 && <button onClick={()=>{
          const bounds=detours.current[selected];
          if(bounds) map.current?.fitBounds(bounds,{padding:40,maxZoom:16});
          setNotice(bounds ? "已定位相对上一方案新走的路段。" : "当前方案没有相对上一方案新增的有向路段。");
        }}>定位绕行路段</button>}
        {!!plan?.waitS && <button onClick={()=>{
          setPlay(false);setTime(plan.depart-plan.waitS);
          map.current?.easeTo({center:[plan.path[0][0],plan.path[0][1]],zoom:15,duration:0});
        }}>定位起点等待</button>}
        {policyMap && policyMap.lines.length > 0 && (
          <button
            onClick={() => {
              const bounds = new LngLatBounds();
              for (const line of policyMap.lines)
                for (const p of line) bounds.extend([p[0], p[1]]);
              map.current?.fitBounds(bounds, { padding: 32, maxZoom: 16 });
            }}
          >
            查看政策范围
          </button>
        )}
        <small>
          点击地图线条或图例选择方案。共线路段并排绘制，紫色为政策参考面，粉色虚线为假设规则覆盖路段。浅金底线显示 S1 相对 S0、S2 相对 S1 新走的有向路段。此处回放单笔运输。全网车流在地图工作台播放。
        </small>
      </details>
      {problem && <p role="status">{problem}</p>}
    </section>
  );
}
