import {expect,it,vi} from 'vitest';
import type {Map as GLMap} from 'maplibre-gl';
import {boundNatureCache,contextualTileBudget,emptyTerrainGroup,tuneMountainTerrain} from '../src/map/nature/memory';

it('restores previous context cache budgets on exit and handles replaced sources',()=>{
  const source=(limit:number|null)=>({_maxTileCacheSize:limit,_outOfViewCache:{setMaxSize:vi.fn()},updateCacheSize:vi.fn()});
  const roads=source(null),regions=source(1),buildings=source(9),traffic=source(50);
  const managers={roads,regions,buildings,traffic};
  const map={version:'6.10.0',style:{tileManagers:managers},painter:{transform:{}},on:vi.fn(),off:vi.fn()};
  const toggle=contextualTileBudget(map as unknown as GLMap);
  toggle(true);toggle(true);
  expect(map.on).toHaveBeenCalledTimes(1);
  expect([roads,regions,buildings,traffic].map(m=>m._maxTileCacheSize)).toEqual([2,1,2,50]);
  managers.buildings=source(12);map.on.mock.calls[0][1]();
  expect(managers.buildings._maxTileCacheSize).toBe(2);
  toggle(false);
  expect([roads,regions,managers.buildings,traffic].map(m=>m._maxTileCacheSize)).toEqual([null,1,12,50]);
  expect(roads.updateCacheSize).toHaveBeenCalledWith(map.painter.transform);
  expect(buildings.updateCacheSize).not.toHaveBeenCalled();
});

it('only shares an empty target while every layer has no drawable input',()=>{
  let hasBucket=false;
  const style={
    _layers:{ground:{type:'background'},road:{type:'line',source:'roads'},water:{type:'fill',source:'water'},image:{type:'raster',source:'raster'}},
    tileManagers:{roads:{getTile:()=>({getBucket:()=>hasBucket})}}
  } as unknown as GLMap['style'];
  const coords={roads:{key:[{}]},raster:{key:[{}]}} as unknown as Parameters<typeof emptyTerrainGroup>[2];
  const empty=(...ids:string[])=>emptyTerrainGroup(style,ids,coords,'key');
  expect(empty('water','road')).toBe(true);
  expect(empty('ground','water')).toBe(false);
  expect(empty('water','image')).toBe(false);
  expect(empty('unknown')).toBe(false);
  hasBucket=true;
  expect(empty('road','water')).toBe(false);
});

it('disposes only the evicted source texture and retains the original DEM unload callback',async()=>{
  const texture={destroy:vi.fn()};
  const tile={demTexture:texture,dem:{},texture:{destroy:vi.fn()}};
  const original=vi.fn(async(t:typeof tile)=>{expect(t.demTexture).toBeUndefined();});
  const source={type:'raster-dem',unloadTile:original};
  const manager={getSource:()=>source,_outOfViewCache:{setMaxSize:vi.fn()}};
  const map={version:'6.10.0',style:{tileManagers:{'nature-dem':manager}}} as unknown as GLMap;
  boundNatureCache(map,'nature-dem');
  await source.unloadTile(tile);
  expect(texture.destroy).toHaveBeenCalledOnce();
  expect(tile.texture.destroy).not.toHaveBeenCalled();
  expect(original).toHaveBeenCalledOnce();
  expect(manager._outOfViewCache.setMaxSize).toHaveBeenCalledWith(2);
});

it('keeps supersampling on dense displays and releases the shared target with the terrain',()=>{
  vi.stubGlobal('ImageData',class {});
  try{
    for(const ratio of [1,2]){
      const texture={update:vi.fn(),destroy:vi.fn()};
      const nativeDestroy=vi.fn();
      const rtt={rttSize:1024,prepareForRender:vi.fn()};
      const terrain={options:{source:'nature-dem'},tileManager:{tileSize:512},destroy:nativeDestroy};
      const map={version:'6.10.0',getPixelRatio:()=>ratio,terrain,painter:{renderToTexture:rtt,acquireRTT:()=>({texture})}};
      tuneMountainTerrain(map as unknown as GLMap);
      expect(rtt.rttSize).toBe(ratio===1?512:1024);
      terrain.destroy();
      expect(texture.destroy).toHaveBeenCalledOnce();
      expect(nativeDestroy).toHaveBeenCalledOnce();
    }
  }finally{vi.unstubAllGlobals();}
});
