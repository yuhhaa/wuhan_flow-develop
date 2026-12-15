import { defineConfig, mergeConfig } from "vite";
import base from "./vite.config";

const proxy = {"/phase2": "http://127.0.0.1:5391"};
export default defineConfig(mergeConfig(base, {
  build: {copyPublicDir: false, outDir: "../tmp/phase2-routing-quality-build"},
  server: {host: "127.0.0.1", port: 5392, strictPort: true, proxy},
  preview: {host: "127.0.0.1", port: 5392, strictPort: true, proxy},
}));
