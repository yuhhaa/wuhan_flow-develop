import type { Roads, RegionFeature } from "../contracts";
import { odConfiguration } from "./DemoOdDataProvider";
import type { DemoSchedule } from "./DemoOdSchedule";
import { defaultDailyInput, type DailyInput, type DailyPair } from '../simulation/daily';
export async function generateContinuousDemo(
  roads: Roads,
  regions: RegionFeature[],
  signal: AbortSignal,
  input: DailyInput = defaultDailyInput,
) {
  let pair: DailyPair | undefined;
  const schedule = await new Promise<DemoSchedule>((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException("生成已取消", "AbortError"));
      return;
    }
    const worker = new Worker(
      new URL("./schedule.worker.ts", import.meta.url),
      { type: "module" },
    );
    const finish = () => {
      worker.terminate();
      signal.removeEventListener("abort", abort);
    };
    const abort = () => {
      finish();
      reject(new DOMException("生成已取消", "AbortError"));
    };
    signal.addEventListener("abort", abort, { once: true });
    worker.onmessage = (event) => {
      finish();
      if (event.data.error) reject(Error(event.data.error));
      else { pair = event.data.pair; resolve(event.data.schedule); }
    };
    worker.onerror = () => {
      finish();
      reject(Error("行程生成失败"));
    };
    worker.postMessage({ roads, regions, daily:input, continuous: true });
  });
  if (signal.aborted) throw new DOMException("生成已取消", "AbortError");
  const config = odConfiguration(schedule, regions);
  config.dailyPair = pair;
  return config;
}
