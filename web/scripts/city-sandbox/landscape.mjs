import * as T from "three";
export function landscape(scene, elements, local, anchor, roads, buildings) {
  const xy = (p) => new T.Vector2(...local(p, anchor));
  const peaks = elements
    .filter((e) => ["蛇山", "龟山"].includes(e.tags.name))
    .map((e) => xy(e.coordinates));
  const near = (p, a, b) => {
    const dx = b.x - a.x,
      dy = b.y - a.y;
    const f = Math.max(
      0,
      Math.min(
        1,
        ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1),
      ),
    );
    return Math.hypot(p.x - a.x - f * dx, p.y - a.y - f * dy);
  };
  const streets = [];
  for (const w of roads)
    for (let i = 1; i < w.coordinates.length; i++) {
      const a = w.coordinates[i - 1],
        b = w.coordinates[i];
      if (a[0] < 114.254 || a[0] > 114.32 || a[1] < 30.54 || a[1] > 30.595)
        continue;
      streets.push([xy(a), xy(b)]);
    }
  const positions = [],
    colors = [],
    trees = [];
  const built = buildings.map((f) =>
    new T.Box2()
      .setFromPoints(f.geometry.coordinates[0].map(xy))
      .expandByScalar(4),
  );
  const contains = (p, ring) => {
    let hit = false;
    ring.forEach((b, i) => {
      const a = ring[(i + 1) % ring.length];
      if (
        a.y > p.y !== b.y > p.y &&
        p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x
      )
        hit = !hit;
    });
    return hit;
  };
  for (const e of elements) {
    if (e.tags.natural === "tree") {
      trees.push([xy(e.coordinates), 0]);
      continue;
    }
    if (e.tags.natural === "tree_row") {
      // Position density is illustrative along the mapped row, not a surveyed count.
      let until = 0;
      for (let i = 1; i < e.coordinates.length; i++) {
        const a = xy(e.coordinates[i - 1]),
          b = xy(e.coordinates[i]),
          length = a.distanceTo(b);
        if (!length) continue;
        for (; until < length; until += 12)
          trees.push([a.clone().lerp(b, until / length), 0]);
        until -= length;
      }
      continue;
    }
    if (
      e.type !== "way" ||
      (!e.tags.leisure && !e.tags.landuse && e.tags.natural !== "wood")
    )
      continue;
    if (
      JSON.stringify(e.coordinates[0]) !== JSON.stringify(e.coordinates.at(-1))
    )
      continue;
    const ring = e.coordinates.slice(0, -1).map(xy),
      box = new T.Box2().setFromPoints(ring);
    const isWood = e.tags.natural === "wood" || e.tags.landuse === "forest";
    // Park boundaries are inclusive administrative areas; do not paint their interiors
    // over buildings, water or roads. Only mapped forest patches get relief.
    if (!isWood) continue;
    const buffered = box.clone().expandByScalar(45);
    const localRoads = streets.filter(([a, b]) =>
      buffered.intersectsBox(new T.Box2().setFromPoints([a, b])),
    );
    const height = (p) => {
      const dPeak = Math.min(...peaks.map((q) => p.distanceTo(q)));
      const boundary = Math.min(
        ...ring.map((a, i) => near(p, a, ring[(i + 1) % ring.length])),
      );
      let setback = 40;
      for (const [a, b] of localRoads)
        setback = Math.min(setback, near(p, a, b) - 8);
      return (
        0.12 +
        Math.max(0, Math.min(18, boundary * 0.34, setback * 0.55)) *
          Math.max(0, 1 - dPeak / 1350)
      );
    };
    function triangle(a, b, c) {
      const lengths = [a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)];
      const longest = Math.max(...lengths);
      if (longest > 48) {
        const pts = [a, b, c],
          i = lengths.indexOf(longest),
          p = pts[i],
          q = pts[(i + 1) % 3],
          r = pts[(i + 2) % 3],
          m = p.clone().lerp(q, 0.5);
        triangle(p, m, r);
        triangle(m, q, r);
        return;
      }
      const center = a
        .clone()
        .add(b)
        .add(c)
        .multiplyScalar(1 / 3);
      const color = new T.Color(0x345d53).lerp(
        new T.Color(0x769579),
        Math.min(1, height(center) / 17),
      );
      for (const p of [a, b, c]) {
        positions.push(p.x, height(p), -p.y);
        colors.push(color.r, color.g, color.b);
      }
    }
    for (const [i, j, k] of T.ShapeUtils.triangulateShape(ring, []))
      triangle(ring[i], ring[j], ring[k]);
    const obstacles = built.filter((b) => b.intersectsBox(box));
    // Sample canopy symbols solely inside registered woodland and clear of buildings/roads.
    let seed = e.id >>> 0;
    const noise = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let x = box.min.x; x < box.max.x; x += 20)
      for (let y = box.min.y; y < box.max.y; y += 20) {
        const p = new T.Vector2(x + noise() * 14, y + noise() * 14);
        if (!contains(p, ring) || obstacles.some((b) => b.containsPoint(p)))
          continue;
        if (
          ring.some((a, i) => near(p, a, ring[(i + 1) % ring.length]) < 4) ||
          localRoads.some(([a, b]) => near(p, a, b) < 12)
        )
          continue;
        trees.push([p, height(p)]);
      }
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  g.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  scene.add(
    new T.Mesh(
      g,
      new T.MeshStandardMaterial({
        vertexColors: true,
        side: T.DoubleSide,
        roughness: 1,
      }),
    ),
  );
  const crowns = new T.InstancedMesh(
    new T.IcosahedronGeometry(1, 0),
    new T.MeshStandardMaterial({ color: 0x4c7f61, flatShading: true }),
    trees.length,
  );
  const trunks = new T.InstancedMesh(
    new T.CylinderGeometry(0.21, 0.3, 2.8, 6),
    new T.MeshStandardMaterial({ color: 0x68574a }),
    trees.length,
  );
  trees.forEach(([p, h], i) => {
    const o = new T.Object3D();
    o.position.set(p.x, h + 1.4, -p.y);
    o.updateMatrix();
    trunks.setMatrixAt(i, o.matrix);
    o.position.y = h + 4.4;
    o.scale.set(2.3, 2.9, 2.45);
    o.rotation.y = i * 2.4;
    o.updateMatrix();
    crowns.setMatrixAt(i, o.matrix);
  });
  scene.add(trunks, crowns);
}
