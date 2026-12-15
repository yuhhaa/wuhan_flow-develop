import type { Roads } from '../contracts';
import type { RoutingNetwork } from '../demo/DemoOdSchedule';
import { buildSyntheticValidationDataset } from '../od/synthetic';

// This worker accepts a test date, never an uploaded source archive or candidate.
self.onmessage = async (event: MessageEvent<{date:string}>) => {
  try {
    const [network, roads] = await Promise.all([
      fetch('/geo/citywide-network.json').then(r=>{if(!r.ok)throw Error('有向路网读取失败');return r.json() as Promise<RoutingNetwork>;}),
      fetch('/geo/citywide-roads.geojson').then(r=>{if(!r.ok)throw Error('道路几何读取失败');return r.json() as Promise<Roads>;}),
    ]);
    const result=buildSyntheticValidationDataset(network,roads,event.data.date);
    // Whitelist only safe group DTOs and dataset totals. Complete candidates,
    // routes, endpoint anchors and contributor linkage stay inside this worker.
    self.postMessage({ok:true,data:{
      datasetId:result.datasetId,date:result.date,timeOriginMs:result.timeOriginMs,
      networkVersion:result.networkVersion,version:result.version,groups:result.groups,
      summary:result.summary,coverage:result.coverage,warnings:result.warnings,
      suppressedRoadPassages:result.aggregate.suppressedRoadPassageCount,suppressedGroups:result.aggregate.suppressedGroupCount,
    }});
  } catch {
    self.postMessage({ok:false,error:'安全测试OD推演失败；未创建直线替代路线，原数据仍有效。'});
  }
};
