import type {Map as GLMap} from 'maplibre-gl';

type Manager = GLMap['style']['tileManagers'][string];
type Tile = ReturnType<Manager['getTile']>;
type Coord = Parameters<Manager['getTile']>[0];
type NativeRTT = GLMap['painter']['renderToTexture'] & {
  rttSize: number;
  _renderableTiles: Tile[];
  _stacks: string[][];
  _coordsAscending: Record<string, Record<string, Coord[]>>;
  _rttFingerprints: Record<string, Tile['rttFingerprint']>;
};

const contextSources = ['roads', 'regions', 'buildings', 'sandbox-parks'];

// Scope the existing base-source LRU changes to the lifetime of the 3D nature overlay.
// MapLibre still selects all visible tiles and any parents/children needed for continuity.
export function contextualTileBudget(map: GLMap) {
  const previous = new Map<Manager, number>();
  let enabled = false;
  function setLimit(manager: Manager | undefined) {
    if (!manager || previous.has(manager)) return;
    previous.set(manager, manager._maxTileCacheSize);
    manager._maxTileCacheSize = Math.min(manager._maxTileCacheSize ?? 2, 2);
    manager._outOfViewCache.setMaxSize(manager._maxTileCacheSize);
  }
  function sync() {
    const managers = map.style?.tileManagers;
    if (!managers) return;
    // Sources may be replaced by a full style reload or removed during navigation.
    for (const manager of previous.keys()) {
      if (!contextSources.some(id => managers[id] === manager)) previous.delete(manager);
    }
    for (const id of contextSources) setLimit(managers[id]);
  }
  return (wanted: boolean) => {
    if (map.version !== '6.10.0' || wanted === enabled) return;
    enabled = wanted;
    if (enabled) {
      map.on('styledata', sync);
      sync();
    } else {
      map.off('styledata', sync);
      for (const manager of previous.keys()) {
        if (contextSources.some(id => map.style?.tileManagers[id] === manager)) {
          manager._maxTileCacheSize = previous.get(manager)!;
          manager.updateCacheSize(map.painter.transform);
        }
      }
      previous.clear();
    }
  };
}

// Version-specific adapter. Only the opt-in build calls it, on newly created nature sources.
export function boundNatureCache(map: GLMap, id: string) {
  if (map.version !== '6.10.0') return;
  const manager = map.style.tileManagers[id];
  const limit = id === 'nature-vector' ? 4 : 2;
  manager._maxTileCacheSize = limit;
  manager._outOfViewCache.setMaxSize(limit);
  const source = manager.getSource();
  if (source.type !== 'raster-dem' && source.type !== 'raster') return;
  const unload = source.unloadTile?.bind(source);
  if (!unload) return;
  source.unloadTile = tile => {
    // These immutable raster sources have their own small retired tile cache.
    // Do not also send evicted textures into the map-wide raster texture pool.
    const field = source.type === 'raster-dem' ? 'demTexture' : 'texture';
    tile[field]?.destroy();
    Reflect.deleteProperty(tile, field);
    return unload(tile);
  };
}

export function emptyTerrainGroup(style: GLMap['style'], ids: string[], coords: NativeRTT['_coordsAscending'], key: string) {
  return ids.length > 0 && ids.every(id => {
    const layer = style._layers[id];
    if (!layer?.source || !['line','fill','raster','hillshade','color-relief'].includes(layer.type)) return false;
    const tiles = coords[layer.source]?.[key];
    if (!tiles?.length) return true; // Painter.renderLayer's no-coordinates return.
    if (layer.type !== 'line' && layer.type !== 'fill') return false;
    const manager = style.tileManagers[layer.source];
    // drawLine/drawFill skip a tile without this layer's bucket.
    return !!manager && tiles.every(coord => !manager.getTile(coord)?.getBucket(layer));
  });
}

export function tuneMountainTerrain(map: GLMap) {
  const rtt = map.painter.renderToTexture as NativeRTT;
  const terrain = map.terrain;
  if (map.version !== '6.10.0' || !terrain || !rtt?.rttSize || !['nature-dem','terrain-d3-dem'].includes(terrain.options.source)) return;
  // One texel per logical tile pixel at DPR 1. Keep supersampling for high-density displays.
  if (map.getPixelRatio() <= 1) rtt.rttSize = terrain.tileManager.tileSize;
  const transparent = map.painter.acquireRTT(1);
  transparent.texture.update(new ImageData(1, 1), {premultiply: false, useMipmap: true});
  const seen = new WeakSet<Tile>();
  const prepare = rtt.prepareForRender.bind(rtt);
  rtt.prepareForRender = (style, zoom) => {
    prepare(style, zoom);
    for (const tile of rtt._renderableTiles) {
      if (seen.has(tile)) continue;
      seen.add(tile);
      const getRTT = tile.getRTT.bind(tile);
      tile.getRTT = stack => {
        const native = getRTT(stack);
        const layers = rtt._stacks[stack];
        if (native || !layers || !emptyTerrainGroup(style, layers, rtt._coordsAscending, tile.tileID.key)) return native;
        for (const id of layers) {
          const source = style._layers[id].source;
          tile.rttFingerprint[source] = rtt._rttFingerprints[source]?.[tile.tileID.key];
        }
        // Still draw the terrain mesh/depth in its original order. Never put this shared
        // handle into a tile's recycling slots. Re-evaluate against current data every frame.
        return transparent;
      };
    }
  };
  const destroy = terrain.destroy.bind(terrain);
  terrain.destroy = () => { transparent.texture.destroy(); destroy(); };
}
