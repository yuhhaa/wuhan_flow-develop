import type {Map as GLMap, ExpressionSpecification, LayerSpecification} from 'maplibre-gl';
import palette from '../../../scripts/industrial-d2/palette.json';
import type {BuildingFilter} from '../sandbox/lod1';

export const yardTrial = import.meta.env.VITE_FACTORY_YARD === '1';
export const yardView = {center:[114.1796,30.4787] as [number,number], zoom:16.02, pitch:54, bearing:-51};
export const yardRoot='/geo/industrial-d2/';
const minZoom=14.4;
const ground='yard-ground', detail='yard-surfaces';
const corners:[[number,number],[number,number],[number,number],[number,number]]=
  [[114.17620216619932,30.482538076066664],[114.18588498021732,30.482538076066664],[114.18588498021732,30.47335158934179],[114.17620216619932,30.47335158934179]];
const bounds=[corners[3],corners[1]] as [[number,number],[number,number]];
const kind=(name:string):ExpressionSpecification=>['==',['get','kind'],name];
const layers:LayerSpecification[]=[
  {id:ground,type:'raster',source:ground,paint:{'raster-fade-duration':0}},
  {id:'yard-shade',type:'fill',source:detail,filter:kind('shade'),paint:{'fill-color':'#141b1d','fill-opacity':['get','alpha'],'fill-antialias':false}},
  ...[['edge','#848681'],['pavement','#555a5a'],['rail-edge','#65665b'],['rail-pavement','#68685f']].map(([k,color]):LayerSpecification=>({
    id:'yard-'+k,type:'fill',source:detail,filter:kind(k),paint:{'fill-color':color}
  })),
  {id:'yard-lane',type:'line',source:detail,filter:kind('lane'),paint:{'line-color':'#d2ceaf','line-opacity':.68,'line-width':['interpolate',['linear'],['zoom'],15,.42,18,1.2],'line-dasharray':[6,10]}},
  {id:'yard-rails',type:'line',source:detail,filter:kind('rails'),paint:{'line-color':'#a0a096','line-opacity':.65,'line-width':.65,'line-gap-width':['interpolate',['linear'],['zoom'],15,.7,18,5.5]}},
];
type Settings={buildings:boolean; roads:boolean; filter:BuildingFilter};
export function mountFactoryYard(map:GLMap,settings:Settings,warn:(v:boolean)=>void){
  let config=settings,disposed=false,failed=false,busy=false,loading:AbortController|undefined,texture:string|undefined;
  const active=()=>!disposed&&!failed&&map.getLayer('wuhan-city-landmarks')&&map.getZoom()>=minZoom&&map.getBounds().intersects(bounds);
  const oldColours=new Map<string,string|ExpressionSpecification>();
  function tint(){
    const [[uid,colour],...other]=Object.entries(palette);
    const match:ExpressionSpecification=['match',['get','uid'],uid,colour,...other.flat(),'#99a8a5'];
    for(const id of ['factory-shell-9ca7a1','factory-shell-879999']){
      if(!map.getLayer(id)||oldColours.has(id))continue;
      oldColours.set(id,map.getPaintProperty(id,'fill-extrusion-color') as string|ExpressionSpecification);
      map.setPaintProperty(id,'fill-extrusion-color',match);
    }
  }
  function release(){
    for(const [id,colour] of oldColours)if(map.getLayer(id))map.setPaintProperty(id,'fill-extrusion-color',colour);
    oldColours.clear();
    loading?.abort();loading=undefined;
    for(const layer of [...layers].reverse())if(map.getLayer(layer.id))map.removeLayer(layer.id);
    for(const id of [detail,ground])if(map.getSource(id))map.removeSource(id);
    if(texture){URL.revokeObjectURL(texture);texture=undefined;}
    delete map.getContainer().dataset.yardGround;
  }
  function style(){
    if(!map.getLayer('yard-shade'))return;
    const {filter,buildings,roads}=config;
    const show:ExpressionSpecification=['all',kind('shade')];
    if(filter.district)show.push(['==',['get','district'],filter.district]);
    if(filter.kind)show.push(['==',['get','use'],filter.kind]);
    if(filter.minHeight)show.push(['>=',['get','h'],filter.minHeight]);
    map.setFilter('yard-shade',show);
    map.setLayoutProperty('yard-shade','visibility',buildings?'visible':'none');
    for(const layer of layers.slice(2))map.setLayoutProperty(layer.id,'visibility',roads?'visible':'none');
  }
  function fail(){if(disposed)return;failed=true;busy=true;release();busy=false;warn(true);}
  async function load(task:AbortController){
    try{
      const files=await Promise.all(['ground.webp','surfaces.geojson'].map(async name=>{
        const response=await fetch(yardRoot+name,{signal:task.signal});
        if(!response.ok)throw Error(name);
        return response;
      }));
      const [image,data]=await Promise.all([files[0].blob(),files[1].json()]);
      if(task.signal.aborted||!active())return;
      if(data.type!=='FeatureCollection'||!Array.isArray(data.features))throw Error('Invalid yard features');
      busy=true;
      texture=URL.createObjectURL(image);
      map.addSource(ground,{type:'image',url:texture,coordinates:corners});
      map.addSource(detail,{type:'geojson',data,attribution:'Contains modified Copernicus Sentinel data 2025 · © OpenStreetMap contributors',buffer:32,tolerance:.12,maxzoom:18});
      const low=['base-park','nature-green','nature-water','road-casing'].find(id=>map.getLayer(id));
      const high=map.getStyle().layers.slice(map.getStyle().layers.findIndex(l=>l.id==='roads')+1)
        .find(l=>l.id==='sandbox-review-fill'||l.type==='fill-extrusion')?.id;
      for(const layer of layers)map.addLayer(layer,layer.id===ground?low:high);
      style();tint();map.getContainer().dataset.yardGround='on';map.triggerRepaint();
    }catch{if(!task.signal.aborted)fail();}
    finally{if(loading===task)loading=undefined;busy=false;}
  }
  function sync(){
    if(busy||disposed)return;
    if(!active()){busy=true;release();busy=false;return;}
    if(!loading&&!map.getSource(ground)){loading=new AbortController();void load(loading);}
  }
  const error=(e:object)=>{if('sourceId' in e&&(e.sourceId===ground||e.sourceId===detail))queueMicrotask(fail);};
  map.on('moveend',sync);map.on('styledata',sync);map.on('error',error);sync();
  return {update(next:Settings){config=next;style();},remove(){
    disposed=true;map.off('moveend',sync);map.off('styledata',sync);map.off('error',error);release();
  }};
}
