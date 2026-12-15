import {execFileSync} from 'node:child_process';

// Test-only isolation applied to a fresh frozen N browser before enabling 3D.
export function isolateGroup(group){
  if(group==='G')return;
  const m=window.siteMap;
  const enabled=id=>{
    if(id==='nature-dem')return group==='F';
    if(id==='nature-relief')return group==='B';
    if(id==='nature-vector')return group==='C'||group==='D';
    if(['nature-channel','nature-water','nature-basin'].includes(id))return group==='C';
    if(['nature-green','nature-wood'].includes(id))return group==='D';
    return id!=='nature-park';
  };
  const addSource=m.addSource.bind(m),addLayer=m.addLayer.bind(m),setTerrain=m.setTerrain.bind(m),layout=m.setLayoutProperty.bind(m);
  m.addSource=(id,s)=>enabled(id)?addSource(id,s):m;
  m.addLayer=(l,b)=>enabled(l.id)?addLayer(l,b&&!m.getLayer(b)?'base-buildings':b):m;
  m.setTerrain=(t,...rest)=>!t||enabled(t.source)?setTerrain(t,...rest):m;
  m.setLayoutProperty=(id,k,v,...rest)=>{
    if(k==='visibility'&&v==='none'&&((group!=='C'&&['water','water-edge'].includes(id))||(group!=='D'&&id==='green')))return m;
    return layout(id,k,v,...rest);
  };
  if(group!=='E'){
    const fetch=window.fetch.bind(window);
    window.fetch=(url,...rest)=>String(url).includes('/20261210-r1/trees/')?Promise.resolve(new Response('[]')):fetch(url,...rest);
  }
}

export function inspectResources(){
  const m=window.siteMap,p=m.painter,r=p.renderToTexture,manager=m.terrain?.tileManager;
  const caches=Object.fromEntries(Object.entries(m.style.tileManagers).map(([id,t])=>{
    const tiles=t.getIds().map(k=>t.getTileByID(k));
    const images=tiles.map(tile=>tile.texture??tile.demTexture).filter(Boolean);
    return [id,{active:tiles.length,retired:t._outOfViewCache?.order?.length,retiredLimit:t._maxTileCacheSize??null,
      canonical:new Set(tiles.map(tile=>tile.tileID.canonical.key)).size,
      activeImages:images.length,imageProfiles:[...new Set(images.map(im=>[im.size,im.format,im.useMipmap].join('/')))]}];
  }));
  const slots=Object.values(manager?._tiles??{}).flatMap(t=>t.rttObjects.filter(Boolean));
  const unique=new Set(slots.map(s=>s.texture.texture));
  const dem=m.style.tileManagers['nature-dem'];
  const uploaded=dem?dem.getIds().map(id=>dem.getTileByID(id)).filter(t=>t.demTexture):[];
  const trees=[];window.siteScene?.deref()?.traverse(o=>{if(o.name.startsWith('nature-trees/'))trees.push(o);});
  return {gl:{...window.siteGL},caches,pooledImages:Object.fromEntries(Object.entries(p._tileTextures).map(([size,images])=>[size,images.length])),trees:{batches:trees.length,instances:trees.reduce((n,t)=>n+t.count,0),geometries:new Set(trees.map(t=>t.geometry)).size,materials:new Set(trees.map(t=>t.material)).size},
    terrain:{tiles:Object.keys(manager?._tiles??{}).length,stacks:r?._stacks??[],slots:slots.length,unique:unique.size,
      sizes:[...new Set(slots.map(s=>s.size))], formats:[...new Set(slots.map(s=>s.texture.format))],mipmap:slots.filter(s=>s.texture.useMipmap).length,
      colorEstimateBytes:slots.reduce((n,s)=>n+4*(s.texture.useMipmap?(4*s.size*s.size-1)/3:s.size*s.size),0),
      sharedFbo:p._rttSharedFbo?.size??0,recycled:p._rttObjectRecyclePool?.length,demUploadsResident:uploaded.length,
      screenDepth:m.terrain?._fboDepthTexture?{size:m.terrain._fboDepthTexture.size,format:m.terrain._fboDepthTexture.format,
        mipmap:m.terrain._fboDepthTexture.useMipmap}:null,
      distinctDEMHandles:new Set(uploaded.map(t=>t.demTexture.texture)).size}};
}
// Read every base-level alpha byte. Run after timed/memory samples, then quit the browser.
export function inspectAlpha(){
  const p=window.siteMap.painter,g=p.context.gl,tiles=p.renderToTexture._renderableTiles;
  const previous=g.getParameter(g.READ_FRAMEBUFFER_BINDING),fb=g.createFramebuffer(),rows=[];
  try{
    g.bindFramebuffer(g.READ_FRAMEBUFFER,fb);
    for(const t of tiles)for(const [stack,s] of t.rttObjects.entries()){
      if(!s)continue;
      g.framebufferTexture2D(g.READ_FRAMEBUFFER,g.COLOR_ATTACHMENT0,g.TEXTURE_2D,s.texture.texture,0);
      if(g.checkFramebufferStatus(g.READ_FRAMEBUFFER)!==g.FRAMEBUFFER_COMPLETE)throw Error('Incomplete readback');
      const pixels=new Uint8Array(s.size*s.size*4);g.readPixels(0,0,s.size,s.size,g.RGBA,g.UNSIGNED_BYTE,pixels);
      let nonzero=0;for(let i=3;i<pixels.length;i+=4)if(pixels[i])nonzero++;
      rows.push({tile:t.tileID.key,stack,nonzero,total:s.size*s.size});
    }
  }finally{g.bindFramebuffer(g.READ_FRAMEBUFFER,previous);g.deleteFramebuffer(fb);}
  return rows;
}
export function systemGpu(processes){
  const pid=processes.filter(p=>p.type.toLowerCase()==='gpu').map(p=>Number(p.id)).join('|');
  const cmd="$g=@(Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUProcessMemory -ErrorAction SilentlyContinue | Where-Object {$_.Name -match '^pid_("+pid+")_'}); @{instances=$g.Count;dedicated=($g|Measure-Object DedicatedUsage -Sum).Sum;shared=($g|Measure-Object SharedUsage -Sum).Sum}|ConvertTo-Json -Compress";
  return JSON.parse(execFileSync('powershell.exe',['-NoProfile','-Command',cmd],{encoding:'utf8',windowsHide:true}));
}
