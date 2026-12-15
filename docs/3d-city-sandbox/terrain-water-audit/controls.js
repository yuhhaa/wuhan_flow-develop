// Only the isolated audit host serves this module. Reuse the existing workspace map.
const sites=await fetch("/audit/views/index.json").then(r=>r.json());
const bar=document.createElement("section");
bar.id="audit-workspace-tools";
const visibility=document.createElement("style");
visibility.textContent="body:not(:has(.map-canvas)) > #audit-workspace-tools{display:none}";
document.head.append(visibility);
bar.style.cssText="position:fixed;z-index:1000;bottom:105px;left:50%;transform:translateX(-50%);background:#112833f5;border:1px solid #497479;border-radius:6px;padding:7px 11px;color:white;font:13px system-ui;max-width:85vw";
bar.innerHTML='<label>环境审查样区 <select aria-label="环境审查样区"></select></label> <button>查看样区</button> <button>恢复工作台</button> <a href="/audit/notice.txt" target="_blank" style="color:#a6dcda">来源与许可</a><div role="status" style="margin-top:4px">选择样区可查看离线地貌与水系</div>';
document.body.append(bar);
const select=bar.querySelector("select"), [apply,restore]=bar.querySelectorAll("button"), note=bar.querySelector('[role="status"]');
for(const s of sites)select.add(new Option(s.label,s.key));
let m, token=0, previous=[], request, active, onDemError;
const layers=["audit-relief","audit-green","audit-wood","audit-park","audit-water","audit-variable","audit-channel"];
function mapInstance(){
  const el=document.querySelector(".map-canvas");
  for(let f=el?.[Object.keys(el).find(k=>k.startsWith("__reactFiber$"))];f;f=f.return){
    for(let h=f.memoizedState;h;h=h.next){
      const m=h.memoizedState?.current;
      if(m?.getCanvas && m.getContainer()===el)return m;
    }
  }
  throw Error("请等待工作台加载");
}
function clearScene(){
  token++;request?.abort();active=null;
  if(!m)return;
  if(onDemError){m.off("error",onDemError);onDemError=undefined;}
  if(m.getSource("audit-dem")){
    if(m.getTerrain()?.source==="audit-dem")m.setTerrain(null);
    m.removeSource("audit-dem");
  }
  for(const id of layers)if(m.getLayer(id))m.removeLayer(id);
  if(m.getSource("audit-env"))m.removeSource("audit-env");
  if(m.getSource("audit-relief"))m.removeSource("audit-relief");
  for(const [id,value] of previous)if(m.getLayer(id))m.setLayoutProperty(id,"visibility",value);
  previous=[];
}
restore.onclick=()=>{clearScene();note.textContent="已恢复原工作台图层";};
function syncRoute(){
  bar.hidden=!["/workspace","/"].includes(location.pathname);
  if(bar.hidden&&active)clearScene();
}
window.navigation?.addEventListener("currententrychange",syncRoute);
window.addEventListener("popstate",syncRoute);
syncRoute();
document.addEventListener("click",e=>{if(active&&e.target.closest?.('[aria-label="切换二维/三维"]'))restore.click();},true);
function failDem(){
  if(!m?.getSource("audit-dem"))return;
  m.setTerrain(null);m.removeSource("audit-dem");
  note.textContent="高程瓦片不可用 · 已恢复平面，保留 OSM 水系与绿地";
}
async function show(key){
  const current=mapInstance();
  if(m!==current){
    m=current;
    current.once("remove",()=>{
      if(m!==current)return;
      request?.abort();active=null;m=undefined;onDemError=undefined;previous=[];token++;
    });
  }
  clearScene();const seq=token, site=sites.find(s=>s.key===key);
  note.textContent="正在加载样区…";
  request=new AbortController();
  const r=await fetch("/audit/views/"+key+".json",{signal:request.signal});
  if(!r.ok)throw Error("样区数据不可用");
  const data=await r.json();if(seq!==token)return;
  const in3D=document.querySelector('[aria-label="切换二维/三维"]')?.getAttribute("aria-pressed")==="true";
  active=key;m.jumpTo({center:site.center,zoom:site.z,pitch:in3D?45:0,bearing:in3D?12:0});
  for(const id of ["water","green","water-edge","sandbox-parks"]){
    if(!m.getLayer(id))continue;
    previous.push([id,m.getLayoutProperty(id,"visibility")??"visible"]);m.setLayoutProperty(id,"visibility","none");
  }
  m.addSource("audit-env",{type:"geojson",data,tolerance:0});
  const [w,s,e,n]=site.bounds;
  m.addSource("audit-relief",{type:"image",url:"/audit/views/"+key+".png",coordinates:[[w,n],[e,n],[e,s],[w,s]]});
  m.addLayer({id:"audit-relief",type:"raster",source:"audit-relief",paint:{"raster-opacity":.88,"raster-fade-duration":0}},"road-casing");
  const variable=["any",["==",["get","intermittent"],"yes"],["==",["get","landuse"],"basin"]];
  for(const [cat,type,color] of [["green","fill","#59794e"],["wood","fill","#365e49"],["park","line","#739c76"],["water","fill","#225064"],["variable","line","#6697a4"],["channel","line","#43738a"]]){
    const filter=["all",["==",["get","class"],cat==="variable"?"water":cat]];
    if(cat==="water")filter.push(["!",variable]);
    if(cat==="variable")filter.push(variable);
    if(cat==="channel")filter.push(["in",["coalesce",["get","tunnel"],"no"],["literal",["no","false"]]], [">=",["to-number",["get","layer"],0],0]);
    m.addLayer({id:"audit-"+cat,type,source:"audit-env",filter,
      paint:type==="fill"?{"fill-color":color}:{"line-color":color,"line-width":cat==="park"?1:1.3,...(cat==="variable"?{"line-dasharray":[3,2]}:{})}},"road-casing");
  }
  note.textContent=site.label+" · DSM 晕渲与 OSM 水绿 · 业务图层沿用平面标高";
  if(key==="huangpi"&&in3D){
    m.addSource("audit-dem",{type:"raster-dem",encoding:"terrarium",tiles:[location.origin+"/audit/tiles/{z}/{x}/{y}.png"],tileSize:256,minzoom:10,maxzoom:12,bounds:[114.258,31.07,114.55,31.29],attribution:'<a href="/audit/notice.txt" target="_blank">Copernicus WorldDEM™-90 · 许可与署名</a>'});
    onDemError=e=>{if(e.sourceId==="audit-dem"&&seq===token)queueMicrotask(()=>{if(seq===token)failDem();});};
    m.on("error",onDemError);
    m.setTerrain({source:"audit-dem",exaggeration:1});
    note.textContent="黄陂木兰山地 · Copernicus GLO-90 DSM · 真实地表高程 ×1";
  }
  return m;
}
apply.onclick=()=>show(select.value).catch(e=>{if(e.name!=="AbortError"){clearScene();note.textContent=e.message;}});
window.auditView={show,clear:()=>restore.click(),get map(){return m;}};
