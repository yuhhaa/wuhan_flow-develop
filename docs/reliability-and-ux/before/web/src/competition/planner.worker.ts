import { compilePolicy, fingerprint } from "./customPolicy";
import {
  compact,
  tasks,
  summarize,
  type BatchResult,
  type BatchSpec,
} from "./customBatch";
import { buildGraph, type RoutingNetwork } from "../demo/DemoOdSchedule";
import type { Roads, RegionFeature } from "../contracts";
import { dailyRules, defaultDailyInput } from "../simulation/daily";
import { endpoints, planScenarios, type Request } from "./planner";
async function load<T>(url: string) {
  const r = await fetch(url);
  if (!r.ok) throw Error("所需路网或政策资源不可用");
  return r.json() as Promise<T>;
}
const assets = Promise.all([
  load<RoutingNetwork>("/geo/citywide-network.json"),
  load<Roads>("/geo/citywide-roads.geojson"),
  load<{ features: RegionFeature[] }>("/geo/regions.geojson"),
]).then(([net, roads, regions]) => ({
  graph: buildGraph(net, roads),
  net,
  version: net.version,
  regions: regions.features,
}));
const results = new Map<string, ReturnType<typeof planScenarios>>();
self.onmessage = async (
  event: MessageEvent<Request | { kind: "batch"; spec: BatchSpec }>,
) => {
  try {
    const data = event.data;
    const { graph, version, regions, net } = await assets;
    if ("kind" in data) {
      const requests = tasks(data.spec),
        revision = await fingerprint(data.spec.policy);
      const { rules, overlaps } = compilePolicy(
        data.spec.policy,
        graph,
        net,
        regions,
        revision,
      );
      const variants: BatchResult["variants"] = [];
      let model = "";
      for (const [index, label] of [
        "参考参数",
        "行驶参考能耗 +20%",
      ].entries()) {
        const rows = [];
        for (const ref of requests) {
          const q = { ...ref, baseRate: ref.baseRate * (index ? 1.2 : 1) };
          const result = planScenarios(graph, q, rules, version);
          model = result.method;
          rows.push(await compact(result, fingerprint));
          self.postMessage({
            progress: index * requests.length + rows.length,
            total: requests.length * 2,
          });
        }
        variants.push({ label, rows, summary: summarize(rows) });
      }
      const record = {
        schema: "wuhan-custom-batch-v1" as const,
        spec: data.spec,
        policyVersion: revision,
        model,
        network: version,
        networkSource: net.sourceSha256,
        regionSource: await fingerprint(
          regions
            .filter((f) =>
              data.spec.policy.rules.some(
                (r) =>
                  r.enabled &&
                  r.scope === "region" &&
                  r.target === f.properties.code,
              ),
            )
            .map((f) => [f.properties.code, f.geometry]),
        ),
        variants,
        overlaps,
      };
      self.postMessage({
        batch: { ...record, fingerprint: await fingerprint(record) },
      });
      return;
    }
    const q = data;
    if (q.customPolicy) {
      const revision = await fingerprint(q.customPolicy);
      const { rules, lines, overlaps } = compilePolicy(
        q.customPolicy,
        graph,
        net,
        regions,
        revision,
      );
      const result = planScenarios(graph, q, rules, version);
      self.postMessage({
        result: {
          ...result,
          policyVersion: revision,
          policyMap: {
            lines,
            overlaps,
            nodes: Object.values(endpoints(q)).map(
              (id) =>
                graph.outgoing.get(id)?.[0]?.a ??
                graph.arcs.find((a) => a.to === id)?.b ??
                null,
            ),
          },
        },
      });
      return;
    }
    const rules = dailyRules(regions, {
      ...defaultDailyInput,
      date: q.date,
      policyStart: q.startHour,
      policyEnd: q.endHour,
    });
    if (q.applicability === "heavy") {
      rules[0].vehicleClass = ["heavy"];
      rules[0].policyVersion += "-assumed-heavy-only";
    }
    const key = JSON.stringify([version, rules[0].policyVersion, q]);
    let result = results.get(key);
    if (!result) {
      result = planScenarios(graph, q, rules, version);
      results.set(key, result);
      if (results.size > 8) results.delete(results.keys().next().value!);
    }
    self.postMessage({ result });
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : "求解失败" });
  }
};
