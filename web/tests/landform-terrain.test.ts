import {afterEach,expect,it,vi} from 'vitest';
import type {Map as GLMap} from 'maplibre-gl';

afterEach(()=>{vi.unstubAllEnvs();vi.resetModules();});
it('replaces the active mountain source on a direct regional jump and disposes it on exit',async()=>{
 vi.stubEnv('VITE_LANDFORM_PILOT','1');vi.stubEnv('VITE_NATURE_MEMORY','0');
 const {mountNature,defaultNature}=await import('../src/map/nature/layers');
 const sources=new Map<string,{tiles:string[]}>(),layers=new Set(['ground','road-casing']);
 let center={lng:114.412,lat:30.553},active:{source:string,exaggeration:number}|null=null;
 const events=new Map<string,()=>void>();
 const map={version:'6.10.0',getPixelRatio:()=>1,painter:{renderToTexture:{rttSize:512}},
  get terrain(){return active?{meshSize:128}:null;},
  getLayer:(id:string)=>layers.has(id),getSource:(id:string)=>sources.get(id),getZoom:()=>15,getCenter:()=>center,
  addSource:(id:string,s:{tiles:string[]})=>{expect(sources.has(id)).toBe(false);sources.set(id,s);},
  removeSource:(id:string)=>{expect(active?.source).not.toBe(id);sources.delete(id);},
  addLayer:(s:{id:string})=>layers.add(s.id),removeLayer:(id:string)=>layers.delete(id),
  getLayoutProperty:()=>undefined,setLayoutProperty:vi.fn(),getTerrain:()=>active,
  setTerrain:(v:typeof active)=>{active=v;},
  on:(e:string,f:()=>void)=>events.set(e,f),off:(e:string)=>events.delete(e)};
 vi.stubGlobal('location',{origin:'http://localhost'});
 try{
  const binding=mountNature(map as unknown as GLMap,vi.fn());
  binding.update(defaultNature,true,true);
  expect(sources.get('nature-dem')?.tiles[0]).toContain('landform-r1/dem');
  expect(map.getTerrain()).toEqual({source:'nature-dem',exaggeration:1});
  center={lng:114.392,lat:31.098};events.get('moveend')!();
  expect(sources.get('nature-dem')?.tiles[0]).toContain('20261210-r1/dem');
  center={lng:114.294,lat:30.589};events.get('moveend')!();
  expect(map.getTerrain()).toBeNull();expect(sources.has('nature-dem')).toBe(false);
  binding.remove();expect(sources.size).toBe(0);expect(events.size).toBe(0);
 }finally{vi.unstubAllGlobals();}
});
