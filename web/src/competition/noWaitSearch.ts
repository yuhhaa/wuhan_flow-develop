import type { Arc, Graph } from "../demo/DemoOdSchedule";
export type SearchStatus =
  | "feasible"
  | "proved_infeasible"
  | "unreachable_static"
  | "candidate_exhausted_unproven"
  | "timeout";
export const searchMeaning: Record<SearchStatus, string> = {
  feasible: "已找到符合条件的方案",
  proved_infeasible: "在本次完整枚举的发车时刻和约束下没有合法路线",
  unreachable_static: "登记的有向路网在此起终点之间不连通",
  candidate_exhausted_unproven: "已检查的候选未找到方案，其他路线仍可能可行",
  timeout: "搜索达到时间上限，尚未确定是否可行",
};
type Label = {
  node: string;
  time: number;
  meters: number;
  arc?: Arc;
  parent?: Label;
};
type Limits = { transitions: number; stopAt: number };
export function visitNoWaitPaths(
  graph: Graph,
  from: string,
  to: string,
  depart: number,
  deadline: number,
  maxMeters: number,
  duration: (arc: Arc) => number,
  allowed: (
    arc: Arc,
    prev: Arc | undefined,
    start: number,
    end: number,
  ) => boolean,
  limits: Limits,
  visit: (path: Arc[]) => void,
  onExpand?: (node: string, incoming: string, time: number, meters: number) => void,
  onReject?: (reason: "duration" | "deadline" | "distance" | "turn" | "policy") => void,
): "complete" | "budget" | "timeout" {
  // Never discard a later approach merely because it has the same incoming edge.
  const pending: Label[] = [{ node: from, time: depart, meters: 0 }];
  while (pending.length) {
    if (performance.now() >= limits.stopAt) return "timeout";
    const state = pending.pop()!;
    onExpand?.(state.node, state.arc?.id ?? "", state.time, state.meters);
    if (state.node === to) {
      const path: Arc[] = [];
      let p: Label | undefined = state;
      while (p?.arc) {
        path.push(p.arc);
        p = p.parent;
      }
      visit(path.reverse());
      continue;
    }
    for (const arc of graph.outgoing.get(state.node) ?? []) {
      if (limits.transitions-- <= 0) return "budget";
      const time = state.time + duration(arc),
        meters = state.meters + arc.meters;
      if (time <= state.time) { onReject?.("duration"); continue; }
      if (time > deadline) { onReject?.("deadline"); continue; }
      if (meters > maxMeters) { onReject?.("distance"); continue; }
      if (!graph.allowed(state.arc, arc)) { onReject?.("turn"); continue; }
      if (!allowed(arc, state.arc, state.time, time)) { onReject?.("policy"); continue; }
      pending.push({ node: arc.to, time, meters, arc, parent: state });
    }
  }
  return "complete";
}
