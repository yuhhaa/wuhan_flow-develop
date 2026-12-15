import tailwindcss from '@tailwindcss/vite';
import { defineConfig, loadEnv, type Connect, type Plugin } from 'vite';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pipeline } from 'node:stream';
import react from '@vitejs/plugin-react';
import { chatLocal } from "./scripts/chat-local.mjs";
import { localObservations } from './scripts/local-observations.mjs';
import { gpsLocal } from './scripts/gps-local.mjs';

// These digest-checked assets are gzip files in their own right. Serving
// them as HTTP-compressed JSON would expand the large index before storage.
function localDataAssets(): Plugin {
  function middleware(root: string): Connect.NextHandleFunction {
    return (req, res, next) => {
      const url = req.url?.split('?')[0] || '';
      const index = /^\/demo\/daily-v2\.0\.2-citywide-independent-demand-(384|2000)\/(policy|baseline)-index\.json\.gz$/.test(url);
      const tile = /^\/geo\/lod1\/20261201-r2\/(9|1[0-5])\/\d+\/\d+\.pbf$/.test(url);
      const metadata = /^\/geo\/lod1\/20261201-r2\/(tiles|manifest)\.json$/.test(url);
      const detail = /^\/geo\/lod1-detail\/20261201-r1\/47994-12832-(roof|faces)\.glb$/.test(url);
      if (!['GET', 'HEAD'].includes(req.method || '') || !(index || tile || metadata || detail)) {
        next();
        return;
      }
      const file = resolve(root, '.' + url);
      void stat(file).then(info => {
        res.setHeader('Content-Type', index ? 'application/gzip' : tile ? 'application/vnd.mapbox-vector-tile' : detail ? 'model/gltf-binary' : 'application/json');
        res.setHeader('Content-Length', info.size);
        res.setHeader('Cache-Control', index ? 'no-cache' : 'public, max-age=31536000, immutable');
        if (req.method === 'HEAD') res.end();
        else pipeline(createReadStream(file), res, () => { /* pipeline closes both streams on disconnect */ });
      }, () => {
        if (index) { next(); return; }
        res.writeHead(404, {'Cache-Control':'no-store'}).end();
      });
    };
  }
  return {
    name: 'local-data-assets',
    configureServer(server) { server.middlewares.use(middleware(server.config.publicDir)); },
    configurePreviewServer(server) {
      server.middlewares.use(middleware(resolve(server.config.root, server.config.build.outDir)));
    },
  };
}

// Start alongside the application module download, including on a cold visit.
// Historical builds and named candidate modes keep their original entry.
function freightIntro(): Plugin {
  return {
    name: 'ordinary-workspace-intro',
    apply(_, { mode }) {
      const flags = loadEnv(mode, process.cwd(), 'VITE_');
      return ['production', 'development'].includes(mode) &&
        !Object.entries(flags).some(([key, value]) => /^VITE_(TERRAIN|NATURE|CITY_BLOCKS|FACTORY|LANDFORM|LOCAL_GPS_TEST|LOD1|VISUAL_PILOT)/.test(key) && value === '1');
    },
    transformIndexHtml(_, context) {
      const workspace = Object.values(context.bundle ?? {}).find(file =>
        file.type === 'chunk' && file.name === 'Workspace');
      return [{ tag: 'script', injectTo: 'body', children: `
        (() => {
          try {
            const entry = ['/', '/overview', '/overview/', '/workspace', '/workspace/'].includes(location.pathname);
            const reload = performance.getEntriesByType('navigation')[0]?.type === 'reload';
            if (!entry && !reload && sessionStorage.getItem('wf.freight-intro.v2')) return;
            sessionStorage.setItem('wf.freight-intro.v2', '1');
          } catch {}
          // A modal in the browser's top layer covers even the first app paint.
          const cover = document.createElement('dialog');
          cover.id = 'freight-intro';
          cover.setAttribute('aria-label', 'WUHAN FLOW · 武汉城市货运与低碳决策');
          cover.style.cssText = 'position:fixed;inset:0;width:100vw;height:100dvh;max-width:none;max-height:none;box-sizing:border-box;margin:0;padding:0;border:0;overflow:hidden;overscroll-behavior:contain;touch-action:none;z-index:2147483647;background:radial-gradient(ellipse 44% 48% at 84% 10%,#f2c97a55,transparent),linear-gradient(#dce5eb,#f6f6f4 56%);color:#111113';
          const skip = document.createElement('button');
          skip.type = 'button';
          skip.textContent = '跳过';
          skip.style.cssText = 'position:absolute;z-index:1;top:max(18px,env(safe-area-inset-top));right:max(20px,env(safe-area-inset-right));min-height:40px;padding:0 16px;border:1px solid #ffffffbf;border-radius:999px;background:#ffffffba;color:#111113;box-shadow:0 10px 30px #11111312;backdrop-filter:blur(24px);cursor:pointer';
          skip.onclick = () => { cover.dataset.skip = '1'; };
          cover.oncancel = event => { event.preventDefault(); skip.click(); };
          cover.append(skip);
          document.body.append(cover);
          cover.showModal();
          const deadline = setTimeout(() => cover.remove(), 9000);
          if (['/', '/workspace', '/workspace/'].includes(location.pathname)) {
            const preload = (rel, href, as) => {
              const link = document.createElement('link');
              link.rel = rel; link.href = href; link.crossOrigin = 'anonymous';
              if (as) link.as = as;
              document.head.append(link);
            };
            preload('preload', '/geo/regions.geojson', 'fetch');
            ${workspace ? `preload('modulepreload', ${JSON.stringify('/' + workspace.fileName)});` : ''}
          }
          const script = document.createElement('script');
          script.fetchPriority = 'low';
          script.src = '/startup/freight-intro-v2.js?native=river2';
          script.onload = () => { if (cover.dataset.started) clearTimeout(deadline); script.remove(); };
          script.onerror = () => { clearTimeout(deadline); cover.remove(); script.remove(); };
          document.body.append(script);
        })();` }];
    },
  };
}

export default defineConfig({
  plugins:[tailwindcss(),react(), freightIntro(), localObservations(), gpsLocal(), chatLocal(), localDataAssets()],
  server:{fs:{deny:[
    '**/.env','**/.env.*','**/*.{crt,pem}','**/.git/**',
    '**/return_small.zip','**/private/**','**/copyright_materials/internal/**',
  ]}},
  build:{chunkSizeWarningLimit:1900,rollupOptions:{output:{manualChunks(id){
    if(id.includes('/node_modules/maplibre-gl/dist/maplibre-gl') && !id.includes('worker'))return 'maplibre';
    if(/\/node_modules\/(echarts|zrender)\//.test(id))return 'charts';
  }}}},
});
