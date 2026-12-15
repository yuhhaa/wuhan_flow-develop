import type {LayerSpecification, Map as GLMap} from 'maplibre-gl';
import {boundNatureCache,contextualTileBudget,tuneMountainTerrain} from './memory';
import {lakeBounds,lakeTerrain,landformTrial} from './landform';
import {terrainD3,d3Source,d3State,wantsTerrain,mountD3Surface} from './terrainD3';
const memoryTrial=import.meta.env.VITE_NATURE_MEMORY==='1';

export const natureRoot='/geo/nature/20261210-r1';
export const trialNature=import.meta.env.VITE_NATURE_P1==='1';
export const defaultNature={relief:true,water:true,vegetation:true,parks:true,landmarks:true,roads:true};
export type Preferences=typeof defaultNature;
const bounds:[number,number,number,number]=[113.69665,29.97287,115.07694,31.36225];
const mountain:[number,number,number,number]=[114.258,31.07,114.55,31.29];
const vector='nature-vector', relief='nature-relief',dem='nature-dem';
const specs: [keyof Preferences,LayerSpecification][]=[
  ['vegetation',{id:'nature-green',type:'fill',source:vector,'source-layer':'green',paint:{'fill-color':['match',['get','k'],'scrub','#516747','grass','#536e52','#4a654f'],'fill-opacity':0.83}}],
  ['vegetation',{id:'nature-wood',type:'fill',source:vector,'source-layer':'wood',paint:{'fill-color':'#325849','fill-opacity':0.88}}],
  ['parks',{id:'nature-park',type:'line',source:vector,'source-layer':'park',paint:{'line-color':'#739678','line-opacity':0.8,'line-width':['interpolate',['linear'],['zoom'],7,0.35,15,1.5]}}],
  ['water',{id:'nature-water',type:'fill',source:vector,'source-layer':'water',filter:['!',['has','variable']],paint:{'fill-color':['match',['get','k'],'river','#19465c','reservoir','#255665','#204d60']}}],
  ['water',{id:'nature-basin',type:'line',source:vector,'source-layer':'water',filter:['has','variable'],paint:{'line-color':'#638492','line-dasharray':[3,2],'line-width':1}}],
  ['water',{id:'nature-channel',type:'line',source:vector,'source-layer':'channel',filter:['!',['has','buried']],paint:{'line-color':'#427082','line-width':['interpolate',['linear'],['zoom'],7,0.35,15,1.5]}}],
];
export function mountNature(map:GLMap,onError:(message:string)=>void){
  let prefs=defaultNature,three=false,active=true,disposed=false;
  const contextBudget=memoryTrial&&import.meta.env.VITE_NATURE_CONTEXT==='1'?contextualTileBudget(map):undefined;
  const failed=new Set<string>(),hidden=new Map<string,'visible'|'none'>();
  const tiles=(name:string,ext:string)=>[location.origin+natureRoot+'/'+name+'/{z}/{x}/{y}.'+ext];
  const removeLayer=(id:string)=>{if(map.getLayer(id))map.removeLayer(id);};
  const removeSource=(id:string)=>{if(map.getSource(id))map.removeSource(id);};
  function hide(ids:string[],off:boolean){
    for(const id of ids){
      if(!map.getLayer(id))continue;
      if(off&&!hidden.has(id)){
        hidden.set(id,map.getLayoutProperty(id,'visibility')==='none'?'none':'visible');
        map.setLayoutProperty(id,'visibility','none');
      }else if(!off&&hidden.has(id)){
        map.setLayoutProperty(id,'visibility',hidden.get(id));hidden.delete(id);
      }
    }
  }
  let selected=false,surfaceD3=false;
  function retireLegacy(){
    if(map.getTerrain()?.source===dem)map.setTerrain(null);
    removeSource(dem);lakeTerrain.delete(map);
  }
  const surface=terrainD3?mountD3Surface(map,retireLegacy):undefined;
  function terrain(){
    // Restoring WebGL resizes the canvas before the replacement style is
    // loaded. The subsequent style.load already synchronizes the DEM.
    if(disposed || !map.getLayer('ground'))return;
    if(surface){
      const enabled=selected&&active&&three&&prefs.relief&&!failed.has(d3Source);
      d3State(map,enabled);
      const wanted=enabled&&wantsTerrain(map);
      surface.sync(wanted);
      if(enabled){if(!wanted)retireLegacy();return;}
    }
    const c=map.getCenter();
    // The verified DSM patch is remote from the city bridge datum. Never enable terrain citywide.
    const inside=([w,s,e,n]:number[])=>c.lng>w&&c.lng<e&&c.lat>s&&c.lat<n;
    const lake=landformTrial&&inside(lakeBounds);
    const wanted=active&&three&&prefs.relief&&!failed.has(dem)&&map.getZoom()>=12&&(lake||inside(mountain));
    if(map.getSource(dem)&&(!wanted||lake!==lakeTerrain.has(map))){
      if(map.getTerrain()?.source===dem)map.setTerrain(null);
      removeSource(dem);lakeTerrain.delete(map);
    }
    if(wanted&&!map.getSource(dem)){
      map.addSource(dem,{type:'raster-dem',encoding:'terrarium',tiles:lake?[location.origin+'/geo/landform-r1/dem/{z}/{x}/{y}.png']:tiles('dem','png'),tileSize:lake?128:256,minzoom:10,maxzoom:lake?13:12,bounds:lake?lakeBounds:mountain});
      if(lake)lakeTerrain.add(map);
      if(memoryTrial)boundNatureCache(map,dem);
      map.setTerrain({source:dem,exaggeration:1});
      if(memoryTrial)tuneMountainTerrain(map);
      // The peninsula samples a 3-arcsecond lattice. At desktop DPR a 128-cell
      // mesh per small terrain tile adds sub-source triangles. Keep the DEM intact.
      if(lake&&map.version==='6.10.0'&&map.terrain&&map.painter.renderToTexture){
        map.terrain.meshSize=64;
        if(map.getPixelRatio()<=1)(map.painter.renderToTexture as typeof map.painter.renderToTexture & {rttSize:number}).rttSize=192;
      }
    }
  }
  function sync(){
    contextBudget?.(active&&three&&!disposed);
    if(disposed||!map.getLayer('ground'))return;
    const anchor=['base-buildings','base-road-casing','road-casing'].find(id=>map.getLayer(id));
    const addRelief=active&&prefs.relief&&!failed.has(relief);
    const nextSurface=terrainD3&&selected&&three&&addRelief&&!failed.has(d3Source);
    if(surfaceD3!==nextSurface){removeLayer(relief);removeSource(relief);surfaceD3=nextSurface;}
    if(addRelief){
      if(!map.getSource(relief)){
        const reliefTiles=surfaceD3?[location.origin+'/geo/terrain-d3/surface/{z}/{x}/{y}.png']:landformTrial?[location.origin+'/geo/landform-r1/relief/{z}/{x}/{y}.png']:tiles('relief','png');
        map.addSource(relief,{type:'raster',tiles:reliefTiles,bounds,minzoom:7,maxzoom:12,tileSize:256});
        if(memoryTrial)boundNatureCache(map,relief);
      }
      if(!map.getLayer(relief))map.addLayer({id:relief,type:'raster',source:relief,paint:{'raster-opacity':0.82,'raster-fade-duration':0}},map.getLayer('base-park')?'base-park':anchor);
    }else{removeLayer(relief);removeSource(relief);}
    const want=active&&!failed.has(vector)&&(prefs.water||prefs.parks||prefs.vegetation);
    if(want&&!map.getSource(vector)){
      map.addSource(vector,{type:'vector',tiles:tiles('vector','pbf'),minzoom:7,maxzoom:14,bounds});
      if(memoryTrial)boundNatureCache(map,vector);
    }
    // Reverse installation with the next layer as anchor keeps order stable after individual toggles.
    let before=anchor;
    for(const [group,spec] of [...specs].reverse()){
      if(want&&prefs[group]){
        if(!map.getLayer(spec.id))map.addLayer(spec,before);
        before=spec.id;
      }else removeLayer(spec.id);
    }
    if(!want)removeSource(vector);
    hide(['water','water-edge'],active&&(!prefs.water||want));
    hide(['green'],active&&(!prefs.vegetation||want));
    hide(['base-water','base-waterway'],active&&!prefs.water);
    hide(['base-landcover'],active&&!prefs.vegetation);
    hide(['base-park','sandbox-parks'],active&&!prefs.parks);
    hide(['roads','road-center','road-casing','base-roads','base-road-casing','query-road-context','query-road-halo','query-road-core','query-road-band'],!prefs.roads);
    terrain();
    if(terrainD3&&map.getLayer('nature-water'))
      map.setPaintProperty('nature-water','fill-outline-color',surfaceD3?map.getPaintProperty('nature-water','fill-color'):'#496d70');
  }
  const reload=()=>{hidden.clear();sync();};
  const error=(event:object)=>{
    const id='sourceId' in event?String(event.sourceId):undefined;
    if(!id||![d3Source,dem,vector,relief].includes(id)||failed.has(id))return;
    failed.add(id===relief&&surfaceD3?d3Source:id);queueMicrotask(()=>{if(!disposed){sync();onError(id===dem?'山地高程暂不可用，已恢复平面。请检查连接后重试。':'部分环境图层加载失败，已切换到基础地图。请检查连接后重试。');}});
  };
  map.on('moveend',terrain);map.on('style.load',reload);map.on('error',error);
  return {
    update(value:Preferences,enabled:boolean,is3D:boolean,d3=false){selected=d3;prefs=value;three=is3D;active=enabled;sync();},
    retry(){failed.clear();onError('');sync();},
    remove(){
      map.off('moveend',terrain);map.off('style.load',reload);map.off('error',error);
      active=false;prefs=defaultNature;sync();surface?.remove();disposed=true;
    }
  };
}
