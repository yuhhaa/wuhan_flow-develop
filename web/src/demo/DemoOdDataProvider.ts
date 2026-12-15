import type { QueryFilter, QuerySnapshot, RegionFeature } from "../contracts";
import { aggregate } from '../traffic/engine';
import type { ActivityClient } from '../simulation/activityClient';
import {
  ConfigurationProvider,
  type Configuration,
} from "../datasets/configuration";
import { manifest } from "../providers/DemoDataProvider";
import {
  OD_DATASET,
  CONTINUOUS_DATASET,
  type DemoSchedule,
} from "./DemoOdSchedule";
import { adaptDemoStats } from "./DemoTripStatsAdapter";
import { assignRegions } from "../map/geography";
import { DAILY_DATASET } from '../simulation/daily';
import { REGION_MEMBERSHIP_VERSION } from '../map/RegionMembership';
const generated = new WeakSet<Configuration>();
export const isGeneratedOd = (config: Configuration) => generated.has(config);
export function odConfiguration(
  schedule: DemoSchedule,
  regions: RegionFeature[],
): Configuration {
  // A historical fleet label is not spatial evidence. Every source uses the
  // actual driven geometry, including bridge/tunnel corridors.
  const segments = schedule.daily?.regionMembershipVersion===REGION_MEMBERSHIP_VERSION
    ? schedule.segments : assignRegions(schedule.segments, regions);
  const config: Configuration = {
    id: schedule.version,
    name: schedule.daily ? '全天货车活动（合成模拟）' : schedule.presentation
      ? "连续车流演示（合成）"
      : "往返行程演示（合成）",
    savedAt: new Date().toISOString(),
    digest: "runtime-generated-od",
    sessionOnly: true,
    manifest: {
      ...manifest,
      dataset_id: schedule.daily ? DAILY_DATASET : schedule.presentation ? CONTINUOUS_DATASET : OD_DATASET,
      name: `车流演示 · ${schedule.daily?.input.fleet ?? schedule.vehicles.length} 辆`,
      data_version: schedule.version,
      ...(schedule.daily ? {time_origin_ms:schedule.daily.originMs,timezone:'Asia/Shanghai'} : {}),
      coverage: { start: 0, end: schedule.coverageEnd },
      geometry_method:
        "OSM node-ID directed routes; independent outbound and inbound",
      time_method: "seeded distance-time speed envelope, replay seconds",
      warnings: [
        "车流演示；停留点不代表停车场或仓库",
        "仅遵守已加载 OSM 方向及限制；原始片区未提供转向限制关系，非道路通行许可",
        "停留不增加怠速排放；运行距离按演示参数配对估算",
      ],
    },
    segments,
    regions,
    regionVersion: `${REGION_MEMBERSHIP_VERSION}:${[...new Set(regions.map(r=>r.properties.source_version))].join('+')}`,
    attributeVersion: schedule.version,
    warnings: [
      "车流演示（合成数据）",
      "区域按真实路径相交筛选；线状通道按30米默认半宽的分析容差匹配，非官方缓冲区。",
      "合成活动与研究参考边界，不代表实测交通或正式政策GIS。",
    ],
    odSchedule: schedule,
  };
  generated.add(config);
  return config;
}
export const activityClients = new WeakMap<Configuration,ActivityClient>();
export class DemoOdDataProvider extends ConfigurationProvider {
  override async query(
    filter: QueryFilter,
    query_id: string,
    signal?: AbortSignal,
    summaryOnly = false,
  ) {
    const remote = this.config.activityIndexReady && activityClients.get(this.config);
    const snapshot = remote
      ? await remote.request<QuerySnapshot>({kind:'query',filter,queryId:query_id,rows:!summaryOnly},signal)
      : adaptDemoStats(await super.query(filter, query_id, signal));
    snapshot.odSchedule = this.config.odSchedule;
    const daily=this.config.odSchedule?.daily;
    if(daily) Object.assign(snapshot,{policy_version:daily.policyVersion,simulation_version:daily.simulationVersion,scenario_run_id:this.config.scenarioRunId,method_version:'daily-query-v1-clipped-activity',result_source:'synthetic_simulation'});
    snapshot.road_network_version = this.config.odSchedule!.networkVersion;
    snapshot.warnings = [
      ...this.config.manifest.warnings,
      ...snapshot.warnings,
    ];
    return snapshot;
  }
  override async trips(snapshot:QuerySnapshot){
    return snapshot.workerRows ? (await this.query(snapshot.filter,snapshot.query_id)).segments : snapshot.segments;
  }
  override async edgeFlows(snapshot:QuerySnapshot){
    const rows=snapshot.workerRows ? (await this.query(snapshot.filter,snapshot.query_id)).events : snapshot.events;
    return aggregate(rows,snapshot.filter);
  }
}
