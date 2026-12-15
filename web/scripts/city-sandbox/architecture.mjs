import * as T from "three";

const V = (x, y, z) => new T.Vector3(x, y, z);
const box = new T.BoxGeometry(1, 1, 1),
  post = new T.CylinderGeometry(0.5, 0.5, 1, 10);
const material = (color) =>
  new T.MeshStandardMaterial({ color, roughness: 0.84 });
const palette = Object.fromEntries(
  Object.entries({
    timber: 0x933e29,
    shadow: 0x44382f,
    rail: 0xac573b,
    stone: 0xc2b7a2,
    gold: 0xc4842e,
    crest: 0xf2bd64,
    tile: 0x91602e,
    glass: 0x445761,
    lintel: 0xd9cdb7,
    metal: 0x46615d,
    edge: 0x83968c,
    pier: 0x9c9e94,
    stripe: 0xd9cda6,
  }).map(([k, v]) => [k, material(v)]),
);
// Repeated elements use one geometry/material and glTF EXT_mesh_gpu_instancing.
function assembly(scene, angle = 0) {
  const batches = new Map(),
    rotation = new T.Matrix4().makeRotationY(angle);
  const place = (shape, paint, p, size, q = new T.Quaternion()) => {
    const key = shape.uuid + paint;
    if (!batches.has(key)) batches.set(key, { shape, paint, matrices: [] });
    batches
      .get(key)
      .matrices.push(new T.Matrix4().compose(p, q, size).premultiply(rotation));
  };
  const beam = (a, b, width, depth, paint, shape = box) => {
    const d = b.clone().sub(a);
    place(
      shape,
      paint,
      a.clone().lerp(b, 0.5),
      V(width, d.length(), depth),
      new T.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize()),
    );
  };
  return {
    place,
    beam,
    finish() {
      for (const { shape, paint, matrices } of batches.values()) {
        const m = new T.InstancedMesh(shape, palette[paint], matrices.length);
        matrices.forEach((matrix, i) => m.setMatrixAt(i, matrix));
        m.computeBoundingSphere();
        scene.add(m);
      }
    },
  };
}
// Four swept tiled roof surfaces. Raised corners and a concave profile also shape the ridge lines.
function sweptRoof(scene, tools, r, y, h, angle, top) {
  const pos = [],
    indices = [],
    segments = 12,
    bands = 6;
  for (let face = 0; face < 4; face++) {
    const phi = (face * Math.PI) / 2;
    const point = (u, v) => {
      const extent = r * (1 - v * 0.78),
        along = u * extent;
      const lift =
        (0.26 * Math.pow(Math.abs(u), 3) * (1 - v) ** 1.8 + Math.pow(v, 1.65)) *
        h;
      return V(
        along * Math.cos(phi) + extent * Math.sin(phi),
        y + lift,
        extent * Math.cos(phi) - along * Math.sin(phi),
      );
    };
    const start = pos.length / 3;
    for (let j = 0; j <= bands; j++)
      for (let i = 0; i <= segments; i++) {
        const p = point((i / segments) * 2 - 1, j / bands);
        pos.push(...p.toArray());
        if (i < segments && j < bands) {
          const a = start + j * (segments + 1) + i,
            b = a + segments + 1;
          indices.push(a, a + 1, b, a + 1, b + 1, b);
        }
      }
    for (let i = 0; i < segments; i++)
      tools.beam(
        point((i / segments) * 2 - 1, 0),
        point(((i + 1) / segments) * 2 - 1, 0),
        0.19,
        0.23,
        "crest",
      );
    for (let j = 0; j < bands; j++)
      tools.beam(
        point(-1, j / bands),
        point(-1, (j + 1) / bands),
        0.25,
        0.28,
        "crest",
      );
    // Narrow raised ribs follow the actual roof profile.
    for (let i = 1; i < segments; i += 2)
      for (let j = 0; j < bands; j++)
        tools.beam(
          point((i / segments) * 2 - 1, j / bands),
          point((i / segments) * 2 - 1, (j + 1) / bands),
          0.07,
          0.08,
          "tile",
        );
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  const mesh = new T.Mesh(g, palette.gold);
  mesh.rotation.y = angle;
  scene.add(mesh);
  tools.place(box, "gold", V(0, y + h, 0), V(r * 0.445, 0.22, r * 0.445));
  if (top)
    tools.beam(
      V(-r * 0.28, y + h + 0.2, 0),
      V(r * 0.28, y + h + 0.2, 0),
      0.35,
      0.4,
      "crest",
    );
}
export function towerDetail(scene, heading) {
  const t = assembly(scene, heading);
  for (let i = 0; i < 5; i++) {
    const r = 12.6 - i * 0.88,
      y = 2 + i * 9;
    t.place(box, "timber", V(0, y + 3, 0), V(r * 1.23, 6, r * 1.23));
    t.place(box, "stone", V(0, y + 0.32, 0), V(r * 1.76, 0.64, r * 1.76));
    for (let face = 0; face < 4; face++) {
      const phi = (face * Math.PI) / 2;
      const p = (u, h, v) =>
        V(
          u * Math.cos(phi) + v * Math.sin(phi),
          y + h,
          v * Math.cos(phi) - u * Math.sin(phi),
        );
      for (let k = -2; k <= 2; k++) {
        const u = k * r * 0.36;
        t.beam(
          p(u, 0.65, r * 0.78),
          p(u, 5.7, r * 0.78),
          0.52,
          0.52,
          "timber",
          post,
        );
        for (let j = 0; j < 3; j++)
          t.beam(
            p(u - 0.22 - j * 0.17, 5.1 + j * 0.18, r * 0.78 + j * 0.14),
            p(u + 0.22 + j * 0.17, 5.1 + j * 0.18, r * 0.78 + j * 0.14),
            0.22,
            0.25,
            "shadow",
          );
      }
      for (let k = -4; k <= 4; k++)
        t.beam(
          p(k * r * 0.185, 0.66, r * 0.84),
          p(k * r * 0.185, 1.7, r * 0.84),
          0.14,
          0.14,
          "rail",
        );
      for (const h of [1.05, 1.7, 5.7])
        t.beam(
          p(-r * 0.84, h, r * 0.84),
          p(r * 0.84, h, r * 0.84),
          0.18,
          0.18,
          "rail",
        );
      for (let k = -2; k <= 2; k++)
        t.beam(
          p(k * r * 0.23, 2, r * 0.622),
          p(k * r * 0.23, 4.75, r * 0.622),
          1,
          0.14,
          "shadow",
        );
    }
    sweptRoof(scene, t, r, y + 5.9, i === 4 ? 6.8 : 2.8, heading, i === 4);
  }
  t.beam(V(0, 50.7, 0), V(0, 51.4, 0), 0.28, 0.28, "crest", post);
  t.finish();
}
export function customsDetail(scene, ring, cx, cz, rot) {
  const t = assembly(scene);
  for (let i = 0; i < ring.length; i++) {
    const a = V(ring[i][0], 0, -ring[i][1]),
      b = V(ring[(i + 1) % ring.length][0], 0, -ring[(i + 1) % ring.length][1]);
    const length = a.distanceTo(b),
      dir = b.clone().sub(a).normalize();
    const columns = Math.max(1, Math.floor(length / 3.7));
    const yaw = new T.Quaternion().setFromAxisAngle(
      V(0, 1, 0),
      Math.atan2(-dir.z, dir.x),
    );
    for (const h of [2.3, 6.1, 16.6, 19.4])
      t.beam(a.clone().setY(h), b.clone().setY(h), 0.32, 0.38, "lintel");
    for (let c = 0; c < columns; c++)
      for (let level = 0; level < 4; level++) {
        const p = a
          .clone()
          .lerp(b, (c + 0.5) / columns)
          .setY(3.8 + level * 4.25);
        t.place(box, "glass", p, V(1.65, 2.4, 0.19), yaw);
        t.place(
          box,
          "lintel",
          p.clone().add(V(0, 1.32, 0)),
          V(2.05, 0.23, 0.3),
          yaw,
        );
        t.place(box, "lintel", p.clone(), V(0.09, 2.45, 0.25), yaw);
      }
  }
  for (let side = 0; side < 4; side++) {
    const a = rot + (side * Math.PI) / 2,
      n = V(Math.cos(a), 0, -Math.sin(a)),
      sideways = V(-n.z, 0, n.x);
    const center = V(cx, 35, cz).addScaledVector(n, 4.66);
    for (let tick = 0; tick < 12; tick++) {
      const f = (tick * Math.PI) / 6;
      const at = (r) =>
        center
          .clone()
          .addScaledVector(sideways, Math.sin(f) * r)
          .addScaledVector(V(0, 1, 0), Math.cos(f) * r);
      t.beam(at(1.06), at(1.33), 0.11, 0.09, "shadow");
    }
    t.beam(
      center,
      center
        .clone()
        .addScaledVector(sideways, -0.7)
        .add(V(0, 0.42, 0)),
      0.12,
      0.12,
      "shadow",
    );
    t.beam(
      center,
      center
        .clone()
        .addScaledVector(sideways, 0.74)
        .add(V(0, 0.86, 0)),
      0.09,
      0.09,
      "shadow",
    );
    for (let j = 0; j < 5; j++) {
      const p = V(cx, 40.4 + j * 0.63, cz).addScaledVector(n, 3.55);
      t.beam(
        p.clone().addScaledVector(sideways, -2.3),
        p.clone().addScaledVector(sideways, 2.3),
        0.23,
        0.21,
        "metal",
      );
    }
  }
  t.finish();
}
export function bridgeDetail(scene, axes, supports) {
  const t = assembly(scene);
  const paths = axes.map((points) => {
    const path = new T.CurvePath();
    for (let i = 1; i < points.length; i++)
      path.add(new T.LineCurve(points[i - 1], points[i]));
    return path;
  });
  const limits = supports
    .filter((s) => s.kind === "abutment")
    .map((s) => s.points.reduce((sum, p) => sum + p[0], 0) / s.points.length);
  const path = paths[0],
    length = path.getLength();
  function section(s) {
    const p = path.getPoint(s),
      q = paths[1].getPoint(1 - s);
    const n = q.clone().sub(p).normalize(),
      half = p.distanceTo(q);
    const center = p.clone().lerp(q, 0.5);
    return (offset, h) =>
      V(center.x + n.x * offset * half, h, -center.y - n.y * offset * half);
  }
  let count = 0;
  const bays = Math.ceil(length / 17);
  for (let i = 0; i < bays; i++) {
    const a = section(i / bays),
      b = section((i + 1) / bays),
      east = path.getPoint((i + 0.5) / bays).x;
    const overWater =
      east >= Math.min(...limits) && east <= Math.max(...limits);
    for (const side of [-1, 1]) {
      t.beam(a(side, 1.35), b(side, 1.35), 0.17, 0.19, "edge");
      t.beam(a(side, 0), a(side, 1.35), 0.17, 0.17, "metal");
      const p = a(side * 0.5, -0.055),
        q = b(side * 0.5, -0.055);
      t.beam(p, p.clone().lerp(q, 0.42), 0.13, 0.035, "stripe");
      if (!overWater) continue;
      t.beam(a(side, -2), b(side, -2), 0.68, 0.8, "metal");
      t.beam(a(side, -12), b(side, -12), 0.72, 0.82, "metal");
      t.beam(a(side, -2), b(side, -12), 0.54, 0.57, "edge");
      t.beam(a(side, -12), b(side, -2), 0.54, 0.57, "edge");
      t.beam(a(side, -12), a(side, -2), 0.48, 0.55, "metal");
    }
    if (overWater) {
      count++;
      t.beam(a(-1, -11.8), a(1, -11.8), 0.68, 0.68, "metal");
      const p = a(0, -11.6),
        q = b(0, -11.6);
      const deck = new T.Object3D();
      deck.position.copy(p).lerp(q, 0.5);
      deck.rotation.y = Math.atan2(q.x - p.x, q.z - p.z);
      t.place(
        box,
        "metal",
        deck.position,
        V(8, 0.58, p.distanceTo(q)),
        deck.quaternion,
      );
    }
  }
  // Only mapped supports supplied by the generator receive a pier.
  for (const s of supports) {
    const shape = new T.Shape(s.points.map(([x, n]) => new T.Vector2(x, n)));
    const top = s.kind === "pier" ? -12 : -1.4;
    const geo = new T.ExtrudeGeometry(shape, {
      depth: top + 24,
      bevelEnabled: false,
    });
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, -24, 0);
    scene.add(new T.Mesh(geo, palette.pier));
  }
  t.finish();
  return count;
}
