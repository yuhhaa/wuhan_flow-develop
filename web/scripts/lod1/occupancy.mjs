// Reproduce the immutable r2 empty-tile index. From web/; --write updates only
// the small source-side index, never a tile or the frozen release manifest.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import fs from "node:fs";
import {VectorTile} from "@mapbox/vector-tile";
import Pbf from "pbf";

const version = "20261201-r2", source = "public/geo/lod1/" + version;
const manifest = JSON.parse(fs.readFileSync(source + "/manifest.json","utf8"));
const digest = createHash("sha256");
const levels = {};
for (const z of Object.keys(manifest.levels).map(Number).sort((a,b) => a-b)) {
  const xs = fs.readdirSync(source+"/"+z).map(Number).sort((a,b) => a-b);
  const ys = fs.readdirSync(source+"/"+z+"/"+xs[0]).map(f => Number.parseInt(f)).sort((a,b) => a-b);
  const bits = Buffer.alloc(Math.ceil(xs.length * ys.length / 8));
  assert.equal(xs.at(-1) - xs[0] + 1, xs.length);
  assert.equal(ys.at(-1) - ys[0] + 1, ys.length);
  let empty = 0;
  for (const x of xs) for (const y of ys) {
    const path = z+"/"+x+"/"+y+".pbf";
    const bytes = fs.readFileSync(source+"/"+path);
    digest.update(path).update(bytes);
    if (new VectorTile(new Pbf(bytes)).layers.buildings?.length) {
      const i = (y-ys[0])*xs.length + x-xs[0];
      bits[i >> 3] |= 1 << (i & 7);
    } else empty++;
  }
  assert.equal(empty, manifest.levels[z].empty);
  levels[z] = {x:xs[0], y:ys[0], width:xs.length, height:ys.length, bits:bits.toString("hex")};
}
assert.equal(digest.digest("hex"), manifest.sha256);
const text = JSON.stringify({version,sha256:manifest.sha256,levels},null,2)+"\n";
const file = "src/map/sandbox/buildingOccupancy.json";
if (process.argv.includes("--write")) fs.writeFileSync(file,text);
else assert.equal(fs.readFileSync(file,"utf8"),text);
console.log("Validated r2 presence bits against every tile", manifest.sha256);
