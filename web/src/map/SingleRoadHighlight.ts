import type { Roads } from "../contracts";
import type { RoutingNetwork } from "../demo/DemoOdSchedule";
/** Display only: opposing carriageways share one lit stroke. Routing, vehicle
 * coordinates, direction and statistics always retain both original ways. */
export function singleRoadHighlight(
  roads: Roads,
  network?: RoutingNetwork,
): Roads {
  const tags = new Map(network?.ways.map((w) => [w.id, w.tags]) || []);
  const loaded=new Map(roads.features.map(r=>[r.properties.edge_id,r]));
  const names=new Map(roads.features.map(r=>[r.properties.edge_id,r.properties.name]));
  const endpoints=new Map<string, Set<string>>();
  for(const w of network?.ways||[]) {
    const road=loaded.get(w.id),name=names.get(w.id);
    if(!road||!name)continue;
    for(const node of [w.nodes[0],w.nodes.at(-1)!]) {
      const key=node+"|"+road.properties.highway;
      const set=endpoints.get(key)||new Set<string>();set.add(name);endpoints.set(key,set);
    }
  }
  // Recover a missing display corridor name only from the exact source nodes
  // at both ends and a unique shared named continuation of the same class.
  // No geometric name guessing; source attributes and routing remain intact.
  for(const w of network?.ways||[]) {
    const r=loaded.get(w.id);if(!r||names.get(w.id)||
      JSON.stringify(w.coordinates)!==JSON.stringify(r.geometry.coordinates))continue;
    const a=endpoints.get(w.nodes[0]+"|"+r.properties.highway),
      b=endpoints.get(w.nodes.at(-1)!+"|"+r.properties.highway);
    const common=[...(a||[])].filter(n=>b?.has(n));
    if(common.length===1)names.set(w.id,common[0]);
  }
  const retained: Roads["features"] = [],
    result: Roads["features"] = [];
  const xy = (p: number[]) => [p[0] * 95700, p[1] * 111200];
  const directionOf = (road: Roads["features"][number]) => {
    const c = road.geometry.coordinates, a = xy(c[0]), b = xy(c.at(-1)!);
    const sign = road.properties.oneway === "-1" ? -1 : 1;
    return [(b[0] - a[0]) * sign, (b[1] - a[1]) * sign];
  };
  const ordered = [...roads.features].sort((a, b) =>
    b.properties.length - a.properties.length ||
    a.properties.edge_id.localeCompare(b.properties.edge_id));
  const axes = new Map<string, number[]>();
  const corridorKey = (r: Roads["features"][number]) => {
    const p=r.properties,t=tags.get(p.edge_id)||p;
    return [names.get(p.edge_id),p.highway,t.layer||"0",t.bridge||"no",t.tunnel||"no"].join("|");
  };
  for(const road of ordered) {
    const d=directionOf(road), key=corridorKey(road);
    if (!axes.has(key) && Math.hypot(...d)>1) axes.set(key,d);
  }
  const preferred = (r: Roads["features"][number]) => {
    const axis=axes.get(corridorKey(r)),d=directionOf(r);
    return !axis || d[0]*axis[0]+d[1]*axis[1]>=0 ? 0 : 1;
  };
  const parallel = (
    p: number[],
    a: number[],
    b: number[],
    direction: number[],
  ) => {
    const q = xy(p),
      u = xy(a),
      v = xy(b),
      dx = v[0] - u[0],
      dy = v[1] - u[1],
      length = Math.hypot(dx, dy);
    if (!length) return false;
    const t = ((q[0] - u[0]) * dx + (q[1] - u[1]) * dy) / (length * length);
    // Carriageway endpoints can be staggered by a few metres at junctions.
    // This only recognizes an existing parallel primitive; it adds no geometry.
    if (t < -32 / length || t > 1 + 32 / length) return false;
    return (
      Math.hypot(q[0] - u[0] - t * dx, q[1] - u[1] - t * dy) <= 32 &&
      (dx * direction[0] + dy * direction[1]) /
        (length * Math.hypot(...direction)) <
        -0.85
    );
  };
  // Choose one consistent direction along a named corridor before comparing
  // overlaps. Per-fragment length alone alternates sides at OSM split points.
  for (const road of ordered.sort(
    (a, b) =>
      preferred(a) - preferred(b) ||
      b.properties.length - a.properties.length ||
      a.properties.edge_id.localeCompare(b.properties.edge_id),
  )) {
    const p = road.properties,
      t = tags.get(p.edge_id) || {
        layer: p.layer,
        bridge: p.bridge,
        tunnel: p.tunnel,
      };
    const isOneWay = ["yes", "1", "true", "-1"].includes(p.oneway);
    const peers =
      isOneWay && names.get(p.edge_id)
        ? retained.filter((r) => {
            const rt = tags.get(r.properties.edge_id) || {
              layer: r.properties.layer,
              bridge: r.properties.bridge,
              tunnel: r.properties.tunnel,
            };
            return (
              names.get(r.properties.edge_id) === names.get(p.edge_id) &&
              r.properties.highway === p.highway &&
              ["yes", "1", "true", "-1"].includes(r.properties.oneway) &&
              (t.layer || "0") === (rt.layer || "0") &&
              (t.bridge || "no") === (rt.bridge || "no") &&
              (t.tunnel || "no") === (rt.tunnel || "no")
            );
          })
        : [];
    const offset = result.length;
    let run: number[][] = [];
    const flush = () => {
      if (run.length > 1)
        result.push({
          ...road,
          geometry: { type: "LineString", coordinates: run },
        });
      run = [];
    };
    for (let i = 1; i < road.geometry.coordinates.length; i++) {
      const a = road.geometry.coordinates[i - 1],
        b = road.geometry.coordinates[i],
        u = xy(a),
        v = xy(b),
        direction = [v[0] - u[0], v[1] - u[1]];
      if (p.oneway === "-1") direction.forEach((d, i) => (direction[i] = -d));
      const count=Math.max(2,Math.ceil(Math.hypot(...direction)/16));
      const samples=Array.from({length:count+1},(_,j)=>[
        a[0]+(b[0]-a[0])*j/count,a[1]+(b[1]-a[1])*j/count]);
      // Opposite carriageways often have different OSM split points. Test the
      // union of retained fragments, not just one fragment for all samples.
      const covered = peers.length>0 && samples.every(point => peers.some((r) => {
        const c = r.geometry.coordinates;
        return c
            .slice(1)
            .some((end, j) =>
              r.properties.oneway === "-1"
                ? parallel(point, end, c[j], direction)
                : parallel(point, c[j], end, direction),
            );
      }));
      if (covered) flush();
      else {
        if (!run.length) run.push(a);
        run.push(b);
      }
    }
    flush();
    retained.push(...result.slice(offset));
  }
  return { type: "FeatureCollection", features: result };
}
