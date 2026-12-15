import {afterEach,expect,it,vi} from 'vitest';
import type {Map as GLMap,LayerSpecification} from 'maplibre-gl';
import {defaultNature,mountNature} from '../src/map/nature/layers';

function harness(){
  vi.stubGlobal('location',{origin:'http://localhost'});
  const layers=new Map<string,string>(['ground','water','green','roads','road-casing','base-buildings'].map(id=>[id,'visible']));
  const sources=new Set<string>(),events=new Map<string,(e:object)=>void>();
  let terrain:null|{source:string}=null;
  const center={lng:114.3,lat:30.56};
  const map={
    getLayer:(id:string)=>layers.has(id),getSource:(id:string)=>sources.has(id),
    addSource:(id:string)=>{expect(sources.has(id)).toBe(false);sources.add(id);},removeSource:(id:string)=>sources.delete(id),
    addLayer:(l:LayerSpecification)=>layers.set(l.id,'visible'),removeLayer:(id:string)=>layers.delete(id),
    getLayoutProperty:(id:string)=>layers.get(id),setLayoutProperty:(id:string,_:string,v:string)=>layers.set(id,v),
    getTerrain:()=>terrain,setTerrain:(v:typeof terrain)=>{terrain=v;},getCenter:()=>center,getZoom:()=>14,
    on:(id:string,fn:(e:object)=>void)=>events.set(id,fn),off:(id:string)=>events.delete(id),
  };
  const warning=vi.fn(),view=mountNature(map as unknown as GLMap,warning);
  return {map,view,layers,sources,events,center,warning};
}
afterEach(()=>vi.unstubAllGlobals());
it('shares one vector source and preserves disjoint controls and base visibility',()=>{
  const {view,layers,sources,events}=harness();
  view.update(defaultNature,false,false);expect(sources.size).toBe(0);
  view.update(defaultNature,true,true);expect(sources.size).toBe(2);
  view.update({...defaultNature,water:false},true,true);
  expect(layers.has('nature-water')).toBe(false);expect(layers.has('nature-wood')).toBe(true);
  view.update({...defaultNature,vegetation:false,parks:false,water:false},true,false);expect(sources.has('nature-vector')).toBe(false);
  view.remove();expect(sources.size).toBe(0);expect(layers.get('water')).toBe('visible');expect(events.size).toBe(0);
});
it('falls back independently on DSM or vector failure, with explicit retry',async()=>{
  const {view,map,sources,events,center,warning,layers}=harness();
  center.lng=114.3918;center.lat=31.0978;view.update(defaultNature,true,true);
  expect(map.getTerrain()?.source).toBe('nature-dem');
  events.get('error')?.({sourceId:'nature-dem'});await Promise.resolve();
  expect(map.getTerrain()).toBeNull();expect(sources.has('nature-vector')).toBe(true);
  view.retry();expect(map.getTerrain()?.source).toBe('nature-dem');
  center.lat=30.5;events.get('moveend')?.({});expect(map.getTerrain()).toBeNull();
  events.get('error')?.({sourceId:'nature-vector'});await Promise.resolve();
  expect(layers.get('water')).toBe('visible');expect(layers.has('nature-relief')).toBe(true);
  expect(warning).toHaveBeenCalled();view.remove();
});
