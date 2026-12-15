import { createServer } from "node:http";
import { createReadStream, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { serve } from "../phase3-p0-server.mjs";
import { reserveBuildingBuffers } from "./worker-reserve.mjs";
import { createHash } from "node:crypto";

export const trials = {
  G: "geometry",
  H: "attributes",
  J: "combined-2a",
  K: "materials",
  M: "materials-2a",
  N: "materials",
  Q: "materials-2a",
  S: "city-2a",
  T: "city-2a",
  U: "materials",
  V: "city-2a",
  W: "materials",
  X: "flat-2a",
  Y: "flat-2a",
};
export const assetRoot = "../tmp/lod1-batch2-assets";
export function trialServer(key, indexRoot) {
  const release = trials[key];
  if (!release) throw Error("Unknown local trial");
  const build = indexRoot ?? (
    key === "X" || key === "Y"
      ? "../tmp/lod1-batch2-flat-ui"
      : key === "V" || key === "W"
        ? "../tmp/lod1-batch2-buffer-ui"
        : key === "T" || key === "U"
          ? "../tmp/lod1-batch2-grid-ui"
          : key === "S"
            ? "../tmp/lod1-batch2-city-ui"
            : key === "M" || key === "Q"
              ? "../tmp/lod1-batch2-final-ui"
              : key === "K" || key === "N"
                ? "../tmp/lod1-batch2-material-ui"
                : "../tmp/lod1-batch2-ui");
  const prefix = "/geo/lod1/" + release + "/";
  const dir = path.resolve(assetRoot, "." + prefix);
  const metadata = readFileSync(path.join(dir, "occupancy.json"), "utf8");
  const materials =
    JSON.parse(readFileSync(path.join(dir, "manifest.json"), "utf8"))
      .materials ?? [];
  const profiles = ["materials-2a", "city-2a"].includes(release)
    ? JSON.parse(readFileSync(path.join(dir, "profiles.json"), "utf8"))
    : undefined;
  const config =
    "window.wuhanBuildingTrial=" +
    JSON.stringify({
      release,
      materials,
      profiles,
      stableGrid: ["T", "U", "V", "W", "X", "Y"].includes(key),
      compactBuffers: ["V", "W", "X"].includes(key),
      integerPaint: key === "X",
      occupied: JSON.parse(metadata),
    }) +
    ";";
  const html = readFileSync(build + "/index.html", "utf8").replace(
    "<head>",
    '<head><script src="/trial-config.js"></script>',
  );
  const staticHandler = serve("lod1-first", { indexRoot: build }).listeners(
    "request",
  )[0];
  return createServer((req, res) => {
    const url = new URL(req.url, "http://localhost").pathname;
    // Identical local map/data condition to the frozen Edge acceptance. Prevent duplicate online footprints.
    res.setHeader("Content-Security-Policy", "connect-src 'self' data: blob:");
    if (url === "/trial-config.js") {
      res
        .writeHead(200, {
          "Content-Type": "text/javascript",
          "Cache-Control": "no-store",
        })
        .end(config);
      return;
    }
    if (
      (key === "N" || key === "Q") &&
      url === "/assets/maplibre-gl-worker-Bn3N37MR.js"
    ) {
      const code = readFileSync(path.join(build, url), "utf8");
      const frozen = readFileSync("../tmp/lod1-memory-sparse" + url);
      if (
        createHash("sha256").update(code).digest("hex") !==
        createHash("sha256").update(frozen).digest("hex")
      ) {
        res.writeHead(409).end();
        return;
      }
      const hints = readFileSync(
        "../tmp/lod1-2a-input/" + release + "-hints.json",
        "utf8",
      );
      res
        .writeHead(200, {
          "Content-Type": "text/javascript",
          "Cache-Control": "no-store",
        })
        .end(
          code +
            "\n;(" +
            reserveBuildingBuffers.toString() +
            ")(" +
            hints +
            ");",
        );
      return;
    }
    if (!url.includes(".")) {
      res
        .writeHead(200, {
          "Content-Type": "text/html;charset=utf-8",
          "Cache-Control": "no-store",
        })
        .end(html);
      return;
    }
    if (!url.startsWith(prefix)) {
      void staticHandler(req, res);
      return;
    }
    const rel = url.slice(prefix.length);
    if (
      !/^(?:(?:[7-9]|1[0-5])\/\d+\/\d+\.pbf|(?:tiles|manifest|occupancy|profiles)\.json|LICENSE\.txt)$/.test(
        rel,
      )
    ) {
      res.writeHead(404).end();
      return;
    }
    const file = path.join(dir, rel);
    try {
      const size = statSync(file).size;
      res.writeHead(200, {
        "Content-Length": size,
        "Cache-Control": "public,max-age=31536000,immutable",
        "Content-Type": rel.endsWith(".pbf")
          ? "application/vnd.mapbox-vector-tile"
          : rel.endsWith(".json")
            ? "application/json"
            : "text/plain",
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
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  const key = process.argv[2] || "S";
  const port = { S: 5273, T: 5274, V: 5275, X: 5276 }[key];
  if (!port) throw Error("Choose S, T or V");
  trialServer(key).listen(port, "127.0.0.1", () =>
    console.log("http://127.0.0.1:" + port + "/workspace"),
  );
}
