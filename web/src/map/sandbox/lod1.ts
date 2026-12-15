import type {
  Map as GLMap,
  ExpressionSpecification,
  MapSourceDataEvent,
  VectorTileSource,
} from "maplibre-gl";
import { hasBuildingFragments } from "./buildingOccupancy";
import { coalesceBuildingZoom } from "./buildingZoom";
import { buildingTrial,hasBatch2A } from "./buildingTrial";
import {installStableBuildingGrid} from "./buildingGrid";
import {installBuildingBuffers} from "./buildingBuffers";
import windows from "../../../scripts/lod1/windows.json";
import waterReview from "../../../scripts/lod1/legacy-water.json";
import type { SceneSettings } from "./detailAssets";

import {factoryShells,factoryPartition,factoryOwns,factoryTrial} from "./industrial";

export const buildingSource = "wuhan-lod1-first";
const far = buildingSource + "-far",
  near = buildingSource + "-near",
  review = buildingSource + "-review";
const shells = [far, near].flatMap(band => [
  {id:band, band, color:"", sourceLayer:"buildings"},
  ...(buildingTrial?.materials ?? []).map(color=>({id:band+"-"+color.slice(1), band,
    color, sourceLayer:"wall_"+color.slice(1)}))
]).concat(factoryShells);
export const buildingLayers = [review,...shells.map(s=>s.id)];
export const buildingWindows: Record<string, number[]> = hasBatch2A ? {
  ...windows, "洪山光谷": [114.395,30.445,114.432,30.477],
  "汉南组团": [114.056,30.298,114.085,30.323],
  ...(["city-2a","flat-2a"].includes(buildingTrial?.release ?? "") ? {"武汉全市（13区）":[113.696653,29.9728728,115.076933,31.362241]} : {}),
} : windows;
export const uses: Record<string, string> = {
  residential: "住宅",
  commercial: "商业",
  office: "办公",
  public: "公共建筑",
  industrial: "工业",
  unknown: "用途未知",
};
const sources: Record<string, string> = {
  height: "OSM 登记高度",
  levels: "楼层换算高度",
  illustrative: "示意高度",
};
export type BuildingFilter = {
  district: string;
  kind: string;
  minHeight: number;
};
export const allBuildings: BuildingFilter = {
  district: "",
  kind: "",
  minHeight: 0,
};
export const hasBuildingFilter = (v: BuildingFilter) =>
  Boolean(v.district || v.kind || v.minHeight);
export function describeBuilding(p: Record<string, unknown>) {
  if (buildingTrial?.profiles && typeof p.profile === "number")
    p = {...p,...buildingTrial.profiles[p.profile]};
  return {
    name: uses[String(p.kind)] ?? "建筑",
    datum: [
      p.district,
      p.uid,
      "v" + p.ver,
      (sources[String(p.src)] ?? "示意高度") + " " + p.h + " m",
      p.levels && p.levels + " 层",
      p.review && "空间关系待核验，仅绘轮廓",
    ]
      .filter(Boolean)
      .join(" · "),
  };
}
const ordinary: ExpressionSpecification = ["!", ["has", "spatial_review"]];
const hide: ExpressionSpecification = ["==", 1, 0];
const outside: ExpressionSpecification = [
  "all",
  ...Object.values(windows).map(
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
];

// Installed on the existing map; neither this source nor its failure owns the traffic clock.
export function mountBuildings(
  map: GLMap,
  settings: () => SceneSettings,
  filter: () => BuildingFilter,
  previousBase: ExpressionSpecification | null,
  report: (s: string) => void,
) {
  let ready = false,
    failed = false;
  const url = new URL("/geo/lod1/"+(buildingTrial?.release ?? "20261201-r2")+"/tiles.json", window.location.href)
    .href;
  map.addSource(buildingSource, { type: "vector", url });
  let releaseZoom: (() => void) | undefined;
  const releaseGrid=buildingTrial?.stableGrid && map.version==="6.10.0" ? installStableBuildingGrid(map,buildingSource) : undefined;
  const releaseBuffers=buildingTrial?.compactBuffers && map.version==="6.10.0" ? installBuildingBuffers(map,buildingSource,buildingTrial.integerPaint) : undefined;
  // The 6.10 API only exposes a map-wide LRU limit. Constrain retired
  // building tiles alone; MapLibre still retains parents needed for coverage
  // and runs its normal worker/GPU cleanup when a tile leaves the view.
  const trial = import.meta.env.VITE_LOD1_MEMORY_TRIAL;
  if (["1","coalesce","sparse"].includes(trial) && map.version === "6.10.0") {
    const manager = map.style.tileManagers[buildingSource];
    if (manager?._outOfViewCache?.setMaxSize) {
      manager._maxTileCacheSize = 0;
      manager._outOfViewCache.setMaxSize(0);
      if (trial === "coalesce" || trial === "sparse") releaseZoom = coalesceBuildingZoom(map, buildingSource);
      if (trial === "sparse") {
        const source = map.getSource<VectorTileSource>(buildingSource)!;
        const inBounds = source.hasTile.bind(source);
        source.hasTile = id => {
          const {z,x,y} = id.canonical;
          return inBounds(id) && (buildingTrial
            ? Boolean(buildingTrial.occupied[z]?.[x]?.includes(y))
            : hasBuildingFragments(z,x,y));
        };
        // R2 has no zoom-dependent layout or symbols beyond its last tile level.
        source.reparseOverscaled = false;
      }
    }
  }
  for (const {id,band,color,sourceLayer} of shells)
    map.addLayer(
      {
        id,
        type: "fill-extrusion",
        source: buildingSource,
        "source-layer": sourceLayer,
        minzoom: band === far ? (["city-2a","flat-2a"].includes(buildingTrial?.release ?? "") ? 7 : 9) : 13,
        maxzoom: band === far ? 13 : 24,
        paint: {
          "fill-extrusion-color": color || ["get", "color"],
          "fill-extrusion-height": ["get", "h"],
          "fill-extrusion-base": color ? 0 : buildingTrial ? ["coalesce", ["get", "base"], 0] : ["get", "base"],
          ...(id.startsWith("factory-shell-") ? {"fill-extrusion-opacity-transition":{duration:0,delay:0}} : {}),
          "fill-extrusion-opacity": 0,
          "fill-extrusion-vertical-gradient": true,
        },
      },
      map.getLayer("road-center") ? "road-center" : undefined,
    );
  map.addLayer(
    {
      id: review,
      type: "line",
      source: buildingSource,
      "source-layer": "buildings",
      minzoom: 13,
      paint: {
        "line-color": "#baaa84",
        "line-width": 0.9,
        "line-dasharray": [2, 2],
        "line-opacity": 0,
      },
    },
    map.getLayer("road-center") ? "road-center" : undefined,
  );
  function sync() {
    if (!map.getLayer(near)) return;
    const s = settings(),
      v = filter(),
      filtered = hasBuildingFilter(v);
    const conditions: ExpressionSpecification = ["all"];
    if (v.district) conditions.push(["==", ["get", "district"], v.district]);
    if (v.kind) conditions.push(["==", ["get", "kind"], v.kind]);
    if (v.minHeight) conditions.push([">=", ["get", "h"], v.minHeight]);
    if (!s.illustrativeBuildings)
      conditions.push(["==", ["get", "src"], "height"]);
    for (const id of buildingLayers) {
      const f: ExpressionSpecification = [
        "all",
        conditions,
        id === review ? ["has", "review"] : ["!", ["has", "review"]],
      ];
      if (!id.startsWith(far) && !filtered)
        f.push([
          "any",
          ["!=", ["get", "owner"], "legacy"],
          [
            "in",
            ["get", "uid"],
            ["literal", waterReview.ids.map((k) => "way/" + k)],
          ],
        ]);
      const partition=factoryTrial && factoryPartition(id);
      if(partition)f.push(partition);
      map.setFilter(id, f);
      map.setLayoutProperty(
        id,
        "visibility",
        s.buildings && !failed ? "visible" : "none",
      );
      map.setPaintProperty(
        id,
        id === review ? "line-opacity" : "fill-extrusion-opacity",
        ready && !failed && !(id.startsWith("factory-shell-") && factoryOwns(map)) ? s.buildingOpacity : 0,
      );
    }
    if (map.getLayer("base-buildings"))
      map.setFilter(
        "base-buildings",
        ready && !failed
          ? filtered
            ? hide
            : ["all", previousBase ?? ["all"], outside]
          : previousBase,
      );
    if (map.getLayer("buildings"))
      map.setFilter(
        "buildings",
        ready && !failed
          ? filtered
            ? hide
            : [
                "all",
                ordinary,
                [
                  "!",
                  [
                    "in",
                    ["to-string", ["get", "osm_id"]],
                    ["literal", waterReview.ids],
                  ],
                ],
              ]
          : ordinary,
      );
    for (const id of ["sandbox-review-fill", "sandbox-review-outline"])
      if (map.getLayer(id))
        map.setLayoutProperty(
          id,
          "visibility",
          s.buildings && !(ready && !failed && filtered) ? "visible" : "none",
        );
  }
  function loaded(e: MapSourceDataEvent) {
    if (
      !ready &&
      !failed &&
      e.sourceId === buildingSource &&
      e.isSourceLoaded
    ) {
      ready = true;
      sync();
      report("");
    }
  }
  function error(e: object) {
    if (!failed && "sourceId" in e && e.sourceId === buildingSource) {
      failed = true;
      sync();
      report("首批建筑瓦片加载失败，已保留基础地图。重新开启三维可重试。");
    }
  }
  map.on("sourcedata", loaded);
  map.on("error", error);
  sync();
  return {
    sync,
    available: () => ready && !failed,
    activeFilter: () => ready && !failed && hasBuildingFilter(filter()),
    remove() {
      releaseZoom?.();
      releaseBuffers?.();
      releaseGrid?.();
      map.off("sourcedata", loaded);
      map.off("error", error);
      for (const id of buildingLayers)
        if (map.getLayer(id)) map.removeLayer(id);
      if (map.getSource(buildingSource)) map.removeSource(buildingSource);
      if (map.getLayer("base-buildings"))
        map.setFilter("base-buildings", previousBase);
      if (map.getLayer("buildings")) map.setFilter("buildings", ordinary);
    },
  };
}
