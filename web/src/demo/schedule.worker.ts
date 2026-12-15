import { generateSchedule, type RoutingNetwork } from "./DemoOdSchedule";
import type { Roads, RegionFeature } from "../contracts";
import { generateDailyPair, type DailyInput } from '../simulation/daily';
import { regionalSchedule, type RegionalNetwork } from "./RegionalSchedule";
self.onmessage = async (
  event: MessageEvent<{ roads: Roads; continuous?: boolean; daily?:DailyInput; regions?:RegionFeature[] }>,
) => {
  try {
    const response = await fetch(event.data.daily ? "/geo/citywide-network.json" : "/geo/demo-network.json");
    if (!response.ok) throw Error("演示有向道路资源加载失败");
    const network: RoutingNetwork = await response.json();
    const areas: RegionalNetwork[] = event.data.continuous && !event.data.daily
      ? await fetch("/geo/demo-region-networks.json").then((r) => {
          if (!r.ok) throw Error("区域路网未加载");
          return r.json();
        })
      : [];
    if (event.data.daily) {
      const cityRoads = await fetch('/geo/citywide-roads.geojson').then(r=>{if(!r.ok)throw Error('全路网道路资源未加载');return r.json() as Promise<Roads>;});
      const pair = generateDailyPair(network,cityRoads,[],event.data.regions||[],event.data.daily);
      self.postMessage({schedule:pair.policy,pair});
      return;
    }
    self.postMessage({
      schedule: event.data.continuous
        ? regionalSchedule(network, event.data.roads, areas)
        : generateSchedule(
            network,
            event.data.roads,
            20260927,
            1800,
            event.data.continuous,
          ),
    });
  } catch (error) {
    self.postMessage({
      error: error instanceof Error ? error.message : "演示生成失败",
    });
  }
};
