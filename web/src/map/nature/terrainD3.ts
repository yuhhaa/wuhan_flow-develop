import type {Map as GLMap} from 'maplibre-gl';
import relief from '../../../scripts/terrain-d3/relief-index.json';
import profiles from '../../../scripts/terrain-d3/roads-index.json';
import {boundNatureCache,tuneMountainTerrain} from './memory';

export const terrainD3=import.meta.env.VITE_TERRAIN_D3==='1';
export const d3Source='terrain-d3-dem', groundChanged='d3-display-elevation';
export const d3Maps=new WeakSet<GLMap>();
export const bridgeDatum=profiles.deck;
const index:Record<string,number[]>=relief;
export function tileXY(lng:number,lat:number){
 return [Math.floor((lng+180)/360*4096),Math.floor((1-Math.asinh(Math.tan(lat*Math.PI/180))/Math.PI)*2048)];
}
export function viewKeys(map:GLMap){
 const b=map.getBounds(),[x0,y0]=tileXY(Math.max(b.getWest(),113.69),Math.min(b.getNorth(),31.37)),[x1,y1]=tileXY(Math.min(b.getEast(),115.08),Math.max(b.getSouth(),29.97));
 const keys:string[]=[];
 for(let x=x0;x<=x1;x++)for(let y=y0;y<=y1;y++)keys.push(x+'/'+y);
 return keys;
}
export function wantsTerrain(map:GLMap){
 if(map.getZoom()<11)return false;
 const threshold=Math.max(23,5*67000/2**map.getZoom());
 return viewKeys(map).some(k=>(index[k]?.[0]??0)>=threshold);
}
export function d3State(map:GLMap,on:boolean){
 if(on===d3Maps.has(map))return;
 if(on)d3Maps.add(map);else d3Maps.delete(map);
 map.getContainer().dispatchEvent(new Event(groundChanged));
}
// Warm visible DEM tiles through the native source manager before handing over ownership.
export function mountD3Surface(map:GLMap,retireLegacy:()=>void){
 let staged=false,busy=false;
 const staging='d3-elevation-warmup';
 function discard(){
  if(map.getTerrain()?.source===d3Source)map.setTerrain(null);
  if(map.getLayer(staging))map.removeLayer(staging);
  if(map.getSource(d3Source))map.removeSource(d3Source);
  staged=false;
 }
 function commit(){
  if(busy||!staged||!map.getSource(d3Source)||!map.isSourceLoaded(d3Source)||!map.style.tileManagers[d3Source]?.getIds().length)return;
  busy=true;staged=false;
  try{
   retireLegacy();map.setTerrain({source:d3Source,exaggeration:1});tuneMountainTerrain(map);
   if(map.version==='6.10.0'&&map.terrain&&map.painter.renderToTexture){
    // Use a 512 CSS-pixel patch to composite draped layers. Source image decoding
    // keeps the actual 128 samples; only the presentation mesh and RTT footprint change.
    map.terrain.tileManager.tileSize=512;
    map.terrain.meshSize=64;
    if(map.getPixelRatio()<=1)Object.assign(map.painter.renderToTexture,{rttSize:384});
   }
   if(map.getLayer(staging))map.removeLayer(staging);
   map.getContainer().dispatchEvent(new Event(groundChanged));
  }finally{busy=false;}
 }
 const loaded=(e:{sourceId?:string})=>{if(e.sourceId===d3Source&&staged)queueMicrotask(commit);};
 map.on('sourcedata',loaded);
 return {sync(wanted:boolean){
   if(busy)return;
   if(!wanted){if(map.getSource(d3Source)){busy=true;discard();busy=false;map.getContainer().dispatchEvent(new Event(groundChanged));}return;}
   if(map.getSource(d3Source)){commit();return;}
   busy=true;
   try{map.addSource(d3Source,{type:'raster-dem',tileSize:128,minzoom:9,maxzoom:13,encoding:'terrarium',bounds:[113.69,29.97,115.08,31.37],tiles:[location.origin+'/geo/terrain-d3/dem/{z}/{x}/{y}.png']});
    boundNatureCache(map,d3Source);staged=true;
    map.addLayer({id:staging,type:'hillshade',source:d3Source,paint:{'hillshade-exaggeration':0}});
   }finally{busy=false;}
  },remove(){map.off('sourcedata',loaded);discard();}};
}
