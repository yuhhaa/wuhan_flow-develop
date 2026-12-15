// Offline Viterbi comparison for sparse synthetic/authorized observations. No HTTP client.
import {
  searchGraph,
  type Arc,
  type Graph,
} from "../../web/src/demo/DemoOdSchedule";
export type Snap = { arc: Arc; u: number; distance: number };
export function sparseMatch(
  graph: Graph,
  points: number[][],
  times: number[],
  candidates: (p: number[]) => Snap[],
  distance: (a: number[], b: number[]) => number,
) {
  if (points.length < 2 || times.length !== points.length)
    return { status: "insufficient" };
  // Two best paths per terminal state give a full-window ambiguity margin, including merged histories.
  let labels = candidates(points[0]).map((s) => ({
    s,
    cost: 0.5 * (s.distance / 12) ** 2,
    path: [s.arc.id],
  }));
  for (let i = 1; i < points.length; i++) {
    const dt = (times[i] - times[i - 1]) / 1e6,
      observed = distance(points[i - 1], points[i]);
    if (dt <= 0 || dt > 180) return { status: "gap" };
    const next: typeof labels = [];
    for (const end of candidates(points[i])) {
      const byEnd: typeof labels = [];
      for (const l of labels) {
        const a = l.s.arc,
          b = end.arc,
          budget = (dt * 110) / 3.6;
        let moved = 0,
          middle: Arc[] = [];
        if (a.id === b.id && end.u >= l.s.u) moved = (end.u - l.s.u) * a.meters;
        else {
          moved = (1 - l.s.u) * a.meters + end.u * b.meters;
          if (moved > budget) continue;
          if (a.to !== b.from) {
            const via = searchGraph(
              graph,
              a.to,
              b.from,
              a,
              budget - moved,
              (e) => e.meters,
            );
            if (!via) continue;
            middle = via;
            moved += via.reduce((n, e) => n + e.meters, 0);
          }
          if (!graph.allowed(middle.at(-1) ?? a, b)) continue;
        }
        if (moved > budget) continue;
        byEnd.push({
          s: end,
          cost:
            l.cost +
            0.5 * (end.distance / 12) ** 2 +
            Math.abs(moved - observed) / 35,
          path: [...l.path, ...middle.map((x) => x.id), b.id],
        });
      }
      next.push(...byEnd.sort((a, b) => a.cost - b.cost).slice(0, 2));
    }
    labels = next;
  }
  labels.sort((a, b) => a.cost - b.cost);
  if (!labels.length) return { status: "no_supported_path" };
  const margin = labels.length > 1 ? labels[1].cost - labels[0].cost : null;
  return margin !== null && margin < 1
    ? { status: "ambiguous", margin }
    : { status: "candidate", margin, path: labels[0].path };
}
