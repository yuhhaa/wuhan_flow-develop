import { defineConfig, mergeConfig } from "vite";
import base from "./vite.config";

const api = "http://127.0.0.1:5395";
const proxy = {
  "/phase22": api,
  "/phase2/view": {target: api, rewrite: () => "/phase22/view"},
};
const local = {host: "127.0.0.1", port: 5396, strictPort: true, proxy};
export default defineConfig(mergeConfig(base, {
  build: {copyPublicDir: false, outDir: "../tmp/phase2-2-quality-build"},
  server: local,
  preview: local,
}));

