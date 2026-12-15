import * as maplibregl from './maplibre-gl.mjs';
const $ = id => document.getElementById(id);
const el = (tag, text) => Object.assign(document.createElement(tag), {textContent:text ?? ''});
const option = (value,label) => Object.assign(el('option',label),{value});
const fc = features => ({type:'FeatureCollection',features});
const feature = (geometry,properties={}) => ({type:'Feature',geometry,properties});
const names = {allowed:'确认可接入',unknown:'权限待核验',denied:'明确禁止',excluded:'未接入机动车图',conditional:'条件或限制待核',missing:'缺少必要数据'};
const reasonNames = {confirmation_required:'请确认道路及方向',candidate_ambiguous:'存在多个候选，请确认道路及方向',level_confirmation_required:'请确认道路层级',vehicle_not_admitted:'车型不准入',permission_unverified:'货车准入证据不足',no_record_within_1km:'1 公里内没有道路记录',outside_75m:'75 米内没有道路段',direction_or_road_data_missing:'缺少方向或道路数据',strict_disconnected:'所选方向在严格准入子图中不连通',unsupported_data:'限制或空间冲突尚待核验',budget_unknown:'达到搜索预算，结果未知',infeasible_in_scope:'所选接入和约束内无可行路径',verification_failed:'逐边复核失败',permission_unknown:'货车权限待核验'};
const api = async (path,init) => {
  const response=await fetch('/phase2/'+path,init);
  const data=await response.json();
  if (!response.ok) throw Error(data.error || response.statusText);
  return data;
};
const endpoints={}, keys=['origin','destination'];
let cfg, result, revision=0, current='S0', alternative=0, target, roadRevision=0, pending=false;
let roadFeatures=[], regionFeatures=[], ready=false, workspace=location.pathname==='/workspace';
const map=new maplibregl.Map({container:'map',style:{version:8,sources:{},layers:[{id:'land',type:'background',paint:{'background-color':'#172a36'}}]},center:[114.3,30.55],zoom:10,attributionControl:false});
map.addControl(new maplibregl.AttributionControl({customAttribution:'© OpenStreetMap contributors · ODbL'}));
map.addControl(new maplibregl.NavigationControl({showCompass:false}),'top-right');
function source(id,features) {if(ready)map.getSource(id).setData(fc(features));}
function showMsg(text){$('notice').textContent=text;}
function clock(seconds){return new Date(Date.parse($('date').value+'T00:00:00+08:00')+seconds*1000).toLocaleString('sv-SE',{timeZone:'Asia/Shanghai'});}
function sec(value){return value.split(':').reduce((n,v,i)=>n+Number(v)*[3600,60,1][i],0);}
function canPlan(){$('plan').disabled=pending || !keys.every(k=>endpoints[k]?.confirmed?.status==='allowed');}
function invalidate(){
  revision++;result=null;pending=false;source('route',[]);source('highlight',[]);source('excluded',[]);
  $('result').textContent='确认道路并计算后显示逐边证据。';$('tabs').replaceChildren();canPlan();showMsg('当前条件尚未计算。');
}
function markerUpdate(){
  source('points',keys.filter(k=>endpoints[k].point).map(k=>feature({type:'Point',coordinates:endpoints[k].confirmed?.snapped??endpoints[k].point},{key:k})));
  source('selection',keys.flatMap(k=>{
    const p=endpoints[k],c=p.candidates[p.select?.value];
    return c?.coordinates && !p.confirmed?[feature({type:'LineString',coordinates:c.coordinates})]:[];
  }));
}
function resetEndpoint(k){
  const p=endpoints[k];p.serial++;p.point=null;p.confirmed=null;p.candidates=[];p.select.replaceChildren();p.info.textContent='';p.raw.textContent='';p.confirm.disabled=true;
  invalidate();markerUpdate();
}
function inspect(p){
  const c=p.candidates[p.select.value];p.confirm.disabled=!c || c.status!=='allowed';
  markerUpdate();
  p.raw.textContent=c?('way/'+c.way+' · 段 '+c.sid+' · '+(c.direction===1?'顺向':'逆向')+' · '+c.highway+'\nbridge='+ (c.bridge||'未标')+'　tunnel='+(c.tunnel||'未标')+'　layer='+(c.layer??'未标')+'　level='+(c.level??'未标')+'\n'+names[c.status]+' / '+c.reason+'\n'+JSON.stringify(c.tags,null,2)):'';
}
async function lookup(k,hint){
  const p=endpoints[k];const point=p.input.value.split(/[,，]/).map(Number);resetEndpoint(k);
  if(point.length!==2 || !point.every(Number.isFinite)){p.info.textContent='请输入经度,纬度';return;}
  p.point=point;markerUpdate();const serial=p.serial;
  try{
    const data=await api('pick?lon='+point[0]+'&lat='+point[1]);
    if(p.serial!==serial)return;
    p.candidates=data.options;
    p.select.append(option('','请选择有向道路'));
    for(const [i,c] of data.options.entries()){
      p.select.append(option(i,(c.name || '未命名')+' · '+c.sid+(c.direction===1?' →':' ←')+' · '+names[c.status]+' · '+c.meters.toFixed(1)+' m'));
    }
    if(hint){const i=data.options.findIndex(c=>c.sid===hint[0]&&c.direction===hint[1]);if(i>=0)p.select.value=i;}
    const cs=data.options, unique=new Set(cs.map(c=>c.sid)).size;
    p.info.textContent=unique+' 段 / '+cs.length+' 个方向，明确准入 '+cs.filter(c=>c.status==='allowed').length+'，待核 '+cs.filter(c=>['conditional','unknown','missing'].includes(c.status)).length+'。'+(reasonNames[data.diagnosis]||data.diagnosis);
    inspect(p);
  }catch(e){if(serial===p.serial)p.info.textContent=e.message;}
}
for(const k of keys){
  const p=endpoints[k]={serial:0,candidates:[]}, box=el('div');box.className='endpoint';box.id=k;
  const title=k==='origin'?'起点':'终点',row=el('div');row.className='row';
  p.input=el('input');p.input.setAttribute('aria-label',title+'经纬度');
  const query=el('button','检索'),choose=el('button','地图取点');
  query.onclick=()=>lookup(k);choose.onclick=()=>{target=k;resetEndpoint(k);showMsg('请在地图点击'+title);};
  p.input.oninput=()=>resetEndpoint(k);row.append(p.input,query,choose);
  p.select=el('select');p.select.setAttribute('aria-label',title+'有向段');
  p.info=el('p');p.raw=el('pre');const details=el('details');details.append(el('summary','准入依据与道路原始标签'),p.raw);
  p.confirm=el('button','确认'+title+'方向');p.confirm.disabled=true;
  p.select.onchange=()=>{p.confirmed=null;invalidate();markerUpdate();inspect(p);};
  p.confirm.onclick=()=>{const c=p.candidates[p.select.value];if(c?.status==='allowed'){invalidate();p.confirmed=c;markerUpdate();canPlan();p.info.textContent='已确认 '+(c.name||'未命名道路')+' · way/'+c.way+' · '+(c.direction===1?'顺向':'逆向');}};
  box.append(el('strong',title),row,p.info,p.select,details,p.confirm);$('endpoints').append(box);
}
function rules(){return JSON.parse($('rulejson').value);}
function displayRules(){
  try{source('rules',rules().map(r=>feature(r.geometry,{id:r.id})));}catch{source('rules',[]);}
}
function formRule(){
  const zone=$('zone').value;
  return {id:zone,geometry:cfg.zones[zone],from:'2026-01-01',to:'2026-12-31',weekdays:[0,1,2,3,4,5,6],start:sec($('start').value),end:sec($('end').value),margin:Number($('margin').value),vehicles:['medium','heavy'],exempt:['electric'],mode:$('mode').value};
}
function changeRule(id){
  invalidate();
  try{
    const rs=rules(),first=rs[0]||formRule(),edit=formRule();
    if(id==='zone'){first.geometry=edit.geometry;first.id=edit.id;}else first[id]=edit[id];
    $('rulejson').value=JSON.stringify([first,...rs.slice(1)],null,1);displayRules();
  }catch(e){showMsg('请先修正政策 JSON。'+e.message);}
}
for(const id of ['zone','mode','margin','start','end'])$(id).oninput=()=>changeRule(id);
for(const id of ['date','depart','energy','vehicle','objective','window','deadline','detour'])$(id).oninput=invalidate;
$('rulejson').oninput=()=>{
  invalidate();displayRules();
  try{
    const first=rules()[0];
    if(first){
      const time=s=>[Math.floor(s/3600),Math.floor(s%3600/60),s%60].map(v=>String(v).padStart(2,'0')).join(':');
      for(const k of ['start','end'])$(k).value=time(first[k]);
      $('mode').value=first.mode;$('margin').value=first.margin;
      const key=Object.keys(cfg.zones).find(k=>JSON.stringify(cfg.zones[k])===JSON.stringify(first.geometry));
      $('zone').value=key||'';
    }else $('zone').value='';
  }catch{showMsg('政策 JSON 尚未完整。');}
};
async function preset(){
  const pts=cfg.presets[$('preset').value];target=null;
  const jobs=keys.map((k,i)=>{endpoints[k].input.value=pts[i].slice(0,2).join(',');return lookup(k,pts[i].slice(2));});
  map.fitBounds(new maplibregl.LngLatBounds(pts[0].slice(0,2),pts[0].slice(0,2)).extend(pts[1].slice(0,2)),{padding:75,maxZoom:17,duration:0});
  await Promise.all(jobs);
}
$('load').onclick=preset;
function req(){
  const c=k=>({point:endpoints[k].point,sid:endpoints[k].confirmed.sid,direction:endpoints[k].confirmed.direction});
  return {origin:c('origin'),destination:c('destination'),date:$('date').value,depart:sec($('depart').value),window:Number($('window').value)*60,deadline:Number($('deadline').value)*60,maxDetour:Number($('detour').value),vehicle:$('vehicle').value,energy:$('energy').value,objective:$('objective').value,rules:rules()};
}
$('plan').onclick=async()=>{
  invalidate();const seq=revision;pending=true;canPlan();showMsg('正在搜索并逐边复核…');
  try{
    const data=await api('plan',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(req())});
    if(seq!==revision)return;
    result=data;current='S0';alternative=0;render();showMsg(data.status==='evaluated'?'三方案已完成核验。':reasonNames[data.status]||data.status);
  }catch(e){if(seq===revision)showMsg(e.message);}
  finally{if(seq===revision){pending=false;canPlan();}}
};
function focusEdge(i){
  const row=$('edge-'+i);if(!row)return;
  document.querySelector('.focus')?.classList.remove('focus');row.classList.add('focus');row.scrollIntoView({block:'nearest'});
  const e=result.scenarios[current].routes[alternative].edges[i];source('highlight',[feature({type:'LineString',coordinates:e.coordinates})]);
  $('edge-detail').textContent='way/'+e.way+' / '+e.seq+' · '+(e.direction===1?'顺向':'逆向')+' · 原段分数 '+e.fraction.map(x=>x.toFixed(5)).join(' → ')+' · '+e.highway+' · '+clock(e.enter)+' → '+clock(e.leave)+' · '+e.meters.toFixed(2)+' m。'+(e.zones.map(z=>z.rule+' '+clock(z.enter)+'–'+clock(z.leave)+' '+z.decision).join('；')||'无适用区内时段');
}
function render(){
  const box=$('result');box.replaceChildren();$('tabs').replaceChildren();source('highlight',[]);source('route',[]);updateExcluded();
  if(!result || result.status!=='evaluated'){box.textContent=reasonNames[result?.status]||'没有可核验路线。';return;}
  const download=el('button','导出本次核验证据');download.onclick=()=>{
    const url=URL.createObjectURL(new Blob([JSON.stringify(result,null,2)],{type:'application/json'}));
    const link=el('a');link.href=url;link.download='wuhan-route-'+result.requestSha256.slice(0,12)+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  for(const id of Object.keys(result.scenarios)){const b=el('button',id);b.className=id===current?'active':'';b.onclick=()=>{current=id;alternative=0;render();};$('tabs').append(b);}
  const r=result.scenarios[current],q=r.quality;
  const fmt=n=>n==null?'—':Number(n.toFixed(4)).toString();
  box.append(el('p',(q.provedInScope?'已证明当前严格子图与查询约束内的首选目标值。':'当前目标值尚未证明最优。')+' 下界 '+fmt(q.lower)+' / 上界 '+fmt(q.upper)+'（'+({distance:'m',time:'s',kg:'kg CO₂'}[q.objective])+'），待展开前缀 '+q.frontier+'。'+(q.complete?'搜索已穷尽。':'剩余完整路线数未知。')+'终止 '+q.termination+'。'));
  if(!r.routes.length){box.append(el('p',(reasonNames[r.status]||r.status)+' '+(r.reason||'')));return;}
  const menu=el('select');menu.setAttribute('aria-label','已复核候选');r.routes.forEach((v,i)=>menu.append(option(i,'候选 '+(i+1)+' · '+v.meters.toFixed(2)+' m')));menu.value=alternative;menu.onchange=()=>{alternative=Number(menu.value);render();};
  box.append(menu,download);const c=r.routes[alternative],stats=el('div');stats.className='stats';
  for(const [label,n,unit] of [['距离',c.meters,'m'],['驾驶',c.drive,'s'],['等待',c.wait,'s'],['估算排放',c.kg,'kg CO₂']]){
    const item=el('span',label);item.append(el('b',fmt(n)+' '+unit));stats.append(item);
  }box.append(stats,el('p','相对 S0 首选 '+fmt(c.deltaMeters)+' m / '+fmt(c.deltaSeconds)+' s，绕行 '+fmt(c.detourPct)+'%。转向 '+c.turns+'，急折 '+c.hairpins+'，重复段 '+c.repeatedSegments+'。道路 '+c.roadClasses.join('、')+'。已核验候选中'+(c.shorterVerifiedAlternative?'存在':'未发现')+'更短方案。'));
  source('route',c.edges.map((e,i)=>feature({type:'LineString',coordinates:e.coordinates},{i})));
  const detail=el('p','点击地图路线或逐边记录查看判定。');detail.id='edge-detail';box.append(detail);
  const table=el('table'),tr=el('tr');for(const name of ['有向段','OSM way','上海进入 / 离开','距离'])tr.append(el('th',name));table.append(tr);
  c.edges.forEach((e,i)=>{const row=el('tr');row.id='edge-'+i;row.tabIndex=0;row.onclick=()=>focusEdge(i);row.onkeydown=evt=>{if(evt.key==='Enter')focusEdge(i);};
    for(const value of [e.sid*e.direction,e.way,clock(e.enter).slice(11)+' / '+clock(e.leave).slice(11),fmt(e.meters)+' m'])row.append(el('td',value));table.append(row);});box.append(table);
}
function updateExcluded(){
  const ids=new Set(result?.scenarios?.[current]?.quality.blocked||[]);source('excluded',roadFeatures.filter(f=>ids.has(f.properties.sid)));
}
function updateDetail(){
  const layer=$('layer').value;
  source('roads',roadFeatures.filter(({properties:p})=>layer==='raw'||(layer==='strict'&&p.state==='allowed')||(layer==='mapped'&&p.mapped)||(layer==='unknown'&&p.state==='unknown')));
  updateExcluded();
}
async function updateMap(){
  if(!ready)return;const serial=++roadRevision,b=map.getBounds(),k=$('layer').value,d=$('district').value||'';
  const filter=d?['==',['get','district'],d]:true;
  map.setFilter('grid-fill',['all',filter,[k==='gaps'?'==':'>',['get',k==='gaps'?'raw':k],0]]);
  map.setPaintProperty('grid-fill','fill-color',k==='unknown'?'#ad8b53':k==='gaps'?'#8b6770':'#488c80');
  const showGrid=v=>map.setLayoutProperty('grid-fill','visibility',v?'visible':'none');
  try{
    const data=await api('roads?bounds='+[b.getWest(),b.getSouth(),b.getEast(),b.getNorth()].join(',')+'&district='+encodeURIComponent(d));
    if(serial!==roadRevision)return;roadFeatures=data.features;showGrid(data.overview||k==='gaps');updateDetail();
    $('scale').textContent=data.overview||k==='gaps'?'2 km 网格 · 按区裁切，放大可查实际道路段':'当前视口实际道路 · '+roadFeatures.length+' 个物理段';
  }catch(e){if(serial===roadRevision){roadFeatures=[];updateDetail();showGrid(true);$('scale').textContent=e.message;}}
}
function fitDistrict(){
  const d=$('district').value,features=regionFeatures.filter(f=>!d||f.properties.district===d);
  const bounds=new maplibregl.LngLatBounds();
  function add(coords){if(typeof coords[0]==='number')bounds.extend(coords);else coords.forEach(add);}
  features.forEach(f=>add(f.geometry.coordinates));if(!bounds.isEmpty())map.fitBounds(bounds,{padding:35,duration:0});updateMap();
}
$('district').onchange=fitDistrict;$('layer').onchange=updateMap;
for(const [id,layers] of [['zones',['zone-fill','zone-line']],['blocked',['blocked-line']]])$(id).onchange=()=>{for(const l of layers)map.setLayoutProperty(l,'visibility',$(id).checked?'visible':'none');};
function setView(){ $('mapTitle').textContent=workspace?'武汉道路覆盖':'路线核验';if(workspace&&ready)fitDistrict();}
window.addEventListener('message',e=>{if(e.origin===location.origin&&e.source===parent&&e.data?.qualityView){workspace=e.data.qualityView==='/workspace';setView();}});
map.on('click',evt=>{
  if(target){const k=target;target=null;endpoints[k].input.value=[evt.lngLat.lng,evt.lngLat.lat].join(',');lookup(k);return;}
  const features=map.queryRenderedFeatures(evt.point,{layers:['road-route']});if(features.length)focusEdge(features[0].properties.i);
});
map.on('load',async()=>{
  try{
    for(const id of ['districts','grid','roads','rules','excluded','route','highlight','selection','points'])map.addSource(id,{type:'geojson',data:fc([]),...(id==='grid'?{tolerance:.2}:{})});
    function layer(id,source,type,paint){map.addLayer({id,source,type,paint});}
    layer('grid-fill','grid','fill',{'fill-color':'#488c80','fill-opacity':.42});
    layer('district-line','districts','line',{'line-color':'#71909f','line-width':1});
    layer('road-detail','roads','line',{'line-color':['match',['get','state'],'allowed','#65dec1','denied','#e67575','excluded','#73828c','#b89557'],'line-width':2});
    layer('zone-fill','rules','fill',{'fill-color':'#bd85db','fill-opacity':.24});
    layer('zone-line','rules','line',{'line-color':'#d0a2e8','line-width':2});
    layer('blocked-line','excluded','line',{'line-color':'#ed727c','line-width':4,'line-dasharray':[1,1]});
    layer('selection-line','selection','line',{'line-color':'#e4ece9','line-width':4,'line-dasharray':[2,1]});
    layer('road-route','route','line',{'line-color':'#69e8ff','line-width':5});
    layer('focus-edge','highlight','line',{'line-color':'#ffffff','line-width':6});
    layer('pick-points','points','circle',{'circle-radius':6,'circle-color':['match',['get','key'],'origin','#99e5bc','#f2b476'],'circle-stroke-color':'#10232c','circle-stroke-width':2});
    ready=true;cfg=await api('config');Object.keys(cfg.presets).forEach(k=>$('preset').append(option(k,k)));Object.keys(cfg.zones).forEach(k=>$('zone').append(option(k,k)));$('zone').selectedIndex=1;
    $('rulejson').value=JSON.stringify([formRule()],null,1);displayRules();$('district').append(option('','武汉全市'));cfg.districts.forEach(k=>$('district').append(option(k,k)));
    map.on('moveend',updateMap);await preset();const [districts,grid]=await Promise.all([api('districts'),api('coverage')]);regionFeatures=districts.features;source('districts',regionFeatures);source('grid',grid.features);setView();updateMap();
  }catch(e){showMsg('研究视图初始化失败。'+e.message);}
});
