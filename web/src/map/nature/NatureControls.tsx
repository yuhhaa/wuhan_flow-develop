import {FieldMenu} from '../../components/FieldMenu'
import {useEffect,useRef,useState} from 'react';
import type {Map as GLMap} from 'maplibre-gl';
import {useApp} from '../../stores/app';
import {mountNature,natureRoot,type Preferences} from './layers';
import {factoryTrial} from '../sandbox/industrial';
import views from './views.json';
import {YardControls} from './YardControls';
import {CityBlocks,cityBlocksTrial} from './CityBlocks';
import {yardTrial} from './factoryYard';
import type {BuildingFilter} from '../sandbox/lod1';
import {PilotControls} from './PilotControls';
import {landformTrial,mountLandform,sites} from './landform';

import {terrainD3} from './terrainD3';
import {attachRoadSurface} from './roadSurfaceD3';
import cameras from '../../../scripts/terrain-d3/sites.json';
export function NatureControls({map,three,prefs,change,enter,filter}:{enter:()=>void;filter:BuildingFilter;map:GLMap|null;three:boolean;prefs:Preferences;change:(p:Preferences)=>void}){
  const binding=useRef<ReturnType<typeof mountNature>|null>(null);
  const [flat,setFlat]=useState(false),[warning,setWarning]=useState('');
  const [factory,setFactory]=useState(true);
  const [d3,setD3]=useState(terrainD3);
  useEffect(()=>{if(terrainD3&&map&&three&&d3&&prefs.relief)return attachRoadSurface(map);},[map,three,d3,prefs.relief]);
  const style=useApp(s=>s.style);
  useEffect(()=>{
    if(!map)return;
    const mounted=mountNature(map,setWarning);binding.current=mounted;
    return ()=>{mounted.remove();binding.current=null;};
  },[map]);
  useEffect(()=>{binding.current?.update(prefs,flat||three,three,d3);},[prefs,three,flat,map,d3]);
  useEffect(()=>{if(landformTrial&&map&&three)return mountLandform(map);},[map,three]);
  const fields={relief:'地形晕渲与木兰山高程',water:'水面与河渠',vegetation:'林地与低植被',parks:'公园管理边界',landmarks:'地标模型',roads:'道路'} as const;
  return <details className="nature-controls"><summary>自然地理与业务图层</summary>
    {terrainD3&&three&&<><label><input type="checkbox" checked={d3} onChange={e=>setD3(e.target.checked)}/>全域实体地形</label>
      <FieldMenu aria-label="山水取景" value="" onChange={e=>{const c=cameras[e.target.value as keyof typeof cameras];if(c)map?.easeTo({center:[c[0],c[1]],zoom:c[2],pitch:c[3],bearing:c[4],duration:550});}}>
        <option value="">山水取景</option>{Object.keys(cameras).map(name=><option key={name}>{name}</option>)}</FieldMenu></>}
    {cityBlocksTrial&&map&&<CityBlocks map={map} three={three} enter={enter} roads={prefs.roads} buildings={style.buildings} filter={filter}/>}
    {yardTrial&&map&&<YardControls map={map} three={three} enter={enter} filter={filter} buildings={style.buildings} roads={prefs.roads}/>}
    {factoryTrial&&three&&map&&<>{!yardTrial&&<button type="button" onClick={()=>map.easeTo({center:[114.1804,30.4776],zoom:17.35,pitch:45,bearing:-65,duration:500})}>沌口三栋厂房</button>}
      <label><input type="checkbox" aria-label="工业 LOD2 示意构造" checked={factory} onChange={e=>{setFactory(e.target.checked);map.getContainer().dataset.factoryMode=e.target.checked?'lod2':'lod1';map.getContainer().dispatchEvent(new Event('factory-mode'));}}/>厂房屋顶与结构示意</label></>}
    {landformTrial&&three&&<FieldMenu aria-label="三地貌联合试点" value="" onChange={e=>{
      const site=sites.find(s=>s.key===e.target.value);
      if(site){const [lng,lat,zoom,pitch,bearing]=site.cameras[1];map?.easeTo({center:[lng,lat],zoom,pitch,bearing,duration:450});}
    }}><option value="">选择地貌试点 · 优化光照</option>{sites.map(s=><option key={s.key} value={s.key}>{s.name}</option>)}</FieldMenu>}
    {import.meta.env.VITE_VISUAL_PILOT==='1'&&map&&three&&<PilotControls map={map}/>}
    <FieldMenu aria-label="自然地理取景" value="" onChange={e=>{
      const v=views.find(s=>s.key===e.target.value);
      if(v)map?.easeTo({center:[v.center[0],v.center[1]],zoom:v.z,pitch:three&&v.key!=='city'?45:0,bearing:three?12:0,duration:450});
    }}><option value="">选择取景区域</option>{views.map(v=><option key={v.key} value={v.key}>{v.label}</option>)}</FieldMenu>
    {!three&&<label><input type="checkbox" checked={flat} onChange={e=>setFlat(e.target.checked)}/>二维显示自然地理</label>}
    {Object.entries(fields).map(([k,label])=><label key={k}><input type="checkbox" checked={prefs[k as keyof Preferences]} disabled={k==='landmarks'?!three:k!=='roads'&&!three&&!flat} onChange={e=>change({...prefs,[k]:e.target.checked})}/>{landformTrial&&k==='relief'?'地形明暗与重点山地高程':label}</label>)}
    {(['buildings','particles'] as const).map(k=><label key={k}><input type="checkbox" checked={style[k]} onChange={e=>useApp.getState().setStyle({[k]:e.target.checked})}/>{k==='buildings'?'建筑':'车流'}</label>)}
    <a href={natureRoot+'/notice.txt'} target="_blank" rel="noreferrer">地形与开放地图数据来源及许可</a>
    {warning&&<span role="status">{warning}<button onClick={()=>binding.current?.retry()}>重试环境图层</button></span>}
  </details>;
}
