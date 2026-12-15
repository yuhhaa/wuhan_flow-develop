import type {ExpressionSpecification,Map as GLMap} from 'maplibre-gl';
const experiment=import.meta.env.VITE_FACTORY_YARD==='1'?new URLSearchParams(location.search).get('d2shell'):null;
export const factoryTrial=import.meta.env.VITE_FACTORY_LOD2==='1'&&experiment!=='none';
export const factoryUrl='/geo/industrial-d1/factories.glb';
export const factoryAnchor:[number,number]=[114.1802,30.4774];
export const factoryIds=['way/615187815','way/615187816','way/615187822'];
const shades=['9ca7a1','879999'];
export const factoryShells=factoryTrial?shades.map(shade=>({
  id:'factory-shell-'+shade,band:'wuhan-lod1-first-near',color:'#'+shade,sourceLayer:'wall_'+shade,
})):[];
const owned=new WeakSet<GLMap>();
export function factoryOwns(map:GLMap){return owned.has(map);}
export function factoryPartition(id:string):ExpressionSpecification|undefined{
  const member:ExpressionSpecification=['in',['get','uid'],['literal',factoryIds]];
  if(id.startsWith('factory-shell-'))return member;
  if(shades.some(shade=>id==='wuhan-lod1-first-near-'+shade))return ['!',member];
}
export function factoryOwner(map:GLMap,ready:boolean,opacity:number){
  if(ready)owned.add(map);else owned.delete(map);
  for(const shell of factoryShells){
    if(map.getLayer(shell.id))map.setPaintProperty(shell.id,'fill-extrusion-opacity',ready?0:opacity);
  }
}
export function factoryWanted(map:GLMap){
  if(experiment==='group'||map.getZoom()<(owned.has(map)?15.7:16)||!factoryShells.every(s=>map.getLayer(s.id)))return false;
  const corners=([[114.1784354,30.475198],[114.1834719,30.475198],[114.1784354,30.4796706],[114.1834719,30.4796706]] as [number,number][]).map(p=>map.project(p));
  const xs=corners.map(p=>p.x),ys=corners.map(p=>p.y),canvas=map.getCanvas();
  return Math.max(...xs)>=0&&Math.min(...xs)<=canvas.clientWidth&&Math.max(...ys)>=0&&Math.min(...ys)<=canvas.clientHeight
    && Math.max(...xs)-Math.min(...xs)>=(owned.has(map)?120:160);
}
