import { useSyncExternalStore } from "react";
import type { Map as GLMap } from "maplibre-gl";
export const normalizeBearing = (v: number) => ((v % 360) + 360) % 360;
export const nearestBearing = (current: number, target: number) =>
  current + ((((target - current + 540) % 360) + 360) % 360) - 180;
export const cameraDuration = () =>
  typeof matchMedia !== "undefined" &&
  matchMedia("(prefers-reduced-motion: reduce)").matches
    ? 0
    : 180;
export function readOrientation() {
  try {
    const p = JSON.parse(
      localStorage.getItem("wuhan-flow-orientation") || "null",
    );
    if (
      p?.version === 1 &&
      Number.isFinite(p.bearing) &&
      Number.isFinite(p.pitch)
    )
      return {
        bearing: normalizeBearing(p.bearing),
        pitch: Math.max(0, Math.min(60, p.pitch)),
        lastPitch: Number.isFinite(p.lastPitch)
          ? Math.max(1, Math.min(60, p.lastPitch))
          : 45,
      };
  } catch {
    /* Default view remains local to the current data. */
  }
  return { bearing: 0, pitch: 0, lastPitch: 45 };
}
let map: GLMap | null = null;
let snapshot = readOrientation();
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
export const useOrientation = () =>
  useSyncExternalStore(subscribe, () => snapshot);
export function bindOrientation(m: GLMap) {
  map = m;
  let last = 0;
  const sync = (force = false) => {
    if (!force && performance.now() - last < 70) return;
    last = performance.now();
    const bearing = normalizeBearing(m.getBearing()),
      pitch = m.getPitch();
    const lastPitch = force && pitch > 0.1 ? pitch : snapshot.lastPitch;
    if (
      bearing !== snapshot.bearing ||
      pitch !== snapshot.pitch ||
      lastPitch !== snapshot.lastPitch
    ) {
      snapshot = {
        bearing,
        pitch,
        lastPitch,
      };
      listeners.forEach((fn) => fn());
    }
    if (force)
      try {
        localStorage.setItem(
          "wuhan-flow-orientation",
          JSON.stringify({ version: 1, ...snapshot }),
        );
      } catch {
        /* Session control still works. */
      }
  };
  const move = () => sync(),
    end = () => sync(true);
  m.on("move", move);
  m.on("moveend", end);
  sync(true);
  return () => {
    m.off("move", move);
    m.off("moveend", end);
    if (map === m) map = null;
  };
}
/** MapLibre is authoritative. UI snapshots never feed a camera effect back. */
export function orient(
  patch: { bearing?: number; pitch?: number },
  animate = false,
) {
  if (!map) return;
  map.stop();
  map.easeTo({
    center: map.getCenter(),
    zoom: map.getZoom(),
    ...(patch.bearing === undefined
      ? {}
      : { bearing: nearestBearing(map.getBearing(), patch.bearing) }),
    ...(patch.pitch === undefined
      ? {}
      : { pitch: Math.max(0, Math.min(60, patch.pitch)) }),
    duration: animate ? cameraDuration() : 0,
  });
}
export const rotateBy = (amount: number) => {
  if (map) orient({ bearing: map.getBearing() + amount }, true);
};
export const setDimension = (is3D: boolean) =>
  orient({ pitch: is3D ? snapshot.lastPitch : 0 }, true);
export const orientationSnapshot = () => snapshot;
