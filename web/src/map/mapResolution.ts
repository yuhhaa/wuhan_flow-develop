import type { Map as GLMap } from "maplibre-gl";

// Supersample small maps on standard displays without oversampling a full desktop.
export function mapResolution(container: HTMLElement) {
  const area = container.clientWidth * container.clientHeight;
  const native = Math.max(1, window.devicePixelRatio || 1);
  const budget = navigator.hardwareConcurrency <= 4 ? 2400000 : 4500000;
  const target = area && area < 800000 ? Math.max(2, native) : native;
  return Math.max(1, Math.min(target, Math.sqrt(budget / Math.max(1, area))));
}

export function resizeMap(map: GLMap) {
  const ratio = mapResolution(map.getContainer());
  if (Math.abs(map.getPixelRatio() - ratio) > 0.01) map.setPixelRatio(ratio);
  else map.resize();
}
