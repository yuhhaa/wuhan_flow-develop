import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { readOsm } from './read-osm.mjs';

// Reuse already acquired OSM primitives. No network calls and no invented links.
const source = JSON.parse(fs.readFileSync('tmp/policy-road-cache.json', 'utf8'));
const drivable = /^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service)(_link)?$/;
const ways = source.filter(w => drivable.test(w.tags.highway));
const restrictions = new Map();
for (const name of fs.readdirSync('tools/geo-source/policy').filter(f => f.endsWith('.osm')))
  for (const relation of readOsm('tools/geo-source/policy/' + name).restrictions)
    restrictions.set(relation.id, relation);
const network = {
  version: 'osm-acquired-city-network-20261019-v1',
  sourceSha256: createHash('sha256').update(JSON.stringify({ ways, restrictions: [...restrictions.values()] })).digest('hex'),
  restrictionCoverage: 'Previously acquired OSM map responses; observed node IDs, access tags and available turn relations only. Incomplete legal-access coverage; no topology inferred from rendered tiles.',
  ways,
  restrictions: [...restrictions.values()],
};
const roads = { type: 'FeatureCollection', features: ways.map(w => ({
  type: 'Feature', properties: {
    edge_id: w.id, name: w.tags['name:zh'] || w.tags.name || '', highway: w.tags.highway,
    oneway: w.tags.oneway || (w.tags.highway === 'motorway' ? 'yes' : 'no'),
    length: w.coordinates.slice(1).reduce((s, p, i) => s + Math.hypot((p[0] - w.coordinates[i][0]) * 95700, (p[1] - w.coordinates[i][1]) * 111200), 0),
    layer: w.tags.layer || '0', bridge: w.tags.bridge || 'no', tunnel: w.tags.tunnel || 'no', region_ids: [],
  }, geometry: { type: 'LineString', coordinates: w.coordinates },
})) };
fs.writeFileSync('web/public/geo/citywide-network.json', JSON.stringify(network));
fs.writeFileSync('web/public/geo/citywide-roads.geojson', JSON.stringify(roads));
console.log(JSON.stringify({ ways: ways.length, restrictions: restrictions.size, networkBytes: fs.statSync('web/public/geo/citywide-network.json').size, roadsBytes: fs.statSync('web/public/geo/citywide-roads.geojson').size, sourceSha256: network.sourceSha256 }));
