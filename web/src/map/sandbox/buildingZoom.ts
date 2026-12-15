import type {Map as GLMap, VectorTileSource} from "maplibre-gl";

// R2 uses a simplified footprint through z11, the full far mesh at z12,
// and near-detail ownership from z13. Only share geometry within one band.
const band = (z: number) => z < 12 ? 0 : z === 12 ? 1 : 2;

/** Coalesce cold refinements while MapLibre already has full coverage.
 * Native parent/child retention continues to draw during the bounded wait. */
export function coalesceBuildingZoom(map: GLMap, id: string) {
  const manager = map.style.tileManagers[id];
  const source = map.getSource<VectorTileSource>(id)!;
  const load = source.loadTile.bind(source), abort = source.abortTile.bind(source);
  type Tile = Parameters<typeof load>[0];
  const waiting = new Map<Tile, () => void>();
  let closed = false;
  function covered(tile: Tile) {
    const key = tile.tileID, z = key.overscaledZ;
    if (z > source.minzoom && band(z - 1) === band(z) &&
        manager.getTile(key.scaledTo(z - 1))?.state === "loaded") return true;
    return band(z + 1) === band(z) && key.children(source.maxzoom).every(
      child => manager.getTile(child)?.state === "loaded",
    );
  }
  const flush = () => { for (const resume of waiting.values()) resume(); };
  source.loadTile = async tile => {
    // Native reloads have actor state and their own promise resolution order.
    if (!tile.actor && map.isZooming() && covered(tile)) {
      await new Promise<void>(resolve => {
        const resume = () => {
          clearTimeout(timeout);
          waiting.delete(tile);
          resolve();
        };
        const timeout = setTimeout(resume, 650);
        waiting.set(tile, resume);
      });
    }
    if (!closed && !tile.aborted) return load(tile);
  };
  source.abortTile = tile => {
    waiting.get(tile)?.();
    return abort(tile);
  };
  map.on("zoomend", flush);
  return () => {
    closed = true;
    map.off("zoomend", flush);
    flush();
  };
}
