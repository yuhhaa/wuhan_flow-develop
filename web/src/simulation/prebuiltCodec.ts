import type { TripSegment } from '../contracts';
import type { Arc, DemoSchedule, DemoVehicle, Motion, Stage } from '../demo/DemoOdSchedule';
import type { DailyInput } from './daily';

export interface AssetReference { url: string; sha256: string }
export interface WindowReference extends AssetReference { start: number; end: number }
export interface PrebuiltManifest {
  schema: 1; source_kind: 'synthetic'; input: DailyInput; originMs: number;
  simulationVersion: string; networkVersion: string; policyVersion: string;
  seed: number; fleet: number; networkCoverage: string;
  independentWindows?: boolean;
  windowActivityVersion?: string;
  scenarios: Record<'baseline'|'policy', { index: AssetReference; windows: WindowReference[] }>;
}
type SegmentBase = Omit<TripSegment, 'render_id'|'trip_id'|'vehicle_token'|'start'|'end'|'timestamps'|'event_time'|'path'>;
type SegmentTemplate = SegmentBase & { profile?:number;from?:number;to?:number;geometry?:number;duration?:number;times?:number[] };
// Vehicle token/trip/render identity and exact relative seconds are retained.
type SegmentRow = [string, string | null, string, number, number, number];
export interface CompactIndex {
  schema: 1; metadata: Omit<DemoSchedule, 'vehicles'|'segments'>;
  templates: SegmentTemplate[]; rows: SegmentRow[];
  geometries: number[][][];
  profiles: {geometry:number;times:number[]}[];
  tripPaths:string[][]; tripPathRefs:number[];
  scope?: {kind:'window';start:number;end:number};
}
type PackedStage = Omit<Stage, 'motion'|'arcs'|'segments'> & { motionIndex?: number; arcIndex?: number; segmentIds: string[] };
type PackedVehicle = Omit<DemoVehicle, 'stages'|'outbound'|'inbound'> & { stages: PackedStage[] };
export interface CompactWindow {
  schema: 1; version: string; start: number; end: number;
  vehicles: PackedVehicle[]; motions: Motion[]; arcs: Arc[][];
  activity?: CompactIndex;
}
/** Copy only the dictionary entries referenced by a window. This conversion
 * never evaluates a route or changes a vehicle plan. Full-day demand/trip
 * summaries deliberately remain unavailable until the day index is loaded. */
export function windowActivityIndex(index:CompactIndex,window:CompactWindow):CompactIndex {
  if(window.version!==index.metadata.version)throw Error('播放窗口与活动索引版本不同');
  const wanted=new Set(window.vehicles.flatMap(v=>v.stages.flatMap(s=>s.segmentIds)));
  const rows=index.rows.filter(row=>wanted.has(row[0]));
  if(rows.length!==wanted.size)throw Error('播放窗口存在没有对应几何的活动引用');
  const templateIds=[...new Set(rows.map(row=>row[3]))],templates=templateIds.map(id=>index.templates[id]);
  const profileIds=[...new Set(templates.flatMap(t=>t.profile===undefined?[]:[t.profile]))];
  const geometryIds=[...new Set([...templates.flatMap(t=>t.geometry===undefined?[]:[t.geometry]),...profileIds.map(id=>index.profiles[id].geometry)])];
  const templateMap=new Map(templateIds.map((id,i)=>[id,i]));
  const profileMap=new Map(profileIds.map((id,i)=>[id,i]));
  const geometryMap=new Map(geometryIds.map((id,i)=>[id,i]));
  return {schema:1,scope:{kind:'window',start:window.start,end:window.end},
    metadata:{...index.metadata,daily:index.metadata.daily?{...index.metadata.daily,demands:[],trips:[]}:undefined},
    geometries:geometryIds.map(id=>index.geometries[id]),
    profiles:profileIds.map(id=>({...index.profiles[id],geometry:geometryMap.get(index.profiles[id].geometry)!})),
    templates:templates.map(t=>({...t,...(t.profile===undefined?{}:{profile:profileMap.get(t.profile)!}),...(t.geometry===undefined?{}:{geometry:geometryMap.get(t.geometry)!})})),
    rows:rows.map(row=>[row[0],row[1],row[2],templateMap.get(row[3])!,row[4],row[5]]),
    tripPaths:[],tripPathRefs:[]};
}
export function decodeIndependentWindow(window:CompactWindow):DemoSchedule {
  if(!window.activity||window.activity.scope?.kind!=='window'||window.activity.scope.start!==window.start||window.activity.scope.end!==window.end)
    throw Error('播放窗口缺少独立活动几何');
  return decodeWindow(window,decodeIndex(window.activity));
}
export function encodeIndex(schedule: DemoSchedule): CompactIndex {
  const {vehicles,segments:_segments,...originalMetadata}=schedule; void _segments;
  const tripPaths:string[][]=[],tripPathRefs:number[]=[],tripIds=new Map<string,number>();
  const metadata={...originalMetadata,daily:originalMetadata.daily?{...originalMetadata.daily,trips:originalMetadata.daily.trips.map(trip=>{
    const key=trip.pathEdgeIds.join(',');let path=tripIds.get(key);
    if(path===undefined){path=tripPaths.length;tripIds.set(key,path);tripPaths.push(trip.pathEdgeIds);}
    tripPathRefs.push(path);return {...trip,pathEdgeIds:[],vehicle:{} as typeof trip.vehicle};
  })}:undefined};
  const templates:SegmentTemplate[]=[],rows:SegmentRow[]=[],known=new Map<string,number>();
  const geometries:number[][][]=[],geometryIds=new Map<string,number>();
  const profiles:{geometry:number;times:number[]}[]=[],profileIds=new WeakMap<Motion,number>();
  const geometryFor=(path:number[][])=>{const key=JSON.stringify(path,(_k,v)=>typeof v==='number'?Math.round(v*1e7)/1e7:v);let id=geometryIds.get(key);if(id===undefined){id=geometries.length;geometryIds.set(key,id);geometries.push(path);}return id;};
  for(const vehicle of vehicles)for(const stage of vehicle.stages){
    let profile:number|undefined;
    if(stage.motion){profile=profileIds.get(stage.motion);if(profile===undefined){profile=profiles.length;profileIds.set(stage.motion,profile);profiles.push({geometry:geometryFor(stage.motion.path),times:stage.motion.pathTimes});}}
    for(const segment of stage.segments){
      if(segment.start>=86400)continue;
      const {render_id,trip_id,vehicle_token,start,end,timestamps,event_time,path,...base}=segment;
      const template:SegmentTemplate=profile===undefined?{...base,geometry:geometryFor(path),duration:end-start,times:timestamps.map(t=>t-start)}:{...base,profile,from:start-stage.start,to:end-stage.start};
      const key=JSON.stringify(template,(_k,v)=>typeof v==='number'?Math.round(v*1e7)/1e7:v);
      let id=known.get(key);if(id===undefined){id=templates.length;known.set(key,id);templates.push(template);}
      rows.push([render_id,trip_id||null,vehicle_token,id,profile===undefined?start:stage.start,event_time]);
    }
  }
  return {schema:1,metadata,templates,rows,geometries,profiles,tripPaths,tripPathRefs};
}
export function decodeIndex(index: CompactIndex): DemoSchedule {
  if (index.schema !== 1 || !index.metadata.daily || index.metadata.daily.datasetId !== 'demo_wuhan_daily_v1')
    throw Error('合成包索引版本或来源不匹配');
  const shapes=new Map<string,{path:number[][];times:number[];from:number;to:number}>();
  const prepared=index.templates.map(template=>{
    const {profile,from,to,geometry,duration,times,...base}=template;
    if(profile===undefined)return {base,shape:{path:index.geometries[geometry!],times:times!,from:0,to:duration!}};
    const p=index.profiles[profile],full=index.geometries[p.geometry],lo=from!,hi=to!;
    const shapeKey=`${profile}|${Math.round(lo*1e7)}|${Math.round(hi*1e7)}`;
    const cached=shapes.get(shapeKey);if(cached)return {base,shape:cached};
    const point=(time:number)=>{let a=0,b=p.times.length-1;while(a+1<b){const mid=(a+b)>>1;if(p.times[mid]<=time)a=mid;else b=mid;}const f=Math.max(0,Math.min(1,(time-p.times[a])/(p.times[a+1]-p.times[a]||1)));return full[a].map((v,j)=>v+(full[a+1][j]-v)*f);};
    let a=0,b=p.times.length;while(a<b){const mid=(a+b)>>1;if(p.times[mid]<=lo)a=mid+1;else b=mid;}
    const inside:number[]=[];for(let i=a;i<p.times.length&&p.times[i]<hi;i++)inside.push(i);
    const shape={path:[point(lo),...inside.map(i=>full[i]),point(hi)],times:[lo,...inside.map(i=>p.times[i]),hi],from:lo,to:hi};
    shapes.set(shapeKey,shape);return {base,shape};
  });
  const segments=index.rows.map(([render_id,tripId,vehicle_token,id,offset,event_time])=>{
    const {base,shape}=prepared[id];
    const segment:TripSegment=Object.assign({render_id,vehicle_token,path:shape.path,start:offset+shape.from,end:offset+shape.to,
      timestamps:shape.times.map(t=>offset+t),event_time},base);
    if(tripId)segment.trip_id=tripId;
    return segment;
  });
  const demands=new Map(index.metadata.daily.demands.map(d=>[d.id,d]));
  const daily={...index.metadata.daily,trips:index.metadata.daily.trips.map((trip,i)=>({...trip,pathEdgeIds:index.tripPaths[index.tripPathRefs[i]],vehicle:demands.get(trip.demandId)!}))};
  return {...index.metadata,daily,vehicles:[],segments};
}
export function encodeWindow(schedule: DemoSchedule, start: number, end: number): CompactWindow {
  const motions: Motion[] = [], arcs: Arc[][] = [], motionIds = new Map<Motion, number>(), arcIds = new Map<string, number>();
  const vehicles: PackedVehicle[] = schedule.vehicles.map(vehicle => {
    const { stages, outbound: _outbound, inbound: _inbound, ...base } = vehicle;
    void _outbound; void _inbound;
    return { ...base, stages: stages.filter(stage => stage.start < end + 45 && stage.end > start - 45).map(stage => {
      const { motion, arcs: route, segments, ...fixed } = stage;
      let motionIndex: number | undefined, arcIndex: number | undefined;
      if (motion) { motionIndex = motionIds.get(motion); if (motionIndex === undefined) { motionIndex = motions.length;
        // Position geometry/timestamps and source edge IDs already live in the
        // shared day index. Replay needs only the speed envelope, never another
        // full copy of road arcs, sampled coordinates and distance knots.
        motions.push({...motion,path:[],pathTimes:[],distances:[]}); motionIds.set(motion, motionIndex); } }
      if (route) { const key = route.map(a=>a.id).join(','); arcIndex = arcIds.get(key); if (arcIndex === undefined) { arcIndex = arcs.length; arcs.push([]); arcIds.set(key, arcIndex); } }
      return { ...fixed, motionIndex, arcIndex, segmentIds: segments.filter(s=>s.start<86400).map(s=>s.render_id) };
    }) };
  }).filter(v=>v.stages.length);
  return { schema: 1, version: schedule.version, start, end, vehicles, motions, arcs };
}
const segmentMaps = new WeakMap<DemoSchedule, Map<string, TripSegment>>();
export function decodeWindow(window: CompactWindow, index: DemoSchedule): DemoSchedule {
  if (window.schema !== 1 || window.version !== index.version) throw Error('播放窗口与全日活动索引版本不同');
  let byId = segmentMaps.get(index);
  if (!byId) { byId = new Map(index.segments.map(s=>[s.render_id,s])); segmentMaps.set(index,byId); }
  const vehicles = window.vehicles.map(v => ({ ...v, outbound: [], inbound: [], stages: v.stages.map(s => {
    const { motionIndex, arcIndex, segmentIds, ...stage } = s;
    return { ...stage, motion: motionIndex === undefined ? undefined : window.motions[motionIndex],
      arcs: arcIndex === undefined ? undefined : window.arcs[arcIndex], segments: segmentIds.map(id=>{
        const segment=byId!.get(id);
        if(!segment)throw Error("回放片段缺少活动几何，已保留原窗口");
        return segment;
      }) };
  }).filter(s=>s.segments.length) })).filter(v=>v.stages.length);
  const segments = [...new Map(vehicles.flatMap(v=>v.stages.flatMap(s=>s.segments)).map(s=>[s.render_id,s])).values()];
  return { ...index, vehicles, segments };
}
