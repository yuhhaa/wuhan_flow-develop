import { defineConfig, type Connect, type Plugin } from 'vite';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pipeline } from 'node:stream';
import react from '@vitejs/plugin-react';
import { chatLocal } from "./scripts/chat-local.mjs";
import { gpsLocal } from './scripts/gps-local.mjs';

// These digest-checked assets are gzip files in their own right. Serving
// them as HTTP-compressed JSON would expand the large index before storage.
function compressedIndices(): Plugin {
  function middleware(root: string): Connect.NextHandleFunction {
    return (req, res, next) => {
      const url = req.url?.split('?')[0] || '';
      if (!['GET', 'HEAD'].includes(req.method || '') ||
          !/^\/demo\/daily-v2\.0\.2-citywide-independent-demand-(384|2000)\/(policy|baseline)-index\.json\.gz$/.test(url)) {
        next();
        return;
      }
      const file = resolve(root, '.' + url);
      void stat(file).then(info => {
        res.setHeader('Content-Type', 'application/gzip');
        res.setHeader('Content-Length', info.size);
        res.setHeader('Cache-Control', 'no-cache');
        if (req.method === 'HEAD') res.end();
        else pipeline(createReadStream(file), res, () => { /* pipeline closes both streams on disconnect */ });
      }, () => next());
    };
  }
  return {
    name: 'public-demo-gzip-indices',
    configureServer(server) { server.middlewares.use(middleware(server.config.publicDir)); },
    configurePreviewServer(server) {
      server.middlewares.use(middleware(resolve(server.config.root, server.config.build.outDir)));
    },
  };
}

export default defineConfig({
  plugins:[react(), gpsLocal(), chatLocal(), compressedIndices()],
  server:{fs:{deny:[
    '**/.env','**/.env.*','**/*.{crt,pem}','**/.git/**',
    '**/return_small.zip','**/private/**','**/copyright_materials/internal/**',
  ]}},
  build:{chunkSizeWarningLimit:1900,rollupOptions:{output:{manualChunks(id){
    if(id.includes('/node_modules/maplibre-gl/dist/maplibre-gl') && !id.includes('worker'))return 'maplibre';
    if(/\/node_modules\/(echarts|zrender)\//.test(id))return 'charts';
  }}}},
});
