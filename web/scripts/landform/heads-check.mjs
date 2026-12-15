// Reproduce the direct move from the peninsula to the outer overview while paused.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {start,camera,sites,out} from './edge.mjs';

async function heads(page) {
  return page.evaluate(()=>{
    const layer=window.siteMap._controls.find(c=>c._deck)._deck.props.layers.flat(Infinity).find(l=>l.id==='traffic-heads');
    return Array.from(layer.props.data,p=>({id:p.id,veh:p.vehicleId,xyz:layer.props.getPosition(p)}));
  });
}
const versions={};
for(const version of ['baseline','trial']){
  const {p,close}=await start(version==='trial');
  try{
    await p.getByLabel('回放游标',{exact:true}).fill('28800');
    const views=[];
    for(const site of sites)for(const view of site.cameras){
      await camera(p,view);
      views.push(await heads(p));
    }
    versions[version]=views;
  }finally{await close();}
}
const compared=versions.baseline.map((base,index)=>{
  const trial=versions.trial[index],key=p=>JSON.stringify([p.id,p.veh]),next=new Map(trial.map(p=>[key(p),p.xyz]));
  const missing=base.filter(p=>!next.has(key(p))).length;
  const present=base.filter(p=>next.has(key(p)));
  const differing=present.filter(p=>p.xyz[0]!==next.get(key(p))[0]||p.xyz[1]!==next.get(key(p))[1]).length;
  const dims=present.filter(p=>p.xyz.length!==next.get(key(p)).length).length;
  const maxHeightDifference=Math.max(0,...present.map(p=>Math.abs((p.xyz[2]??0)-(next.get(key(p))[2]??0))));
  const z=present.filter(p=>(p.xyz[2]??0)!==(next.get(key(p))[2]??0)).length;
  return {site:sites[Math.floor(index/3)].key,view:index%3,baseline:base.length,candidate:trial.length,missing,differing_xy:differing,different_dimension:dims,different_z:z,max_z_delta_m:maxHeightDifference,order_equal:base.map(key).join()===trial.map(key).join()};
});
writeFileSync(out+'head-continuity.json',JSON.stringify(compared,null,2));
console.table(compared);
assert.ok(compared.every(r=>r.baseline===r.candidate&&!r.missing&&!r.differing_xy));
