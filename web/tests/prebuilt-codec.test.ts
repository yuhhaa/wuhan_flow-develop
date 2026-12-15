import fs from 'node:fs';
import { expect, it } from 'vitest';
import { generateDailyPair, defaultDailyInput, dailyMetrics } from '../src/simulation/daily';
import { decodeIndex, decodeWindow, decodeIndependentWindow, encodeIndex, encodeWindow, windowActivityIndex } from '../src/simulation/prebuiltCodec';
import { stateAt } from '../src/demo/DemoOdSchedule';
import { odConfiguration } from '../src/demo/DemoOdDataProvider';
import { configurationFilter } from '../src/datasets/configuration';
import type { Roads } from '../src/contracts';
const read = (file:string)=>JSON.parse(fs.readFileSync('public/geo/'+file,'utf8'));
it('preserves full-day business totals and continuous stable vehicles across playback windows',()=>{
  const roads:Roads={type:'FeatureCollection',features:[...new Map([...read('roads.geojson').features,...read('demo-region-roads.geojson').features].map(r=>[r.properties.edge_id,r])).values()] as Roads['features']};
  const regions=read('regions.geojson').features;
  const pair=generateDailyPair(read('demo-network.json'),roads,read('demo-region-networks.json'),regions,{...defaultDailyInput,fleet:24});
  const source=pair.policy,packed=encodeIndex(source),index=decodeIndex(packed);
  const filter=configurationFilter(odConfiguration(source,regions));
  const original=dailyMetrics(source,filter),restored=dailyMetrics(index,filter);
  expect(restored.vehicles).toBe(original.vehicles);
  expect(restored.completed).toBe(original.completed);
  expect(restored.passages).toBe(original.passages);
  expect(restored.distanceKm).toBeCloseTo(original.distanceKm,7);
  for(const time of [0,3599.9,3600,28860,86399]){
    const start=Math.floor(time/3600)*3600;
    const replay=decodeWindow(encodeWindow(source,start,start+3600),index);
    const standalone=encodeWindow(source,start,start+3600);
    standalone.activity=windowActivityIndex(packed,standalone);
    const independent=decodeIndependentWindow(standalone);
    expect(standalone.activity.scope).toEqual({kind:'window',start,end:start+3600});
    expect(independent.daily!.demands).toEqual([]);
    expect(independent.daily!.trips).toEqual([]);
    expect(independent.daily!.input).toEqual(source.daily!.input);
    expect(independent.daily!.originMs).toEqual(source.daily!.originMs);
    expect(independent.segments.length).toBeLessThan(index.segments.length);
    expect(replay.vehicles.map(v=>v.id)).toEqual(source.vehicles.map(v=>v.id));
    for(const vehicle of replay.vehicles){
      const a=stateAt(vehicle,time)!,b=stateAt(source.vehicles.find(v=>v.id===vehicle.id)!,time)!;
      expect(a.phase).toBe(b.phase);
      expect(a.position[0]).toBeCloseTo(b.position[0],7);
      expect(a.position[1]).toBeCloseTo(b.position[1],7);
      expect(a.speed).toBeCloseTo(b.speed,7);
      const c=stateAt(independent.vehicles.find(v=>v.id===vehicle.id)!,time)!;
      expect(c.phase).toBe(b.phase);
      expect(c.position[0]).toBeCloseTo(b.position[0],7);
      expect(c.position[1]).toBeCloseTo(b.position[1],7);
      expect(c.speed).toBeCloseTo(b.speed,7);
    }
  }
});
