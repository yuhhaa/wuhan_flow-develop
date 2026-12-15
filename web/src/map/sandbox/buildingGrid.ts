import type { Map as GLMap } from "maplibre-gl";

// Tested only against MapLibre 6.10.0. Use full-detail z12 geometry in the far band.
// Camera matrices, tile coordinates used for drawing/picking, and other sources stay native.
export function installStableBuildingGrid(map: GLMap, sourceId: string) {
  const manager = map.style.tileManagers[sourceId];
  const original = manager.update;
  manager.update = function (transform, terrain) {
    // Globe, terrain and high-pitch views need the native variable-resolution cover.
    if (
      terrain ||
      transform.pitch > 55 ||
      map.style.projection?.name !== "mercator"
    )
      return original.call(this, transform, terrain);
    const requested = Math.floor(transform.zoom);
    const level = requested < 13 ? 12 : requested === 13 ? 13 : 15;
    if (requested >= 15 || level === requested)
      return original.call(this, transform, terrain);
    const tileSize = transform.tileSize * 2 ** (level - requested);
    const forCoverage = new Proxy(transform, {
      get(target, key) {
        if (key === "tileSize") return tileSize;
        const value = Reflect.get(target, key, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    try {
      original.call(this, forCoverage, terrain);
    } finally {
      if (this.transform === forCoverage) this.transform = transform;
    }
  };
  return () => {
    manager.update = original;
  };
}
