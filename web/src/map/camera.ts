import type { Map as GLMap, PaddingOptions } from "maplibre-gl";
import type { Bounds } from "./geography";
import { cameraDuration, orientationSnapshot } from "./orientation";

// Canvas spans the workspace. Measure actual visible panels once, never add
// hard-coded sidebars to MapLibre's already-retained transform padding.
export function obstructionPadding(map: GLMap): PaddingOptions {
  const rect = map.getContainer().getBoundingClientRect();
  const workspace = map.getContainer().parentElement!;
  const visible = (selector: string) => {
    const el = workspace.querySelector<HTMLElement>(selector);
    if (!el || getComputedStyle(el).display === "none") return null;
    return el.getBoundingClientRect();
  };
  const left = visible(".filters"),
    right = visible(".analysis:not(.compact)") ?? visible(".local-observation-panel");
  const timeline = visible(".timeline");
  return {
    top: 32,
    bottom: timeline ? Math.max(32, rect.bottom - timeline.top + 24) : 32,
    left: left ? Math.max(32, left.right - rect.left + 24) : 32,
    right: right ? Math.max(32, rect.right - right.left + 24) : 72,
  };
}

export function focusCamera(
  map: GLMap,
  bounds: Bounds,
  detail: boolean,
  reason: string,
  privateView = false,
) {
  map.stop();
  map.resize();
  const before = { zoom: map.getZoom(), padding: map.getPadding() };
  map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
  const padding = obstructionPadding(map);
  const camera = map.cameraForBounds(
    [
      [bounds[0], bounds[1]],
      [bounds[2], bounds[3]],
    ],
    {
      padding,
      maxZoom: 16.2,
      bearing: map.getBearing(),
    },
  );
  if (!camera) return;
  // A detail is an intentional close-up. Overview fits every valid traffic
  // coordinate; water and distant reference regions never determine this box.
  map.easeTo(
    detail
      ? {
          center: [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2],
          zoom: 16.4,
          pitch:
            map.getPitch() > 0.1
              ? map.getPitch()
              : orientationSnapshot().lastPitch,
          bearing: map.getBearing(),
          padding,
          duration: cameraDuration() ? 650 : 0,
        }
      : {
          ...camera,
          pitch: map.getPitch(),
          duration: cameraDuration() ? 650 : 0,
        },
  );
  if (import.meta.env.DEV && !privateView) {
    const style = map.getStyle()
    const diagnostic = {
      reason,
      bounds,
      padding,
      before,
      target: camera,
      container: [
        map.getContainer().clientWidth,
        map.getContainer().clientHeight,
      ],
      limits: [map.getMinZoom(), map.getMaxZoom()],
      sources: Object.keys(style?.sources ?? {}),
      layers: (style?.layers ?? []).map((l) => ({
        id: l.id,
        visibility: l.layout?.visibility || "visible",
      })),
    };
    map.getContainer().dataset.cameraIntent = JSON.stringify(diagnostic);
    console.debug("[map-camera]", diagnostic);
  }
}

export interface SavedCamera {
  center: [number, number];
  zoom: number;
  pitch: number;
  bearing: number;
}
export function validateCamera(value: unknown): SavedCamera | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (
    !Array.isArray(v.center) ||
    v.center.length !== 2 ||
    !v.center.every((n) => typeof n === "number" && Number.isFinite(n))
  )
    return null;
  const [lon, lat] = v.center;
  if (lon < 111 || lon > 117 || lat < 28 || lat > 33) return null;
  for (const key of ["zoom", "pitch", "bearing"])
    if (typeof v[key] !== "number" || !Number.isFinite(v[key])) return null;
  if (
    (v.zoom as number) < 10 ||
    (v.zoom as number) > 19 ||
    (v.pitch as number) < 0 ||
    (v.pitch as number) > 75
  )
    return null;
  return {
    center: [lon, lat],
    zoom: v.zoom as number,
    pitch: v.pitch as number,
    bearing: v.bearing as number,
  };
}
