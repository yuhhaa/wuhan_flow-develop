import type { Roads, RegionFeature } from '../contracts';
import { buildGraph, generateSchedule, route, type Arc, type RoutingNetwork } from './DemoOdSchedule';

const namedControl=/长江大桥|长江二桥|江汉桥|江汉一桥/;
/** Candidates must actually traverse a loaded bridge/tunnel way. The return is
 * independently routed on the directed graph; unsupported corridors stay absent. */
export function corridorSchedules(network:RoutingNetwork,roads:Roads,regions:RegionFeature[]=[]){
  const graph=buildGraph(network,roads),result=[];
  for(const code of ['SD-01','SD-02']){
    const definition=regions.find(r=>r.properties.code===code);
    const allowed=definition ? new Set(definition.properties.source_way_ids||[]) : null;
    const candidates=network.ways.filter(w=>{
      if(allowed)return allowed.has(w.id);
      // Legacy generation without a region argument uses the same acquired
      // metropolitan road classes, never service tunnels or remote flyovers.
      if(!['motorway','trunk','primary','secondary','tertiary'].includes((w.tags.highway||'').replace(/_link$/,''))||!w.coordinates.some(p=>p[0]>=114.16&&p[0]<=114.55&&p[1]>=30.43&&p[1]<=30.72))return false;
      const named=namedControl.test([w.tags.name,w.tags['name:zh'],w.tags['bridge:name'],w.tags.alt_name].join(';'));
      return code==='SD-01' ?w.tags.tunnel==='yes'||w.tags.bridge==='yes'&&named:w.tags.bridge==='yes'&&!named;
    });
    const pairs:{outbound:Arc[];inbound:Arc[]}[]=[];
    for(const way of candidates.sort((a,b)=>b.coordinates.length-a.coordinates.length)){
      for(const reverse of [false,true]){
        const arcs=graph.arcs.filter(a=>a.way===way.id&&a.reverse===reverse);
        if(!arcs.length)continue;
        const outbound=route(graph,reverse?way.nodes.at(-1)!:way.nodes[0],reverse?way.nodes[0]:way.nodes.at(-1)!);
        if(!outbound?.some(a=>a.way===way.id)||outbound.reduce((n,a)=>n+a.meters,0)<90)continue;
        const inbound=route(graph,outbound.at(-1)!.to,outbound[0].from,outbound.at(-1));
        if(!inbound||!graph.allowed(inbound.at(-1),outbound[0]))continue;
        if(pairs.some(p=>p.outbound[0].way===outbound[0].way))continue;
        pairs.push({outbound,inbound});break;
      }
      if(pairs.length>=3)break;
    }
    if(!pairs.length){result.push({code,schedule:null,reason:'已加载桥隧没有可验证的独立有向返程'});continue;}
    const schedule=generateSchedule(network,roads,20261019+(code==='SD-01'?1:2),1800,true,{
      bbox:[113,29,116,32],fleet:pairs.length*8,pairs:pairs.length,prefix:`SYN-${code}`,fixedPairs:pairs,
    });
    schedule.vehicles.forEach(v=>v.demoRegions=[code]);
    result.push({code,schedule,reason:''});
  }
  return result;
}
