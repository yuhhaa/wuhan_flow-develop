import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Map as GLMap } from 'maplibre-gl';
import { attachBasemapRecovery, BASEMAP_URL, isBasemapMetadataError, type BasemapState } from '../src/map/BasemapRecovery';
import { localStyle } from '../src/map/style';

function fixture() {
  const listeners = new Map<string, Set<(event: unknown) => void>>();
  const source = { setUrl: vi.fn() };
  const map = {
    on: (type: string, handler: (event: unknown) => void) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(handler);
    },
    off: (type: string, handler: (event: unknown) => void) => listeners.get(type)?.delete(handler),
    getSource: () => source,
    isSourceLoaded: () => false,
    removeSource: vi.fn(), removeLayer: vi.fn(), setStyle: vi.fn(),
  };
  const states: BasemapState[] = [];
  const recovery = attachBasemapRecovery(map as unknown as GLMap, s => states.push(s), { timeoutMs: 100, retryDelays: [10, 20] });
  return { map, source, states, recovery, emit: (type: string, event: unknown) => listeners.get(type)?.forEach(handler => handler(event)), listeners };
}

afterEach(() => vi.useRealTimers());
describe('independent basemap recovery', () => {
  it('distinguishes TileJSON from tiles, glyphs and non-basemap errors', () => {
    expect(isBasemapMetadataError({ sourceId: 'basemap', error: { url: BASEMAP_URL } }, false)).toBe(true);
    expect(isBasemapMetadataError({ sourceId: 'basemap', error: { url: 'https://tiles.openfreemap.org/planet/20261014/14/13392/6723.pbf' } }, false)).toBe(false);
    expect(isBasemapMetadataError({ sourceId: 'basemap', error: {} }, true)).toBe(false);
    expect(isBasemapMetadataError({ sourceId: 'regions', error: {} }, false)).toBe(false);
  });
  it('retains valid layers after a failed tile and recovers on tile delivery', () => {
    vi.useFakeTimers();
    const f = fixture();
    f.emit('sourcedata', { sourceId: 'basemap', sourceDataType: 'metadata' });
    f.emit('error', { sourceId: 'basemap', error: { url: `${BASEMAP_URL}/14/1/2.pbf` } });
    expect(f.states.at(-1)?.mode).toBe('partial');
    vi.advanceTimersByTime(1000);
    expect(f.source.setUrl).not.toHaveBeenCalled();
    expect(f.map.removeSource).not.toHaveBeenCalled();
    expect(f.map.removeLayer).not.toHaveBeenCalled();
    expect(f.map.setStyle).not.toHaveBeenCalled();
    f.emit('sourcedata', { sourceId: 'basemap', sourceDataType: 'content', isSourceLoaded: false });
    expect(f.states.at(-1)?.mode).toBe('online');
    f.recovery.dispose();
  });
  it('bounds automatic retries and permits manual recovery without map reconstruction', () => {
    vi.useFakeTimers();
    const f = fixture();
    vi.advanceTimersByTime(1000);
    expect(f.source.setUrl).toHaveBeenCalledTimes(2);
    expect(f.states.at(-1)?.mode).toBe('unavailable');
    vi.advanceTimersByTime(10000);
    expect(f.source.setUrl).toHaveBeenCalledTimes(2);
    f.recovery.retry();
    expect(f.source.setUrl).toHaveBeenCalledTimes(3);
    f.emit('sourcedata', { sourceId: 'basemap', sourceDataType: 'content' });
    expect(f.states.at(-1)?.mode).toBe('online');
    vi.advanceTimersByTime(1000);
    expect(f.source.setUrl).toHaveBeenCalledTimes(3);
    f.recovery.dispose();
  });
  it('ignores custom-layer errors and cleans timers and listeners on unmount', () => {
    vi.useFakeTimers();
    const f = fixture();
    f.emit('error', { sourceId: 'traffic', error: { message: 'bad traffic attribute' } });
    expect(f.states.at(-1)?.mode).toBe('loading');
    f.recovery.dispose();
    vi.advanceTimersByTime(10000);
    expect(f.source.setUrl).not.toHaveBeenCalled();
    expect([...f.listeners.values()].every(v => v.size === 0)).toBe(true);
  });
  it('never treats an idle errored source as delivered city tiles',()=>{
    vi.useFakeTimers();const f=fixture();f.map.isSourceLoaded=()=>true;
    f.emit('error',{sourceId:'basemap',error:{url:BASEMAP_URL}});
    f.emit('idle',{});expect(f.states.at(-1)?.mode).not.toBe('online');
    vi.advanceTimersByTime(1000);f.emit('idle',{});
    expect(f.states.at(-1)?.mode).toBe('unavailable');f.recovery.dispose();
  });
  it('keeps local citywide roads independent of the online source', () => {
    expect(localStyle.sources.roads).toMatchObject({ type: 'geojson', data: '/geo/citywide-roads.geojson' });
    expect(localStyle.layers.filter(l => 'source' in l && l.source === 'basemap').length).toBeGreaterThan(5);
  });
});
