import * as maplibregl from './maplibre-gl.mjs';
const $ = id => document.getElementById(id);
const el = (tag, text) => Object.assign(document.createElement(tag), {textContent:text ?? ''});
const option = (value,label) => Object.assign(el('option',label),{value});
const fc = features => ({type:'FeatureCollection',features});
const feature = (geometry,properties={}) => ({type:'Feature',geometry,properties});
const names = {allowed:'确认可接入',unknown:'权限待核验',denied:'明确禁止',excluded:'未接入机动车图',conditional:'条件或限制待核',missing:'缺少必要数据'};
const reasonNames = {common_positive:'三车型共同准入依据',vehicle_positive:'当前车辆具备准入依据',node_constraint:'原始节点存在道闸、交通标志或车辆条件，已隔离',water_separates_click:'原始点击与吸附点之间有水面',denied:'现有标签明确禁止通行',building_or_water_conflict:'建筑或水域空间冲突段已隔离',vehicle_weight_required:'需提供车辆总质量来判断车型专用条款',directed_disconnected:'按已选道路和方向，当前路网未找到连接。',truck_positive_missing:'已找到道路，当前车辆的通行权限待核。',unresolved_clause:'道路存在未解析的准入或尺寸限制。',zone_side_ambiguous:'点击和吸附分处政策边界两侧，请重新选点。',confirmation_required:'请确认道路及方向',candidate_ambiguous:'存在多个候选，请确认道路及方向',level_confirmation_required:'请确认道路层级',vehicle_not_admitted:'车型不准入',permission_unverified:'货车准入证据不足',no_record_within_1km:'1 公里内没有道路记录',outside_75m:'75 米内没有道路段',direction_or_road_data_missing:'缺少方向或道路数据',strict_disconnected:'所选方向在严格准入子图中不连通',unsupported_data:'限制或空间冲突尚待核验',budget_unknown:'达到搜索预算，结果未知',infeasible_in_scope:'所选接入和约束内无可行路径',verification_failed:'逐边复核失败',permission_unknown:'货车权限待核验'};
const api = async (path,init) => {
  const response=await fetch('/phase22/'+path,init);
  const data=await response.json();
  if (!response.ok) throw Error(data.error || response.statusText);
  return data;
};
const endpoints={}, keys=['origin','destination'];
let animation=0;
let liveResult, archivedResult;
let cfg, result, revision=0, current='S0', alternative=0, target, roadRevision=0, pending=false;
let roadFeatures=[], regionFeatures=[], ready=false, workspace=location.pathname==='/workspace';
const map=new maplibregl.Map({container:'map',style:{version:8,sources:{},layers:[{id:'land',type:'background',paint:{'background-color':'#172a36'}}]},center:[114.3,30.55],zoom:10,attributionControl:false});
map.addControl(new maplibregl.AttributionControl({customAttribution:'© OpenStreetMap contributors · ODbL'}));
map.addControl(new maplibregl.NavigationControl({showCompass:false}),'top-right');
function source(id,features) {if(ready)map.getSource(id).setData(fc(features));}
function showMsg(text){$('notice').textContent=text;}
function clock(seconds){return new Date(Date.parse($('date').value+'T00:00:00+08:00')+seconds*1000).toLocaleString('sv-SE',{timeZone:'Asia/Shanghai'});}
function sec(value){return value.split(':').reduce((n,v,i)=>n+Number(v)*[3600,60,1][i],0);}
function canPlan(){$('plan').disabled=pending || !keys.every(k=>endpoints[k]?.confirmed?.selectable);}
function invalidate(){
  cancelAnimationFrame(animation);$('baseline').checked=false;source('playback',[]);source('selection',[]);revision++;result=null;liveResult=null;archivedResult=null;$('compareEdition').disabled=true;$('compareEdition').textContent='查看 2.1 同机位对照';setView();pending=false;source('route',[]);source('baseline',[]);source('highlight',[]);source('excluded',[]);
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
  const c=p.candidates[p.select.value];p.confirm.disabled=!c || !c.selectable;
  markerUpdate();
  p.raw.textContent=c?('way/'+c.way+' · 段 '+c.sid+' · '+(c.direction===1?'顺向':'逆向')+' · '+c.highway+'\nbridge='+ (c.bridge||'未标')+'　tunnel='+(c.tunnel||'未标')+'　layer='+(c.layer??'未标')+'　level='+(c.level??'未标')+'\n'+names[c.status]+' / '+(reasonNames[c.roadAccessEvidence]||c.roadAccessEvidence)+' · 三车型共同证据 '+(c.commonStrict?'有':'缺')+'\n'+JSON.stringify(c.tags,null,2)):'';
}
async function lookup(k,hint){
  const p=endpoints[k];const point=p.input.value.split(/[,，]/).map(Number);resetEndpoint(k);
  if(point.length!==2 || !point.every(Number.isFinite)){p.info.textContent='请输入经度,纬度';return;}
  p.point=point;markerUpdate();const serial=p.serial;
  try{
    const data=await api('pick?lon='+point[0]+'&lat='+point[1]+'&mode='+$('accessMode').value+'&vehicle='+$('vehicle').value+'&massT='+encodeURIComponent($('massT').value));
    if(p.serial!==serial)return;
    p.candidates=data.options;
    p.select.append(option('','请选择有向道路'));
    for(const [i,c] of data.options.entries()){
      p.select.append(option(i,(c.name || '未命名')+' · '+c.sid+(c.direction===1?' →':' ←')+' · '+(c.selectable?(c.roadAccessEvidence==='truck_positive_missing'?'模拟待核':'有准入依据'):'不可接入')+' · 层 '+(c.layer||'未标')+' · '+Math.round(c.bearingDeg)+'° · '+c.meters.toFixed(1)+' m'));
    }
    if(hint){const i=data.options.findIndex(c=>c.sid===hint[0]&&c.direction===hint[1]);if(i>=0)p.select.value=i;}
    const cs=data.options, unique=new Set(cs.map(c=>c.sid)).size;
    p.info.textContent=unique+' 段 / '+cs.length+' 个方向，明确准入 '+cs.filter(c=>c.status==='allowed').length+'，待核 '+cs.filter(c=>['conditional','unknown','missing'].includes(c.status)).length+'。'+(reasonNames[data.diagnosis]||data.diagnosis);
    if(cs.length && !cs.some(c=>c.selectable)) p.info.textContent+=' '+[...new Set(cs.map(c=>reasonNames[c.roadAccessEvidence]||c.roadAccessEvidence))].join('；');
    if (!cs.length) p.info.textContent=(k==='origin'?'起点':'终点')+'附近 75 米内没有可接入的机动车道路，请重新选点。';
    if ($('accessMode').value==='strict' && cs.some(c=>c.roadAccessEvidence==='truck_positive_missing')) $('switchSimulation').hidden=false;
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
  p.confirm.onclick=()=>{const c=p.candidates[p.select.value];if(c?.selectable){invalidate();p.confirmed=c;markerUpdate();canPlan();p.info.textContent='已确认 '+(c.name||'未命名道路')+' · way/'+c.way+' · '+(c.direction===1?'顺向':'逆向');}};
  box.append(el('strong',title),row,p.info,p.select,details,p.confirm);$('endpoints').append(box);
}
function rules(){return JSON.parse($('rulejson').value);}
function displayRules(){
  try{source('rules',rules().map(r=>feature(r.geometry,{id:r.id})));}catch{source('rules',[]);}
}
function formRule(){
  const zone=$('zone').value;
  return {id:zone,geometry:cfg.zones[zone],from:'2026-01-01',to:'2026-12-31',weekdays:[0,1,2,3,4,5,6],start:sec($('start').value),end:sec($('end').value),margin:Number($('margin').value),vehicles:$('applies').value==='all'?['light','medium','heavy']:$('applies').value==='heavy'?['heavy']:['medium','heavy'],exempt:['electric'],mode:$('mode').value};
}
function changeRule(id){
  invalidate();
  try{
    const rs=rules(),first=rs[0]||formRule(),edit=formRule();
    if(id==='applies')first.vehicles=edit.vehicles;else if(id==='zone'){first.geometry=edit.geometry;first.id=edit.id;}else first[id]=edit[id];
    $('rulejson').value=JSON.stringify([first,...rs.slice(1)],null,1);displayRules();
  }catch(e){showMsg('请先修正政策 JSON。'+e.message);}
}
for(const id of ['zone','mode','margin','start','end','applies'])$(id).oninput=()=>changeRule(id);
for(const id of ['avoid','date','depart','energy','objective','window','deadline','detour'])$(id).oninput=invalidate;
async function refreshAccess(){
  const selections=keys.map(k=>{const p=endpoints[k], c=p.confirmed||p.candidates[p.select.value];return c?[c.sid,c.direction]:null;});
  $('modeBanner').textContent=$('accessMode').value==='simulation'?'政策模拟 · 含准入待核路段，仅供研究':'严格核验 · 按已知车辆参数核对证据';
  $('switchSimulation').hidden=true;invalidate();
  await Promise.all(keys.map((k,i)=>endpoints[k].input.value?lookup(k,selections[i]):null));
  showMsg('请重新确认两端道路与方向。');
}
for(const id of ['accessMode','vehicle','massT'])$(id).oninput=refreshAccess;
$('switchSimulation').onclick=()=>{$('accessMode').value='simulation';refreshAccess();};
$('baseline').onchange=()=>{if(result)render();};
$('rulejson').oninput=()=>{
  invalidate();displayRules();
  try{
    const first=rules()[0];
    if(first){
      const time=s=>[Math.floor(s/3600),Math.floor(s%3600/60),s%60].map(v=>String(v).padStart(2,'0')).join(':');
      for(const k of ['start','end'])$(k).value=time(first[k]);
      $('applies').value=first.vehicles.length===3?'all':first.vehicles.length===1?'heavy':'box';$('mode').value=first.mode;$('margin').value=first.margin;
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
$('cityPick').onclick=()=>{
  target='origin';keys.forEach(k=>{endpoints[k].input.value='';resetEndpoint(k);});
  $('district').value='';fitDistrict();$('zone').selectedIndex=0;$('applies').value='all';
  $('rulejson').value=JSON.stringify([formRule()],null,1);displayRules();showMsg('放大到道路后点击起点，再选择终点。');
};
$('loadCase').onclick=async()=>{
  invalidate();const seq=revision;
  try{
    const data=await api('case/'+encodeURIComponent($('caseId').value.trim().toUpperCase()));
    if(seq!==revision)return;
    const r=data.input,t=Number(r.departureS);
    for(const [id,v] of Object.entries({date:r.date,energy:r.energy,vehicle:r.vehicleClass,window:r.windowMin,deadline:r.deadlineMin,detour:r.maxDetourPct,objective:'distance',massT:'',margin:0,start:'07:00:00',end:'19:00:00',mode:'occupancy',depart:new Date(t*1000).toISOString().slice(11,19)}))$(id).value=v;
    $('avoid').checked=false;$('zone').selectedIndex=0;$('applies').value=r.policy==='daily-heavy'?'heavy':'all';
    $('rulejson').value=JSON.stringify([{...formRule(),from:r.date,to:r.date,id:r.policy}],null,1);displayRules();
    const bounds=new maplibregl.LngLatBounds();
    await Promise.all(keys.map(k=>{const c=data.ends[k],pt=[Number(c.lon),Number(c.lat)];bounds.extend(pt);endpoints[k].input.value=pt.join(',');
      return lookup(k,c.sid?[Number(c.sid),Number(c.sign)]:null);}));
    map.fitBounds(bounds,{padding:75,maxZoom:17,duration:0});showMsg('已载入原始条件和封存方向，请确认两端。');
  }catch(e){showMsg(e.message);}
};
function req(){
  const c=k=>({point:endpoints[k].point,sid:endpoints[k].confirmed.sid,direction:endpoints[k].confirmed.direction});
  return {mode:$('accessMode').value,avoid:$('avoid').checked,massT:$('massT').value?Number($('massT').value):null,origin:c('origin'),destination:c('destination'),date:$('date').value,depart:sec($('depart').value),window:Number($('window').value)*60,deadline:Number($('deadline').value)*60,maxDetour:Number($('detour').value),vehicle:$('vehicle').value,energy:$('energy').value,objective:$('objective').value,rules:rules()};
}
$('plan').onclick=async()=>{
  invalidate();const seq=revision;pending=true;canPlan();showMsg('正在搜索并逐边复核…');
  try{
    const data=await api('plan',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(req())});
    if(seq!==revision)return;
    result=data;liveResult=data;$('compareEdition').disabled=data.status!=='evaluated';current='S1';alternative=0;render();
    const bounds=new maplibregl.LngLatBounds();
    for(const scenario of Object.values(data.scenarios))for(const r of scenario.routes)for(const e of r.edges)for(const pt of e.coordinates)bounds.extend(pt);
    if(!bounds.isEmpty()){map.resize();map.fitBounds(bounds,{padding:65,maxZoom:17,duration:0});}showMsg(data.status==='evaluated'?'已返回三方案状态，可查看通过复核的路线。':reasonNames[data.status]||data.status);
  }catch(e){if(seq===revision)showMsg(e.message);}
  finally{if(seq===revision){pending=false;canPlan();}}
};
const post=(name,q)=>api(name,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(q)});
$('compareEdition').onclick=async()=>{
  const seq=revision,button=$('compareEdition');button.disabled=true;
  try{
    if(!archivedResult){
      const data=await post('comparison',liveResult.request);if(seq!==revision)return;
      if(!data.available){showMsg('此请求没有完全相同输入的 2.1 封存路线。');return;}
      archivedResult=data.report;
      const bounds=new maplibregl.LngLatBounds();
      for(const record of [liveResult,archivedResult])for(const s of Object.values(record.scenarios))for(const r of s.routes)for(const e of r.edges)for(const pt of e.coordinates)bounds.extend(pt);
      if(!bounds.isEmpty())map.fitBounds(bounds,{padding:65,maxZoom:17,duration:0});
    }
    result=result===liveResult?archivedResult:liveResult;
    $('mapTitle').textContent=result===liveResult?'2.2 · 当前路线':'2.1 · 封存对照';
    button.textContent=result===liveResult?'查看 2.1 同机位对照':'返回 2.2 当前路线';alternative=0;render();
  }catch(e){if(seq===revision)showMsg(e.message);}
  finally{if(seq===revision)button.disabled=false;}
};
function locate(point){map.easeTo({center:point,zoom:16,duration:0});}
function showDisconnect(box,data){
  const d=data.connectivity;
  const reason={physical:'两个端点属于不同的机动车道路物理分量。',direction:'忽略转向后，登记的道路方向仍不能连接两端。',turns:'沿单行方向可达，加入转向与折返约束后断开。',access:d.knownDenialsAloneDisconnect?'登记的准入禁令已经切断连接。':'加入受限节点、车辆准入及待核隔离后断开。'}[d.stage];
  box.append(el('p',reason+' 正向可达 '+d.forwardStates+' 个有向状态，反向可达 '+d.reverseStates+' 个。'));
  for(const end of d.endpoints){
    const b=el('button','定位'+(end.side==='origin'?'起点出口':'终点入口')+' · '+(end.road||'未命名道路'));
    b.onclick=()=>locate(end.location);box.append(b,el('span',' 节点 '+end.node+' · 可选转移 '+end.outOrIn+' '));
  }
  if(d.frontier.length){const cut=d.frontier.find(c=>c.cause!=='model_turn')||d.frontier[0];
    const b=el('button','查看断点证据');b.onclick=()=>{locate(cut.location);showMsg('节点 '+cut.node+' · OSM way/'+cut.way+' · '+({held_node:'节点限制',access:'道路准入',turn_relation:'转向关系',model_turn:'模型折返约束'}[cut.cause])+' '+JSON.stringify(cut.nodeTags||cut.relations?.[0]||cut.sourceTags));};box.append(b);}
  const b=el('button','检查 75 米内可达的其他选择');box.append(b);
  b.onclick=async()=>{
    const seq=revision;b.disabled=true;
    try{
      const reply=await post('alternatives',data.request);if(seq!==revision)return;
      const alt=reply.alternative;if(!alt){box.append(el('p','已检查 '+reply.attempts+' 种静态可达组合，尚无可复核 S1。'));return;}
      const bs=new maplibregl.LngLatBounds();source('selection',alt.snaps.map((c,i)=>{
        c.coordinates.forEach(pt=>bs.extend(pt));return feature({type:'LineString',coordinates:c.coordinates},{end:i});}));
      map.fitBounds(bs,{padding:65,maxZoom:17,duration:0});
      alt.snaps.forEach((c,i)=>{const inspect=el('button',(i?'终点':'起点')+' · '+(c.name||'未命名道路')+' '+(c.direction>0?'→':'←')+' '+Math.round(c.bearingDeg)+'°');
        inspect.onclick=()=>locate(c.snapped);box.append(inspect,el('span',' 层 '+(c.layer||'未标')+'，吸附 '+c.meters.toFixed(1)+' m，较原选择 '+alt.snapDeltaMeters[i].toFixed(1)+' m。'));});
      const select=el('button','选用这些道路并重新确认');box.append(el('p','此选择的已核 S1 为 '+(alt.meters/1000).toFixed(3)+' km。'),select);
      select.onclick=async()=>{await Promise.all(keys.map((k,i)=>lookup(k,[alt.snaps[i].sid,alt.snaps[i].direction])));showMsg('保留原始点击，请确认两端方向后重新计算。');};
    }catch(e){if(seq===revision){box.append(el('p',e.message));b.disabled=false;}}
  };
}
function focusEdge(i){
  const row=$('edge-'+i);if(!row)return;
  document.querySelector('.focus')?.classList.remove('focus');row.classList.add('focus');row.scrollIntoView({block:'nearest'});
  const e=result.scenarios[current].routes[alternative].edges[i];source('highlight',[feature({type:'LineString',coordinates:e.coordinates})]);
  $('edge-detail').textContent='way/'+e.way+' / '+e.seq+' · '+(e.direction===1?'顺向':'逆向')+' · 原段分数 '+e.fraction.map(x=>x.toFixed(5)).join(' → ')+' · '+e.highway+' · '+clock(e.enter)+'.'+String(Math.floor(e.enter%1*1000)).padStart(3,'0')+' → '+clock(e.leave)+'.'+String(Math.floor(e.leave%1*1000)).padStart(3,'0')+' · '+e.meters.toFixed(2)+' m。'+(e.zones.map(z=>z.rule+' '+clock(z.enter)+'–'+clock(z.leave)+' '+z.decision).join('；')||'无适用区内时段');
}
function render(){
  const box=$('result');cancelAnimationFrame(animation);source('playback',[]);source('baseline',[]);box.replaceChildren();$('tabs').replaceChildren();source('highlight',[]);source('route',[]);updateExcluded();
  if(!result || result.status!=='evaluated'){box.textContent=reasonNames[result?.status]||'没有可核验路线。';if(result?.connectivity)showDisconnect(box,result);return;}
  const download=el('button','导出本次核验证据');download.onclick=()=>{
    const url=URL.createObjectURL(new Blob([JSON.stringify(result,null,2)],{type:'application/json'}));
    const link=el('a');link.href=url;link.download='wuhan-route-'+result.requestSha256.slice(0,12)+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  for(const id of Object.keys(result.scenarios)){const b=el('button',id==='S2'?'S2 · 排放优先':id);b.className=id===current?'active':'';b.onclick=()=>{current=id;alternative=0;render();};$('tabs').append(b);}
  const r=result.scenarios[current],q=r.quality;
  const fmt=n=>n==null?'—':Number(n.toFixed(4)).toString();
  box.append(el('p',(q.provedInScope?'当前方向、模型和约束下已达到下界。':(r.routes.length?'已找到可行路线，尚未证实最短。':'当前条件未取得已核路线。'))+' 下界 '+fmt(q.lower)+' / 上界 '+fmt(q.upper)+'（'+({distance:'m',time:'s',kg:'kg CO₂'}[q.objective])+'）。'+({resource_bound_attained:'资源约束搜索上下界闭合',offline_bound_reverified:'同条件离线证明已重新核对',exterior_bound_attained:'全程受限，已达到外沿最短路下界',full_window_exterior_infeasible:'整个行程窗口内的道路或绕行上限无可行解',static_bound_attained:'已达到下界',transition_budget:'达到标签预算',verified_label:'已取得可复核路径',simple_labels_exhausted:'已检查无环标签',fixed_origin_policy_conflict:'已确认出发段受限'}[q.termination]||q.termination)));
  if(!r.routes.length){
    const why={fastest_exceeds_deadline:'同一有向图上的最快行驶时间已超过截止时限。',fixed_destination_policy_conflict:'最快到达下界和截止时间表明，确认的终点路段必在禁令内被占用。',fixed_origin_policy_conflict:'确认的出发段或等待位置在该车禁行窗内，无法合法起步。',full_window_exterior_infeasible:'禁令覆盖整个可行时段。全程外沿道路不连通或其最短距离超过绕行上限。',transition_budget:'达到标签预算，尚未算出可复核路线。'};
    box.append(el('p',(why[q.termination]||reasonNames[r.status]||r.status)+' '+(r.reason||'')),download);return;}
  const menu=el('select');menu.setAttribute('aria-label','已复核候选');r.routes.forEach((v,i)=>menu.append(option(i,'候选 '+(i+1)+' · '+v.meters.toFixed(2)+' m')));menu.value=alternative;menu.onchange=()=>{alternative=Number(menu.value);render();};
  box.append(menu,download);const c=r.routes[alternative],stats=el('div');stats.className='stats';
  for(const [label,n,unit] of [['距离',c.meters,'m'],['驾驶',c.drive,'s'],['等待',c.wait,'s'],['估算排放',c.kg,'kg CO₂']]){
    const item=el('span',label);item.append(el('b',fmt(n)+' '+unit));stats.append(item);
  }box.append(stats,el('p','相对 S0 首选 '+fmt(c.deltaMeters)+' m / '+fmt(c.deltaSeconds)+' s，绕行 '+fmt(c.detourPct)+'%。转向 '+c.turns+'，急折 '+c.hairpins+'，重复段 '+c.repeatedSegments+'。道路 '+c.roadClasses.join('、')+'。已核验候选中'+(c.shorterVerifiedAlternative?'存在':'未发现')+'更短方案。'));
  
  box.append(el('p','准入待核 '+c.pendingSegments+' 段，'+fmt(c.pendingMeters)+' m，占行驶里程 '+fmt(100*c.pendingFraction)+'%。'));
  if(c.loopChecks?.length)box.append(el('p','路线重复经过节点 '+c.loopChecks.map(h=>h.node).join('、')+'。删除该段会违反转向限制或产生立即折返。'));
  const policy=result.request.rules;
  const release=c.edges.flatMap(e=>e.zones).find(z=>{
    if(!z.active || z.decision!=='放行')return false;
    const rule=policy.find(r=>r.id===z.rule),day=Math.floor(z.enter/86400);
    return [day,day-1,day-2].some(offset=>{
      const date=new Date(Date.parse(result.request.date+'T00:00:00Z')+offset*86400000);
      const civil=date.toISOString().slice(0,10);
      const end=offset*86400+rule.end+(rule.end<rule.start?86400:0)+rule.margin;
      return rule.from<=civil && civil<=rule.to && rule.weekdays.includes((date.getUTCDay()+6)%7) && end<=z.enter && end>=result.request.depart-86400;
    });
  });
  if(current!=='S0' && release)box.append(el('p','放行后进入 · 预计 '+clock(release.enter).slice(11)));
  if(q.eventProof?.some(p=>p.optimisticSeconds>0))box.append(el('p','从原切点按速度上界穷尽禁令开始前的可达子段，无法提前入区。'));
  if(!q.provedInScope && q.gap!=null)box.append(el('p','剩余上下界差 '+fmt(q.gap)+' '+r.unit+'。'));
  if(archivedResult && liveResult && current==='S1'){const old=archivedResult.scenarios.S1.routes[0],now=liveResult.scenarios.S1.routes[0];
    if(old&&now)box.append(el('p','2.1 → 2.2 里程 '+(old.meters/1000).toFixed(3)+' → '+(now.meters/1000).toFixed(3)+' km，减少 '+(old.meters-now.meters).toFixed(1)+' m。'));}
  const base=result.scenarios.S0.routes[0];
  if(base?.policyConflicts.length){
    const h=base.policyConflicts[0],e=base.edges.find(e=>e.sid===h.sid && e.leave>=h.enter && e.enter<=h.leave);
    if(e){const b=el('button','定位基准受限段 · '+(e.name||e.sid));b.onclick=()=>{source('highlight',[feature({type:'LineString',coordinates:e.coordinates})]);locate(e.coordinates[0]);};box.append(b);}
    box.append(el('p','S0 基准线在段 '+h.sid+' 与 '+h.rule+' 冲突，'+clock(h.enter)+' 起 '+fmt(h.leave-h.enter)+' 秒。'));
  }
  if(c.sources.some(x=>x.startsWith('exterior_')))box.append(el('p','该候选通过全程避开适用受限子段的静态对照及逐边时窗复核。'));
  if(current!=='S0' && $('baseline').checked && base)source('baseline',base.edges.map(e=>feature({type:'LineString',coordinates:e.coordinates})));
  const parts=[];
  c.edges.forEach((e,i)=>{
    const fractions=[0,1], mix=f=>e.coordinates[0].map((a,j)=>a+(e.coordinates[1][j]-a)*f);
    const collisions=c.policyConflicts.filter(h=>h.sid===e.sid && h.leave>e.enter && h.enter<e.leave);
    for(const z of [...e.zones,...collisions])if(e.leave>e.enter)for(const t of [z.enter,z.leave])fractions.push(Math.max(0,Math.min(1,(t-e.enter)/(e.leave-e.enter))));
    fractions.sort((a,b)=>a-b);
    for(let j=1;j<fractions.length;j++){
      const a=fractions[j-1],b=fractions[j];if(a===b)continue;
      const t=e.enter+(e.leave-e.enter)*(a+b)/2;
      const z=e.zones.filter(z=>z.active&&z.enter<=t&&t<z.leave);
      parts.push(feature({type:'LineString',coordinates:[mix(a),mix(b)]},{i,state:collisions.some(h=>h.enter<=t&&t<h.leave)?'conflict':z.length?'released':'outside'}));
    }
  });
  source('route',parts);
  const play=el('button','播放行驶过程'),slider=el('input'),at=el('output');
  slider.type='range';slider.min=0;slider.max=c.drive+c.wait;slider.step='any';slider.value=0;slider.setAttribute('aria-label','行程回放秒数');
  const paint=()=>{const t=result.request.depart+Number(slider.value);const e=c.edges.find(e=>e.leave>=t)||c.edges[c.edges.length-1];
    const f=Math.max(0,Math.min(1,(t-e.enter)/(e.leave-e.enter||1)));
    source('playback',[feature({type:'Point',coordinates:e.coordinates[0].map((a,j)=>a+(e.coordinates[1][j]-a)*f)})]);at.textContent=clock(t).slice(11);};
  slider.oninput=()=>{cancelAnimationFrame(animation);paint();};
  play.onclick=()=>{cancelAnimationFrame(animation);let start=performance.now();const tick=()=>{slider.value=Math.min(Number(slider.max),(performance.now()-start)/8000*Number(slider.max));paint();if(Number(slider.value)<Number(slider.max))animation=requestAnimationFrame(tick);};tick();};
  box.append(play,slider,at);
  const detail=el('p','点击地图路线或逐边记录查看判定。');detail.id='edge-detail';box.append(detail);
  const table=el('table'),tr=el('tr');for(const name of ['有向段','OSM way','上海进入 / 离开','距离'])tr.append(el('th',name));table.append(tr);
  c.edges.forEach((e,i)=>{const row=el('tr');row.id='edge-'+i;row.tabIndex=0;row.onclick=()=>focusEdge(i);row.onkeydown=evt=>{if(evt.key==='Enter')focusEdge(i);};
    for(const value of [e.sid*e.direction,e.way,clock(e.enter).slice(11)+' / '+clock(e.leave).slice(11),fmt(e.meters)+' m'+(e.roadAccessEvidence==='truck_positive_missing'?' · 待核':'')])row.append(el('td',value));table.append(row);});box.append(table);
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
    for(const id of ['districts','grid','roads','rules','excluded','baseline','route','playback','highlight','selection','points'])map.addSource(id,{type:'geojson',data:fc([]),...(id==='grid'?{tolerance:.2}:{tolerance:0})});
    function layer(id,source,type,paint){map.addLayer({id,source,type,paint});}
    layer('grid-fill','grid','fill',{'fill-color':'#488c80','fill-opacity':.42});
    layer('district-line','districts','line',{'line-color':'#71909f','line-width':1});
    layer('road-detail','roads','line',{'line-color':['match',['get','state'],'allowed','#65dec1','denied','#e67575','excluded','#73828c','#b89557'],'line-width':2});
    layer('zone-fill','rules','fill',{'fill-color':'#bd85db','fill-opacity':.24});
    layer('zone-line','rules','line',{'line-color':'#d0a2e8','line-width':2});
    layer('blocked-line','excluded','line',{'line-color':'#ed727c','line-width':4,'line-dasharray':[1,1]});
    layer('selection-line','selection','line',{'line-color':'#e4ece9','line-width':4,'line-dasharray':[2,1]});
    layer('baseline-line','baseline','line',{'line-color':'#afb9bb','line-width':4,'line-dasharray':[3,2]});
    layer('play-dot','playback','circle',{'circle-color':'#fff','circle-radius':7});
    layer('road-route','route','line',{'line-color':['match',['get','state'],'conflict','#ff6565','released','#8ee7ac','#69e8ff'],'line-width':5});
    layer('focus-edge','highlight','line',{'line-color':'#ffffff','line-width':6});
    layer('pick-points','points','circle',{'circle-radius':6,'circle-color':['match',['get','key'],'origin','#99e5bc','#f2b476'],'circle-stroke-color':'#10232c','circle-stroke-width':2});
    ready=true;cfg=await api('config');Object.keys(cfg.presets).forEach(k=>$('preset').append(option(k,k)));Object.keys(cfg.zones).forEach(k=>$('zone').append(option(k,k)));$('zone').selectedIndex=1;
    $('rulejson').value=JSON.stringify([formRule()],null,1);displayRules();$('district').append(option('','武汉全市'));cfg.districts.forEach(k=>$('district').append(option(k,k)));
    map.on('moveend',()=>{$('map').dataset.camera=JSON.stringify([map.getCenter().toArray(),map.getZoom(),map.getBearing(),map.getPitch()]);updateMap();});await preset();const [districts,grid]=await Promise.all([api('districts'),api('coverage')]);regionFeatures=districts.features;source('districts',regionFeatures);source('grid',grid.features);setView();updateMap();
  }catch(e){showMsg('研究视图初始化失败。'+e.message);}
});
