import {FieldMenu} from '../../components/FieldMenu'
import {useEffect,useState} from 'react';
import type {ExpressionSpecification,FilterSpecification,LayerSpecification,Map as GLMap,VectorTileSource} from 'maplibre-gl';
import type {BuildingFilter} from '../sandbox/lod1';
import sites from '../../../../docs/3d-city-sandbox/city-procedural/sites.json';
import templates from '../../../scripts/city-procedural/templates.json';
import {mountBlockMaterials} from './blockMaterials';

export const cityBlocksTrial=import.meta.env.VITE_CITY_BLOCKS==='1';
const source=(group:string)=>'city-v1-'+group;
const ids=(group:string)=>group==='sim'?['shade','volume','facade','cap','roof']:group==='real'?['volume']:['surface'];
const threeD=['sim','real'];
const color:ExpressionSpecification=['to-color',['get','c'],'#aea89d'];
const filtered=(group:string,f:BuildingFilter):FilterSpecification=>{
 const conditions:ExpressionSpecification=['all'];
 if(f.district)conditions.push(['==',['get','d'],f.district]);
 if(f.minHeight)conditions.push(['>=',['coalesce',['get','total'],['get','h']],f.minHeight]);
 if(f.kind){
  const kinds=group==='real'?[f.kind]:Object.entries(templates).filter(([,t])=>t.kind===f.kind).map(([k])=>k);
  conditions.push(['in',['get','k'],['literal',kinds]]);
 }
 return conditions;
};
function mount(map:GLMap,group:string){
 const src=source(group);
 const clearImages=group==='sim'?mountBlockMaterials(map):undefined;
 map.addSource(src,{type:'vector',tiles:[location.origin+'/geo/city-v1/'+group+'/{z}/{x}/{y}.pbf'],bounds:[113.6966,29.9728,115.077,31.3623],minzoom:8,maxzoom:14,attribution:'© OpenStreetMap contributors · 武汉城市沙盘示意建模 v1'});
 const s=map.getSource<VectorTileSource>(src);
 // The wall material and roof cap have a layout boundary above the last
 // canonical tile. MapLibre must build their buckets at overscaled zooms.
 if(s)s.reparseOverscaled=group==='sim';
 const manager=map.style.tileManagers[src];
 if(manager?._outOfViewCache?.setMaxSize){manager._maxTileCacheSize=4;manager._outOfViewCache.setMaxSize(4);}
 function add(suffix:string,layer:LayerSpecification,before:string[]){
   map.addLayer({...layer,id:src+'-'+suffix} as LayerSpecification,before.find(id=>map.getLayer(id)));
 }
 const base={id:src,source:src,'source-layer':'main'};
 const landOrder=['base-park','nature-wood','nature-green','nature-water','water','roads','buildings'];
 const aboveGround=['buildings','wuhan-city-landmarks','road-center'];
 if(group==='land')add('surface',{...base,type:'fill',paint:{'fill-color':['match',['get','k'],'industrial','#707571','commercial','#867e73','retail','#918376','#78867a'],'fill-opacity':.86,'fill-antialias':false}},landOrder);
 if(group==='road')add('surface',{...base,type:'line',minzoom:10,layout:{'line-join':'round','line-cap':'round'},paint:{
 'line-color':['match',['get','k'],'motorway','#b1ad9d','primary','#a39e8d','secondary','#9d978a','footway','#8e9384','#8c8c80'],
 'line-width':['interpolate',['exponential',2],['zoom'],10,['*',['get','w'],.022],14,['*',['get','w'],.36],18,['*',['get','w'],5.76]],
 'line-opacity':.86}},['road-casing','roads',...aboveGround]);
 if(group==='sim'){
   add('shade',{...base,type:'fill',minzoom:12,paint:{'fill-color':'#283732','fill-opacity':.32,'fill-translate-anchor':'map','fill-translate':['interpolate',['exponential',2],['zoom'],12,['literal',[.5,.75]],16,['literal',[4.5,7]],19,['literal',[36,56]]]}},aboveGround);
 }
 if(threeD.includes(group)){
  const paint={'fill-extrusion-color':color,'fill-extrusion-height':['get','h'] as ExpressionSpecification,'fill-extrusion-base':['coalesce',['get','b'],0] as ExpressionSpecification,'fill-extrusion-vertical-gradient':true};
  add('volume',{...base,type:'fill-extrusion',...(group==='sim'?{maxzoom:16.25}:{}),paint},aboveGround);
  if(group==='sim'){
   add('facade',{...base,type:'fill-extrusion',minzoom:16.25,paint:{...paint,'fill-extrusion-pattern':['image',['concat','facade-v1-',['get','k']]]}},aboveGround);
   add('cap',{...base,type:'fill-extrusion',minzoom:16.25,paint:{'fill-extrusion-base':['get','h'],'fill-extrusion-height':['+',['get','h'],.025],'fill-extrusion-color':['get','r']}},aboveGround);
   add('roof',{...base,'source-layer':'parts',type:'fill-extrusion',paint},aboveGround);
  }
 }
 return ()=>{for(const suffix of ids(group).slice().reverse())if(map.getLayer(src+'-'+suffix))map.removeLayer(src+'-'+suffix);
   if(map.getSource(src))map.removeSource(src);
   clearImages?.();
 };
}
const visited=new WeakSet<GLMap>();
type Props={map:GLMap;three:boolean;enter:()=>void;roads:boolean;buildings:boolean;filter:BuildingFilter};
export function CityBlocks({map,three,enter,roads,buildings,filter}:Props){
 const [show,setShow]=useState(true);
 const [styleVersion,setStyleVersion]=useState(0);
 useEffect(()=>{const reload=()=>setStyleVersion(v=>v+1);map.on('style.load',reload);return()=>{map.off('style.load',reload);};},[map]);
 useEffect(()=>{if(three)return mount(map,'land');},[map,three,styleVersion]);
 useEffect(()=>{if(three&&roads)return mount(map,'road');},[map,three,roads,styleVersion]);
 useEffect(()=>{if(three&&buildings)return mount(map,'real');},[map,three,buildings,styleVersion]);
 useEffect(()=>{if(three&&buildings&&show)return mount(map,'sim');},[map,three,buildings,show,styleVersion]);
 useEffect(()=>{for(const group of threeD)for(const suffix of ids(group)){
   const id=source(group)+'-'+suffix;if(map.getLayer(id))map.setFilter(id,filtered(group,filter));
 }},[map,three,show,buildings,filter,styleVersion]);
 useEffect(()=>{
  if((location.hash!=='#city'&&document.documentElement.dataset.cityTour!=='open')||visited.has(map))return;
  const start=()=>{if(visited.has(map))return;visited.add(map);if(!three)enter();
   map.easeTo({center:[114.292,30.586],zoom:14.35,pitch:54,bearing:-25,duration:650});};
  map.once('render',start);map.triggerRepaint();return()=>{map.off('render',start);};
 },[map,three,enter]);
 return <>
 <label><input type="checkbox" checked={show} onChange={e=>setShow(e.target.checked)}/>显示示意建筑</label>
 <FieldMenu aria-label="武汉十三城区" value="" onChange={e=>{const s=sites.find(v=>v.name===e.target.value);
  if(s){if(!three)enter();map.easeTo({center:[s.center[0],s.center[1]],zoom:15.0,pitch:53,bearing:-24,duration:650});}}}>
 <option value="">武汉十三城区 · 街区取景</option>{sites.map(s=><option key={s.name}>{s.name}</option>)}</FieldMenu>
 <small>地标重点还原，部分普通建筑为程序生成</small>
 </>;
}
