import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {openRun,camera,views,choose,snap,out} from './photograph.mjs';
import {locateSite} from '../hanyang-probe.mjs';
import {readFileSync} from 'node:fs';
const run=await openRun(),p=run.page,result={};
const cursor=p.getByLabel('回放游标',{exact:true}),dimension=p.getByLabel('切换二维/三维',{exact:true});
const mode=p.getByLabel('视觉方案对比',{exact:true});
try{
  const a=await snap(p);
  const paint=()=>p.evaluate(()=>window.siteMap.getStyle().layers.map(l=>[l.id,l.paint??null]));
  const baselinePaint=await paint();
  const pilotIds=JSON.parse(readFileSync('src/map/nature/pilotIds.json','utf8'));
  const ids=()=>p.evaluate(allowed=>[...new Set(window.siteMap.queryRenderedFeatures({layers:['buildings']}).map(f=>f.properties.osm_type+'/'+f.properties.osm_id+'#'+f.properties.part).filter(id=>allowed.includes(id)))].sort(),pilotIds);
  const initialIds=await ids();assert.ok(initialIds.length>0);
  result.visiblePilotIds=initialIds;
  for(const value of ['B','C','A','C']){await choose(p,value);assert.deepEqual(await ids(),initialIds);}
  await p.evaluate(()=>{const m=window.siteMap,fn=m.setPaintProperty.bind(m);m.setPaintProperty=function(id,key,val,...args){if(id==='nature-wood'&&val==='#475f4a'){m.setPaintProperty=fn;throw Error('Injected palette failure');}return fn(id,key,val,...args);};});
  const panel=p.locator('.nature-controls summary');await panel.click();await mode.selectOption('B');assert.equal(await mode.inputValue(),'A');await panel.click();
  const recovered=await snap(p);assert.deepEqual(recovered.lights,a.lights);assert.deepEqual(recovered.light,a.light);result.failureRollback=true;
  assert.deepEqual(await paint(),baselinePaint);
  await choose(p,'B');await dimension.click();assert.equal(await cursor.inputValue(),a.clock);
  await dimension.click();await camera(p,views[1]);const restored=await snap(p);
  for(const k of ['clock','stats','positions','buildings','waterGreen','light','lights'])assert.deepEqual(restored[k],a[k],k);
  result.dimensionSwitch=true;
  await choose(p,'C');await p.evaluate(()=>window.siteMap.jumpTo({center:[114.31,30.56],zoom:14}));
  assert.equal(await mode.inputValue(),'A');result.leaveSiteRestoresA=true;
  await camera(p,views[1]);
  await p.getByLabel('播放回放',{exact:true}).click();
  const times=[];result.liveSwitches=[];
  await panel.click();
  for(const value of ['B','C','A']){
    await p.waitForTimeout(550);
    const state=await mode.evaluate((select,value)=>{
      const m=window.siteMap,deck=m._controls.find(c=>c._deck)._deck;
      const read=()=>{const heads=deck.props.layers.flat(Infinity).find(l=>l?.id==='traffic-heads');
        return {clock:document.querySelector('[aria-label="回放游标"]').value,
          vehicles:Array.from(heads.props.data,p=>[p.vehicleId??p.id,heads.props.getPosition(p)])};};
      const before=read();select.value=value;select.dispatchEvent(new Event('change',{bubbles:true}));
      return {value,before,after:read()};
    },value);
    assert.equal(await mode.inputValue(),value);assert.deepEqual(state.after,state.before);
    assert.ok(state.before.vehicles.length>0);result.liveSwitches.push(state);
    times.push(Number(state.before.clock));
  }
  await panel.click();
  assert.ok(times[0]>28800&&times[0]<times[1]&&times[1]<times[2]);result.playback=times;
  await p.getByRole('link',{name:'路径规划',exact:true}).click();
  await p.getByRole('button',{name:'可行 · 查看 S2 路线',exact:true}).click();
  await p.getByRole('link',{name:'在工作台叠加此路线',exact:true}).click();
  await p.evaluate(locateSite,[]);
  await p.waitForFunction(()=>!!window.siteMap.getSource('competition-synthetic-route'));
  const coords=()=>p.evaluate(async()=>(await window.siteMap.getSource('competition-synthetic-route').getData()).geometry.coordinates);
  const path=await coords();assert.ok(path.length>=2);
  if(!await mode.count())await dimension.click();
  await p.evaluate(()=>window.siteMap.jumpTo({center:[114.27754,30.55687],zoom:17.2,pitch:45,bearing:20}));
  await p.waitForFunction(()=>!!window.siteMap.getLayer('wuhan-city-landmarks'));
  for(const m of ['A','B','C','A']){await choose(p,m);assert.deepEqual(await coords(),path);}
  result.routePoints=path.length;assert.deepEqual(run.errors,[]);result.errors=run.errors;
  writeFileSync(out+'continuity.json',JSON.stringify(result,null,2));
}finally{await run.close();}
