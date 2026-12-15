import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import fs from "node:fs";
import path from "node:path";
const evidence="../docs/3d-city-sandbox/lod1-release/evidence";
const stable="../private/lod1-before-20261209";
const batch="geo/lod1/20261201-r2";
const target="../tmp/lod1-release-r2";
const hash=f=>createHash("sha256").update(fs.readFileSync(f)).digest("hex");
const files=dir=>fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(path.join(dir,e.name)).map(k=>e.name+"/"+k):[e.name]);
const backup=files(stable+"/dist");
for(const f of backup){
  assert.equal(hash("dist/"+f),hash(stable+"/dist/"+f),f);
  if(f.startsWith("geo/"))assert.equal(hash("public/"+f),hash(stable+"/dist/"+f),f);
}
const releaseFiles=files("public/"+batch);
for(const f of releaseFiles)assert.equal(hash(target+"/"+batch+"/"+f),hash("public/"+batch+"/"+f),f);
const previous=stable+"/trial-20261201-r1",unchanged={};
for(const z of [12,13,14,15]){
  const tiles=files(previous+"/"+z);unchanged[z]=tiles.length;
  for(const file of tiles)assert.equal(hash(previous+"/"+z+"/"+file),hash("public/"+batch+"/"+z+"/"+file),z+"/"+file);
}
const summary={frozenIndex:hash("dist/index.html"),backupFilesVerified:backup.length,originalPublicBuildingsMatch:true,
  finalIndex:hash(target+"/index.html"),publishedFilesVerified:releaseFiles.length,unchangedTilesByZoom:unchanged};
fs.writeFileSync(evidence+"/rollback.json",JSON.stringify(summary,null,2));console.log(summary);
