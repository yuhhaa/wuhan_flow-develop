import { positionAt, type Particle } from "./engine";
export const stableRank = (id: string) => {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++)
    hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
  return (hash >>> 0) / 4294967296;
};
export function zoomBlend(zoom: number) {
  const t = Math.max(0, Math.min(1, (zoom - 14.2) / 2));
  return t * t * (3 - 2 * t);
}
export interface ZoomParticle extends Particle {
  vehicleId?: string;
  edgeId?: string;
  vehicleClass?: string;
  bucket?: number;
  datasetId?: string;
  queryId?: string;
  pathId?: string;
  representativeId?: string;
  /** Frame position in geographic coordinates, independent of the statistics bucket. */
  position?: number[];
}
export interface TrafficViewport {
  /** Drawable map area; affects rendering budgets only, never activity totals. */
  pixelArea?: number;
  previous?: ReadonlySet<string>;
}
/** Group only on an existing directed road segment, use a deterministic member's
 * moving position rather than a centroid. All members retain their own clock. */
export function zoomTraffic(
  particles: ZoomParticle[],
  zoom: number,
  time: number,
  maxWeight: number,
  datasetId: string,
  queryId: string,
  viewport: TrafficViewport = {},
) {
  const blend = zoomBlend(zoom),
    groups = new Map<string, ZoomParticle[]>();
  for (const p of particles) {
    if ((p.alpha ?? 1) <= 0) continue;
    // Keep directed traffic and mode colours separate. A group key is not a
    // rendered identity: the representative keeps its ID across connected roads.
    const key = [p.edgeId || p.id, p.operation, p.energy, p.vehicleClass].join(
      "|",
    );
    const list = groups.get(key) || [];
    list.push(p);
    groups.set(key, list);
  }
  const aggregate: ZoomParticle[] = [];
  for (const members of groups.values()) {
    members.sort((a, b) => a.id.localeCompare(b.id));
    const size=Math.max(1,maxWeight);
    const anchors=members.filter(p=>viewport.previous?.has('agg:'+p.id)).slice(0,Math.ceil(members.length/size));
    const anchored=new Set(anchors);
    const others=members.filter(p=>!anchored.has(p));
    let next=0;
    for (let i = 0; i < members.length; i += size) {
      const anchor=anchors[i/size] ?? others[next++];
      const part=[anchor,...others.slice(next,next+size-1)];
      next+=part.length-1;
      aggregate.push({
        ...part[0],
        id: `agg:${part[0].id}`,
        representativeId: part[0].id,
        position: positionAt(part[0], time),
        weight: part.reduce((s, p) => s + p.weight, 0),
        alpha: (1 - blend) * (part[0].alpha ?? 1),
        bucket: Math.floor(time / 300) * 300,
        datasetId,
        queryId,
      });
    }
  }
  const area = Math.max(
    240000,
    Math.min(3840000, viewport.pixelArea || 1440 * 900),
  );
  const overviewBudget = Math.round(Math.max(96, Math.min(520, area / 3800)));
  const detailBudget = Math.round(Math.max(40, Math.min(160, area / 10500)));
  // Quiet vehicles stay in the activity set. Rendering prioritizes moving
  // vehicles so endpoints do not consume the whole detail-view budget.
  const moving = particles.filter((p) => (p.alpha ?? 1)>0 && p.speed > 0.5);
  const parked = particles.filter((p) => (p.alpha ?? 1)>0 && p.speed <= 0.5);
  const sample = Math.min(0.95, detailBudget / Math.max(1, moving.length));
  const ranked = (a: ZoomParticle, b: ZoomParticle) =>
    Number(viewport.previous?.has(b.id) ?? false)-Number(viewport.previous?.has(a.id) ?? false) || stableRank(a.id) - stableRank(b.id);
  const chosen = moving.slice().sort(ranked).slice(0, detailBudget);
  const parkedBudget = Math.min(
    Math.ceil(detailBudget * 0.12),
    Math.max(1, Math.ceil(parked.length * 0.22)),
  );
  chosen.push(...parked.slice().sort(ranked).slice(0, parkedBudget));
  // A viewport-sized budget is a drawing limit. Every selected representative
  // remains at its own road position; unrendered groups are never reassigned to
  // unrelated roads or counted as additional vehicles.
  const movingAggregate = aggregate.filter((p) => p.speed > 0.5).sort(ranked);
  const parkedAggregate = aggregate.filter((p) => p.speed <= 0.5).sort(ranked);
  const selectedAggregate = movingAggregate.slice(0, overviewBudget);
  selectedAggregate.push(
    ...parkedAggregate.slice(
      0,
      Math.min(
        Math.ceil(overviewBudget * 0.18),
        Math.max(0, overviewBudget - selectedAggregate.length),
      ),
    ),
  );
  const selectedIds = new Set(selectedAggregate.map((p) => p.id));
  const displayedAggregate = aggregate.filter((p) => selectedIds.has(p.id));
  const individual = chosen.map((p) => ({
    ...p,
    position: positionAt(p, time),
    alpha: (p.alpha ?? 1) * blend,
    weight: 1,
  }));
  return {
    heads: [...displayedAggregate, ...individual].filter(
      (p) => (p.alpha ?? 1) > 0.002,
    ),
    represented: particles.reduce((s, p) => s + p.weight, 0),
    blend,
    sample,
    overviewBudget,
    detailBudget,
    moving: moving.length,
    mode: zoom < 14.2 ? "高空聚合" : zoom < 16.2 ? "片区混合" : "街区代表轨迹",
  };
}
/** Smooth membership hand-offs within the viewport budget. Retiring symbols
 * follow their own vehicle's current position until transparent. A seek or
 * a missing source vehicle discards history immediately. */
export function headTransitions() {
  let previous=new Map<string,ZoomParticle>(), lastTime=NaN;
  return (heads:ZoomParticle[],vehicles:ZoomParticle[],time:number,speed:number,playing:boolean)=>{
    const step=(time-lastTime)/Math.max(1,speed);
    const direct=!playing || !Number.isFinite(step) || step<0 || step>0.75;
    lastTime=time;
    const draw=new Map<string,ZoomParticle>();
    for(const head of heads){
      const target=head.alpha ?? 1;
      const prior=previous.get(head.id)?.alpha ?? 0;
      draw.set(head.id,{...head,alpha:direct?target:Math.min(target,prior+step/0.22)});
    }
    if(!direct){
      const byId=new Map(vehicles.map(p=>[p.id,p]));
      for(const [id,old] of previous){
        if(draw.has(id))continue;
        const car=byId.get(old.representativeId ?? id);
        const alpha=Math.min(car?.alpha ?? 1,(old.alpha ?? 1)-step/0.22);
        if(car && alpha>0.002)draw.set(id,{...car,id,representativeId:old.representativeId,weight:old.weight,alpha,position:positionAt(car,time)});
      }
    }
    previous=draw;
    return [...draw.values()];
  };
}
export function zoomRadius(zoom: number, scale: number, weight: number) {
  const meters = Math.max(2, Math.min(10, 10 - (zoom - 13) * 1.6)) * scale;
  return meters * (1 + Math.log2(Math.max(1, Math.min(20, weight))) * 0.08);
}
