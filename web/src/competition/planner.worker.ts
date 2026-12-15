import { attachStops, diagnoseDisconnected, endpointPoint, missingRoadReason, nearbyRoads, type Point } from "./mapAccess";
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
function singleDailyRules(regions: RegionFeature[], q: Request) {
  const rules = dailyRules(regions, {...defaultDailyInput,date:q.date,policyStart:q.startHour,policyEnd:q.endHour});
  if (q.applicability === "heavy") {
    rules[0].vehicleClass = ["heavy"];
    rules[0].policyVersion += "-assumed-heavy-only";
  }
  return rules;
}
self.onmessage = async (
  event: MessageEvent<Request | { kind: "batch"; spec: BatchSpec } | { kind: 'snap'; point: Point; serial: number }>,
) => {
  try {
    const data = event.data;
    const { graph: original, version, regions, net } = await assets;
    if ('kind' in data && data.kind === 'snap') {
      const choices = nearbyRoads(original,net,data.point);
      self.postMessage({kind:"snap",serial:data.serial,choices,reason:choices.length?undefined:missingRoadReason(net,data.point)});
      return;
    }
    const graph = 'kind' in data ? original : attachStops(original,Object.values(endpoints(data)));
    if ("kind" in data) {
      const spec = data.spec, requests = tasks(spec),
        revision = await fingerprint(spec.policy);
      const linkedGraph = requests.some(q=>q.origin || q.destination)
        ? attachStops(original,Object.values(endpoints(data.spec.base))) : original;
      function prepare(g: typeof graph) {
        return requests[0].customPolicy
          ? compilePolicy(spec.policy,g,net,regions,revision)
          : {rules:singleDailyRules(regions,requests[0]),overlaps:[]};
      }
      const standard = prepare(original);
      const linked = linkedGraph === original ? standard : prepare(linkedGraph);
      const overlaps = linked === standard ? standard.overlaps : [...new Set([...standard.overlaps,...linked.overlaps])];
      const variants: BatchResult["variants"] = [];
      let model = "";
      for (const [index, label] of [
        "参考参数",
        "行驶参考能耗 +20%",
      ].entries()) {
        const rows = [];
        for (const ref of requests) {
          const q = { ...ref, baseRate: ref.baseRate * (index ? 1.2 : 1) };
          const useLinked = !!(q.origin || q.destination);
          const result = planScenarios(useLinked ? linkedGraph : original, q, (useLinked ? linked : standard).rules, version);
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
        policyVersion: requests[0].customPolicy ? revision : standard.rules.map(r=>r.policyVersion).join("+"),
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
    const {origin,destination} = endpoints(q);
    const nodes = [origin,destination].map(id=>endpointPoint(graph,id));
    const diagnosis = (r: ReturnType<typeof planScenarios>) => r.outcomes[0].status === "unreachable_static"
      ? diagnoseDisconnected(graph,net,origin,destination) : undefined;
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
          networkDiagnosis: diagnosis(result),
          policyVersion: revision,
          policyMap: {
            lines,
            overlaps,
            nodes,
          },
        },
      });
      return;
    }
    const rules = singleDailyRules(regions,q);
    const key = JSON.stringify([version, rules[0].policyVersion, q]);
    let result = results.get(key);
    if (!result) {
      result = planScenarios(graph, q, rules, version);
      results.set(key, result);
      if (results.size > 8) results.delete(results.keys().next().value!);
    }
    self.postMessage({ result: {...result,networkDiagnosis:diagnosis(result),policyMap:{lines:[],overlaps:[],nodes}} });
  } catch (e) {
    const req=event.data;
    self.postMessage({ ...("kind" in req && req.kind==="snap" ? {kind:"snap",serial:req.serial} : {}), error: e instanceof Error ? e.message : "求解失败" });
  }
};
