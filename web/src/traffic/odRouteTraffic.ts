import type { OdAggregateGroup } from '../od/contracts';
import { lengthInterpolatedTimes } from '../od/aggregate';
import { positionAt } from './engine';
import { stableRank, type ZoomParticle } from './zoomTraffic';
/** Moving statistical symbols, not historical vehicles. One group has a fixed
 * conserved count for its bucket. Repeated visual traversals never add events. */
export function odAggregateFrame(groups:OdAggregateGroup[],time:number,zoom:number,weight:number){
  const live=groups.filter(g=>time>=g.bucketStart&&time<g.bucketEnd);
  const target=Math.max(1,Math.round(weight*(zoom<14.5?1:zoom<16?0.75:0.5)));
  const budget=800;
  const effective=Math.max(target,Math.ceil(live.reduce((n,g)=>n+g.count,0)/Math.max(1,budget-live.length)));
  const heads:ZoomParticle[]=[];
  for(const g of live){
    const number=Math.ceil(g.count/effective);
    for(let i=0;i<number;i++){
      const id=`${g.id}:weighted-symbol:${i}`;
      const duration=Math.max(8,g.estimatedTraversalSeconds);
      const raw=(time-g.bucketStart)/duration+stableRank(id);
      const progress=raw-Math.floor(raw),start=time-progress*duration,end=start+duration;
      const p:ZoomParticle={id,edgeId:g.arcId,path:g.path,timestamps:lengthInterpolatedTimes(g.path,start,end),start,end,
        weight:Math.min(effective,g.count-i*effective),energy:'unknown',operation:'unknown',vehicleClass:'unknown',speed:g.estimatedSpeedKmh,
        alpha:1,pathId:g.arcId};
      p.position=positionAt(p,time);heads.push(p);
    }
  }
  return {heads,represented:live.reduce((n,g)=>n+g.count,0),mode:zoom<14.5?'方向道路聚合':zoom<16?'混合聚合':'细览聚合'};
}
