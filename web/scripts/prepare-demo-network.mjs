// Only already acquired OSM data. No network and no fabricated intersections.
import fs from "node:fs";
import crypto from "node:crypto";
const xml = fs.readFileSync(
  new URL("../../tools/geo-source/osm-source.osm", import.meta.url),
  "utf8",
);
const roads = JSON.parse(
  fs.readFileSync(
    new URL("../public/geo/roads.geojson", import.meta.url),
    "utf8",
  ),
);
const ids = new Set(roads.features.map((r) => r.properties.edge_id));
const attrs = (s) =>
  Object.fromEntries(
    [...s.matchAll(/([\w:]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]),
  );
const tags = (s) =>
  Object.fromEntries(
    [...s.matchAll(/<tag\b([^>]*)\/>/g)].map((m) => {
      const a = attrs(m[1]);
      return [a.k, a.v];
    }),
  );
const nodes = new Map(
  [...xml.matchAll(/<node\b([^>]*)/g)].map((m) => {
    const a = attrs(m[1]);
    return [a.id, [Number(a.lon), Number(a.lat)]];
  }),
);
const ways = [...xml.matchAll(/<way\b([^>]*)>([\s\S]*?)<\/way>/g)].flatMap(
  (m) => {
    const id = `osm-${attrs(m[1]).id}`;
    if (!ids.has(id)) return [];
    const refs = [...m[2].matchAll(/<nd ref="(\d+)"\/>/g)].map((n) => n[1]);
    const t = tags(m[2]);
    // Only routing tags, never OSM usernames or source file metadata.
    return [
      {
        id,
        nodes: refs,
        coordinates: refs.map((n) => nodes.get(n)),
        tags: Object.fromEntries(
          Object.entries(t).filter(([k]) =>
            /^(highway|oneway|junction|access|motor_vehicle|motorcar|vehicle|hgv|bridge|tunnel|layer)(:.*)?$/.test(
              k,
            ),
          ),
        ),
      },
    ];
  },
);
const restrictions = [
  ...xml.matchAll(/<relation\b([^>]*)>([\s\S]*?)<\/relation>/g),
].flatMap((m) => {
  const t = tags(m[2]);
  if (t.type !== "restriction") return [];
  return [
    {
      id: attrs(m[1]).id,
      tags: t,
      members: [...m[2].matchAll(/<member\b([^>]*)\/>/g)].map((n) =>
        attrs(n[1]),
      ),
    },
  ];
});
const data = {
  version: "osm-hankou-node-routing-v1",
  sourceSha256: crypto.createHash("sha256").update(xml).digest("hex"),
  restrictionCoverage:
    "Acquired extract only; absence is not proof of unrestricted real traffic",
  ways,
  restrictions,
};
fs.writeFileSync(
  new URL("../public/geo/demo-network.json", import.meta.url),
  JSON.stringify(data),
);
console.log({
  ways: ways.length,
  nodes: new Set(ways.flatMap((w) => w.nodes)).size,
  restrictions: restrictions.length,
  sourceSha256: data.sourceSha256,
});
