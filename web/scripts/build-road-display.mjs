import fs from 'node:fs';
import {createServer} from 'vite';
const vite=await createServer({server:{middlewareMode:true},appType:'custom',logLevel:'error'});
try{
 const {structuralRoads}=await vite.ssrLoadModule('/src/map/StructuralRoads.ts');
 const roads=JSON.parse(fs.readFileSync('public/geo/citywide-roads.geojson'));
 const network=JSON.parse(fs.readFileSync('public/geo/citywide-network.json'));
 const start=performance.now();const geometry=structuralRoads(roads,[],[],network);
 fs.writeFileSync('public/geo/citywide-road-glow.geojson',JSON.stringify(geometry));
 console.log(JSON.stringify({roads:roads.features.length,displayFeatures:geometry.features.length,elapsedMs:performance.now()-start,bytes:fs.statSync('public/geo/citywide-road-glow.geojson').size}));
}finally{await vite.close();}
