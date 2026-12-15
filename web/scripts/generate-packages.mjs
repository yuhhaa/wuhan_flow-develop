import fs from "node:fs";
import crypto from "node:crypto";
import { createServer } from "vite";
const server = await createServer({
  configFile: false,
  server: { middlewareMode: true },
  optimizeDeps: { noDiscovery: true },
});
try {
  const { generate, manifest } = await server.ssrLoadModule(
    "/src/providers/DemoDataProvider.ts",
  );
  const roads = JSON.parse(fs.readFileSync("public/geo/roads.geojson", "utf8"));
  const catalog = [];
  const write = (file, value, kind, label) => {
    const text = JSON.stringify(value);
    fs.writeFileSync("public/packages/" + file, text);
    catalog.push({
      file: "/packages/" + file,
      digest: crypto.createHash("sha256").update(text).digest("hex"),
      kind,
      label,
    });
  };
  for (const [key, count, duration, hour, seed] of [
    ["A", 18000, 3600, 8, 20260922],
    ["B", 7200, 1800, 14, 20260923],
    ["T", 600, 3600, 8, 20260924],
  ]) {
    const segments = generate(roads, seed, count).map((s, i) => ({
      ...s,
      render_id: `sample-${key}-${i}`,
      vehicle_token: `SYN-${key}${i % (key === "B" ? 800 : 2400)}`,
      start: (s.start * duration) / 3600,
      end: (s.end * duration) / 3600,
      timestamps: s.timestamps.map((t) => (t * duration) / 3600),
      event_time: s.event_time < 0 ? -1 : (s.event_time * duration) / 3600,
      ...(key === "B"
        ? {
            energy: (i % 800) % 3 === 0 ? "unknown" : "electric",
            vehicle_class: (i % 800) % 2 === 0 ? "heavy" : "medium",
          }
        : {}),
    }));
    // Vehicle attributes are stable per synthetic vehicle; B uses a different fleet.
    const m = {
      ...manifest,
      dataset_id:
        key === "A" ? "demo_wuhan_v1" : `demo_wuhan_${key.toLowerCase()}_v1`,
      name: `汉口沿江 · 合成样例 ${key}`,
      data_version: `sample-${key}-${seed}`,
      time_origin_ms: Date.parse(
        `2026-09-${key === "B" ? "23" : "22"}T${String(hour).padStart(2, "0")}:00:00+08:00`,
      ),
      coverage: { start: 0, end: duration },
    };
    write(
      `sample-${key}.json`,
      {
        format: "wuhan-flow-trajectories",
        version: 1,
        crs: "EPSG:4326",
        coordinate_order: "longitude,latitude",
        manifest: m,
        segments,
      },
      "trajectory",
      key === "T" ? "标准轨迹模板" : `合成样例 ${key}`,
    );
    if (key === "T") continue;
    const rows = [
      ...new Map(
        segments.map((s) => [
          s.vehicle_token,
          {
            vehicle_token: s.vehicle_token,
            energy: s.energy,
            vehicle_class: s.vehicle_class,
          },
        ]),
      ).values(),
    ];
    write(
      `attributes-${key}.json`,
      { version: 1, rows },
      "attributes",
      `样例 ${key} 车辆属性`,
    );
    if (key === "B") {
      write(
        "attributes-B-partial.json",
        { version: 1, rows: rows.slice(0, 600) },
        "attributes",
        "样例 B 部分属性",
      );
      write(
        "attributes-B-conflict.json",
        { version: 1, rows: [...rows, { ...rows[0], energy: "fuel" }] },
        "attributes",
        "样例 B 冲突测试",
      );
    }
  }
  fs.writeFileSync(
    "src/datasets/trusted-assets.json",
    JSON.stringify(catalog, null, 2),
  );
  console.log(catalog.map((x) => x.label));
} finally {
  await server.close();
}
