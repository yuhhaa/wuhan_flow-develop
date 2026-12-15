import { expect, it } from 'vitest';
import { regionActivity } from '../src/analytics/regionActivity';
import { structuralRoads } from '../src/map/StructuralRoads';
import type { QueryFilter, RegionFeature, Roads, TripSegment } from '../src/contracts';
const region:RegionFeature={type:'Feature',properties:{code:'test',name:'夹具',alias:[],parent_code:'test',type:'test',source_version:'fixture',verification:'pending'},geometry:{type:'Polygon',coordinates:[[[114,30],[114.01,30],[114.01,30.01],[114,30.01],[114,30]]]}};
const s:TripSegment={render_id:'a',vehicle_token:'SYN-1',edge_id:'road',region_ids:['test'],path:[[113.99,30.005],[114.02,30.005]],timestamps:[0,300],start:0,end:300,energy:'fuel',vehicle_class:'light',operation:'Cruise',operation_mode_raw:null,operation_match_status:'not_checked',acceleration_mps2:null,speed:30,event_time:0};
const filter:QueryFilter={regions:['test'],start:0,end:300,energies:['fuel'],classes:['light'],operations:['Cruise']};
it('calculates only in-area distance/time without mutating the crossing trip or its identity',()=>{
 const before=structuredClone(s),a=regionActivity([s],[region],filter)!;
 expect(a.movingSeconds).toBeCloseTo(100,5);expect(a.distanceKm).toBeGreaterThan(.9);expect(a.distanceKm).toBeLessThan(1.1);expect(s).toEqual(before);
});
it('union intersections count overlapping selected areas once and preserve holes',()=>{
 const duplicate={...region,properties:{...region.properties,code:'other'}};
 expect(regionActivity([s],[region,duplicate],{...filter,regions:['test','other']})).toEqual(regionActivity([s],[region],filter));
 const hole=structuredClone(region);if(hole.geometry.type==='Polygon')hole.geometry.coordinates.push([[114.002,30.002],[114.008,30.002],[114.008,30.008],[114.002,30.008],[114.002,30.002]]);
 expect(regionActivity([s],[hole],filter)!.movingSeconds).toBeCloseTo(40,5);
});
it('full-world road geometry retains both outside endpoints with no analysis clip',()=>{
 const roads:Roads={type:'FeatureCollection',features:[{type:'Feature',properties:{edge_id:'road',name:'fixture',highway:'primary',oneway:'no',length:3000,region_ids:[]},geometry:{type:'LineString',coordinates:s.path}}]};
 const world=structuralRoads(roads,[],[]);expect(world.features[0].geometry.coordinates).toEqual(s.path);
});
