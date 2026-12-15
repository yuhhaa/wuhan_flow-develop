import type { Map as GLMap } from 'maplibre-gl';

export const BASEMAP_URL = 'https://tiles.openfreemap.org/planet';
export type BasemapState = {
  mode: 'loading' | 'online' | 'partial' | 'unavailable';
  label: string;
  /** Manual recovery never recreates the map or changes the camera. */
  canRetry: boolean;
  attempts: number;
};
type SourceError = { sourceId?: string; error?: { message?: string; url?: string } };

/** A tile, glyph, sprite or custom-layer error is not a failed TileJSON. */
export function isBasemapMetadataError(event: SourceError, metadataReady: boolean) {
  if (event.sourceId !== 'basemap') return false;
  const url = event.error?.url;
  if (url) {
    try {
      const actual = new URL(url);
      const expected = new URL(BASEMAP_URL);
      return actual.origin === expected.origin && actual.pathname.replace(/\/$/, '') === expected.pathname;
    } catch { return false; }
  }
  // MapLibre may omit an AJAX URL. A failure after metadata was received must
  // never discard the source, including the valid tiles that are already drawn.
  return !metadataReady;
}

/**
 * Retain every map source/layer on failure. Retry only the vector source's
 * TileJSON, at most twice automatically; a later successful tile recovers the
 * status. Local resources underneath remain visible during network failure.
 */
export function attachBasemapRecovery(
  map: GLMap,
  onState: (state: BasemapState) => void,
  options: { timeoutMs?: number; retryDelays?: number[] } = {},
) {
  const timeoutMs = options.timeoutMs ?? 12_000;
  const retryDelays = options.retryDelays ?? [1_500, 4_000];
  let disposed = false;
  let metadataReady = false;
  let contentReady = false;
  let attempts = 0;
  let pendingRetry: ReturnType<typeof setTimeout> | undefined;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  const publish = (mode: BasemapState['mode']) => {
    if (disposed) return;
    const labels = {
      loading: attempts ? `在线底图重试中（${attempts}/${retryDelays.length}）` : '底图加载中',
      online: '在线地理底图 · OpenFreeMap / OSM',
      partial: '部分在线瓦片暂不可用 · 已加载底图保留',
      unavailable: '在线底图未就绪 · 本地道路参考降级（非完整离线底图）',
    };
    onState({ mode, label: labels[mode], canRetry: mode === 'partial' || mode === 'unavailable', attempts });
  };
  const clearDeadline = () => { if (deadline !== undefined) clearTimeout(deadline); deadline = undefined; };
  const clearRetry = () => { if (pendingRetry !== undefined) clearTimeout(pendingRetry); pendingRetry = undefined; };
  const reload = () => {
    if (disposed) return;
    metadataReady = false;
    contentReady = false;
    publish('loading');
    const source = map.getSource('basemap');
    // Updating only the source preserves all custom layers and view state.
    if (source && 'setUrl' in source && typeof source.setUrl === 'function') source.setUrl(BASEMAP_URL);
    armDeadline();
  };
  const scheduleRetry = () => {
    if (disposed || pendingRetry !== undefined) return;
    if (attempts >= retryDelays.length) {
      clearDeadline();
      publish(contentReady ? 'partial' : 'unavailable');
      return;
    }
    const delay = retryDelays[attempts];
    attempts += 1;
    publish('loading');
    pendingRetry = setTimeout(() => { pendingRetry = undefined; reload(); }, delay);
  };
  const armDeadline = () => {
    clearDeadline();
    deadline = setTimeout(() => {
      deadline = undefined;
      if (contentReady) return;
      // A slow/failed individual tile does not reload a healthy TileJSON.
      if (metadataReady) publish('partial');
      else scheduleRetry();
    }, timeoutMs);
  };
  const onError = (event: SourceError) => {
    if (disposed || event.sourceId !== 'basemap') return;
    if (isBasemapMetadataError(event, metadataReady)) scheduleRetry();
    else publish('partial');
  };
  const onSourceData = (event: { sourceId: string; sourceDataType?: string; isSourceLoaded?: boolean }) => {
    if (disposed || event.sourceId !== 'basemap') return;
    if (event.sourceDataType === 'metadata') metadataReady = true;
    if (event.sourceDataType === 'content') {
      metadataReady = true;
      // Content events are actual tile delivery; isSourceLoaded waits for every
      // outstanding tile and therefore cannot be the sole readiness signal.
      contentReady = true;
      clearDeadline();
      clearRetry();
      publish('online');
    }
  };
  const onIdle = () => {
    // MapLibre also considers an errored source "loaded". An idle error-only
    // source is not evidence that any city tiles reached the screen.
    if (metadataReady && contentReady && map.getSource('basemap') && map.isSourceLoaded('basemap')) {
      contentReady = true; metadataReady = true;
      clearDeadline(); clearRetry(); publish('online');
    }
  };
  map.on('error', onError);
  map.on('sourcedata', onSourceData);
  map.on('idle', onIdle);
  publish('loading');
  armDeadline();
  return {
    retry() {
      if (disposed) return;
      clearRetry(); clearDeadline(); attempts = 0;
      reload();
    },
    dispose() {
      disposed = true; clearRetry(); clearDeadline();
      map.off('error', onError);
      map.off('sourcedata', onSourceData);
      map.off('idle', onIdle);
    },
  };
}
