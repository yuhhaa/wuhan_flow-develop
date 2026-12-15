import * as T from "three";
import { buildingProperties } from "../prepare-buildings.mjs";

const profiles = {
  residential: {
    floors: [3, 7],
    storey: 3,
    wall: ["#b39c86", "#c1ae96"],
    roof: "#926d5e",
    pitch: "gable",
    bay: 3.2,
  },
  commercial: {
    floors: [3, 5],
    storey: 3.6,
    wall: ["#b6af99", "#a5aaa2"],
    roof: "#7f827a",
    pitch: "flat",
    bay: 3.7,
  },
  office: {
    floors: [4, 8],
    storey: 3.5,
    wall: ["#849da3", "#94a5aa"],
    roof: "#76888b",
    pitch: "flat",
    bay: 3,
  },
  public: {
    floors: [3, 6],
    storey: 3.4,
    wall: ["#c3b89e", "#bfaa8f"],
    roof: "#85867c",
    pitch: "hip",
    bay: 3.8,
  },
  industrial: {
    floors: [1, 2],
    storey: 5,
    wall: ["#9ca7a1", "#879999"],
    roof: "#8d9ba0",
    pitch: "shed",
    bay: 5,
  },
  unknown: {
    floors: [3, 6],
    storey: 3,
    wall: ["#aca79a", "#9ba6a5", "#b5aa9b", "#aba597"],
    roof: "#8c8780",
    pitch: "flat",
    bay: 3.5,
  },
};
function category(tags) {
  const v = tags.building;
  if (
    ["house", "apartments", "appartment", "residential", "dormitory"].includes(
      v,
    )
  )
    return "residential";
  if (v === "office" || tags.office) return "office";
  if (["commercial", "retail"].includes(v) || tags.shop) return "commercial";
  if (["industrial", "warehouse", "factory"].includes(v) || tags.industrial)
    return "industrial";
  if (
    [
      "public",
      "civic",
      "school",
      "hospital",
      "train_station",
      "church",
      "cathedral",
      "stadium",
    ].includes(v) ||
    tags.amenity
  )
    return "public";
  return "unknown";
}
export function classifyBlock(w) {
  const type = category(w.tags),
    spec = profiles[type],
    p = buildingProperties(w.tags);
  let seed = 2166136261;
  const osmType = w.osmType ?? "way",
    part = w.part ?? "whole";
  for (const c of osmType + "/" + w.id + "/" + part + "/v2")
    seed = Math.imul(seed ^ c.charCodeAt(0), 16777619) >>> 0;
  const floors =
    spec.floors[0] + (seed % (spec.floors[1] - spec.floors[0] + 1));
  const levels = Number(w.tags["building:levels"]);
  const measured = p.height_status === "source_height",
    byLevels = !measured && levels > 0 && levels <= 60;
  const top = measured
    ? p.height
    : byLevels
      ? levels * spec.storey
      : floors * spec.storey;
  const roofTag = {
    gabled: "gable",
    hipped: "hip",
    skillion: "shed",
    flat: "flat",
  }[w.tags["roof:shape"]];
  const pitch =
    roofTag ??
    (type === "unknown"
      ? ["flat", "flat", "gable", "hip", "flat"][seed % 5]
      : spec.pitch);
  const rise = Math.min(top * 0.14, pitch === "flat" ? 1.75 : 3.6);
  return {
    ...p,
    osm_type: osmType,
    osm_id: w.id,
    part,
    category: type,
    building: w.tags.building,
    height_raw: w.tags.height ?? null,
    levels_raw: w.tags["building:levels"] ?? null,
    roof_raw: w.tags["roof:shape"] ?? null,
    visual_height: top,
    visual_eave: top - rise,
    visual_source: measured
      ? "OSM height"
      : byLevels
        ? "OSM levels × " + spec.storey + " m"
        : "分类示意高度",
    roof: pitch,
    seed,
    color: spec.wall[(seed >>> 8) % spec.wall.length],
  };
}
// Reassemble relation members only at identical endpoints. Match every inner
// ring to exactly one outer ring; an incomplete or ambiguous relation stops export.
export function relationFeatures(relation) {
  const same = (p, q) => p[0] === q[0] && p[1] === q[1];
  const rings = (role) => {
    const todo = relation.members
      .filter((m) => (m.role || "outer") === role)
      .sort((a, b) => a.id - b.id);
    const complete = [];
    while (todo.length) {
      const first = todo.shift(),
        points = [...first.coordinates];
      while (!same(points[0], points.at(-1))) {
        const matches = todo.filter(
          (m) =>
            same(points.at(-1), m.coordinates[0]) ||
            same(points.at(-1), m.coordinates.at(-1)),
        );
        if (matches.length !== 1)
          throw Error("Unclosed OSM relation " + relation.id);
        const m = matches[0];
        todo.splice(todo.indexOf(m), 1);
        points.push(
          ...(same(points.at(-1), m.coordinates[0])
            ? m.coordinates
            : [...m.coordinates].reverse()
          ).slice(1),
        );
      }
      complete.push({ id: first.id, points });
    }
    return complete;
  };
  const parts = rings("outer").map((r) => ({ id: r.id, rings: [r.points] }));
  for (const hole of rings("inner")) {
    const [x, y] = hole.points[0];
    const owners = parts.filter((p) => {
      let inside = false;
      const ring = p.rings[0];
      for (let i = 1; i < ring.length; i++) {
        const [a, b] = ring[i - 1],
          [c, d] = ring[i];
        if (b > y !== d > y && x < a + ((c - a) * (y - b)) / (d - b))
          inside = !inside;
      }
      return inside;
    });
    if (owners.length !== 1)
      throw Error("Unassigned courtyard in " + relation.id);
    owners[0].rings.push(hole.points);
  }
  return parts.map((p) => ({
    type: "Feature",
    id: "relation/" + relation.id + "/" + p.id,
    geometry: { type: "Polygon", coordinates: p.rings },
    properties: classifyBlock({
      ...relation,
      osmType: "relation",
      part: String(p.id),
    }),
  }));
}
// Split triangles at ridge lines. Triangulating the outside and all holes first
// keeps every roof face inside its original polygon, including concave courtyards.
export function roofSurface(rings, mode, eave, rise) {
  const outline = rings[0],
    faces = T.ShapeUtils.triangulateShape(outline, rings.slice(1)),
    vertices = rings.flat();
  let axis = new T.Vector2(1, 0),
    max = 0;
  outline.forEach((a, i) => {
    const v = outline[(i + 1) % outline.length].clone().sub(a);
    if (v.lengthSq() > max) {
      max = v.lengthSq();
      axis = v.normalize();
    }
  });
  const normal = new T.Vector2(-axis.y, axis.x),
    aVals = outline.map((p) => p.dot(axis)),
    bVals = outline.map((p) => p.dot(normal));
  const minA = Math.min(...aVals),
    maxA = Math.max(...aVals),
    minB = Math.min(...bVals),
    maxB = Math.max(...bVals);
  const uv = (p) => [
    (p.dot(axis) - minA) / (maxA - minA || 1),
    (p.dot(normal) - minB) / (maxB - minB || 1),
  ];
  // A roof is the lower envelope of its slope planes. Clipping triangles against
  // each plane's dominance region produces the exact creases without rasterization.
  const planes =
    mode === "flat"
      ? [() => 1]
      : mode === "shed"
        ? [(_u, v) => v]
        : [(_u, v) => 2 * v, (_u, v) => 2 * (1 - v)];
  if (mode === "hip")
    planes.push(
      (u) => 3 * u,
      (u) => 3 * (1 - u),
      () => 1,
    );
  const triangles = [];
  for (const ids of faces)
    for (const plane of planes) {
      let poly = ids.map((i) => vertices[i]);
      for (const other of planes) {
        if (other === plane) continue;
        const input = poly;
        poly = [];
        for (let i = 0; i < input.length; i++) {
          const a = input[i],
            b = input[(i + 1) % input.length];
          const at = (p) => other(...uv(p)) - plane(...uv(p));
          const da = at(a),
            db = at(b);
          if (da >= 0) poly.push(a);
          if (da < 0 !== db < 0) poly.push(a.clone().lerp(b, da / (da - db)));
        }
      }
      for (let i = 1; i + 1 < poly.length; i++) {
        const [a, b, c] = [poly[0], poly[i], poly[i + 1]];
        if (
          Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) < 1e-6
        )
          continue;
        for (const p of [a, b, c])
          triangles.push(p.x, eave + rise * plane(...uv(p)), -p.y);
      }
    }
  return {
    triangles,
    height: (p) => eave + rise * Math.min(...planes.map((f) => f(...uv(p)))),
  };
}
export function blockMeshes(features, anchor, local) {
  const medium = new T.Scene(),
    near = new T.Scene(),
    pos = [],
    colors = [],
    panels = [],
    equipment = [];
  const temp = new T.Object3D();
  const add = (x, y, z, w, h, d, angle, color) => {
    temp.position.set(x, y, z);
    temp.rotation.set(0, angle, 0);
    temp.scale.set(w, h, d);
    temp.updateMatrix();
    panels.push([temp.matrix.clone(), color]);
  };
  for (const f of features) {
    const p = f.properties,
      spec = profiles[p.category],
      roofColor = new T.Color(
        p.roof === "flat"
          ? ["#697c80", "#857f76", "#748183", "#989087"][(p.seed >>> 7) % 4]
          : ["#946854", "#9e795e", "#807467"][(p.seed >>> 7) % 3],
      );
    const rings = f.geometry.coordinates.map((r) =>
      r.slice(0, -1).map((pt) => new T.Vector2(...local(pt, anchor))),
    );
    const surface = roofSurface(
      rings,
      p.roof,
      p.visual_eave,
      p.roof === "flat" ? 0.18 : p.visual_height - p.visual_eave,
    );
    pos.push(...surface.triangles);
    for (let i = 0; i < surface.triangles.length; i += 3)
      colors.push(roofColor.r, roofColor.g, roofColor.b);
    if (p.roof === "flat") {
      // An inscribed disk of a roof triangle is guaranteed clear of concavities and holes.
      const flat = rings.flat(),
        areas = T.ShapeUtils.triangulateShape(rings[0], rings.slice(1));
      let best = 0,
        center;
      for (const [i, j, k] of areas) {
        const a = flat[i],
          b = flat[j],
          c = flat[k],
          ab = a.distanceTo(b),
          bc = b.distanceTo(c),
          ca = c.distanceTo(a),
          per = ab + bc + ca;
        const r =
          Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) / per;
        if (r > best) {
          best = r;
          center = a
            .clone()
            .multiplyScalar(bc)
            .addScaledVector(b, ca)
            .addScaledVector(c, ab)
            .divideScalar(per);
        }
      }
      if (center && best > 2) {
        const h = p.visual_height - p.visual_eave - 0.18,
          w = Math.min(5.6, best * 1.25);
        temp.position.set(center.x, p.visual_eave + 0.18 + h / 2, -center.y);
        temp.rotation.set(0, (p.seed % 7) * 0.29, 0);
        temp.scale.set(w, h, w * 0.64);
        temp.updateMatrix();
        equipment.push(temp.matrix.clone());
      }
    }
    for (const [ringIndex, ring] of rings.entries())
      for (let j = 0; j < ring.length; j++) {
        const a = ring[j],
          b = ring[(j + 1) % ring.length],
          length = a.distanceTo(b),
          angle = Math.atan2(b.y - a.y, b.x - a.x);
        if (length < 0.001) continue;
        const ah = surface.height(a),
          bh = surface.height(b),
          e = p.visual_eave - 0.025;
        pos.push(
          a.x,
          e,
          -a.y,
          b.x,
          e,
          -b.y,
          b.x,
          bh,
          -b.y,
          a.x,
          e,
          -a.y,
          b.x,
          bh,
          -b.y,
          a.x,
          ah,
          -a.y,
        );
        for (let k = 0; k < 6; k++)
          colors.push(
            roofColor.r * 0.86,
            roofColor.g * 0.86,
            roofColor.b * 0.86,
          );
        const frontAngle =
          angle +
          (T.ShapeUtils.isClockWise(ring) !== ringIndex > 0 ? Math.PI : 0);
        const bays = Math.min(28, Math.floor(length / spec.bay));
        const stories = Math.max(
          1,
          Math.min(32, Math.floor(p.visual_eave / spec.storey)),
        );
        if (!bays || p.building === "roof") continue;
        for (let floor = 0; floor < stories; floor++) {
          const y = ((floor + 0.52) * p.visual_eave) / stories;
          for (let k = 0; k < bays; k++) {
            const v = a.clone().lerp(b, (k + 0.5) / bays),
              width = Math.min(
                (length / bays) * 0.62,
                p.category === "office" ? 2.45 : 1.7,
              );
            add(
              v.x + 0.09 * Math.sin(frontAngle),
              y,
              -v.y + 0.09 * Math.cos(frontAngle),
              width,
              Math.min(1.55, (p.visual_eave / stories) * 0.55),
              1,
              frontAngle,
              0x354c55,
            );
            if (
              p.category === "residential" &&
              floor > 0 &&
              (k + p.seed) % 2 === 0
            )
              add(
                v.x + 0.16 * Math.sin(frontAngle),
                y - 0.83,
                -v.y + 0.16 * Math.cos(frontAngle),
                width + 0.18,
                0.31,
                1,
                frontAngle,
                0xb7aa99,
              );
          }
        }
      }
  }
  const roof = new T.BufferGeometry();
  roof.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  roof.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  roof.computeVertexNormals();
  medium.add(
    new T.Mesh(
      roof,
      new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide }),
    ),
  );
  if (panels.length) {
    const windows = new T.InstancedMesh(
      new T.PlaneGeometry(1, 1),
      new T.MeshStandardMaterial(),
      panels.length,
    );
    panels.forEach(([m, c], i) => {
      windows.setMatrixAt(i, m);
      windows.setColorAt(i, new T.Color(c));
    });
    near.add(windows);
  }
  if (equipment.length) {
    const plant = new T.InstancedMesh(
      new T.BoxGeometry(1, 1, 1),
      new T.MeshStandardMaterial({ color: 0x9a9d95 }),
      equipment.length,
    );
    equipment.forEach((m, i) => plant.setMatrixAt(i, m));
    medium.add(plant);
  }
  return { medium, near };
}
