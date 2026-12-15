import {useEffect,useRef,useState} from 'react';
import type {Map as GLMap} from 'maplibre-gl';
import type {BuildingFilter} from '../sandbox/lod1';
import {mountFactoryYard,yardView} from './factoryYard';

const opened=new WeakSet<GLMap>();
type Props={map:GLMap; three:boolean; enter:()=>void; roads:boolean; buildings:boolean; filter:BuildingFilter};
export function YardControls({map,three,enter,roads,buildings,filter}:Props){
  const [enabled,setEnabled]=useState(true),[failed,setFailed]=useState(false);
  const config=useRef({roads,buildings,filter});
  const source=useRef<ReturnType<typeof mountFactoryYard>|null>(null);
  useEffect(()=>{config.current={roads,buildings,filter};source.current?.update(config.current);},[roads,buildings,filter]);
  useEffect(()=>{
    if(!three||!enabled)return;
    const mounted=mountFactoryYard(map,config.current,setFailed);source.current=mounted;
    return ()=>{mounted.remove();source.current=null;};
  },[map,three,enabled]);
  useEffect(()=>{
    if(location.hash!=='#dunkou'||opened.has(map))return;
    const focus=()=>{if(opened.has(map))return;opened.add(map);if(!three)enter();map.easeTo({...yardView,duration:550});};
    // Wait until the workspace has fitted its initial data extent.
    if(map.loaded())focus();else map.once('idle',focus);
    return ()=>{map.off('idle',focus);};
  },[map,three,enter]);
  return <>
    <button type="button" onClick={()=>{if(!three)enter();map.easeTo({...yardView,duration:550});}}>沌口厂区 · 道路与厂房</button>
    <label><input type="checkbox" aria-label="D2 厂区地面与投影" checked={enabled} onChange={e=>{setFailed(false);setEnabled(e.target.checked);}}/>厂区地面与投影</label>
    {failed&&<small role="status">场地资源暂不可用，已恢复原环境。重新勾选可重试。</small>}
  </>;
}
