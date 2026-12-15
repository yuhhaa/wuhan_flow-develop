import { describe, expect, it } from 'vitest';
import { zoomTraffic, type ZoomParticle } from '../src/traffic/zoomTraffic';
import { positionAt } from '../src/traffic/engine';

const vehicle=(id:string,edgeId='road:f'):ZoomParticle=>({
  id,edgeId,pathId:`${id}-trip`,weight:1,energy:'fuel',operation:'Cruise',speed:30,
  start:28800,end:29100,
  path:[[114.29,30.59],[114.291,30.59],[114.291,30.592]],
  timestamps:[28800,28890,29100],
});
const frame=(p:ZoomParticle[],time:number)=>zoomTraffic(p,13,time,4,'daily','query');

describe('overview continuous frame positions',()=>{
  it('publishes three different road positions within one statistical bucket',()=>{
    const p=[vehicle('a'),vehicle('b')];
    const frames=[28860,28890,28920].map(t=>frame(p,t));
    expect(new Set(frames.map(f=>f.heads[0].id)).size).toBe(1);
    expect(new Set(frames.map(f=>f.heads[0].bucket)).size).toBe(1);
    expect(new Set(frames.map(f=>JSON.stringify(f.heads[0].position))).size).toBe(3);
    frames.forEach((f,i)=>{
      expect(f.heads[0].position).toEqual(positionAt(p[0],[28860,28890,28920][i]));
      expect(f.represented).toBe(2);
      expect(f.heads[0].weight).toBe(2);
    });
  });
  it('retains representative identity through connected roads and speed modes',()=>{
    const p=vehicle('a'),first=frame([p],28860).heads[0];
    const next={...p,edgeId:'connected:f',operation:'Decel' as const};
    expect(frame([next],28920).heads[0].id).toBe(first.id);
    // A replacement member must receive its own identity, never inherit a road ID.
    expect(frame([vehicle('b')],28920).heads[0].id).not.toBe(first.id);
  });
  it('keeps opposite directed roads separate and never averages their positions',()=>{
    const a=vehicle('a'),b={...vehicle('b','road:r'),path:[...a.path].reverse()};
    const f=frame([a,b],28860);
    expect(f.heads).toHaveLength(2);
    expect(f.heads.map(h=>h.position)).toEqual([positionAt(a,28860),positionAt(b,28860)]);
  });
  it('keeps parked points stationary and seeking reproducible without changing totals',()=>{
    const p=vehicle('parked');p.path=p.path.map(()=>[114.29,30.59]);p.speed=0;
    const a=frame([p],28860),b=frame([p],28920);
    expect(a.heads[0].position).toEqual(b.heads[0].position);
    expect(frame([p],28860)).toEqual(a);
    for(const z of [12,15,17])expect(zoomTraffic([p],z,28860,4,'daily','query').represented).toBe(1);
  });
});
