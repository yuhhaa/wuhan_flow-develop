import {afterEach, expect, it, vi} from "vitest";
import type {Map as GLMap} from "maplibre-gl";
import {coalesceBuildingZoom} from "../src/map/sandbox/buildingZoom";

function setup(parent: number, z = 14) {
  const load = vi.fn(async () => ({}));
  const originalAbort = vi.fn(async () => {});
  const source = {minzoom:9, maxzoom:15, loadTile:load, abortTile:originalAbort};
  const map = {
    isZooming: () => true, on:vi.fn(), off:vi.fn(), getSource:() => source,
    style:{tileManagers:{test:{getTile:(key: number) => key === parent ? {state:"loaded"} : undefined}}},
  };
  const tile = {aborted:false, actor:undefined as object | undefined,
    tileID:{overscaledZ:z, scaledTo:(level:number) => level, children:() => [100,101,102,103]}};
  const release = coalesceBuildingZoom(map as unknown as GLMap,"test");
  const request = () => (source.loadTile as (t: typeof tile) => Promise<unknown>)(tile);
  const abort = () => (source.abortTile as (t: typeof tile) => Promise<void>)(tile);
  return {load, tile, request, abort, release, zoomend:map.on.mock.calls[0][1]};
}
afterEach(() => vi.useRealTimers());
it("requests uncovered tiles, ownership transitions and native reloads immediately", async () => {
  for (const [parent,z,hasActor] of [[-1,14,false],[12,13,false],[13,14,true]] as const) {
    const s = setup(parent,z);
    if (hasActor) s.tile.actor = {};
    await s.request();
    expect(s.load).toHaveBeenCalledOnce();
    s.release();
  }
});
it("coalesces only covered cold refinements and never waits beyond the time limit", async () => {
  vi.useFakeTimers();
  const s = setup(13);
  const one = s.request();
  expect(s.load).not.toHaveBeenCalled();
  s.zoomend();
  await one;
  const two = s.request();
  await vi.advanceTimersByTimeAsync(650);
  await two;
  expect(s.load).toHaveBeenCalledTimes(2);
  s.release();
});
it("settles aborted and unmounted refinements without starting another native load", async () => {
  const s = setup(13);
  const one = s.request();
  s.tile.aborted = true;
  await s.abort();
  await one;
  s.tile.aborted = false;
  const two = s.request();
  s.release();
  await two;
  expect(s.load).not.toHaveBeenCalled();
});
