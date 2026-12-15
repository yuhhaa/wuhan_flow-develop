import * as T from "three";
import { roofSurface } from "./blocks.mjs";

export const pilotTiles = new Set([
  "47995-12833",
  "47996-12833",
  "47996-12834",
  "47997-12834",
]);

// Illustrative finishes. Only the footprint, ring roles and registered levels
// describe the mapped object. Select the principal elevation using ground roads.
const finishes = [
  { stone: 0xb09f85, trim: 0xe6d9bc },
  { stone: 0xa99481, trim: 0xdecbb8 },
  { stone: 0xa09d90, trim: 0xdad9c9 },
];

// Both directions of Binjiang Avenue are mapped as a building passage.
// The lower storey is withheld from the illustration until its section is known.
export function annotatePassage(features, ways) {
  const passage = features.find((f) => String(f.id) === "675137415");
  const ids = ["osm-1055558222", "osm-1055558225"];
  if (
    passage?.properties.levels_raw !== "2" ||
    !ids.every((id) =>
      ways.some((w) => w.id === id && w.tags.tunnel === "building_passage"),
    )
  )
    throw Error(
      "Recheck the mapped passage before exporting the Hanyang district",
    );
  passage.properties.visual_base = passage.properties.visual_eave / 2;
  passage.properties.passage_roads = ids.join(",");
}

function streetFront(edges, roads) {
  let best,
    cost = Infinity;
  for (const edge of edges) {
    if (edge.inner || edge.length < 3) continue;
    const middle = edge.a.clone().lerp(edge.b, 0.5);
    for (const [a, b] of roads) {
      const ab = b.clone().sub(a);
      const t = T.MathUtils.clamp(
        middle.clone().sub(a).dot(ab) / (ab.lengthSq() || 1),
        0,
        1,
      );
      const delta = a.clone().addScaledVector(ab, t).sub(middle);
      const distance = delta.length();
      if (distance > 55 || distance < 0.1) continue;
      const facing = delta.dot(edge.normal) / distance;
      if (facing < 0.55) continue;
      const score = distance / facing + 12 / edge.length;
      if (score < cost) {
        best = edge;
        cost = score;
      }
    }
  }
  return best;
}

function wallEdges(rings) {
  return rings.flatMap((ring, i) =>
    ring.flatMap((a, j) => {
      const b = ring[(j + 1) % ring.length],
        direction = b.clone().sub(a);
      const length = direction.length();
      if (length < 0.05) return [];
      direction.divideScalar(length);
      const normal = new T.Vector2(direction.y, -direction.x);
      if (T.ShapeUtils.isClockWise(ring) !== i > 0) normal.negate();
      return [{ a, b, length, normal, inner: i > 0 }];
    }),
  );
}

// Slice the actual triangulated roof planes, including their courtyard cutouts.
// Every finish strip is clipped to its source triangle before it is lifted.
function roofStrips(rings, properties, vertices) {
  const { roof, visual_height: top, visual_eave: eave } = properties;
  if (roof === "flat") return;
  const edges = wallEdges([rings[0]]);
  const longest = edges.reduce((a, b) => (a.length > b.length ? a : b));
  const axis = longest.normal;
  const { triangles } = roofSurface(rings, roof, eave, top - eave);
  const coord = (v) => axis.x * v.x - axis.y * v.z;
  function clip(poly, cut, sign) {
    return poly.flatMap((p, i) => {
      const q = poly[(i + 1) % poly.length],
        d = sign * (coord(p) - cut),
        f = sign * (coord(q) - cut);
      const out = d >= 0 ? [p] : [];
      if (d * f < 0) out.push(p.clone().lerp(q, d / (d - f)));
      return out;
    });
  }
  for (let i = 0; i < triangles.length; i += 9) {
    const tri = [0, 3, 6].map((k) =>
      new T.Vector3().fromArray(triangles, i + k),
    );
    const offsets = tri.map(coord),
      pitch = 1.25;
    for (
      let k = Math.floor(Math.min(...offsets) / pitch);
      k * pitch <= Math.max(...offsets);
      k++
    ) {
      const strip = clip(clip(tri, k * pitch, 1), k * pitch + 0.07, -1);
      for (let j = 1; j < strip.length - 1; j++) {
        const [a, b, c] = [strip[0], strip[j], strip[j + 1]];
        if (
          Math.abs((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x)) < 1e-6
        )
          continue;
        for (const v of [a, b, c]) vertices.push(v.x, v.y + 0.024, v.z);
      }
    }
  }
}

export function pilotFacades(items, anchor, local, roadWays) {
  const group = new T.Scene(),
    bands = [],
    openings = [],
    stripes = [],
    members = [];
  const panel = new T.Object3D();
  const groundRoads = roadWays
    .filter(
      ({ tags }) =>
        Number(tags.layer ?? 0) === 0 &&
        (!tags.bridge || tags.bridge === "no") &&
        (!tags.tunnel || tags.tunnel === "no"),
    )
    .flatMap((w) =>
      w.coordinates.slice(1).flatMap((end, i) => {
        const start = w.coordinates[i];
        if (
          Math.min(start[0], end[0]) > anchor[0] + 0.004 ||
          Math.max(start[0], end[0]) < anchor[0] - 0.004 ||
          Math.min(start[1], end[1]) > anchor[1] + 0.004 ||
          Math.max(start[1], end[1]) < anchor[1] - 0.004
        )
          return [];
        return [
          [
            new T.Vector2(...local(start, anchor)),
            new T.Vector2(...local(end, anchor)),
          ],
        ];
      }),
    );
  for (const f of items) {
    const p = f.properties,
      rings = f.geometry.coordinates.map((r) =>
        r.slice(0, -1).map((c) => new T.Vector2(...local(c, anchor))),
      );
    const edges = wallEdges(rings),
      front = streetFront(edges, groundRoads);
    const mat = finishes[p.seed % finishes.length],
      h = p.visual_eave;
    const levels =
      Number(p.levels_raw) || Math.max(1, Math.round(p.visual_height / 3));
    const storey = h / levels,
      first = openings.length;
    for (const edge of edges) {
      const { a, b, normal, length } = edge;
      const put = (at, y, width, height, depth, color, batch = bands) => {
        if (p.visual_base && y - height / 2 < p.visual_base) return;
        const pos = a
          .clone()
          .lerp(b, at / length)
          .addScaledVector(normal, depth);
        panel.position.set(pos.x, y, -pos.y);
        panel.rotation.y = Math.atan2(normal.x, -normal.y);
        panel.scale.set(width, height, 1);
        panel.updateMatrix();
        batch.push({ matrix: panel.matrix.clone(), color });
      };
      // Parallel planes form a stone foot, sill and cornice. All finishes
      // stay within 0.09 m of the mapped ring, including the inner ring.
      put(length / 2, 0.24, length, 0.48, 0.08, mat.stone);
      put(length / 2, h - 0.085, length, 0.17, 0.08, mat.stone);
      const bays = Math.floor(length / (edge.inner ? 3.0 : 3.55));
      if (!bays || p.building === "roof") continue;
      for (let floor = 0; floor < levels; floor++) {
        if (floor && edge === front)
          put(length / 2, floor * storey, length, 0.115, 0.08, mat.stone);
        for (let k = 0; k < bays; k++) {
          const x = ((k + 0.5) * length) / bays;
          const entrance =
            edge === front && floor === 0 && k === Math.floor(bays / 2);
          const height = entrance
            ? Math.min(2.45, storey * 0.86)
            : Math.min(storey * 0.56, 1.65);
          const width = Math.min(
            (length / bays) * (edge.inner ? 0.48 : 0.59),
            entrance ? 2.35 : 2.05,
          );
          const y = entrance ? height / 2 + 0.035 : storey * (floor + 0.54);
          put(x, y, width, height, 0.09, mat.trim, openings);
        }
      }
    }
    roofStrips(rings, p, stripes);
    members.push({
      id: p.osm_type + "/" + p.osm_id + "/" + p.part,
      first,
      count: openings.length - first,
    });
  }
  function batch(name, geometry, parts, vertexColors) {
    const mesh = new T.InstancedMesh(
      geometry,
      new T.MeshStandardMaterial({ roughness: 0.88, vertexColors }),
      parts.length,
    );
    parts.forEach(({ matrix, color }, i) => {
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, new T.Color(color));
    });
    mesh.name = name;
    group.add(mesh);
    return mesh;
  }
  batch("Masonry courses", new T.PlaneGeometry(1, 1), bands, false);
  const windows = batch(
    "Street and courtyard openings",
    windowGeometry(),
    openings,
    true,
  );
  windows.userData = {
    members,
    appearance: "procedural-illustration",
    version: 1,
  };
  if (stripes.length) {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(stripes, 3));
    g.computeVertexNormals();
    group.add(
      new T.Mesh(
        g,
        new T.MeshStandardMaterial({
          color: 0x92745f,
          roughness: 1,
          side: T.DoubleSide,
        }),
      ),
    );
  }
  return group;
}

// A single opaque surface per opening. Non-overlapping panes and reveals avoid
// the depth flicker of stacked coplanar panels seen at oblique camera angles.
function windowGeometry() {
  const points = [],
    colors = [];
  function rect(x0, y0, x1, y1, z, color) {
    const c = new T.Color(color);
    for (const [x, y] of [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y0],
      [x1, y1],
      [x0, y1],
    ]) {
      points.push(x, y, z);
      colors.push(c.r, c.g, c.b);
    }
  }
  const frame = 0x9f9e91;
  rect(-0.5, -0.5, 0.5, -0.43, 0, 0xe1ded0);
  rect(-0.5, 0.45, 0.5, 0.5, 0, frame);
  rect(-0.5, -0.43, -0.45, 0.45, 0, frame);
  rect(0.45, -0.43, 0.5, 0.45, 0, frame);
  rect(-0.025, -0.43, 0.025, 0.45, 0, frame);
  for (const [left, right] of [
    [-0.45, -0.025],
    [0.025, 0.45],
  ]) {
    rect(left, -0.43, right, 0.16, 0, 0x627c82);
    rect(left, 0.16, right, 0.2, 0, frame);
    rect(left, 0.2, right, 0.45, 0, 0x8a9b9a);
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(points, 3));
  g.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  return g;
}
