import {FieldMenu} from '../../components/FieldMenu'
import {useEffect,useRef,useState} from 'react';
import type {Map as GLMap} from 'maplibre-gl';
import {inPilot,mountAppearance,type Appearance} from './visualPilot';

export function PilotControls({map}:{map:GLMap}){
  const binding=useRef<ReturnType<typeof mountAppearance>|null>(null);
  const [mode,setMode]=useState<Appearance>('A'),[near,setNear]=useState(inPilot(map)),[message,setMessage]=useState('');
  useEffect(()=>{
    const state=mountAppearance(map);binding.current=state;
    const reset=()=>{state.restore();setMode('A');};
    const move=()=>{const inside=inPilot(map);setNear(inside);if(!inside)reset();};
    const controlChange=()=>reset();
    map.on('move',move);map.on('style.load',reset);
    // Environment sources and their paint can be rebuilt when a layer is toggled.
    const panel=map.getContainer().parentElement?.closest('main')??document;
    panel.addEventListener('change',controlChangeCapture,true);
    function controlChangeCapture(e:Event){if(e.target instanceof HTMLInputElement&&e.target.closest('.nature-controls'))controlChange();}
    return ()=>{panel.removeEventListener('change',controlChangeCapture,true);map.off('style.load',reset);map.off('move',move);state.restore();binding.current=null;};
  },[map]);
  return <><label>视觉方案对比<FieldMenu aria-label="视觉方案对比" value={mode} disabled={!near} onChange={e=>{
    const value=e.target.value as Appearance;
    try{binding.current?.apply(value);setMode(value);setMessage('');}
    catch{setMode('A');setMessage('新样式未能应用，已恢复原有样式。请回到试点区域重试。');}
  }}><option value="A">原有样式</option><option value="B">材质优化</option><option value="C">光照优化</option></FieldMenu></label>
  {!near&&<button type="button" onClick={()=>map.easeTo({center:[114.27754,30.55687],zoom:17.2,pitch:45,bearing:20})}>定位汉阳四块试点</button>}
  {message&&<span role="status">{message}</span>}</>;
}
