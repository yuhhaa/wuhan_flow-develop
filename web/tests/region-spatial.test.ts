import { expect,it } from 'vitest';
import fs from 'node:fs';
import type { RegionFeature, Roads, TripSegment } from '../src/contracts';
import { createRegionMatcher } from '../src/map/RegionMembership';
import { assignRegions } from '../src/map/geography';
import { ConfigurationProvider, type Configuration } from '../src/datasets/configuration';
import { manifest } from '../src/providers/DemoDataProvider';
import { corridorSchedules } from '../src/demo/CorridorSchedule';
import { buildGraph, type RoutingNetwork } from '../src/demo/DemoOdSchedule';

const feature=(code:string,geometry:RegionFeature['geometry'],extra={})=>({type:'Feature' as const,properties:{code,name:code,alias:[],type:'analysis',parent_code:code,verification:'pending' as const,source_version:'test-v1',...extra},geometry});
const area=feature('area',{type:'Polygon',coordinates:[[[114,30],[114.01,30],[114.01,30.01],[114,30.01],[114,30]]]});
const corridor=feature('corridor',{type:'MultiLineString',coordinates:[[[114,30.02],[114.01,30.02]],[[114.04,30.02],[114.05,30.02]]]},{semantic_type:'corridor',corridor_half_width_m:30});
it('uses full path intersections, respects holes and does not connect independent corridor parts',()=>{
 const hole=feature('hole',{type:'Polygon',coordinates:[[[114,30],[114.02,30],[114.02,30.02],[114,30.02],[114,30]],[[114.005,30.005],[114.015,30.005],[114.015,30.015],[114.005,30.015],[114.005,30.005]]]});
 const match=createRegionMatcher([area,corridor,hole]);
 expect(match([[113.99,30.004],[114.03,30.004]])).toContain('area');
 expect(match([[114.008,30.008],[114.012,30.012]])).not.toContain('hole');
 expect(match([[113.99,30.02],[114.02,30.02]])).toContain('corridor');
 expect(match([[114.02,30.02],[114.03,30.02]])).not.toContain('corridor');
 expect(match([[114.001,30.0202],[114.009,30.0202]])).toContain('corridor');
 expect(match([[114.001,30.021],[114.009,30.021]])).not.toContain('corridor');
});
it('distinguishes no coverage, zero records in a time window, and attribute-empty results',async()=>{
 const s:TripSegment={render_id:'synthetic',vehicle_token:'synthetic',edge_id:'source',region_ids:[],start:100,end:200,path:[[114.001,30.02],[114.009,30.02]],timestamps:[100,200],energy:'fuel',vehicle_class:'heavy',operation:'Cruise',operation_mode_raw:null,operation_match_status:'not_checked',acceleration_mps2:null,speed:30,event_time:100};
 const segments=assignRegions([s],[corridor]);
 expect(segments[0].region_ids).toEqual(['corridor']);
 const config={manifest:{...manifest,coverage:{start:0,end:600}},segments,regions:[corridor],regionVersion:'v1',warnings:[]} as unknown as Configuration;
 const provider=new ConfigurationProvider(config),filter={regions:['corridor'],start:0,end:600,energies:['fuel'] as const,classes:['heavy'] as const,operations:['Cruise'] as const};
 const q={...filter,energies:[...filter.energies],classes:[...filter.classes],operations:[...filter.operations]};
 expect((await provider.query(q,'covered')).selection_state).toBe('covered');
 const emptyTime=await provider.query({...q,start:300,end:600},'time');expect(emptyTime.selection_state).toBe('zero_time');expect(emptyTime.stats.vehicles.value).toBe(0);
 const filtered=await provider.query({...q,energies:['electric']},'attribute');expect(filtered.selection_state).toBe('filtered_empty');expect(filtered.stats.vehicles.value).toBe(0);
 const missing=await provider.query({...q,regions:['unknown']},'space');expect(missing.selection_state).toBe('no_coverage');expect(missing.stats.vehicles.value).toBeNull();
});
it('builds actual loaded bridge/tunnel round trips with independent legal returns',()=>{
 const read=(f:string)=>JSON.parse(fs.readFileSync(`public/geo/${f}`,'utf8'));
 const base=read('demo-network.json'),areas=read('demo-region-networks.json');
 const network:RoutingNetwork={...base,ways:[...new Map([base,...areas.map((a:{network:RoutingNetwork})=>a.network)].flatMap(n=>n.ways).map(w=>[w.id,w])).values()] as RoutingNetwork['ways'],restrictions:[base,...areas.map((a:{network:RoutingNetwork})=>a.network)].flatMap(n=>n.restrictions)};
 const roads:Roads={type:'FeatureCollection',features:[...new Map([...read('roads.geojson').features,...read('demo-region-roads.geojson').features].map(r=>[r.properties.edge_id,r])).values()] as Roads['features']};
 const schedules=corridorSchedules(network,roads),graph=buildGraph(network,roads);
 expect(schedules.filter(s=>s.schedule).length).toBeGreaterThanOrEqual(1);
 for(const s of schedules){if(!s.schedule)continue;
  expect(s.schedule.vehicles.length).toBeGreaterThan(0);
  for(const v of s.schedule.vehicles){
   expect(v.outbound.some(a=>{const w=network.ways.find(w=>w.id===a.way)!;return w.tags.bridge==='yes'||w.tags.tunnel==='yes';})).toBe(true);
   const path=[...v.outbound,...v.inbound];
   expect(path.every((a,i)=>!i||path[i-1].to===a.from&&graph.allowed(path[i-1],a))).toBe(true);
   expect(path.at(-1)!.to).toBe(path[0].from);
  }
 }
},120000);
