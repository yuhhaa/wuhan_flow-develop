import type {Map as GLMap,LightSpecification,ExpressionSpecification} from 'maplibre-gl';
import sites from './landformSites.json';
import {palette,pilotScenes,sunAzimuth,sunElevation} from './visualPilot';
import {terrainD3,d3Maps} from './terrainD3';
import {buildingLayers} from '../sandbox/lod1';

export {sites};
export const landformTrial=import.meta.env.VITE_LANDFORM_PILOT==='1';
export const lakeBounds:[number,number,number,number]=[114.392,30.540,114.432,30.567];
export const lakeTerrain=new WeakSet<GLMap>();
export const elevationVersion=new WeakMap<GLMap,number>();
export function siteAt(map:GLMap){
 const c=map.getCenter();
 return map.getZoom()>=10&&sites.find(({bounds:[w,s,e,n]})=>c.lng>=w&&c.lng<=e&&c.lat>=s&&c.lat<=n);
}
// M2 T uses one layer per material. Keep constant paints on these batches so that
// the GPU does not need another per-vertex color stream for the city.
const walls:Record<string,string>={
 b39c86:'#bcae9a',c1ae96:'#caba9f',b5aa9b:'#b6ad9e','9ba6a5':'#a2aaa6',aca79a:'#ada99f',aba597:'#a99f94',
 c3b89e:'#cbbda6',bfaa8f:'#bfaa92',a5aaa2:'#b2a69a',b6af99:'#b9ac9b','94a5aa':'#acb8b9',
 '849da3':'#94a9aa','9ca7a1':'#a4afa9','879999':'#8e9e9e',
};
type Key='line-color'|'fill-color'|'fill-opacity'|'fill-outline-color'|'fill-extrusion-color';
type Value=string|number|ExpressionSpecification;
export function mountLandform(map:GLMap){
 const saved=new Map<string,{id:string,key:Key,value:Value,layer:ReturnType<GLMap['getLayer']>}>();
 let light:LightSpecification|undefined,busy=false;
 function revert(){
  for(const {id,key,value,layer} of saved.values())if(map.getLayer(id)===layer)map.setPaintProperty(id,key,value);
  saved.clear();
  if(light){if(map.getLayer('ground'))map.setLight(light);light=undefined;}
  pilotScenes.get(map)?.('A');
 }
 function sync(){
  // The canvas can resize before the restored style accepts light changes.
  if(busy||!map.getLayer('ground'))return;busy=true;
  try{
   if((import.meta.env.VITE_CITY_BLOCKS!=='1'&&!siteAt(map))||!map.getLayer('wuhan-city-landmarks')){revert();return;}
   if(!light){light=map.getLight();map.setLight({anchor:'map',color:'#fff2dc',position:[1.5,sunAzimuth,90-sunElevation],intensity:.57});}
   pilotScenes.get(map)?.('C');
   function paint(id:string,key:Key,value:Value){
    const layer=map.getLayer(id),slot=id+'@'+key;
    if(!layer||saved.get(slot)?.layer===layer)return;
    saved.set(slot,{id,key,value:map.getPaintProperty(id,key) as Value,layer});
    map.setPaintProperty(id,key,value);
   }
   for(const [id,key,value] of palette)paint(id,key,value);
   paint('buildings','fill-extrusion-color',['match',['get','category'],'residential','#beaf9b','commercial','#b7a99a','industrial','#99a8a5','public','#c8b89e','office','#a5b3b5',['coalesce',['get','color'],'#aaa59d']]);
   paint('nature-wood','fill-opacity',.63);paint('nature-green','fill-opacity',.72);
   paint('nature-water','fill-outline-color',terrainD3&&d3Maps.has(map)&&map.getLayer('nature-water')?map.getPaintProperty('nature-water','fill-color') as Value:'#496d70');
   for(const id of buildingLayers){
    if(id.endsWith('-review'))continue;
    const material=walls[id.split('-').at(-1)!];
    if(material)paint(id,'fill-extrusion-color',material);
    else paint(id,'fill-extrusion-color',['match',['get','kind'],'industrial','#99a8a5','office','#a5b3b5','commercial','#b7a99a','residential','#beaf9b','public','#c8b89e',['coalesce',['get','color'],'#aaa59d']]);
   }
  }finally{busy=false;}
 }
 map.on('moveend',sync);map.on('styledata',sync);sync();
 return ()=>{map.off('moveend',sync);map.off('styledata',sync);revert();};
}
