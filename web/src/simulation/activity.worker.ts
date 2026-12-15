import { ConfigurationProvider, trafficBounds } from '../datasets/configuration';
import { adaptDemoStats } from '../demo/DemoTripStatsAdapter';
import { coverageLabel } from '../map/geography';
import { corridorScores } from '../map/CorridorFocus';
import { matches } from '../traffic/engine';
import { DemoResourceCache } from './resourceCache';
import { decodeIndex, type CompactIndex } from './prebuiltCodec';
import type { DemoSchedule } from '../demo/DemoOdSchedule';
import type { ActivityCommand, ActivityReply } from './activityProtocol';
import type { QuerySnapshot } from '../contracts';

const cache = new DemoResourceCache(1, 0);
let resident: DemoSchedule | undefined;
let digest: string | undefined;
let provider: ConfigurationProvider | undefined;
// One small relative-day summary. Never retain row arrays or a previous date's envelope.
let lastDay: { key: string; reason: string; result: Pick<QuerySnapshot,'stats'|'status'|'selection_state'> } | undefined;

async function execute(command: ActivityCommand): Promise<ActivityReply> {
  if (command.kind === 'open') {
    const { manifest, scenario, config } = command;
    const asset = manifest.scenarios[scenario].index;
    if (!resident || asset.sha256 !== digest) {
      resident = undefined;
      provider = undefined;
      lastDay = undefined;
      const packed = await cache.json<CompactIndex>(asset.url, asset.sha256);
      if (packed.scope?.kind === 'window') throw Error('回放窗口不能替代全天索引');
      resident = decodeIndex(packed);
      digest = asset.sha256;
    }
    const daily = resident.daily;
    if (resident.networkVersion !== manifest.networkVersion || resident.coverageEnd !== 86400 ||
        daily?.scenario !== scenario || daily.simulationVersion !== manifest.simulationVersion ||
        daily.originMs !== manifest.originMs ||
        (['date','fleet','seed','policyStart','policyEnd','restriction'] as const).some(k=>daily.input[k]!==manifest.input[k]))
      throw Error('全天索引与登记清单不一致');
    config.segments = resident.segments;
    config.activityIndexReady = true;
    provider = new ConfigurationProvider(config);
    return {
      bounds: trafficBounds(config),
      coverage: Object.fromEntries(config.regions.map(r=>[r.properties.code,coverageLabel(r.properties.code,config.regions,config.segments)])),
      energies: [...new Set(config.segments.map(s=>s.energy))],
    };
  }
  if (!provider) throw Error('全天索引尚未就绪');
  if (command.kind === 'scores') {
    const {filter,selected,time} = command;
    return corridorScores(provider.config.segments.filter(s=>s.start < filter.end && s.end > filter.start && matches(s,filter)),selected,time);
  }
  const { filter, queryId } = command;
  const key = !command.rows && !filter.regions.length && filter.start===0 && filter.end===86400
    ? JSON.stringify(filter) : undefined;
  if (key && lastDay?.key === key) {
    return { ...provider.readySnapshot(queryId, filter, lastDay.reason, {...lastDay.result,segments:[],events:[]}), workerRows:true };
  }
  const snapshot = adaptDemoStats(await provider.query(filter,queryId));
  if (key && snapshot.selection_reason) {
    const {stats,status,selection_state} = snapshot;
    lastDay = {key, reason:snapshot.selection_reason, result:{stats,status,selection_state}};
  }
  if (!command.rows) {
    snapshot.segments = [];
    snapshot.events = [];
    snapshot.workerRows = true;
  }
  return snapshot;
}
self.onmessage = async ({data}:MessageEvent<{id:number;command:ActivityCommand}>) => {
  try { self.postMessage({id:data.id,value:await execute(data.command)}); }
  catch (e) { self.postMessage({id:data.id,error:e instanceof Error?e.message:String(e)}); }
};
