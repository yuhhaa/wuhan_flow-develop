import { describe,it,expect } from 'vitest';
import { createOdPreviewConfiguration,OdRoutePreviewProvider,isOdRoutePreview } from '../src/providers/OdRoutePreviewProvider';
import type { OdAggregateGroup } from '../src/od/contracts';
import { odAggregateFrame } from '../src/traffic/odRouteTraffic';
import { shanghaiOrigin } from '../src/od/aggregate';
import type { RegionFeature } from '../src/contracts';
const group:OdAggregateGroup={id:'od-road-bucket:2025-01-15:28800:osm-test:0',edgeId:'osm-test',arcId:'osm-test:0',direction:'forward',date:'2025-01-15',bucketStart:28800,bucketEnd:29100,
  path:[[114.29,30.58],[114.291,30.58],[114.295,30.58]],count:7,distinctContributors:7,estimatedTraversalSeconds:60,estimatedSpeedKmh:30,energy:'unknown',vehicleClass:'unknown',operation:'unknown',regionIds:[],geometrySource:'routed_from_candidate_od'};
const config=(regions:RegionFeature[]=[],groups=[group])=>createOdPreviewConfiguration({datasetId:'od_route_synthetic_validation_v1',date:'2025-01-15',timeOriginMs:shanghaiOrigin('2025-01-15'),networkVersion:'public-osm-test',version:'fixed-safe-test-v1',groups,coverage:{start:28800,end:32400},warnings:['synthetic test'],summary:{candidateCount:7,qualityPassedCount:7,successfulRouteCount:7,failedRouteCount:0,roadPassageCount:7,aggregateGroupCount:1},suppressedRoadPassages:0,suppressedGroups:0},regions);
const filter={regions:[],start:28800,end:32400,energies:['unknown' as const],classes:['unknown' as const],operations:['unknown' as const]};
describe('safe candidate OD provider',()=>{
  it('rejects config copies and arbitrary source labels',()=>{
    const c=config();expect(isOdRoutePreview(c)).toBe(true);expect(isOdRoutePreview({...c})).toBe(false);
    expect(()=>new OdRoutePreviewProvider({...c})).toThrow(/未登记/);
  });
  it('uses weighted road events, never invents vehicle identities or observed speeds',async()=>{
    const s=await new OdRoutePreviewProvider(config()).query(filter,'q');
    expect(s.stats.passages.value).toBe(7);expect(s.stats.segments.value).toBe(1);expect(s.stats.vehicles.value).toBeNull();expect(s.stats.meanSpeed.value).toBeNull();
    expect(s.odCandidateMetrics?.inputCandidates).toBe(7);expect(s.stats.trend[96]).toBe(7);
    expect(JSON.stringify(s)).not.toMatch(/departureObserved|arrivalObserved|privacyVehicleGroup|candidateId|SYNTHETIC-OD-VALIDATION-/);
  });
  it('unknown does not match an invented electric vehicle attribute',async()=>{
    const s=await new OdRoutePreviewProvider(config()).query({...filter,energies:['electric']},'q');
    expect(s.stats.passages.value).toBe(0);expect(s.odAggregateGroups).toEqual([]);expect(s.status).toBe('empty');
  });
  it('does not distribute coarse groups into arbitrary partial-time queries',async()=>{
    await expect(new OdRoutePreviewProvider(config()).query({...filter,start:28801},'q')).rejects.toThrow(/完整5分钟/);
  });
  it('keeps input and routing totals separate from zero current-window results',async()=>{
    const s=await new OdRoutePreviewProvider(config()).query({...filter,start:30000},'q');
    expect(s.odCandidateMetrics?.routedTrips).toBe(7);expect(s.odCandidateMetrics?.roadPassages).toBe(0);
  });
  it('preserves group weight at different LOD and display ratios',()=>{
    for(const z of [12,15,17])for(const w of [1,3,12]){
      const frame=odAggregateFrame([group],28820,z,w);
      expect(frame.heads.reduce((n,p)=>n+p.weight,0)).toBe(7);expect(frame.represented).toBe(7);
    }
  });
  it('moves within the same bucket and reproduces the same paused instant',()=>{
    const a=odAggregateFrame([group],28820,14,10).heads[0];
    const b=odAggregateFrame([group],28825,14,10).heads[0];
    expect(a.id).toBe(b.id);expect(a.position).not.toEqual(b.position);
    expect(odAggregateFrame([group],28820,14,10).heads[0]).toEqual(a);
    expect(a.position![1]).toBe(30.58);expect(a.position![0]).toBeGreaterThanOrEqual(114.29);expect(a.position![0]).toBeLessThanOrEqual(114.295);
  });
  it('has finite bucket lifetime and no point outside the available interval',()=>{
    expect(odAggregateFrame([group],28799,14,3).heads).toEqual([]);
    expect(odAggregateFrame([group],29100,14,3).heads).toEqual([]);
  });
  it('matches bridge source-way identity independently of directional suffix',()=>{
    const region:RegionFeature={type:'Feature',geometry:{type:'LineString',coordinates:group.path},properties:{code:'SD-01',name:'synthetic corridor',alias:[],type:'corridor',source_version:'synthetic-test',verification:'pending',parent_code:'',semantic_type:'corridor',source_way_ids:['123']}};
    const c=config([region],[{...group,edgeId:'osm-123-forward'}]);
    expect(c.segments[0].region_ids).toContain('SD-01');
    const wrong=config([region],[{...group,edgeId:'osm-999-forward'}]);
    expect(wrong.segments[0].region_ids).not.toContain('SD-01');
  });
});
