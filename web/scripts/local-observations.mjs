// Local, digest-only authorization. Precise file content is read by File API,
// never sent to this endpoint or copied into the public asset catalogue.
import { readFileSync } from "node:fs";
export function localObservations() {
  const file = process.env.WF_LOCAL_GPS_MANIFEST;
  function attach(server) {
    if (!file) return;
    server.middlewares.use("/api/local-observations", (req, res) => {
      const host = req.headers.host ?? "",
        addr = req.socket.remoteAddress;
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Content-Type", "application/json");
      if (
        !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(addr) ||
        !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host) ||
        (req.headers.origin && req.headers.origin !== "http://" + host)
      ) {
        res.writeHead(403);
        res.end("{}");
        return;
      }
      if (req.method === "GET" && req.url === "/results") {
        try {
          const results = JSON.parse(readFileSync(file, "utf8")).results;
          if (!results) throw Error();
          res.end(JSON.stringify(results));
        } catch {
          res.writeHead(503);
          res.end("{}");
        }
        return;
      }
      if (req.method !== "POST" || req.headers.origin !== "http://" + host) {
        res.writeHead(403);
        res.end("{}");
        return;
      }
      let body = "";
      req.on("data", (chunk) => {
        body += chunk;
        if (body.length > 160) req.destroy();
      });
      req.on("end", () => {
        try {
          const data = JSON.parse(body);
          const manifest = JSON.parse(readFileSync(file, "utf8"));
          const allowed = [manifest, ...(manifest.additionalFiles ?? [])].find(
            (entry) => entry.sha256 === data.sha256,
          );
          if (!allowed) throw Error();
          if (
            !/^[a-f0-9]{64}$/.test(data.sha256) ||
            data.sha256 !== allowed.sha256
          )
            throw Error();
          res.end(
            JSON.stringify({
              authorized: true,
              sha256: allowed.sha256,
              points: allowed.points,
              vehicles: allowed.vehicles,
              crs: allowed.crs,
            }),
          );
        } catch {
          res.writeHead(403);
          res.end('{"authorized":false}');
        }
      });
    });
  }
  return {
    name: "local-observations",
    config() {
      return {
        define: {
          "import.meta.env.VITE_LOCAL_GPS_TEST": JSON.stringify(!!file),
        },
      };
    },
    configureServer: attach,
    configurePreviewServer: attach,
  };
}
