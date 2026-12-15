import fs from 'node:fs';

// Only inspect already licensed local assets. This command performs no fetch.
for (const name of ['citywide-roads.geojson', 'water.geojson', 'green.geojson', 'buildings.geojson']) {
  const asset = JSON.parse(fs.readFileSync(new URL(`../public/geo/${name}`, import.meta.url), 'utf8'));
  let vertices = 0;
  const bbox = [Infinity, Infinity, -Infinity, -Infinity];
  function visit(value) {
    if (typeof value[0] === 'number') {
      vertices += 1;
      bbox[0] = Math.min(bbox[0], value[0]); bbox[1] = Math.min(bbox[1], value[1]);
      bbox[2] = Math.max(bbox[2], value[0]); bbox[3] = Math.max(bbox[3], value[1]);
    } else value.forEach(visit);
  }
  asset.features.forEach(feature => visit(feature.geometry.coordinates));
  console.log(JSON.stringify({ name, features: asset.features.length, vertices, bbox }));
}
