import type {Map as GLMap, LightSpecification, ExpressionSpecification} from 'maplibre-gl';
import ids from './pilotIds.json';

export type Appearance='A'|'B'|'C';
export const sunAzimuth=315, sunElevation=40;
type SceneUpdate=(mode:Appearance)=>void;
export const pilotScenes=new WeakMap<GLMap,SceneUpdate>();
export function inPilot(map:GLMap){
  const {lng,lat}=map.getCenter();
  return map.getZoom()>=16.3&&lng>=114.2749963&&lng<=114.2800067&&lat>=30.5545837&&lat<=30.5590988;
}

type PaintKey='fill-extrusion-color'|'fill-color'|'line-color';
type Change=[string,PaintKey,string|ExpressionSpecification];
export const palette:Change[]=[
  ['roads','line-color',['match',['get','highway'],['trunk','primary','motorway'],'#797871',['secondary','tertiary'],'#666c68','#535c59']],
  ['road-casing','line-color','#394443'],['road-center','line-color','#aca99a'],
  ['nature-water','fill-color',['match',['get','k'],'river','#37656b','reservoir','#416e71','lake','#365e70','#3b646b']],
  ['nature-channel','line-color','#567c7e'],['nature-basin','line-color','#698284'],
  ['nature-wood','fill-color','#475f4a'],['nature-green','fill-color',['match',['get','k'],'scrub','#627252','grass','#768361','#697a59']],
  ['nature-park','line-color','#899379'],['sandbox-parks','fill-color','#63765c'],
];
const body:ExpressionSpecification=['match',['get','category'],'public','#bca994','residential','#b4a795','industrial','#909e9c','office','#a3aeb0','commercial','#baaa9f',
  ['step',['to-number',['get','visual_height'],0],'#b7ac95',7,'#ada59b',14,'#bdb6a9',23,'#a0aaab']];
export function mountAppearance(map:GLMap){
  const original:Change[]=[];
  let illumination:LightSpecification|undefined;
  function restore(){
    for(const [id,key,value] of original)if(map.getLayer(id))map.setPaintProperty(id,key,value);
    original.length=0;
    if(illumination){map.setLight(illumination);illumination=undefined;}
    pilotScenes.get(map)?.('A');
  }
  function apply(mode:Appearance){
    restore();
    if(mode==='A')return;
    const scene=pilotScenes.get(map);
    if(!inPilot(map)||!scene||!map.getLayer('buildings'))throw Error('试点场景尚未就绪');
    const base=map.getPaintProperty('buildings','fill-extrusion-color')??'#8293a6';
    const face:ExpressionSpecification=['concat',['get','osm_type'],'/',['to-string',['get','osm_id']],'#',['to-string',['get','part']]];
    const changes:Change[]=[...palette,['buildings','fill-extrusion-color',['case',['in',face,['literal',ids]],body,base as ExpressionSpecification]]];
    try{
      for(const [id,key,value] of changes){
        if(!map.getLayer(id))continue;
        original.push([id,key,map.getPaintProperty(id,key) as Change[2]]);
        map.setPaintProperty(id,key,value);
      }
      if(mode==='C'){
        illumination=map.getLight();
        map.setLight({anchor:'map',position:[1.5,sunAzimuth,90-sunElevation],intensity:0.57,color:'#fff2dc'});
      }
      scene(mode);
    }catch(error){restore();throw error;}
  }
  return {apply,restore};
}
