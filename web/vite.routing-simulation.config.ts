import { defineConfig, mergeConfig } from "vite";
import base from "./vite.config";

const api = "http://127.0.0.1:5393";
const proxy = {
  "/phase21": api,
  "/phase2/view": {target: api, rewrite: () => "/phase21/view"},
};
const local = {host: "127.0.0.1", port: 5394, strictPort: true, proxy};
export default defineConfig(mergeConfig(base, {
  build: {copyPublicDir: false, outDir: "../tmp/phase2-1-simulation-build"},
  server: local,
  preview: local,
}));

