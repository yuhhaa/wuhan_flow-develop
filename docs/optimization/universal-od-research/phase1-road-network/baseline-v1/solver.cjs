var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// <stdin>
var stdin_exports = {};
__export(stdin_exports, {
  buildGraph: () => buildGraph,
  dailyRules: () => dailyRules,
  defaultDailyInput: () => defaultDailyInput,
  planScenarios: () => planScenarios
});
module.exports = __toCommonJS(stdin_exports);

// web/src/emissions/DemoEmissionProvider.ts
function pathKm(path) {
  const rad = Math.PI / 180;
  return path.slice(1).reduce((total, b, i) => {
    const a = path[i], dlat = (b[1] - a[1]) * rad, dlon = (b[0] - a[0]) * rad;
    const h = Math.sin(dlat / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dlon / 2) ** 2;
    return total + 6371.0088 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
  }, 0);
}

// web/src/demo/DemoOdSchedule.ts
var drivable = /* @__PURE__ */ new Set([
  "motorway",
  "trunk",
  "primary",
  "secondary",
  "tertiary",
  "unclassified",
  "residential",
  "living_street",
  "service",
  "motorway_link",
  "trunk_link",
  "primary_link",
  "secondary_link",
  "tertiary_link"
]);
function buildGraph(network, roads) {
  const loaded = new Map(roads.features.map((r) => [r.properties.edge_id, r]));
  const arcs = [], outgoing = /* @__PURE__ */ new Map(), rejected = [];
  const blockedWays = /* @__PURE__ */ new Set();
  const turns = [];
  for (const r of network.restrictions) {
    const from = r.members.find((m) => m.role === "from"), to = r.members.find((m) => m.role === "to"), via = r.members.filter((m) => m.role === "via");
    const rule = r.tags["restriction:hgv"] || r.tags.restriction;
    if (from?.type === "way" && to?.type === "way" && via.length === 1 && via[0].type === "node" && /^(no_|only_)/.test(rule) && !Object.keys(r.tags).some((k) => k.includes("conditional"))) {
      turns.push({
        from: `osm-${from.ref}`,
        to: `osm-${to.ref}`,
        via: via[0].ref,
        only: rule.startsWith("only_")
      });
    } else {
      r.members.filter((m) => m.type === "way").forEach((m) => blockedWays.add(`osm-${m.ref}`));
      rejected.push(
        `restriction-${r.id}: unsupported relation; involved ways excluded`
      );
    }
  }
  for (const w of network.ways) {
    const r = loaded.get(w.id), t = w.tags;
    if (!r || blockedWays.has(w.id) || !drivable.has(t.highway) || [t.access, t.vehicle, t.motor_vehicle, t.motorcar, t.hgv].some(
      (v2) => ["no", "private", "destination", "delivery"].includes(v2)
    ) || Object.keys(t).some((k) => k.includes("conditional")))
      continue;
    if (JSON.stringify(r.geometry.coordinates) !== JSON.stringify(w.coordinates) || w.nodes.length !== w.coordinates.length) {
      rejected.push(`${w.id}: source geometry mismatch`);
      continue;
    }
    const direction = t.oneway ?? (t.junction === "roundabout" || t.highway === "motorway" ? "yes" : "no");
    if (!["yes", "1", "true", "-1", "no", "0", "false"].includes(direction)) {
      rejected.push(`${w.id}: unsupported direction ${direction}`);
      continue;
    }
    const forward = direction !== "-1", reverse = ["no", "0", "false", "-1"].includes(direction);
    for (let i = 0; i < w.nodes.length - 1; i++) {
      const a = w.coordinates[i], b = w.coordinates[i + 1], meters = pathKm([a, b]) * 1e3;
      if (meters < 0.01) continue;
      for (const rev of [false, true]) {
        if (rev ? !reverse : !forward) continue;
        const arc = {
          id: `${w.id}:${i}:${rev ? "r" : "f"}`,
          way: w.id,
          from: w.nodes[rev ? i + 1 : i],
          to: w.nodes[rev ? i : i + 1],
          a: rev ? b : a,
          b: rev ? a : b,
          meters,
          level: t.highway,
          reverse: rev,
          oneway: !(forward && reverse),
          regions: r.properties.region_ids
        };
        arcs.push(arc);
        outgoing.set(arc.from, [...outgoing.get(arc.from) || [], arc]);
      }
    }
  }
  const turnIndex = /* @__PURE__ */ new Map();
  for (const turn of turns) {
    const key = `${turn.from}|${turn.via}`, list = turnIndex.get(key) || [];
    list.push(turn);
    turnIndex.set(key, list);
  }
  const allowed = (previous, next) => {
    if (!previous) return true;
    if (previous.to !== next.from || previous.from === next.to) return false;
    return (turnIndex.get(`${previous.way}|${next.from}`) || []).every((r) => r.only ? next.way === r.to : next.way !== r.to);
  };
  return { arcs, outgoing, allowed, rejected };
}
function searchGraph(graph, origin, destination, previous, maximum, costOf, heuristic) {
  const queue = [{ node: origin, cost: 0, rank: 0, previous }];
  const best = /* @__PURE__ */ new Map();
  const push = (value) => {
    let i = queue.length;
    queue.push(value);
    while (i) {
      const p = i - 1 >> 1;
      if (queue[p].rank <= value.rank) break;
      queue[i] = queue[p];
      i = p;
    }
    queue[i] = value;
  };
  const pop = () => {
    const result = queue[0], last = queue.pop();
    if (queue.length) {
      let i = 0;
      while (i * 2 + 1 < queue.length) {
        let c = i * 2 + 1;
        if (c + 1 < queue.length && queue[c + 1].rank < queue[c].rank) c++;
        if (queue[c].rank >= last.rank) break;
        queue[i] = queue[c];
        i = c;
      }
      queue[i] = last;
    }
    return result;
  };
  while (queue.length) {
    const item = pop();
    if (item.previous && item.parent && item.cost > (best.get(item.previous.id) ?? Infinity)) continue;
    if (item.node === destination && item.parent) {
      const path = [];
      let current = item;
      while (current?.parent) {
        path.push(current.previous);
        current = current.parent;
      }
      return path.reverse();
    }
    if (item.cost > maximum) continue;
    for (const next of graph.outgoing.get(item.node) || []) {
      if (!graph.allowed(item.previous, next)) continue;
      const duration = costOf(next, item.previous, item.cost);
      if (duration === null) continue;
      const cost = item.cost + duration;
      if (cost > maximum || cost >= (best.get(next.id) ?? Infinity)) continue;
      best.set(next.id, cost);
      push({
        node: next.to,
        cost,
        rank: cost + (heuristic?.(next) || 0),
        previous: next,
        parent: item
      });
    }
  }
  return null;
}

// web/src/competition/noWaitSearch.ts
function visitNoWaitPaths(graph, from, to, depart, deadline, maxMeters, duration, allowed, limits, visit, onExpand, onReject) {
  const pending = [{ node: from, time: depart, meters: 0 }];
  while (pending.length) {
    if (performance.now() >= limits.stopAt) return "timeout";
    const state = pending.pop();
    onExpand?.(state.node, state.arc?.id ?? "", state.time, state.meters);
    if (state.node === to) {
      const path = [];
      let p = state;
      while (p?.arc) {
        path.push(p.arc);
        p = p.parent;
      }
      visit(path.reverse());
      continue;
    }
    for (const arc of graph.outgoing.get(state.node) ?? []) {
      if (limits.transitions-- <= 0) return "budget";
      const time = state.time + duration(arc), meters = state.meters + arc.meters;
      if (time <= state.time) {
        onReject?.("duration");
        continue;
      }
      if (time > deadline) {
        onReject?.("deadline");
        continue;
      }
      if (meters > maxMeters) {
        onReject?.("distance");
        continue;
      }
      if (!graph.allowed(state.arc, arc)) {
        onReject?.("turn");
        continue;
      }
      if (!allowed(arc, state.arc, state.time, time)) {
        onReject?.("policy");
        continue;
      }
      pending.push({ node: arc.to, time, meters, arc, parent: state });
    }
  }
  return "complete";
}

// web/node_modules/point-in-polygon-hao/node_modules/robust-predicates/esm/util.js
var epsilon = 11102230246251565e-32;
var splitter = 134217729;
var resulterrbound = (3 + 8 * epsilon) * epsilon;
function sum(elen, e, flen, f, h) {
  let Q, Qnew, hh, bvirt;
  let enow = e[0];
  let fnow = f[0];
  let eindex = 0;
  let findex = 0;
  if (fnow > enow === fnow > -enow) {
    Q = enow;
    enow = e[++eindex];
  } else {
    Q = fnow;
    fnow = f[++findex];
  }
  let hindex = 0;
  if (eindex < elen && findex < flen) {
    if (fnow > enow === fnow > -enow) {
      Qnew = enow + Q;
      hh = Q - (Qnew - enow);
      enow = e[++eindex];
    } else {
      Qnew = fnow + Q;
      hh = Q - (Qnew - fnow);
      fnow = f[++findex];
    }
    Q = Qnew;
    if (hh !== 0) {
      h[hindex++] = hh;
    }
    while (eindex < elen && findex < flen) {
      if (fnow > enow === fnow > -enow) {
        Qnew = Q + enow;
        bvirt = Qnew - Q;
        hh = Q - (Qnew - bvirt) + (enow - bvirt);
        enow = e[++eindex];
      } else {
        Qnew = Q + fnow;
        bvirt = Qnew - Q;
        hh = Q - (Qnew - bvirt) + (fnow - bvirt);
        fnow = f[++findex];
      }
      Q = Qnew;
      if (hh !== 0) {
        h[hindex++] = hh;
      }
    }
  }
  while (eindex < elen) {
    Qnew = Q + enow;
    bvirt = Qnew - Q;
    hh = Q - (Qnew - bvirt) + (enow - bvirt);
    enow = e[++eindex];
    Q = Qnew;
    if (hh !== 0) {
      h[hindex++] = hh;
    }
  }
  while (findex < flen) {
    Qnew = Q + fnow;
    bvirt = Qnew - Q;
    hh = Q - (Qnew - bvirt) + (fnow - bvirt);
    fnow = f[++findex];
    Q = Qnew;
    if (hh !== 0) {
      h[hindex++] = hh;
    }
  }
  if (Q !== 0 || hindex === 0) {
    h[hindex++] = Q;
  }
  return hindex;
}
function estimate(elen, e) {
  let Q = e[0];
  for (let i = 1; i < elen; i++) Q += e[i];
  return Q;
}
function vec(n) {
  return new Float64Array(n);
}

// web/node_modules/point-in-polygon-hao/node_modules/robust-predicates/esm/orient2d.js
var ccwerrboundA = (3 + 16 * epsilon) * epsilon;
var ccwerrboundB = (2 + 12 * epsilon) * epsilon;
var ccwerrboundC = (9 + 64 * epsilon) * epsilon * epsilon;
var B = vec(4);
var C1 = vec(8);
var C2 = vec(12);
var D = vec(16);
var u = vec(4);
function orient2dadapt(ax, ay, bx, by, cx, cy, detsum) {
  let acxtail, acytail, bcxtail, bcytail;
  let bvirt, c, ahi, alo, bhi, blo, _i, _j, _0, s1, s0, t1, t0, u32;
  const acx = ax - cx;
  const bcx = bx - cx;
  const acy = ay - cy;
  const bcy = by - cy;
  s1 = acx * bcy;
  c = splitter * acx;
  ahi = c - (c - acx);
  alo = acx - ahi;
  c = splitter * bcy;
  bhi = c - (c - bcy);
  blo = bcy - bhi;
  s0 = alo * blo - (s1 - ahi * bhi - alo * bhi - ahi * blo);
  t1 = acy * bcx;
  c = splitter * acy;
  ahi = c - (c - acy);
  alo = acy - ahi;
  c = splitter * bcx;
  bhi = c - (c - bcx);
  blo = bcx - bhi;
  t0 = alo * blo - (t1 - ahi * bhi - alo * bhi - ahi * blo);
  _i = s0 - t0;
  bvirt = s0 - _i;
  B[0] = s0 - (_i + bvirt) + (bvirt - t0);
  _j = s1 + _i;
  bvirt = _j - s1;
  _0 = s1 - (_j - bvirt) + (_i - bvirt);
  _i = _0 - t1;
  bvirt = _0 - _i;
  B[1] = _0 - (_i + bvirt) + (bvirt - t1);
  u32 = _j + _i;
  bvirt = u32 - _j;
  B[2] = _j - (u32 - bvirt) + (_i - bvirt);
  B[3] = u32;
  let det = estimate(4, B);
  let errbound = ccwerrboundB * detsum;
  if (det >= errbound || -det >= errbound) {
    return det;
  }
  bvirt = ax - acx;
  acxtail = ax - (acx + bvirt) + (bvirt - cx);
  bvirt = bx - bcx;
  bcxtail = bx - (bcx + bvirt) + (bvirt - cx);
  bvirt = ay - acy;
  acytail = ay - (acy + bvirt) + (bvirt - cy);
  bvirt = by - bcy;
  bcytail = by - (bcy + bvirt) + (bvirt - cy);
  if (acxtail === 0 && acytail === 0 && bcxtail === 0 && bcytail === 0) {
    return det;
  }
  errbound = ccwerrboundC * detsum + resulterrbound * Math.abs(det);
  det += acx * bcytail + bcy * acxtail - (acy * bcxtail + bcx * acytail);
  if (det >= errbound || -det >= errbound) return det;
  s1 = acxtail * bcy;
  c = splitter * acxtail;
  ahi = c - (c - acxtail);
  alo = acxtail - ahi;
  c = splitter * bcy;
  bhi = c - (c - bcy);
  blo = bcy - bhi;
  s0 = alo * blo - (s1 - ahi * bhi - alo * bhi - ahi * blo);
  t1 = acytail * bcx;
  c = splitter * acytail;
  ahi = c - (c - acytail);
  alo = acytail - ahi;
  c = splitter * bcx;
  bhi = c - (c - bcx);
  blo = bcx - bhi;
  t0 = alo * blo - (t1 - ahi * bhi - alo * bhi - ahi * blo);
  _i = s0 - t0;
  bvirt = s0 - _i;
  u[0] = s0 - (_i + bvirt) + (bvirt - t0);
  _j = s1 + _i;
  bvirt = _j - s1;
  _0 = s1 - (_j - bvirt) + (_i - bvirt);
  _i = _0 - t1;
  bvirt = _0 - _i;
  u[1] = _0 - (_i + bvirt) + (bvirt - t1);
  u32 = _j + _i;
  bvirt = u32 - _j;
  u[2] = _j - (u32 - bvirt) + (_i - bvirt);
  u[3] = u32;
  const C1len = sum(4, B, 4, u, C1);
  s1 = acx * bcytail;
  c = splitter * acx;
  ahi = c - (c - acx);
  alo = acx - ahi;
  c = splitter * bcytail;
  bhi = c - (c - bcytail);
  blo = bcytail - bhi;
  s0 = alo * blo - (s1 - ahi * bhi - alo * bhi - ahi * blo);
  t1 = acy * bcxtail;
  c = splitter * acy;
  ahi = c - (c - acy);
  alo = acy - ahi;
  c = splitter * bcxtail;
  bhi = c - (c - bcxtail);
  blo = bcxtail - bhi;
  t0 = alo * blo - (t1 - ahi * bhi - alo * bhi - ahi * blo);
  _i = s0 - t0;
  bvirt = s0 - _i;
  u[0] = s0 - (_i + bvirt) + (bvirt - t0);
  _j = s1 + _i;
  bvirt = _j - s1;
  _0 = s1 - (_j - bvirt) + (_i - bvirt);
  _i = _0 - t1;
  bvirt = _0 - _i;
  u[1] = _0 - (_i + bvirt) + (bvirt - t1);
  u32 = _j + _i;
  bvirt = u32 - _j;
  u[2] = _j - (u32 - bvirt) + (_i - bvirt);
  u[3] = u32;
  const C2len = sum(C1len, C1, 4, u, C2);
  s1 = acxtail * bcytail;
  c = splitter * acxtail;
  ahi = c - (c - acxtail);
  alo = acxtail - ahi;
  c = splitter * bcytail;
  bhi = c - (c - bcytail);
  blo = bcytail - bhi;
  s0 = alo * blo - (s1 - ahi * bhi - alo * bhi - ahi * blo);
  t1 = acytail * bcxtail;
  c = splitter * acytail;
  ahi = c - (c - acytail);
  alo = acytail - ahi;
  c = splitter * bcxtail;
  bhi = c - (c - bcxtail);
  blo = bcxtail - bhi;
  t0 = alo * blo - (t1 - ahi * bhi - alo * bhi - ahi * blo);
  _i = s0 - t0;
  bvirt = s0 - _i;
  u[0] = s0 - (_i + bvirt) + (bvirt - t0);
  _j = s1 + _i;
  bvirt = _j - s1;
  _0 = s1 - (_j - bvirt) + (_i - bvirt);
  _i = _0 - t1;
  bvirt = _0 - _i;
  u[1] = _0 - (_i + bvirt) + (bvirt - t1);
  u32 = _j + _i;
  bvirt = u32 - _j;
  u[2] = _j - (u32 - bvirt) + (_i - bvirt);
  u[3] = u32;
  const Dlen = sum(C2len, C2, 4, u, D);
  return D[Dlen - 1];
}
function orient2d(ax, ay, bx, by, cx, cy) {
  const detleft = (ay - cy) * (bx - cx);
  const detright = (ax - cx) * (by - cy);
  const det = detleft - detright;
  const detsum = Math.abs(detleft + detright);
  if (Math.abs(det) >= ccwerrboundA * detsum) return det;
  return -orient2dadapt(ax, ay, bx, by, cx, cy, detsum);
}

// web/node_modules/point-in-polygon-hao/node_modules/robust-predicates/esm/orient3d.js
var o3derrboundA = (7 + 56 * epsilon) * epsilon;
var o3derrboundB = (3 + 28 * epsilon) * epsilon;
var o3derrboundC = (26 + 288 * epsilon) * epsilon * epsilon;
var bc = vec(4);
var ca = vec(4);
var ab = vec(4);
var at_b = vec(4);
var at_c = vec(4);
var bt_c = vec(4);
var bt_a = vec(4);
var ct_a = vec(4);
var ct_b = vec(4);
var bct = vec(8);
var cat = vec(8);
var abt = vec(8);
var u2 = vec(4);
var _8 = vec(8);
var _8b = vec(8);
var _16 = vec(16);
var _12 = vec(12);
var fin = vec(192);
var fin2 = vec(192);

// web/node_modules/point-in-polygon-hao/node_modules/robust-predicates/esm/incircle.js
var iccerrboundA = (10 + 96 * epsilon) * epsilon;
var iccerrboundB = (4 + 48 * epsilon) * epsilon;
var iccerrboundC = (44 + 576 * epsilon) * epsilon * epsilon;
var bc2 = vec(4);
var ca2 = vec(4);
var ab2 = vec(4);
var aa = vec(4);
var bb = vec(4);
var cc = vec(4);
var u3 = vec(4);
var v = vec(4);
var axtbc = vec(8);
var aytbc = vec(8);
var bxtca = vec(8);
var bytca = vec(8);
var cxtab = vec(8);
var cytab = vec(8);
var abt2 = vec(8);
var bct2 = vec(8);
var cat2 = vec(8);
var abtt = vec(4);
var bctt = vec(4);
var catt = vec(4);
var _82 = vec(8);
var _162 = vec(16);
var _16b = vec(16);
var _16c = vec(16);
var _32 = vec(32);
var _32b = vec(32);
var _48 = vec(48);
var _64 = vec(64);
var fin3 = vec(1152);
var fin22 = vec(1152);

// web/node_modules/point-in-polygon-hao/node_modules/robust-predicates/esm/insphere.js
var isperrboundA = (16 + 224 * epsilon) * epsilon;
var isperrboundB = (5 + 72 * epsilon) * epsilon;
var isperrboundC = (71 + 1408 * epsilon) * epsilon * epsilon;
var ab3 = vec(4);
var bc3 = vec(4);
var cd = vec(4);
var de = vec(4);
var ea = vec(4);
var ac = vec(4);
var bd = vec(4);
var ce = vec(4);
var da = vec(4);
var eb = vec(4);
var abc = vec(24);
var bcd = vec(24);
var cde = vec(24);
var dea = vec(24);
var eab = vec(24);
var abd = vec(24);
var bce = vec(24);
var cda = vec(24);
var deb = vec(24);
var eac = vec(24);
var adet = vec(1152);
var bdet = vec(1152);
var cdet = vec(1152);
var ddet = vec(1152);
var edet = vec(1152);
var abdet = vec(2304);
var cddet = vec(2304);
var cdedet = vec(3456);
var deter = vec(5760);
var _83 = vec(8);
var _8b2 = vec(8);
var _8c = vec(8);
var _163 = vec(16);
var _24 = vec(24);
var _482 = vec(48);
var _48b = vec(48);
var _96 = vec(96);
var _192 = vec(192);
var _384x = vec(384);
var _384y = vec(384);
var _384z = vec(384);
var _768 = vec(768);
var xdet = vec(96);
var ydet = vec(96);
var zdet = vec(96);
var fin4 = vec(1152);

// web/node_modules/point-in-polygon-hao/dist/esm/index.js
function pointInPolygon(p, polygon) {
  var i;
  var ii;
  var k = 0;
  var f;
  var u1;
  var v1;
  var u22;
  var v2;
  var currentP;
  var nextP;
  var x = p[0];
  var y = p[1];
  var numContours = polygon.length;
  for (i = 0; i < numContours; i++) {
    ii = 0;
    var contour = polygon[i];
    var contourLen = contour.length - 1;
    currentP = contour[0];
    if (currentP[0] !== contour[contourLen][0] && currentP[1] !== contour[contourLen][1]) {
      throw new Error("First and last coordinates in a ring must be the same");
    }
    u1 = currentP[0] - x;
    v1 = currentP[1] - y;
    for (ii; ii < contourLen; ii++) {
      nextP = contour[ii + 1];
      u22 = nextP[0] - x;
      v2 = nextP[1] - y;
      if (v1 === 0 && v2 === 0) {
        if (u22 <= 0 && u1 >= 0 || u1 <= 0 && u22 >= 0) {
          return 0;
        }
      } else if (v2 >= 0 && v1 <= 0 || v2 <= 0 && v1 >= 0) {
        f = orient2d(u1, u22, v1, v2, 0, 0);
        if (f === 0) {
          return 0;
        }
        if (f > 0 && v2 > 0 && v1 <= 0 || f < 0 && v2 <= 0 && v1 > 0) {
          k++;
        }
      }
      currentP = nextP;
      v1 = v2;
      u1 = u22;
    }
  }
  if (k % 2 === 0) {
    return false;
  }
  return true;
}

// web/node_modules/@turf/invariant/dist/esm/index.js
function getCoord(coord) {
  if (!coord) {
    throw new Error("coord is required");
  }
  if (!Array.isArray(coord)) {
    if (coord.type === "Feature" && coord.geometry !== null && coord.geometry.type === "Point") {
      return [...coord.geometry.coordinates];
    }
    if (coord.type === "Point") {
      return [...coord.coordinates];
    }
  }
  if (Array.isArray(coord) && coord.length >= 2 && !Array.isArray(coord[0]) && !Array.isArray(coord[1])) {
    return [...coord];
  }
  throw new Error("coord must be GeoJSON Point or an Array of numbers");
}
function getGeom(geojson) {
  if (geojson.type === "Feature") {
    return geojson.geometry;
  }
  return geojson;
}

// web/node_modules/@turf/boolean-point-in-polygon/dist/esm/index.js
function booleanPointInPolygon(point, polygon, options = {}) {
  if (!point) {
    throw new Error("point is required");
  }
  if (!polygon) {
    throw new Error("polygon is required");
  }
  const pt = getCoord(point);
  const geom = getGeom(polygon);
  const type = geom.type;
  const bbox = polygon.bbox;
  let polys = geom.coordinates;
  if (bbox && inBBox(pt, bbox) === false) {
    return false;
  }
  if (type === "Polygon") {
    polys = [polys];
  }
  let result = false;
  for (var i = 0; i < polys.length; ++i) {
    const polyResult = pointInPolygon(pt, polys[i]);
    if (polyResult === 0) return options.ignoreBoundary ? false : true;
    else if (polyResult) result = true;
  }
  return result;
}
function inBBox(pt, bbox) {
  return bbox[0] <= pt[0] && bbox[1] <= pt[1] && bbox[2] >= pt[0] && bbox[3] >= pt[1];
}
var turf_boolean_point_in_polygon_default = booleanPointInPolygon;

// web/src/simulation/policy.ts
var cross = (a, b) => a[0] * b[1] - a[1] * b[0];
function interiorIntervals(a, b, geometry) {
  const cuts = [0, 1], d = [b[0] - a[0], b[1] - a[1]];
  const rings = geometry.type === "Polygon" ? geometry.coordinates : geometry.coordinates.flat();
  for (const ring of rings)
    for (let i = 1; i < ring.length; i++) {
      const c = ring[i - 1], e = [ring[i][0] - c[0], ring[i][1] - c[1]], den = cross(d, e);
      if (Math.abs(den) < 1e-16) continue;
      const q = [c[0] - a[0], c[1] - a[1]], t = cross(q, e) / den, u4 = cross(q, d) / den;
      if (t > 0 && t < 1 && u4 >= 0 && u4 <= 1) cuts.push(t);
    }
  const sorted = [...new Set(cuts)].sort((x, y) => x - y), intervals = [];
  for (let i = 1; i < sorted.length; i++) {
    const x = sorted[i - 1], y = sorted[i], m = (x + y) / 2;
    if (turf_boolean_point_in_polygon_default([a[0] + d[0] * m, a[1] + d[1] * m], geometry, {
      ignoreBoundary: true
    }))
      intervals.push([x, y]);
  }
  return intervals;
}
function windowContains(seconds2, windows) {
  const t = (seconds2 % 86400 + 86400) % 86400;
  return windows.some(([a, b]) => a < b ? t >= a && t < b : t >= a || t < b);
}
function nominalDeniedAt(rule, vehicle, absoluteMs, openingDayWindows = false) {
  if ("coverage" in rule) {
    if (!rule.vehicleClass.includes(vehicle.vehicleClass) || !rule.energyType.includes(vehicle.energyType)) return false;
    const local = new Date(absoluteMs + 8 * 36e5);
    const seconds3 = local.getUTCHours() * 3600 + local.getUTCMinutes() * 60 + local.getUTCSeconds();
    return rule.prohibitedTimeWindows.some(([start, end]) => {
      if (!windowContains(seconds3, [[start, end]])) return false;
      const opening = start > end && seconds3 < end ? new Date(+local - 864e5) : local;
      const date = opening.toISOString().slice(0, 10);
      return date >= rule.effectiveFrom && date <= rule.effectiveTo && rule.weekdays.includes(opening.getUTCDay());
    });
  }
  const day2 = new Date(absoluteMs + 8 * 36e5).toISOString().slice(0, 10);
  const inDate = day2 >= rule.effectiveFrom && day2 <= rule.effectiveTo;
  if (!openingDayWindows && !inDate) return false;
  const hasUnknown = vehicle.energyType === "unknown" || vehicle.vehicleClass === "unknown" || vehicle.vehicleBodyType === "unknown";
  if (!hasUnknown && rule.exceptions.includes(vehicle.energyType)) return false;
  const applicable = (vehicle.vehicleClass === "unknown" || rule.vehicleClass.includes(vehicle.vehicleClass)) && (hasUnknown || rule.energyType.includes(vehicle.energyType)) && (vehicle.vehicleBodyType === "unknown" || rule.vehicleBodyType.includes(vehicle.vehicleBodyType));
  if (!applicable) return false;
  const seconds2 = absoluteMs / 1e3 + 8 * 3600;
  if (openingDayWindows) {
    return inDate && rule.allowedTimeWindows.length > 0 && !windowContains(seconds2, rule.allowedTimeWindows) || rule.prohibitedTimeWindows.some(([start, end]) => {
      if (!windowContains(seconds2, [[start, end]])) return false;
      const afterMidnight = start > end && (seconds2 % 86400 + 86400) % 86400 < end;
      const opening = afterMidnight ? new Date(absoluteMs + 8 * 36e5 - 864e5).toISOString().slice(0, 10) : day2;
      return opening >= rule.effectiveFrom && opening <= rule.effectiveTo;
    });
  }
  return rule.allowedTimeWindows.length > 0 && !windowContains(seconds2, rule.allowedTimeWindows) || windowContains(seconds2, rule.prohibitedTimeWindows);
}
function deniedAt(rule, vehicle, ms, openingDay = false, margin = 0) {
  if (nominalDeniedAt(rule, vehicle, ms, openingDay)) return true;
  if (!margin) return false;
  const start = ms - margin * 1e3;
  if (nominalDeniedAt(rule, vehicle, start, openingDay)) return true;
  const dayMs = 864e5, offset = 8 * 36e5;
  const switches = [0, ...rule.allowedTimeWindows.flat(), ...rule.prohibitedTimeWindows.flat()];
  for (let day2 = Math.floor((start + offset) / dayMs); day2 <= Math.floor((ms + offset) / dayMs); day2++)
    for (const second of switches) {
      const cut = day2 * dayMs - offset + second * 1e3;
      if (start < cut && cut < ms && nominalDeniedAt(rule, vehicle, cut, openingDay)) return true;
    }
  return false;
}
var zoneCache = /* @__PURE__ */ new WeakMap();
var graphCache = /* @__PURE__ */ new WeakMap();
function cachedInterior(rule, arc) {
  let cache = zoneCache.get(rule.geometry);
  if (!cache) {
    cache = /* @__PURE__ */ new WeakMap();
    zoneCache.set(rule.geometry, cache);
  }
  let spans = cache.get(arc);
  if (!spans) {
    spans = interiorIntervals(arc.a, arc.b, rule.geometry);
    cache.set(arc, spans);
  }
  return spans;
}
function policyViolation(use, previous, vehicle, originMs, rules, checkPreviousInterval = false, onViolation, margin = 0) {
  for (const rule of rules) {
    if (rule.excludedRoadIds.includes(use.arc.way)) continue;
    const spans = "coverage" in rule ? rule.coverage.get(use.arc.id) : cachedInterior(rule, use.arc);
    if (!spans) continue;
    for (const [lo, hi] of spans) {
      if (rule.roadRestriction === "entry" && lo === 0 && previous && ("coverage" in rule ? rule.coverage.get(previous.id)?.some(([, end]) => end === 1) : checkPreviousInterval ? !rule.excludedRoadIds.includes(previous.way) && cachedInterior(rule, previous).some(([, end]) => end === 1) : turf_boolean_point_in_polygon_default(previous.a, rule.geometry, { ignoreBoundary: true }))) continue;
      const from = use.timeAtFraction ? use.timeAtFraction(lo) : use.start + lo * (use.end - use.start), to = use.timeAtFraction ? use.timeAtFraction(hi) : use.start + hi * (use.end - use.start);
      const cuts = [from, Math.max(from, to - 1e-6)];
      if (rule.roadRestriction === "occupancy") {
        for (let day2 = Math.floor(from / 86400) - 1; day2 <= Math.floor(to / 86400) + 1; day2++)
          for (const w of [
            ...rule.allowedTimeWindows,
            ...rule.prohibitedTimeWindows
          ])
            for (const t of w)
              if (day2 * 86400 + t > from && day2 * 86400 + t < to)
                cuts.push(day2 * 86400 + t);
      }
      if (rule.roadRestriction === "occupancy") {
        for (let midnight = (Math.floor(from / 86400) + 1) * 86400; midnight < to; midnight += 86400) cuts.push(midnight);
      }
      const violation = (rule.roadRestriction === "entry" ? [from] : cuts).find((t) => deniedAt(rule, vehicle, originMs + t * 1e3, checkPreviousInterval, margin));
      if (violation !== void 0) {
        onViolation?.(rule, from, to, violation);
        return `${rule.policyId}: ${use.arc.id} @ ${("coverage" in rule ? violation : from).toFixed(1)}s`;
      }
    }
  }
  return null;
}
function validateJourney(graph, uses, vehicle, originMs, rules, previous, checkPreviousInterval = false, margin = 0) {
  const errors = [];
  let validArcs = graphCache.get(graph);
  if (!validArcs) {
    validArcs = new Map(graph.arcs.map((a) => [a.id, a]));
    graphCache.set(graph, validArcs);
  }
  for (let i = 0; i < uses.length; i++) {
    const use = uses[i], prev = i ? uses[i - 1].arc : previous;
    const source = validArcs.get(use.arc.id);
    if (!source || source !== use.arc && JSON.stringify(source) !== JSON.stringify(use.arc))
      errors.push(`unknown or altered arc ${use.arc.id}`);
    if (!graph.allowed(prev, use.arc))
      errors.push(`disconnected/turn restriction ${use.arc.id}`);
    if (!(use.end > use.start) || i && Math.abs(uses[i - 1].end - use.start) > 0.01)
      errors.push(`invalid time ${use.arc.id}`);
    const error = policyViolation(use, prev, vehicle, originMs, rules, checkPreviousInterval, void 0, margin);
    if (error) errors.push(error);
  }
  return errors;
}

// web/src/competition/departureEvents.ts
function candidateDepartures(paths, rules, planned, windowSeconds, deadlineSeconds, seconds2, margin = 0) {
  const waits = /* @__PURE__ */ new Set([0, windowSeconds]);
  for (let w = 300; w < windowSeconds; w += 300) waits.add(w);
  function addBoundary(w) {
    for (const t of [Math.ceil(w) - 1, Math.ceil(w), Math.floor(w) + 1])
      if (t >= 0 && t <= windowSeconds) waits.add(t);
  }
  for (const path of paths) {
    let elapsed = 0;
    for (const arc of path) {
      const duration = seconds2(arc);
      for (const rule of rules) {
        if (rule.excludedRoadIds.includes(arc.way)) continue;
        const spans = "coverage" in rule ? rule.coverage.get(arc.id) : cachedInterior(rule, arc);
        for (const [lo, hi] of spans ?? []) {
          for (const fraction of rule.roadRestriction === "entry" ? [lo] : [lo, hi]) {
            const first = planned + elapsed + duration * fraction;
            for (let day2 = Math.floor(first / 86400) - 1; day2 <= Math.floor((first + windowSeconds) / 86400) + 1; day2++) {
              for (const t of [
                0,
                ...rule.allowedTimeWindows.flat(),
                ...rule.prohibitedTimeWindows.flat()
              ]) {
                addBoundary(day2 * 86400 + t - first);
                if (margin) addBoundary(day2 * 86400 + t + margin - first);
              }
            }
          }
        }
      }
      elapsed += duration;
    }
    addBoundary(deadlineSeconds - elapsed);
  }
  return [...waits].sort((a, b) => a - b);
}

// web/src/od/router.ts
var defaultOdQuality = {
  minimumDistanceM: 300,
  minimumDurationSeconds: 60,
  maximumDurationSeconds: 36 * 3600,
  maximumStraightLineSpeedKmh: 100,
  maximumSnapDistanceM: 75,
  ambiguousSnapToleranceM: 5,
  maximumRouteMeters: 8e4,
  routeTimeToleranceRatio: 1.5,
  cacheEntries: 256
};
var roadSpeeds = [["motorway", 45], ["trunk", 45], ["primary", 35], ["secondary", 30], ["tertiary", 25], ["service", 12]];
var otherRoadSpeed = 18;
var maxReferenceSpeed = Math.max(otherRoadSpeed, ...roadSpeeds.map(([, v2]) => v2));
var estimatedRoadSpeed = (level) => roadSpeeds.find(([prefix]) => level.startsWith(prefix))?.[1] ?? otherRoadSpeed;
function lowerBoundSeconds(meters, certifiedMaximum) {
  return certifiedMaximum !== null && Number.isFinite(certifiedMaximum) && certifiedMaximum > 0 ? meters * 3.6 / certifiedMaximum : 0;
}

// web/src/competition/routeCertificate.ts
var day = 86400;
function calendar(rule, q, arrival) {
  const origin = Date.parse(q.date + "T00:00:00Z");
  const intervals = [];
  const onDay = (n) => {
    const date = new Date(origin + n * day * 1e3);
    const iso = date.toISOString().slice(0, 10);
    return iso >= rule.effectiveFrom && iso <= rule.effectiveTo && (!("coverage" in rule) || rule.weekdays.includes(date.getUTCDay()));
  };
  const last = Math.floor(arrival / day) + 1;
  for (let n = -2; n <= last; n++) {
    const base = n * day;
    for (const [a, b] of rule.prohibitedTimeWindows) {
      if (a < b) {
        if (onDay(n)) intervals.push([base + a, base + b]);
      } else {
        if (onDay(n)) intervals.push([base + a, base + day]);
        const openingDay = "coverage" in rule || !!q.searchVersion;
        if (onDay(openingDay ? n : n + 1) && b > 0)
          intervals.push([base + day, base + day + b]);
      }
    }
    if (rule.allowedTimeWindows.length && onDay(n)) {
      const cuts = [
        .../* @__PURE__ */ new Set([0, day, ...rule.allowedTimeWindows.flat()])
      ].sort((a, b) => a - b);
      for (let i = 1; i < cuts.length; i++) {
        const t = (cuts[i - 1] + cuts[i]) / 2;
        if (!rule.allowedTimeWindows.some(
          ([a, b]) => a < b ? t >= a && t < b : t >= a || t < b
        ))
          intervals.push([base + cuts[i - 1], base + cuts[i]]);
      }
    }
  }
  const closed = [];
  for (const [start, end] of intervals.sort((a, b) => a[0] - b[0])) {
    const effectiveEnd = end + (q.releaseMarginS ?? 0), prev = closed.at(-1);
    if (prev && start <= prev[1]) prev[1] = Math.max(prev[1], effectiveEnd);
    else closed.push([start, effectiveEnd]);
  }
  return closed;
}
var graphIndex = /* @__PURE__ */ new WeakMap();
function certifyRoute(graph, plan, q, rules, origin, destination) {
  const errors = [];
  const edges = [];
  const latest = q.departure + q.deadline * 60;
  if (!Number.isFinite(plan.arrive) || plan.arrive > latest || !(plan.arrive > plan.depart) || plan.depart < q.departure || plan.depart > q.departure + q.window * 60 || plan.depart - q.departure !== plan.waitS)
    errors.push("\u8D77\u70B9\u7B49\u5F85\u6216\u5230\u8FBE\u65F6\u9650\u4E0D\u7B26");
  const policies = rules.map((rule) => ({
    rule: rule.policyId,
    zone: rule.zoneId,
    mode: rule.roadRestriction,
    prohibited: rule.prohibitedTimeWindows,
    allowed: rule.allowedTimeWindows,
    closed: calendar(rule, q, latest),
    margin: q.releaseMarginS ?? 0,
    exempt: rule.exceptions.includes(q.energy),
    applies: rule.vehicleClass.includes(q.vehicleClass) && rule.energyType.includes(q.energy) && rule.vehicleBodyType.includes("box")
  }));
  let index = graphIndex.get(graph);
  if (!index) {
    index = new Map(graph.arcs.map((a) => [a.id, a]));
    graphIndex.set(graph, index);
  }
  const eq = (p, b) => p?.length === b.length && p.every((x, i) => Math.abs(x - b[i]) < 1e-12);
  const covered = (r, a) => "coverage" in r ? r.coverage.get(a.id) ?? [] : cachedInterior(r, a);
  if (!plan.edgeIds.length || plan.timestamps.length !== plan.edgeIds.length + 1 || plan.path.length !== plan.timestamps.length || plan.depart !== plan.timestamps[0] || plan.arrive !== plan.timestamps.at(-1))
    errors.push("\u8DEF\u7EBF\u51E0\u4F55\u6216\u901A\u884C\u65F6\u523B\u6570\u91CF\u4E0D\u4E00\u81F4");
  let previous;
  for (const [i, id] of plan.edgeIds.entries()) {
    const arc = index.get(id), enter = plan.timestamps[i], leave = plan.timestamps[i + 1];
    if (!arc) {
      errors.push("\u672A\u767B\u8BB0\u6709\u5411\u8FB9 " + id);
      break;
    }
    const row = {
      id,
      road: arc.way,
      enter,
      leave,
      decision: "\u901A\u8FC7",
      zones: []
    };
    if (!eq(plan.path[i], arc.a) || !eq(plan.path[i + 1], arc.b) || (previous?.to ?? origin) !== arc.from || !graph.allowed(previous, arc) || !(leave > enter) || Math.abs(
      leave - enter - arc.meters * 3.6 / estimatedRoadSpeed(arc.level)
    ) > 1e-7) {
      errors.push(id + " \u7684\u51E0\u4F55\u3001\u65B9\u5411\u3001\u8F6C\u5411\u6216\u901A\u884C\u65F6\u523B\u4E0D\u7B26");
      row.decision = "\u9A8C\u8BC1\u5931\u8D25";
    }
    for (const [j, r] of rules.entries()) {
      const policy = policies[j];
      for (const [lo, hi] of covered(r, arc)) {
        const start = enter + (leave - enter) * lo, end = enter + (leave - enter) * hi;
        const continuation = r.roadRestriction === "entry" && lo === 0 && previous && !r.excludedRoadIds.includes(previous.way) && covered(r, previous).some(([, v2]) => v2 === 1);
        const decision = r.excludedRoadIds.includes(arc.way) ? "\u9053\u8DEF\u6392\u9664" : policy.exempt ? "\u8F66\u8F86\u8C41\u514D" : !policy.applies ? "\u8F66\u578B\u6216\u80FD\u6E90\u4E0D\u9002\u7528" : continuation ? "\u533A\u5185\u5EF6\u7EED" : policy.closed.some(
          ([a, b]) => r.roadRestriction === "entry" ? a <= start && start < b : start < b && end > a
        ) ? "\u8FDD\u53CD\u7981\u4EE4" : "\u653E\u884C\u65F6\u6BB5";
        row.zones.push({
          rule: r.policyId,
          zone: r.zoneId,
          fraction: [lo, hi],
          enter: start,
          leave: end,
          decision
        });
        if (decision === "\u8FDD\u53CD\u7981\u4EE4") {
          row.decision = decision;
          errors.push(id + " / " + r.policyId + " \u590D\u6838\u53D1\u73B0\u7981\u884C\u51B2\u7A81");
        }
      }
    }
    if (!row.zones.length && row.decision === "\u901A\u8FC7")
      row.decision = rules.length ? "\u672A\u8FDB\u5165\u7EA6\u675F\u8303\u56F4" : "\u65E0\u542F\u7528\u7EA6\u675F";
    edges.push(row);
    previous = arc;
  }
  if (previous?.to !== destination) errors.push("\u7EC8\u70B9\u4E0D\u4E00\u81F4");
  return { policies, edges, errors };
}

// web/src/competition/customPolicy.ts
var policySchema = "wuhan-hypothesis-v1";
function validDate(v2) {
  const ms = Date.parse(v2 + "T00:00:00Z");
  return /^\d{4}-\d\d-\d\d$/.test(v2) && Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === v2;
}
function subset(list, options) {
  return Array.isArray(list) && list.length > 0 && new Set(list).size === list.length && list.every((x) => options.includes(x));
}
function validatePolicy(p) {
  if (!p || p.schema !== policySchema || !Array.isArray(p.rules) || p.rules.length > 12)
    throw Error("\u5047\u8BBE\u653F\u7B56\u683C\u5F0F\u65E0\u6548\uFF0C\u6700\u591A\u652F\u6301 12 \u6761\u89C4\u5219");
  const ids = /* @__PURE__ */ new Set();
  for (const r of p.rules) {
    if (!r || typeof r.id !== "string" || !/^[-\w]{1,32}$/.test(r.id) || ids.has(r.id))
      throw Error("\u89C4\u5219\u6807\u8BC6\u65E0\u6548\u6216\u91CD\u590D");
    ids.add(r.id);
    if (typeof r.enabled !== "boolean" || !["region", "way"].includes(r.scope) || typeof r.target !== "string" || !(r.scope === "way" ? /^osm-\d+$/ : /^[A-Z]+-\d+$/).test(r.target) || !["both", "forward", "reverse"].includes(r.direction) || r.scope === "region" && r.direction !== "both" || !["entry", "occupancy"].includes(r.access) || !validDate(r.from) || !validDate(r.to) || r.from > r.to || !subset(r.weekdays, [0, 1, 2, 3, 4, 5, 6]) || !subset(r.classes, ["light", "medium", "heavy"]) || !subset(r.energies, ["fuel", "electric"]) || !Number.isInteger(r.start) || !Number.isInteger(r.end) || r.start < 0 || r.start >= 1440 || r.end < 0 || r.end > 1440 || r.start === r.end)
      throw Error(r.id + " \u7684\u8303\u56F4\u3001\u65E5\u671F\u3001\u65F6\u6BB5\u6216\u8F66\u8F86\u9009\u62E9\u65E0\u6548");
  }
}

// web/src/od/aggregate.ts
function shanghaiDate(ms) {
  return new Date(ms + 8 * 36e5).toISOString().slice(0, 10);
}
function shanghaiOrigin(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw Error("Invalid date");
  const ms = Date.parse(`${date}T00:00:00+08:00`);
  if (!Number.isFinite(ms) || shanghaiDate(ms) !== date) throw Error("Invalid date");
  return ms;
}

// web/src/competition/mapAccess.ts
var interior = /^pick:(osm-\d+):(\d+):([1-9]\d{0,5})$/;
var isMapStop = (id) => /^node:\d+$/.test(id) || interior.test(id);
var stopNode = (id) => id.replace(/^node:/, "");

// web/src/competition/planner.ts
var pairs = [
  { label: "\u8DE8\u533A\u8FD0\u8F93 \xB7 \u53BB\u7A0B", origin: "4739304773", destination: "1230843748" },
  { label: "\u8DE8\u533A\u8FD0\u8F93 \xB7 \u8FD4\u7A0B", origin: "1230843748", destination: "4739304773" },
  { label: "\u77ED\u9014\u901A\u9053", origin: "1589270156", destination: "1589270150" },
  {
    label: "\u533A\u5916\u573A\u7AD9\u81F3\u9650\u884C\u9762\u5185\u8282\u70B9",
    origin: "4739304773",
    destination: "1877156670"
  },
  {
    label: "\u4E1C\u6E56\u9644\u8FD1 \xB7 \u56FA\u5B9A\u8282\u70B9",
    origin: "1370793070",
    destination: "2401101706"
  },
  {
    label: "\u6768\u6625\u6E56\u9644\u8FD1 \xB7 \u56FA\u5B9A\u8282\u70B9",
    origin: "13819742856",
    destination: "1192679546"
  },
  {
    label: "\u4E1C\u897F\u6E56\u9644\u8FD1 \xB7 \u56FA\u5B9A\u8282\u70B9",
    origin: "3589215666",
    destination: "3044755163"
  },
  {
    label: "\u6C5F\u590F\u7EB8\u574A\u9644\u8FD1 \xB7 \u56FA\u5B9A\u8282\u70B9",
    origin: "10000052101",
    destination: "4513931652"
  }
];
var stops = [
  ["4739304773", "\u8DE8\u533A\u53BB\u7A0B\u8D77\u70B9"],
  ["1230843748", "\u8DE8\u533A\u53BB\u7A0B\u7EC8\u70B9"],
  ["1589270156", "\u77ED\u9014\u901A\u9053\u8D77\u70B9"],
  ["1589270150", "\u77ED\u9014\u901A\u9053\u7EC8\u70B9"],
  ["1877156670", "\u9650\u884C\u9762\u5185\u8282\u70B9"],
  ["1370793070", "\u4E1C\u6E56\u9644\u8FD1 A"],
  ["2401101706", "\u4E1C\u6E56\u9644\u8FD1 B"],
  ["13819742856", "\u6768\u6625\u6E56\u9644\u8FD1 A"],
  ["1192679546", "\u6768\u6625\u6E56\u9644\u8FD1 B"],
  ["3589215666", "\u4E1C\u897F\u6E56\u9644\u8FD1 A"],
  ["3044755163", "\u4E1C\u897F\u6E56\u9644\u8FD1 B"],
  ["10000052101", "\u6C5F\u590F\u7EB8\u574A\u9644\u8FD1 A"],
  ["4513931652", "\u6C5F\u590F\u7EB8\u574A\u9644\u8FD1 B"]
];
var defaults = {
  pair: 0,
  date: "2026-10-18",
  departure: 18 * 3600 + 45 * 60,
  algorithm: "astar",
  objective: "distance",
  vehicleClass: "medium",
  energy: "fuel",
  window: 30,
  deadline: 90,
  maxDetour: 60,
  baseRate: 24,
  carbonFactor: 2.65,
  idleRate: 0,
  speedPenalty: 65e-5,
  startHour: 7,
  endHour: 19,
  applicability: "all"
};
var version = "competition-finite-plans-v2";
function endpoints(q) {
  const preset = pairs[q.pair];
  return {
    origin: stopNode(q.origin ?? preset?.origin ?? ""),
    destination: stopNode(q.destination ?? preset?.destination ?? "")
  };
}
function validateRequest(q) {
  if (![0, 30, 60, 120].includes(q.releaseMarginS ?? 0) || q.releaseMarginS && q.searchVersion !== "event-label-v3")
    throw Error("\u653E\u884C\u5B89\u5168\u4F59\u91CF\u4EC5\u9002\u7528\u4E8E v3\uFF0C\u53EF\u9009 0\u300130\u300160 \u6216 120 \u79D2");
  if (q.searchVersion !== void 0 && q.searchVersion !== "event-v1" && q.searchVersion !== "event-label-v2" && q.searchVersion !== "event-label-v3") throw Error("\u672A\u8BC6\u522B\u7684\u89C4\u5212\u7248\u672C");
  if (q.customPolicy !== void 0) validatePolicy(q.customPolicy);
  const { origin, destination } = endpoints(q);
  if (!isMapStop(q.origin ?? "") && !stops.some(([id]) => id === origin) || !isMapStop(q.destination ?? "") && !stops.some(([id]) => id === destination) || origin === destination)
    throw Error("\u8BF7\u9009\u62E9\u4E24\u4E2A\u4E0D\u540C\u7684\u5DF2\u767B\u8BB0\u8DEF\u7F51\u8282\u70B9");
  if (!Number.isInteger(q.pair) || !pairs[q.pair] || !["astar", "dijkstra"].includes(q.algorithm) || !["distance", "time"].includes(q.objective) || !["all", "heavy"].includes(q.applicability) || !["light", "medium", "heavy", "unknown"].includes(q.vehicleClass) || !["fuel", "electric", "unknown"].includes(q.energy))
    throw Error("\u8BF7\u6C42\u679A\u4E3E\u65E0\u6548");
  const t = Date.parse(q.date + "T00:00:00Z");
  if (!/^\d{4}-\d\d-\d\d$/.test(q.date) || !Number.isFinite(t) || new Date(t).toISOString().slice(0, 10) !== q.date)
    throw Error("\u8BF7\u9009\u62E9\u6709\u6548\u65E5\u671F");
  const limits = [
    [q.departure, 0, 86399],
    [q.window, 0, 120],
    [q.deadline, 1, 240],
    [q.maxDetour, 0, 200],
    [q.baseRate, 0.01, 600],
    [q.carbonFactor, 1e-3, 10],
    [q.idleRate, 0, 50],
    [q.speedPenalty, 0, 0.01],
    [q.startHour, 0, 23],
    [q.endHour, 0, 24]
  ];
  if (limits.some(([v2, min, max]) => !Number.isFinite(v2) || v2 < min || v2 > max) || q.startHour === q.endHour)
    throw Error("\u60C5\u666F\u53C2\u6570\u8D85\u51FA\u8303\u56F4\u6216\u9650\u884C\u8D77\u6B62\u65F6\u523B\u76F8\u540C");
}
var seconds = (a) => a.meters * 3.6 / estimatedRoadSpeed(a.level);
function energyUse(a, q) {
  const speed = estimatedRoadSpeed(a.level);
  const speedPenalty = 1 + q.speedPenalty * (speed - 35) ** 2;
  return a.meters / 1e5 * q.baseRate * speedPenalty;
}
function shortest(graph, o, d, objective, q, excluded, previous) {
  const to = graph.outgoing.get(d)?.[0]?.a;
  const scale2 = objective === "distance" ? 1 : objective === "time" ? lowerBoundSeconds(1, maxReferenceSpeed) : q.baseRate / 1e5;
  return searchGraph(
    graph,
    o,
    d,
    previous,
    Infinity,
    (a) => excluded.has(a.id) ? null : objective === "distance" ? a.meters : objective === "time" ? seconds(a) : energyUse(a, q),
    q.algorithm === "astar" && to ? (a) => pathKm([a.b, to]) * 1e3 * scale2 : void 0
  );
}
function evaluate(graph, arcs, q, depart, rules, o, d) {
  if (!arcs.length || arcs[0].from !== o || arcs.at(-1).to !== d)
    return { plan: null, reason: "\u7AEF\u70B9\u4E0D\u4E00\u81F4" };
  let now = depart, meters = 0, energy = 0;
  const vehicle = {
    energyType: q.energy,
    vehicleClass: q.vehicleClass,
    vehicleBodyType: "box"
  };
  const uses = arcs.map((arc) => {
    const start = now;
    now += seconds(arc);
    meters += arc.meters;
    energy += energyUse(arc, q);
    return { arc, start, end: now };
  });
  const errors = validateJourney(
    graph,
    uses,
    vehicle,
    shanghaiOrigin(q.date),
    rules,
    void 0,
    q.searchVersion !== void 0,
    q.releaseMarginS
  );
  if (errors.length) return { plan: null, reason: errors[0] };
  if (now - q.departure > q.deadline * 60)
    return { plan: null, reason: "\u8D85\u51FA\u7528\u6237\u8BBE\u5B9A\u5230\u8FBE\u65F6\u9650" };
  const waitEnergy = (depart - q.departure) * q.idleRate / 3600;
  energy += waitEnergy;
  const kg = energy * q.carbonFactor;
  return {
    plan: {
      distanceKm: meters / 1e3,
      driveS: now - depart,
      waitS: depart - q.departure,
      energy,
      waitEnergy,
      kg,
      interval: [kg * 0.8, kg * 1.2],
      depart,
      arrive: now,
      path: [arcs[0].a, ...arcs.map((a) => a.b)],
      timestamps: [depart, ...uses.map((u4) => u4.end)],
      edgeIds: arcs.map((a) => a.id),
      checked: true
    },
    reason: ""
  };
}
var catalogs = /* @__PURE__ */ new WeakMap();
var identity = (r) => "coverage" in r ? r.coverage : r.geometry;
function candidateCatalog(graph, q, rules, networkVersion, o, d) {
  const key = JSON.stringify([
    version,
    networkVersion,
    o,
    d,
    q.objective,
    q.algorithm,
    q.baseRate,
    q.speedPenalty,
    rules.map((r) => r.excludedRoadIds)
  ]);
  const entries = catalogs.get(graph) ?? [];
  const hit = entries.find(
    (e) => e.key === key && e.geometries.length === rules.length && e.geometries.every((g, i) => g === identity(rules[i]))
  );
  if (hit)
    return { ...hit.catalog, geometryMs: 0, timeBySearch: [], cacheHit: true };
  const start = performance.now(), excluded = /* @__PURE__ */ new Set();
  for (const rule of rules) {
    if ("coverage" in rule) {
      for (const id of rule.coverage.keys()) excluded.add(id);
      continue;
    }
    const points = rule.geometry.type === "Polygon" ? rule.geometry.coordinates.flat() : rule.geometry.coordinates.flat(2);
    const box = points.reduce(
      (b, p) => [
        Math.min(b[0], p[0]),
        Math.min(b[1], p[1]),
        Math.max(b[2], p[0]),
        Math.max(b[3], p[1])
      ],
      [Infinity, Infinity, -Infinity, -Infinity]
    );
    for (const arc of graph.arcs) {
      if (Math.max(arc.a[0], arc.b[0]) < box[0] || Math.min(arc.a[0], arc.b[0]) > box[2] || Math.max(arc.a[1], arc.b[1]) < box[1] || Math.min(arc.a[1], arc.b[1]) > box[3])
        continue;
      if (!rule.excludedRoadIds.includes(arc.way) && cachedInterior(rule, arc).length)
        excluded.add(arc.id);
    }
  }
  const geometryMs = performance.now() - start;
  const candidates = /* @__PURE__ */ new Map(), timeBySearch = [];
  let base = null;
  for (const avoid of [false, true])
    for (const target of [
      q.objective,
      ...["distance", "time", "energy"].filter(
        (k) => k !== q.objective
      )
    ]) {
      if (timeBySearch.length && !base) continue;
      const t = performance.now(), path = shortest(
        graph,
        o,
        d,
        target,
        q,
        avoid ? excluded : /* @__PURE__ */ new Set()
      );
      timeBySearch.push({
        target,
        avoid,
        ms: performance.now() - t,
        edges: path?.length || 0
      });
      if (!avoid && target === q.objective) base = path;
      if (path?.length) candidates.set(path.map((a) => a.id).join("|"), path);
    }
  const catalog = { base, candidates, timeBySearch, geometryMs };
  entries.push({ key, geometries: rules.map(identity), catalog });
  if (entries.length > 64) entries.shift();
  catalogs.set(graph, entries);
  return { ...catalog, cacheHit: false };
}
function planScenarios(graph, q, rules, networkVersion, study) {
  validateRequest(q);
  const margin = q.releaseMarginS ?? 0;
  if (!rules.length && !q.customPolicy)
    throw Error("\u7F3A\u5C11\u6F14\u793A\u653F\u7B56\uFF0C\u65E0\u6CD5\u8BA1\u7B97 S1/S2");
  if (q.vehicleClass === "unknown" || q.energy === "unknown")
    throw Error("\u7F3A\u5C11\u8F66\u578B\u6216\u80FD\u6E90\uFF1B\u65E0\u6CD5\u6BD4\u8F83\u51C6\u5165\u548C\u6392\u653E");
  const { origin: o, destination: d } = endpoints(q);
  const start = performance.now();
  const { base, candidates: catalogRoutes, geometryMs, timeBySearch, cacheHit } = candidateCatalog(graph, q, rules, networkVersion, o, d);
  const candidates = new Map(catalogRoutes);
  const baseKm = base?.reduce((s, a) => s + a.meters / 1e3, 0) ?? 0;
  const outcomes = [];
  const timed = /* @__PURE__ */ new Map();
  const distinct = new Set(candidates.keys());
  function proposals(name, waitSeconds) {
    if (!base) return [];
    if (name === "S0") return [base];
    if (!q.customPolicy || !rules.length) return candidates.values();
    const depart = q.departure + waitSeconds;
    if (!timed.has(depart)) {
      const vehicle2 = {
        energyType: q.energy,
        vehicleClass: q.vehicleClass,
        vehicleBodyType: "box"
      };
      const origin = shanghaiOrigin(q.date), target = graph.outgoing.get(d)?.[0]?.a;
      const path = searchGraph(
        graph,
        o,
        d,
        void 0,
        q.deadline * 60 - waitSeconds,
        (arc, prev, elapsed) => {
          const duration = seconds(arc), start2 = depart + elapsed;
          return policyViolation(
            { arc, start: start2, end: start2 + duration },
            prev,
            vehicle2,
            origin,
            rules,
            q.searchVersion !== void 0,
            void 0,
            margin
          ) ? null : duration;
        },
        q.algorithm === "astar" && target ? (a) => lowerBoundSeconds(pathKm([a.b, target]) * 1e3, maxReferenceSpeed) : void 0
      );
      timed.set(depart, path);
    }
    const extra = timed.get(depart);
    if (!extra?.length) return candidates.values();
    const key = extra.map((a) => a.id).join("|");
    distinct.add(key);
    return candidates.has(key) ? candidates.values() : [...candidates.values(), extra];
  }
  const vehicle = { energyType: q.energy, vehicleClass: q.vehicleClass, vehicleBodyType: "box" };
  const midnight = shanghaiOrigin(q.date);
  function firstConflict(path, depart, report) {
    let time = depart;
    for (const [i, arc] of path.entries()) {
      const end = time + seconds(arc);
      if (policyViolation({ arc, start: time, end }, path[i - 1], vehicle, midnight, rules, true, report, margin)) return i;
      time = end;
    }
    return -1;
  }
  const improved = q.searchVersion === "event-label-v3";
  const grid = [0];
  for (let m = 5; m < q.window; m += 5) grid.push(m * 60);
  if (q.window > 0) grid.push(q.window * 60);
  if (improved && graph.arcs.length > 48) {
    for (const path of catalogRoutes.values()) {
      if (firstConflict(path, q.departure) >= 0) continue;
      let time = q.departure;
      for (const [i, arc] of path.entries()) {
        const end = time + seconds(arc);
        if (i + 1 < path.length && rules.some((rule) => deniedAt(rule, vehicle, midnight + time * 1e3, true, margin) && !deniedAt(rule, vehicle, midnight + end * 1e3, true, margin))) {
          const suffix = shortest(graph, arc.to, d, q.objective, q, /* @__PURE__ */ new Set(), arc);
          if (suffix) {
            const route2 = [...path.slice(0, i + 1), ...suffix];
            const key = route2.map((a) => a.id).join("|");
            candidates.set(key, route2);
            distinct.add(key);
          }
        }
        time = end;
      }
    }
  }
  let dispatch = q.searchVersion !== void 0 ? candidateDepartures(candidates.values(), rules, q.departure, q.window * 60, q.deadline * 60, seconds, margin) : grid;
  const examinedDepartures = new Set(dispatch);
  let selectedPath = [];
  let emptyPrefix;
  for (const name of ["S0", "S1", "S2"]) {
    let best = null;
    const reasons = /* @__PURE__ */ new Set();
    let attempts = 0;
    for (const waitSeconds of name === "S2" ? dispatch : [0])
      for (const arcs of proposals(name, waitSeconds)) {
        attempts++;
        const { plan, reason } = evaluate(
          graph,
          arcs,
          q,
          q.departure + waitSeconds,
          name === "S0" ? [] : rules,
          o,
          d
        );
        if (!plan) {
          reasons.add(reason);
          continue;
        }
        if (plan.distanceKm > baseKm * (1 + q.maxDetour / 100) + 1e-8) {
          reasons.add("\u8D85\u8FC7\u7ED5\u884C\u4E0A\u9650");
          continue;
        }
        const score = (p) => name === "S2" ? p.kg : q.objective === "distance" ? p.distanceKm : p.driveS;
        if (!best || score(plan) < score(best) - 1e-9 || Math.abs(score(plan) - score(best)) <= 1e-9 && plan.arrive < best.arrive) {
          best = plan;
          selectedPath = arcs;
        }
      }
    let status = best ? "feasible" : base ? "candidate_exhausted_unproven" : "unreachable_static";
    let labelSearch;
    if ((improved || q.searchVersion === "event-label-v2") && base && name !== "S0") {
      const small = graph.arcs.length <= 48;
      if (improved || small || !best) {
        const cap = study?.transitions ?? (small ? 1e5 : 5e3), limits = { transitions: cap, stopAt: performance.now() + (study?.milliseconds ?? (small ? 1800 : 120)) };
        const integralWindow = Number.isInteger(q.window * 60);
        const waits = name === "S1" ? [0] : small ? Array.from(/* @__PURE__ */ new Set([...Array.from({ length: Math.floor(q.window * 60) + 1 }, (_, i) => i), q.window * 60])) : dispatch;
        const vehicle2 = { energyType: q.energy, vehicleClass: q.vehicleClass, vehicleBodyType: "box" }, origin = shanghaiOrigin(q.date);
        let stopped = "complete", tried = 0;
        let reusedZeroDeparture = false;
        for (const w of waits) {
          tried++;
          study?.onDeparture?.(name, q.departure + w);
          if (name === "S2") examinedDepartures.add(w);
          if (name === "S2" && w === 0 && emptyPrefix) {
            reusedZeroDeparture = true;
            limits.transitions -= emptyPrefix.transitions;
            stopped = emptyPrefix.stopped;
            if (stopped === "budget") break;
            continue;
          }
          let reachedTarget = false;
          stopped = visitNoWaitPaths(
            graph,
            o,
            d,
            q.departure + w,
            q.departure + q.deadline * 60,
            baseKm * 1e3 * (1 + q.maxDetour / 100) + 1e-5,
            seconds,
            (arc, previous, start2, end) => !policyViolation({ arc, start: start2, end }, previous, vehicle2, origin, rules, true, void 0, margin),
            limits,
            (path) => {
              reachedTarget = true;
              attempts++;
              distinct.add(path.map((a) => a.id).join("|"));
              const p = evaluate(graph, path, q, q.departure + w, rules, o, d).plan;
              if (!p) return;
              const cost = (v2) => name === "S2" ? v2.kg : q.objective === "distance" ? v2.distanceKm : v2.driveS;
              if (!best || cost(p) < cost(best) - 1e-9 || Math.abs(cost(p) - cost(best)) <= 1e-9 && p.arrive < best.arrive) {
                best = p;
                selectedPath = path;
              }
            },
            study?.onExpand,
            study?.onReject
          );
          if (improved && name === "S1" && !reachedTarget && stopped !== "timeout")
            emptyPrefix = { stopped, transitions: Math.min(cap, cap - limits.transitions) };
          if (stopped !== "complete") break;
        }
        const complete = stopped === "complete" && (name === "S1" || small && integralWindow);
        labelSearch = { complete, stopped, transitions: Math.min(cap, cap - limits.transitions), departures: tried, scope: name === "S1" ? "fixed departure" : small ? "integer-second depot offsets plus window end" : "event candidates only", ...reusedZeroDeparture ? { reusedZeroDeparture } : {} };
        status = best ? "feasible" : complete ? "proved_infeasible" : stopped === "timeout" ? "timeout" : "candidate_exhausted_unproven";
      }
    }
    const certificate = best ? certifyRoute(graph, best, q, name === "S0" ? [] : rules, o, d) : void 0;
    if (certificate?.errors.length) {
      for (const reason of certificate.errors) reasons.add(reason);
      best = null;
      status = "candidate_exhausted_unproven";
    }
    if (improved && name === "S1" && best) {
      const key = best.edgeIds.join("|");
      if (!candidates.has(key)) {
        candidates.set(key, selectedPath);
        dispatch = [.../* @__PURE__ */ new Set([...dispatch, ...candidateDepartures(
          [selectedPath],
          rules,
          q.departure,
          q.window * 60,
          q.deadline * 60,
          seconds,
          margin
        )])].sort((a, b) => a - b);
        for (const w of dispatch) examinedDepartures.add(w);
      }
    }
    outcomes.push({
      status,
      labelSearch,
      certificate,
      name,
      plan: best,
      attempts,
      reasons: [.../* @__PURE__ */ new Set([...certificate?.errors ?? [], ...reasons])].slice(0, 4)
    });
  }
  let timingEvidence;
  const delayed = outcomes[2].plan;
  if (delayed && delayed.waitS > 0 && q.searchVersion) {
    const path = selectedPath;
    const index = firstConflict(path, q.departure, (rule, from, _to, at) => {
      const shifted = from + delayed.waitS;
      const cuts = [...rule.prohibitedTimeWindows, ...rule.allowedTimeWindows].flat();
      let release = null;
      for (let day2 = Math.floor((at - margin) / 86400); day2 <= Math.floor(shifted / 86400); day2++)
        for (const cut of [0, ...cuts]) {
          const t = day2 * 86400 + cut;
          if (t >= at - margin && t <= shifted && deniedAt(rule, vehicle, midnight + t * 1e3 - 1, true) && !deniedAt(rule, vehicle, midnight + t * 1e3, true)) release = t;
        }
      timingEvidence = { edge: "", rule: rule.policyId, mode: rule.roadRestriction, plannedEntry: from, shiftedEntry: shifted, release };
    });
    if (index >= 0 && timingEvidence) timingEvidence.edge = path[index].id;
  }
  return {
    cacheHit,
    timingEvidence,
    source: "synthetic_trip",
    method: q.searchVersion ? version + "-" + q.searchVersion : q.customPolicy ? version + "-custom-time-v1" : version,
    searchScope: { objective: "minimum-estimated-kg-among-enumerated-plans", gridStepSeconds: 300, departureOffsetsSeconds: [...examinedDepartures].sort((a, b) => a - b), uniqueRoutes: distinct.size, upperBoundKg: outcomes[2].plan?.kg ?? null, lowerBoundKg: 0, boundNote: "\u975E\u8D1F\u80FD\u8017\u7ED9\u51FA\u5E73\u51E1\u4E0B\u754C\uFF1B\u672A\u7A77\u4E3E\u5168\u90E8\u8DEF\u7F51\u8DEF\u5F84\u4E0E\u8FDE\u7EED\u53D1\u8F66\u65F6\u523B\u3002" },
    networkVersion,
    policyVersion: q.customPolicy ? rules[0]?.policyVersion ?? "custom-disabled" : rules.map((r) => r.policyVersion).join("+"),
    request: { ...q },
    outcomes,
    candidates: distinct.size,
    searchMs: performance.now() - start,
    geometryMs,
    timeBySearch
  };
}

// web/src/map/RegionMembership.ts
var mx = 111195 * Math.cos(30.6 * Math.PI / 180);

// web/src/simulation/daily.ts
var defaultDailyInput = {
  date: "2026-10-18",
  fleet: 2e3,
  seed: 20261018,
  policyStart: 7,
  policyEnd: 19,
  restriction: "occupancy"
};
function dailyRules(regions, input) {
  const zone = regions.find(
    (r) => r.properties.code === "LT-01" && ["Polygon", "MultiPolygon"].includes(r.geometry.type)
  );
  if (!zone || zone.geometry.type !== "Polygon" && zone.geometry.type !== "MultiPolygon")
    throw Error("\u7F3A\u5C11 LT-01 \u53C2\u8003\u95ED\u5408\u9762\uFF0C\u65E0\u6CD5\u521B\u5EFA\u6F14\u793A\u653F\u7B56");
  return [
    {
      policyId: "demo-green-access",
      policyVersion: `demo-policy-v1-${input.date}-${input.policyStart}-${input.policyEnd}-${input.restriction}`,
      effectiveFrom: input.date,
      effectiveTo: input.date,
      zoneId: "LT-01",
      geometry: zone.geometry,
      roadRestriction: input.restriction,
      vehicleClass: ["light", "medium", "heavy", "unknown"],
      energyType: ["fuel", "unknown"],
      vehicleBodyType: ["box", "unknown"],
      allowedTimeWindows: [],
      prohibitedTimeWindows: [
        [input.policyStart * 3600, input.policyEnd * 3600]
      ],
      exceptions: ["electric"],
      excludedRoadIds: [],
      sourceReference: "\u6F14\u793A\u5047\u8BBE\uFF1ALT-01 \u53C2\u8003\u8F6E\u5ED3\u5185\u71C3\u6CB9\u53CA\u5C5E\u6027\u672A\u77E5\u8D27\u8F66\u53D7\u9650\uFF1B\u65B0\u80FD\u6E90\u8C41\u514D\u4EC5\u7528\u4E8E\u6F14\u793A\u3002\u8FB9\u754C\u53D6\u5DE5\u7A0B\u53C2\u8003\u9762\uFF0C\u4E0D\u4EE3\u8868\u6B66\u6C49\u73B0\u884C\u653F\u7B56\u3002\u8FB9\u754C\u63A5\u89E6\u9053\u8DEF\u4E0D\u9650\u5236\uFF0C\u6865\u96A7\u672A\u53E6\u83B7\u5B98\u65B9\u8C41\u514D\u3002",
      verificationStatus: "demo_assumption"
    }
  ];
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  buildGraph,
  dailyRules,
  defaultDailyInput,
  planScenarios
});
