import type { Configuration } from '../datasets/configuration';
import { ConfigurationProvider } from '../datasets/configuration';
import type { QueryFilter, QuerySnapshot, RegionFeature, TripSegment } from '../contracts';
import type { OdAggregateGroup } from '../od/contracts';
import { assignRegions } from '../map/geography';
import { lengthInterpolatedTimes } from '../od/aggregate';
import { activateConfiguration, useApp } from '../stores/app';
import { clock } from '../timeline/clock';
export const OD_PREVIEW_DATES=['2025-01-15','2025-01-16'];
export const OD_PREVIEW_DATASET='od_route_synthetic_validation_v1';
/** Audit totals only; never a client copy of the source preview. Updated after
 * the offline run. These are not the synthetic validation dataset's counts. */
export const OD_IMPORT_AUDIT_SUMMARY:{status:'verified'|'unavailable';previewRows:number;previewFiles:number;fullDetailsAvailable:boolean;qualityPassed:number|null;routedTrips:number|null;reason?:string}={
  status:'verified',previewRows:800,previewFiles:4,fullDetailsAvailable:false,
  qualityPassed:219,routedTrips:14,
  reason:'4个gzip各200条预览；300m/60s等暂定门槛；14条路网推演形成1006个方向道路桶，k=5均被抑制，真实结果未公开。完整候选明细缺失。',
};
interface SafeValidation {
  datasetId:string;date:string;timeOriginMs:number;networkVersion:string;version:string;
  groups:OdAggregateGroup[];coverage:{start:number;end:number};warnings:string[];
  summary:{candidateCount:number;qualityPassedCount:number;successfulRouteCount:number;failedRouteCount:number;roadPassageCount:number;aggregateGroupCount:number};
  suppressedRoadPassages:number;suppressedGroups:number;
}
const registry=new WeakMap<Configuration,SafeValidation>();
const cache=new Map<string,SafeValidation>();
export const isOdRoutePreview=(config:Configuration|null|undefined):boolean=>!!config&&registry.has(config);
function loadSafeValidation(date:string,signal?:AbortSignal):Promise<SafeValidation> {
  const cached=cache.get(date);if(cached)return Promise.resolve(cached);
  return new Promise((resolve,reject)=>{
    if(signal?.aborted){reject(new DOMException('Cancelled','AbortError'));return;}
    const worker=new Worker(new URL('./odPreview.worker.ts',import.meta.url),{type:'module'});
    const stop=()=>{worker.terminate();signal?.removeEventListener('abort',cancel);};
    const cancel=()=>{stop();reject(new DOMException('Cancelled','AbortError'));};
    signal?.addEventListener('abort',cancel,{once:true});
    worker.onerror=()=>{stop();reject(Error('安全推演Worker失败；原数据仍有效'));};
    worker.onmessage=(event:MessageEvent<{ok:boolean;data?:SafeValidation;error?:string}>)=>{
      stop();if(!event.data.ok||!event.data.data){reject(Error(event.data.error||'推演失败'));return;}
      const value=event.data.data;
      if(value.datasetId!==OD_PREVIEW_DATASET||value.date!==date){reject(Error('推演版本或日期不一致'));return;}
      cache.set(date,value);while(cache.size>2)cache.delete(cache.keys().next().value!);
      resolve(value);
    };
    worker.postMessage({date});
  });
}
export function createOdPreviewConfiguration(data:SafeValidation,regions:RegionFeature[]):Configuration {
  if(data.datasetId!==OD_PREVIEW_DATASET||!OD_PREVIEW_DATES.includes(data.date))throw Error('未登记的安全测试来源');
  const segments:TripSegment[]=data.groups.map(g=>({
    render_id:g.id,vehicle_token:g.id,edge_id:g.edgeId,region_ids:[],start:g.bucketStart,end:g.bucketEnd,
    path:g.path,timestamps:lengthInterpolatedTimes(g.path,g.bucketStart,g.bucketEnd),
    energy:'unknown',vehicle_class:'unknown',operation:'unknown',operation_mode_raw:null,
    operation_match_status:'not_checked',acceleration_mps2:null,speed:g.estimatedSpeedKmh,event_time:g.bucketStart,
  }));
  const assigned=assignRegions(segments,regions).map(s=>({...s,region_ids:s.region_ids.filter(code=>{
    const region=regions.find(r=>r.properties.code===code);
    // Bridge/tunnel membership needs actual source-way identity, not only 2D
    // proximity to a corridor or the road above/below it.
    const sourceWay=s.edge_id.replace(/-(forward|reverse)$/,'').replace(/^osm-/,'');
    return !code.startsWith('SD-')||!!region?.properties.source_way_ids?.some(w=>w.replace(/^osm-/,'')===sourceWay);
  })}));
  const groups=data.groups.map((g,i)=>({...g,regionIds:assigned[i].region_ids}));
  const safe={...data,groups};
  const warnings=[...data.warnings,'动画为方向道路×时间桶的带权流动符号；循环示意不累计新增活动，不是单车行程回放。','桥隧仅按来源道路ID核对；未知车辆属性不计算政策通行与排放。'];
  const config:Configuration={
    id:data.version,name:'候选OD道路路径推演（合成测试）',savedAt:new Date().toISOString(),digest:'runtime-safe-od-validation',
    sourceType:'od_route_synthetic_validation',sessionOnly:true,regionVersion:'od-directed-aggregate-regions-v1',attributeVersion:'unknown-unverified',
    segments:assigned,regions,warnings,
    manifest:{dataset_id:OD_PREVIEW_DATASET,name:'候选OD道路路径推演 · 合成测试',source_kind:'synthetic',data_version:data.version,release_profile:'public_demo',
      time_origin_ms:data.timeOriginMs,timezone:'Asia/Shanghai',coverage:data.coverage,
      geometry_method:'routed_from_candidate_od; direction-road-time aggregates; synthetic validation only',
      time_method:'coarse 5-minute buckets; estimated OSM road-type speeds; not observed GPS',warnings,
      capabilities:{replay:{status:'ready'},aggregation:{status:'ready'},real_source:{status:'blocked',reason:'原始候选仅离线处理；未批准客户发布'},environment:{status:'blocked',reason:'未知属性且无核验因子，不生成碳结果'},policy_route:{status:'blocked',reason:'未核验历史政策和车辆资格'}},
      evidence:['固定合成测试OD；未载入真实800条到浏览器','有向道路及已加载转向规则；非道路通行许可'],
    },
  };
  registry.set(config,safe);return config;
}
export class OdRoutePreviewProvider extends ConfigurationProvider {
  constructor(config:Configuration){super(config);if(!registry.has(config))throw Error('未登记的OD配置，不能借来源标签绕过发布检查');}
  override async query(filter:QueryFilter,queryId:string,signal?:AbortSignal):Promise<QuerySnapshot>{
    if(filter.start%300!==0||filter.end%300!==0)throw Error('方向道路聚合仅支持完整5分钟查询桶，不能据粗桶还原精确通行时刻');
    const snapshot=await super.query(filter,queryId,signal),data=registry.get(this.config)!;
    const keys=new Set(snapshot.segments.map(s=>s.render_id));
    const groups=data.groups.filter(g=>keys.has(g.id));
    const passages=groups.reduce((n,g)=>n+g.count,0);
    const trend=Array<number>(Math.ceil(this.config.manifest.coverage.end/300)).fill(0);
    for(const g of groups)trend[Math.floor(g.bucketStart/300)]+=g.count;
    const metric=(value:number|null,unit:string,reason?:string)=>({value,unit,status:reason?'blocked' as const:'ready' as const,reason,method_version:'od-directional-bucket-count-v1'});
    snapshot.stats={vehicles:metric(null,'辆','未发布单车身份，不能从道路通过事件反推车辆数'),trips:metric(null,'条','候选及成功路由数是整个安全样例的汇总，区域聚合不能还原单趟OD'),
      segments:metric(groups.length,'方向道路桶'),passages:metric(passages,'推演道路通过事件'),meanSpeed:metric(null,'km/h','仅有路由速度假设，不提供观测车速'),
      energy:{electric:0,fuel:0,unknown:passages},operation:{Idle:0,Cruise:0,Accel:0,Decel:0,unknown:passages},trend};
    snapshot.odAggregateGroups=groups;
    snapshot.odCandidateMetrics={scope:'dataset_total',inputCandidates:data.summary.candidateCount,qualityPassed:data.summary.qualityPassedCount,routedTrips:data.summary.successfulRouteCount,
      roadPassages:passages,aggregateGroups:groups.length,suppressedGroups:data.suppressedGroups};
    snapshot.region_activity=undefined;snapshot.result_source='synthetic_candidate_od_routing_validation';snapshot.road_network_version=data.networkVersion;
    snapshot.warnings=[...this.config.warnings,snapshot.selection_reason||'当前查询方向道路聚合；全路网交通与选区统计分开'];
    return snapshot;
  }
}
let activationRevision=0;
export async function activateOdRoutePreview(date=OD_PREVIEW_DATES[0],signal?:AbortSignal):Promise<Configuration>{
  if(!OD_PREVIEW_DATES.includes(date))throw Error('候选OD无记录：该日期没有可公开的安全测试样例；真实源日期不能平移替代。');
  const revision=++activationRevision,previous=useApp.getState().active;clock.pause();
  const data=await loadSafeValidation(date,signal);
  if(signal?.aborted||revision!==activationRevision||useApp.getState().active!==previous)throw new DOMException('Superseded','AbortError');
  const config=createOdPreviewConfiguration(data,useApp.getState().referenceRegions);
  const returningOd=isOdRoutePreview(previous);
  await activateConfiguration(config,{signal,isCurrent:()=>revision===activationRevision,seekToStart:true,resumeOnFailure:false,
    preserveView:returningOd,filter:returningOd?structuredClone(useApp.getState().filter):undefined});
  return config;
}
