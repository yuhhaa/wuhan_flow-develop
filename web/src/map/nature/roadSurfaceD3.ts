import type {Map as GLMap} from 'maplibre-gl';
import profiles from '../../../scripts/terrain-d3/roads-index.json';
import {d3Maps,groundChanged,viewKeys} from './terrainD3';
type Point=[number,number,number,number]; // longitude, latitude, deck ordinate, clearance over display terrain
type Profile=[string,string,Point[],number];
type Segment={a:Point;b:Point;id:string};
const present=new Set(profiles.tiles);
const gridKey=(x:number,y:number)=>Math.floor(x*1000)+','+Math.floor(y*1000);
export function mountRoadSurface(map:GLMap){
 let dead=false,revision=0,total=0;
 let wanted=new Set<string>(),lookup=new Map<string,Segment[]>(),draw:Profile[]=[];
 const loaded=new Map<string,{rows:Profile[];bytes:number}>(),pending=new Map<string,AbortController>(),failed=new Set<string>();
 function rebuild(){
  const rows=new Map<string,Profile>();lookup=new Map();
  for(const tile of loaded.values())for(const r of tile.rows)rows.set(r[0],r);
  draw=[...rows.values()];
  for(const [id,,line] of draw)for(let i=1;i<line.length;i++){
   const a=line[i-1],b=line[i],seg={id,a,b};
   for(let x=Math.floor((Math.min(a[0],b[0])-.00004)*1000);x<=Math.floor((Math.max(a[0],b[0])+.00004)*1000);x++)
   for(let y=Math.floor((Math.min(a[1],b[1])-.00004)*1000);y<=Math.floor((Math.max(a[1],b[1])+.00004)*1000);y++){
    const key=x+','+y,bucket=lookup.get(key);if(bucket)bucket.push(seg);else lookup.set(key,[seg]);
   }
  }
  revision++;map.getContainer().dispatchEvent(new Event('d3-road-ready'));map.triggerRepaint();
 }
 function pump(){
  if(dead)return;
  for(const key of wanted){
   if(pending.size>=3)break;
   if(loaded.has(key)||pending.has(key)||failed.has(key))continue;
   const c=new AbortController();pending.set(key,c);
   void fetch('/geo/terrain-d3/roads/'+key+'.json',{signal:c.signal}).then(async r=>{
    if(!r.ok)throw Error('road profile');const bytes=await r.arrayBuffer();
    if(c.signal.aborted||!wanted.has(key))return;
    if(total+bytes.byteLength>16*1024*1024)throw Error('profile cache bound');
    const rows:Profile[]=JSON.parse(new TextDecoder().decode(bytes));loaded.set(key,{rows,bytes:bytes.byteLength});total+=bytes.byteLength;rebuild();
   }).catch(()=>{if(!c.signal.aborted)failed.add(key);}).finally(()=>{if(pending.get(key)===c)pending.delete(key);pump();});
  }
 }
 function sync(){
  wanted=new Set(d3Maps.has(map)&&map.getZoom()>=12?viewKeys(map).filter(k=>present.has(k)):[]);
  for(const [key,c] of pending)if(!wanted.has(key)){c.abort();pending.delete(key);}
  let changed=false;
  for(const [k,r] of loaded)if(!wanted.has(k)){loaded.delete(k);total-=r.bytes;changed=true;}
  for(const k of failed)if(!wanted.has(k))failed.delete(k);
  if(changed)rebuild();pump();
 }
 function at(p:number[],id?:string,tangent?:number[]){
  const x=p[0],y=p[1],native=!!map.getTerrain();
  const bucket=lookup.get(gridKey(x,y));let z:number|undefined,best=3.2;
  if(bucket)for(const {a,b,id:edge} of bucket){
   if(id&&id!==edge&&!id.startsWith(edge+'-')&&!id.startsWith(edge+':'))continue;
   const dx=(b[0]-a[0])*95800,dy=(b[1]-a[1])*111100,len=dx*dx+dy*dy;
   if(!len)continue;
   if(!id){if(!tangent)continue;const tx=(tangent[0]-x)*95800,ty=(tangent[1]-y)*111100;
    if(Math.abs(tx*dx+ty*dy)<.94*Math.sqrt((tx*tx+ty*ty)*len))continue;
   }
   const px=(x-a[0])*95800,py=(y-a[1])*111100,t=Math.max(0,Math.min(1,(px*dx+py*dy)/len)),dist=Math.hypot(px-t*dx,py-t*dy);
   if(dist<best){best=dist;const k=native?2:3;z=a[k]+t*(b[k]-a[k]);}
  }
  z??=native?(map.queryTerrainElevation([x,y])??0):0;
  return [x,y,z+(p[2]??0)+.18] as [number,number,number];
 }
 // Subdivide long display edges against the same sampler as the vehicle heads.
 // The planner retains its original vertices and directed edge IDs.
 function route(path:number[][],edgeIds?:string[]){
   const result:[number,number,number][]=[];
   for(let i=1;i<path.length;i++){
     const a=path[i-1],b=path[i],count=Math.max(1,Math.ceil(Math.hypot((b[0]-a[0])*95800,(b[1]-a[1])*111100)/40));
     for(let j=0;j<count;j++)result.push(at([a[0]+(b[0]-a[0])*j/count,a[1]+(b[1]-a[1])*j/count],edgeIds?.[i-1],b));
     if(i===path.length-1)result.push(at(b,edgeIds?.[i-1],a));
   }
   return result;
 }
 map.on('moveend',sync);map.getContainer().addEventListener(groundChanged,sync);sync();
 return {at,route,get rows(){return draw;},get revision(){return revision;},remove(){dead=true;map.off('moveend',sync);map.getContainer().removeEventListener(groundChanged,sync);
  for(const c of pending.values())c.abort();loaded.clear();lookup.clear();draw=[];}};
}

export const roadSurfaces=new WeakMap<GLMap,ReturnType<typeof mountRoadSurface>>();
export function attachRoadSurface(map:GLMap){
 const road=mountRoadSurface(map);roadSurfaces.set(map,road);map.getContainer().dispatchEvent(new Event('d3-road-ready'));
 return ()=>{road.remove();roadSurfaces.delete(map);map.getContainer().dispatchEvent(new Event('d3-road-ready'));};
}
