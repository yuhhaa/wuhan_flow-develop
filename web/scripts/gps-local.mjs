// Development / local preview only. A browser cannot supply a filesystem path.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { resolve, join } from "node:path";
import { existsSync, readFileSync } from "node:fs";
const root = fileURLToPath(new URL("../../", import.meta.url));
const bundled = join(
  process.env.USERPROFILE || "",
  ".cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe",
);
const python =
  process.env.WF_GPS_PYTHON || (existsSync(bundled) ? bundled : "python");
const inputs = () =>
  process.env.WF_GPS_INPUT && process.env.WF_GPS_CRS === "WGS84";
function attach(server) {
  let child = null,
    state = { status: "idle" },
    syntheticRun = null;
  const stop = () => {
    if (child) child.kill();
    child = null;
  };
  server.httpServer?.once("close", stop);
  server.middlewares.use("/api/competition/gps", (req, res) => {
    const send = (status, data) => {
      res.writeHead(status, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      res.end(JSON.stringify(data));
    };
    const host = req.headers.host || "",
      addr = req.socket.remoteAddress;
    if (
      !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(addr) ||
      !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host) ||
      (req.method === "POST" && req.headers.origin !== "http://" + host)
    ) {
      send(403, {});
      return;
    }
    if (req.method === "GET" && req.url === "/") {
      send(200, {
        ...state,
        configured: !!inputs(),
        liveIndex: !!syntheticRun,
      });
      return;
    }
    if (req.method !== "POST") {
      send(405, {});
      return;
    }
    if (req.url === "/cancel") {
      stop();
      state = { status: "idle" };
      send(200, state);
      return;
    }
    if (child) {
      send(409, { status: "running" });
      return;
    }
    const query = req.url?.match(
      /^\/query\/(segment|motion|low|region|turn)\/([0-4])$/,
    );
    if (query && syntheticRun) {
      const start = 1795046400000000 + Number(query[2]) * 3600000000;
      const proc = spawn(
        python,
        [
          "-B",
          resolve(root, "tools/competition/gps.py"),
          "--run",
          syntheticRun,
          "--kind",
          query[1],
          "--start",
          String(start),
          "--end",
          String(start + 3600000000),
        ],
        {
          cwd: root,
          stdio: ["ignore", "pipe", "ignore"],
          windowsHide: true,
          timeout: 30000,
        },
      );
      child = proc;
      let output = "";
      proc.stdout.on("data", (v) => {
        output = (output + v).slice(-1024);
      });
      proc.on("error", () => {
        if (child === proc) child = null;
      });
      proc.on("close", (code) => {
        if (child === proc) child = null;
        try {
          if (code !== 0) throw Error();
          const n = JSON.parse(output).count;
          if (!Number.isSafeInteger(n) || n < 0) throw Error();
          send(200, { count: n });
        } catch {
          send(503, { status: "failed" });
        }
      });
      return;
    }
    const choose = req.url === "/choose",
      local = req.url === "/import" || choose;
    if (req.url !== "/synthetic" && !choose && !(local && inputs())) {
      send(400, { status: "unavailable" });
      return;
    }
    const args = ["-B", resolve(root, "tools/competition/gps.py")];
    if (local) {
      args.push("--review");
      args.push(
        ...(choose
          ? ["--choose"]
          : ["--input", process.env.WF_GPS_INPUT, "--crs", "WGS84"]),
        "--time-unit",
        process.env.WF_GPS_TIME_UNIT || "us",
        "--speed-unit",
        process.env.WF_GPS_SPEED_UNIT || "km/h",
      );
      if (process.env.WF_GPS_MAPPING)
        args.push("--mapping", process.env.WF_GPS_MAPPING);
    }
    state = { status: "running", source: local ? "local" : "synthetic" };
    const proc = spawn(python, args, {
      cwd: root,
      stdio: ["ignore", "pipe", "ignore"],
      windowsHide: true,
      timeout: 300000,
      env: { ...process.env, PYTHONIOENCODING: "utf-8" },
    });
    child = proc;
    let tail = "";
    proc.stdout.on("data", (v) => {
      tail = (tail + v.toString()).slice(-512);
    });
    proc.on("error", () => {
      if (child === proc) {
        child = null;
        state = { status: "failed" };
      }
    });
    proc.on("close", (code) => {
      if (child !== proc) return;
      child = null;
      try {
        if (code === 0 && tail.trim() === "CANCELLED") {
          state = { status: "idle" };
          return;
        }
        const run = tail.trim().match(/gps-[a-z0-9_]+$/)?.[0];
        if (code !== 0 || !run) throw Error();
        const report = JSON.parse(
          readFileSync(
            join(root, "private/competition", run, "summary.json"),
            "utf8",
          ),
        );
        if (local) {
          // Local UI receives only process counts, never sample geometry or times.
          state = {
            status: "ready",
            source: "local",
            quality: {
              input: report.audit.input_rows,
              accepted: report.audit.accepted_unique_observations,
              rejected: report.audit.quarantined_rows,
            },
          };
        } else if (report.source === "synthetic_20261119") {
          syntheticRun = join(root, "private/competition", run);
          state = { status: "ready", source: "synthetic", report };
        } else throw Error();
      } catch {
        state = { status: "failed" };
      }
    });
    send(202, state);
  });
}
export const gpsLocal = () => ({
  name: "wf-local-gps",
  configureServer: process.env.WF_GPS_RESEARCH === "1" ? attach : undefined,
  configurePreviewServer: process.env.WF_GPS_RESEARCH === "1" ? attach : undefined,
});
