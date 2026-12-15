import { useEffect, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import "../map/maplibreWorker";
import { localStyle } from "../map/style";
import { boundsOf, coordinates } from "../map/geography";
import type { TripSegment, RegionFeature } from "../contracts";

const emptyRegions: RegionFeature[] = [];
export function PreviewPanel({
  segments,
  regions = emptyRegions,
}: {
  segments: TripSegment[];
  regions?: RegionFeature[];
}) {
  const container = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState("正在加载二维预览…");
  useEffect(() => {
    if (!container.current) return;
    const element = container.current;
    setStatus("正在加载二维预览…");
    const sources = Object.fromEntries(
      Object.entries(localStyle.sources).filter(([k]) =>
        ["roads", "water", "green"].includes(k),
      ),
    );
    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: element,
        style: {
          ...localStyle,
          sources,
          layers: localStyle.layers.filter((l) =>
            ["ground", "water", "green", "roads", "water-edge"].includes(l.id),
          ),
        },
        center: [114.297, 30.586],
        zoom: 13.8,
        attributionControl: false,
        interactive: true,
      });
    } catch {
      element.textContent = "三维图形环境未能启动，预览地图不可用。仍可查看报告，请启用浏览器硬件加速后重试。";
      return;
    }
    let failed = false;
    map.on("error", () => {
      failed = true;
      setStatus("部分地图资源加载失败，预览可能不完整。仍可查看报告，请检查连接后重试。");
    });
    map.on("load", () => {
      if (!failed) setStatus("");
      map.addSource("preview", {
        type: "geojson",
        data: {
          type: "FeatureCollection",
          features: segments.slice(0, 150).map((s) => ({
            type: "Feature",
            properties: {},
            geometry: { type: "LineString", coordinates: s.path },
          })),
        },
      });
      map.addLayer({
        id: "preview",
        source: "preview",
        type: "line",
        paint: {
          "line-color": "#40DCEB",
          "line-width": 2,
          "line-opacity": 0.6,
        },
      });
      map.addSource("draft-regions", {
        type: "geojson",
        data: { type: "FeatureCollection", features: regions },
      });
      map.addLayer({
        id: "draft-region-lines",
        source: "draft-regions",
        type: "line",
        filter: ["!=", ["geometry-type"], "Point"],
        paint: { "line-color": "#F0B76A", "line-width": 2 },
      });
      map.addLayer({
        id: "draft-region-points",
        source: "draft-regions",
        type: "circle",
        filter: ["==", ["geometry-type"], "Point"],
        paint: { "circle-color": "#F0B76A", "circle-radius": 4 },
      });
      const b = boundsOf(
        regions.length
          ? regions.flatMap((r) => coordinates(r.geometry))
          : segments.flatMap((s) => s.path),
      );
      if (b)
        map.fitBounds(
          [
            [b[0], b[1]],
            [b[2], b[3]],
          ],
          { padding: 24, maxZoom: 15, duration: 0 },
        );
    });
    return () => map.remove();
  }, [segments, regions]);
  return (
    <div className="preview-map-wrap">
      {status && (
        <p className="micro" role="status">
          {status}
        </p>
      )}
      <div
        ref={container}
        className="preview-map"
        aria-label="导入路线二维预览"
      />
      <small>© OpenStreetMap contributors · ODbL · 最多绘制 150 段</small>
    </div>
  );
}
