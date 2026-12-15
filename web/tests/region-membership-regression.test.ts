import fs from 'node:fs';
import { expect, it } from 'vitest';
import type { RegionFeature, Roads, TripSegment } from '../src/contracts';
import { createRegionMatcher } from '../src/map/RegionMembership';
import { assignRegions } from '../src/map/geography';
import { corridorSchedules } from '../src/demo/CorridorSchedule';
import type { RoutingNetwork } from '../src/demo/DemoOdSchedule';

const region=(code:string, geometry:RegionFeature['geometry'], extra={}) => ({type:'Feature' as const,
  properties:{code,name:code,alias:[],type:'analysis',parent_code:code,verification:'pending' as const,source_version:'regression-v1',...extra},geometry});
const origin=[114.3,30.6];
const x=111195*Math.cos(30.6*Math.PI/180), y=111195;
const point=(east:number,north:number)=>[origin[0]+east/x,origin[1]+north/y];
const read=(file:string)=>JSON.parse(fs.readFileSync(`public/geo/${file}`,'utf8'));

it('uses the configured corridor half-width at 30 m, including sparse crossing paths',()=>{
  const control=region('line',{type:'LineString',coordinates:[point(-200,0),point(200,0)]},{semantic_type:'corridor',corridor_half_width_m:30});
  const match=createRegionMatcher([control]);
  expect(match([point(-150,29.99),point(150,29.99)])).toEqual(['line']);
  expect(match([point(-150,30.01),point(150,30.01)])).toEqual([]);
  expect(match([point(0,-500),point(0,500)])).toEqual(['line']);
  expect(match([point(240,-500),point(240,500)])).toEqual([]);
  expect(match([point(225,0)])).toEqual(['line']);
  expect(match([point(235,0)])).toEqual([]);
});

it('keeps multipolygon holes, disjoint islands and each multiline part independent',()=>{
  const ring=(a:number,b:number,c:number,d:number)=>[point(a,b),point(c,b),point(c,d),point(a,d),point(a,b)];
  const islands=region('islands',{type:'MultiPolygon',coordinates:[[ring(0,0,100,100),ring(20,20,80,80)],[ring(300,0,400,100)]]});
  const parts=region('parts',{type:'MultiLineString',coordinates:[[point(0,200),point(100,200)],[point(300,200),point(400,200)]]},{semantic_type:'corridor',corridor_half_width_m:30});
  const match=createRegionMatcher([islands,parts]);
  expect(match([point(30,30),point(70,70)])).toEqual([]);
  expect(match([point(150,40),point(250,60)])).toEqual([]);
  expect(match([point(10,10),point(15,15)])).toEqual(['islands']);
  expect(match([point(200,150),point(200,250)])).toEqual([]);
  expect(match([point(350,-50),point(350,150)])).toEqual(['islands']);
});

it('replaces stale fleet labels with geometry membership and deduplicates multiple selected regions',()=>{
  const a=region('A',{type:'Polygon',coordinates:[[point(-100,-100),point(100,-100),point(100,100),point(-100,100),point(-100,-100)]]});
  const b=region('B',{type:'LineString',coordinates:[point(-100,0),point(100,0)]},{semantic_type:'corridor'});
  const missing=region('old-label',{type:'Point',coordinates:point(0,0)},{semantic_type:'area_missing'});
  const segment={render_id:'SYN-test',region_ids:['old-label'],path:[point(-200,0),point(200,0)]} as TripSegment;
  const [assigned]=assignRegions([segment],[a,b,missing]);
  expect(assigned.region_ids).toEqual(['A','B']);
  expect(segment.region_ids).toEqual(['old-label']);
  expect(new Set(assigned.region_ids).size).toBe(2);
});

it('each dedicated SD template actually intersects that SD source collection',()=>{
  const base=read('demo-network.json'), areas=read('demo-region-networks.json');
  const networks:RoutingNetwork[]=[base,...areas.map((a:{network:RoutingNetwork})=>a.network)];
  const network:RoutingNetwork={...base,ways:[...new Map(networks.flatMap(n=>n.ways).map(w=>[w.id,w])).values()],restrictions:networks.flatMap(n=>n.restrictions)};
  const roads:Roads={type:'FeatureCollection',features:[...new Map([...read('roads.geojson').features,...read('demo-region-roads.geojson').features].map(r=>[r.properties.edge_id,r])).values()] as Roads['features']};
  const controls:RegionFeature[]=read('regions.geojson').features.filter((r:RegionFeature)=>r.properties.code.startsWith('SD-'));
  const match=createRegionMatcher(controls);
  for(const definitions of [[],controls])for(const s of corridorSchedules(network,roads,definitions)){
    if(!s.schedule)continue;
    expect(s.schedule.vehicles.length).toBeGreaterThan(0);
    for(const vehicle of s.schedule.vehicles){
      const path=[vehicle.outbound[0].a,...vehicle.outbound.map(a=>a.b)];
      const ways=[...new Set(vehicle.outbound.map(a=>a.way))].map(id=>({id,tags:network.ways.find(w=>w.id===id)?.tags}));
      expect(match(path),`${s.code}: ${vehicle.id} dedicated source route ${JSON.stringify(ways)}`).toContain(s.code);
    }
  }
},120000);

it('compiles actual source controls once and checks a bounded road sample without inventing membership',()=>{
  const controls:RegionFeature[]=read('regions.geojson').features;
  const sourcePaths:number[][][]=read('demo-region-roads.geojson').features.slice(0,2000).map((r:Roads['features'][number])=>r.geometry.coordinates);
  const start=performance.now(), match=createRegionMatcher(controls), compiled=performance.now();
  const results=sourcePaths.map(match), end=performance.now();
  const known=new Set(controls.map(r=>r.properties.code));
  expect(results.every(ids=>ids.every(id=>known.has(id)))).toBe(true);
  expect(results.some(ids=>ids.includes('SD-01')||ids.includes('SD-02'))).toBe(true);
  console.info(JSON.stringify({regionMatcherPerformance:{regions:controls.length,sourcePaths:sourcePaths.length,compileMs:compiled-start,matchMs:end-compiled,nature:'node source-geometry sample; not browser frame rate'}}));
},30000);
