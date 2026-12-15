// Serve exactly the production artifacts used in the separate timing run.
import { createServer } from "node:http";
import { createReadStream } from "node:fs";
import { stat, readFile } from "node:fs/promises";
import path from "node:path";
export function serve(variant, { indexRoot, workerProbe } = {}) {
  const before = "../private/phase3-p0-before/web";
  return createServer(async (req, res) => {
    const pathname = new URL(req.url, "http://localhost").pathname;
    const key = pathname.includes(".") ? pathname : "/index.html";
    let root = variant === "lod1-first" ? "../tmp/lod1-release-r2" : "dist";
    if (variant === "p1-before" && (key === "/index.html" || key.startsWith("/assets/") || key.startsWith("/geo/city-sandbox/")))
      root = "../private/p1-hanyang-before/dist";
    if (
      variant === "A" &&
      (key === "/index.html" || key.startsWith("/assets/"))
    )
      root = before + "/dist";
    if (variant === "A" && key.startsWith("/geo/city-sandbox/"))
      root = before + "/public";
    if (indexRoot && (key === "/index.html" || key.startsWith("/assets/"))) root = indexRoot;
    const file = path.resolve(root, "." + key);
    if (!file.startsWith(path.resolve(root) + path.sep)) {
      res.writeHead(403).end();
      return;
    }
    try {
      if (workerProbe && /^\/assets\/activity\.worker-[\w-]+\.js$/.test(key)) {
        res.writeHead(200, {"Content-Type":"text/javascript","Cache-Control":"no-cache"});
        res.end(workerProbe + "\n" + await readFile(file,"utf8"));
        return;
      }
      const { size } = await stat(file);
      const types = {
        ".js": "text/javascript",
        ".html": "text/html",
        ".css": "text/css",
        ".json": "application/json",
        ".gz": "application/gzip",
        ".geojson": "application/json",
        ".glb": "model/gltf-binary",
        ".pbf": "application/vnd.mapbox-vector-tile",
      };
      res.writeHead(200, {
        "Content-Length": size,
        "Content-Type": types[path.extname(file)] || "application/octet-stream",
        "Cache-Control": variant === "lod1-first" && /^\/geo\/lod1(?:-detail)?\/20261201-r[12]\//.test(key)
          ? "public, max-age=31536000, immutable" : "no-cache",
      });
      const stream = createReadStream(file);
      stream.on("error", () => res.destroy());
      res.on("close", () => stream.destroy());
      stream.pipe(res);
    } catch {
      res.writeHead(404).end();
    }
  });
}
