import type { RoutingNetwork } from '../demo/DemoOdSchedule';
import type { RegionFeature, TripSegment } from '../contracts';
import { boundsOf, type Bounds } from './geography';

/** A selector can contain many disconnected bridges across Wuhan. Frame one
 * complete loaded connected corridor with activity rather than a city-wide box.
 * This is camera-only: the selected group, geometry and statistics stay intact. */
export function corridorScores(segments:TripSegment[],selected:string[],time:number){
  const scores=new Map<string,number>();
  for(const s of segments){if(!s.trip_id||!selected.some(code=>s.region_ids.includes(code)))continue;
    const id=s.edge_id.replace(/-(forward|reverse)$/,'');
    scores.set(id,(scores.get(id)||0)+(s.start<=time&&s.end>time?100000:1));
  }
  return scores;
}
export function corridorFocusBounds(regions:RegionFeature[],selected:string[],network:RoutingNetwork|undefined,segments:TripSegment[],time:number,scores=corridorScores(segments,selected,time)):Bounds|null{
  if(!network)return null;
  const source=new Set(regions.filter(r=>selected.includes(r.properties.code)).flatMap(r=>r.properties.source_way_ids||[]));
  const ways=network.ways.filter(w=>source.has(w.id));
  if(!ways.length)return null;
  const seed=ways.slice().sort((a,b)=>(scores.get(b.id)||0)-(scores.get(a.id)||0)||b.nodes.length-a.nodes.length)[0];
  const nodes=new Map<string,typeof ways>();
  for(const w of ways)for(const n of w.nodes){const list=nodes.get(n)||[];list.push(w);nodes.set(n,list);}
  const component=new Map([[seed.id,seed]]),queue=[seed];
  while(queue.length){const w=queue.pop()!;for(const node of w.nodes)for(const next of nodes.get(node)||[]){if(component.has(next.id))continue;component.set(next.id,next);queue.push(next);}}
  const bounds=boundsOf([...component.values()].flatMap(w=>w.coordinates));
  if(!bounds)return null;
  return [bounds[0]-.0015,bounds[1]-.0015,bounds[2]+.0015,bounds[3]+.0015];
}
