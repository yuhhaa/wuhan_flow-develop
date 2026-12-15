/** Controlled offline runner. This file is never a browser entry point. */
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { createHash } from "node:crypto";
import path from "node:path";
import type { Roads } from "../web/src/contracts";
import type { RoutingNetwork } from "../web/src/demo/DemoOdSchedule";
import { createCandidateRouter, OD_ROUTING_VERSION } from "../web/src/od/router";
import { aggregateRoutedOd } from "../web/src/od/aggregate";
import type { OdCandidate, RoutedOdTrip } from "../web/src/od/contracts";

const args = new Map(process.argv.slice(2).map(a => { const i = a.indexOf("="); return i < 0 ? [a, "true"] : [a.slice(0, i), a.slice(i + 1)]; }));
if (!args.has("--authorized-local")) throw Error("Explicit --authorized-local is required; it is not data-owner publication authorization");
const root = path.resolve(args.get("--root") || process.cwd());
const privateRoot = path.join(root, "private", "od_candidates");
const input = path.resolve(args.get("--input") || path.join(privateRoot, "candidates.jsonl"));
const output = path.resolve(args.get("--out") || path.join(privateRoot, "routing"));
if (!input.toLowerCase().startsWith(privateRoot.toLowerCase() + path.sep) || !output.toLowerCase().startsWith(privateRoot.toLowerCase() + path.sep)) throw Error("OD inputs and outputs must remain within private/od_candidates");
mkdirSync(output, { recursive: true });
const networkPath = path.join(root, "web/public/geo/citywide-network.json"), roadsPath = path.join(root, "web/public/geo/citywide-roads.geojson");
const digest = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex");
const network: RoutingNetwork = JSON.parse(readFileSync(networkPath, "utf8"));
const roads: Roads = JSON.parse(readFileSync(roadsPath, "utf8"));
const router = createCandidateRouter(network, roads);
const fingerprint = createHash("sha256").update(JSON.stringify({ input: digest(input), network: digest(networkPath), roads: digest(roadsPath), version: OD_ROUTING_VERSION, settings: router.settings })).digest("hex");
const checkpointPath = path.join(output, "checkpoint.json"), detailsPath = path.join(output, "routes.private.jsonl");
let rows = 0, resumeRows = 0, stopped = false, malformedRows = 0;
const maximumNewRows = args.has("--max-new-rows") ? Number(args.get("--max-new-rows")) : Infinity;
if (maximumNewRows !== Infinity && (!Number.isInteger(maximumNewRows) || maximumNewRows < 1)) throw Error("Invalid batch row limit");
const statuses: Record<string, number> = {}, reasons: Record<string, number> = {}, successful: RoutedOdTrip[] = [];
if (args.has("--resume") && existsSync(checkpointPath)) {
  const saved = JSON.parse(readFileSync(checkpointPath, "utf8"));
  if (saved.fingerprint !== fingerprint || !existsSync(detailsPath)) throw Error("Checkpoint does not match input/network/options or route journal is missing");
  resumeRows = saved.processedRows; malformedRows = saved.malformedRows;
  Object.assign(statuses, saved.statuses); Object.assign(reasons, saved.reasons);
  const oldLines = readFileSync(detailsPath, "utf8").split(/\r?\n/).filter(Boolean);
  if (oldLines.length !== resumeRows - malformedRows) throw Error("Route journal and checkpoint length differ; do not resume partial writes");
  for (const line of oldLines) { const trip = JSON.parse(line) as RoutedOdTrip; if (trip.status === "routed") successful.push(trip); }
}
const stream = createWriteStream(detailsPath, { flags: resumeRows ? "a" : "w", encoding: "utf8" });
process.on("SIGINT", () => { stopped = true; });
process.on("SIGTERM", () => { stopped = true; });
const started = performance.now();
const checkpoint = () => writeFileSync(checkpointPath, JSON.stringify({ schema: "od-offline-checkpoint-v1", fingerprint, processedRows: rows, malformedRows, statuses, reasons, interrupted: stopped, publicationStatus: "private_review_blocked" }, null, 2));
for await (const line of createInterface({ input: createReadStream(input, { encoding: "utf8" }), crlfDelay: Infinity })) {
  if (stopped) break;
  if (!line.trim()) continue;
  rows++;
  if (rows <= resumeRows) continue;
  let candidate: OdCandidate;
  try {
    candidate = JSON.parse(line) as OdCandidate;
    if (candidate.sourceKind !== "controlled_candidate" || !Array.isArray(candidate.origin) || !Array.isArray(candidate.destination) || !Array.isArray(candidate.blockReasons) || typeof candidate.candidateId !== "string") throw Error("Invalid candidate schema");
  } catch { malformedRows++; statuses.malformed_input = (statuses.malformed_input || 0) + 1; continue; }
  const trip = router.route(candidate);
  statuses[trip.status] = (statuses[trip.status] || 0) + 1;
  for (const reason of new Set(trip.reasons)) reasons[reason] = (reasons[reason] || 0) + 1;
  if (trip.status === "routed") successful.push(trip);
  // Explicit private-only journal supports cancellation/resume and review. No
  // original source row, VIN, POI, raw pair ID, or unrecognized fields copied.
  if (!stream.write(JSON.stringify(trip) + "\n")) await new Promise<void>(resolve => stream.once("drain", resolve));
  if (rows % 25 === 0) checkpoint();
  if (rows - resumeRows >= maximumNewRows) stopped = true;
}
await new Promise<void>(resolve => stream.end(resolve));
checkpoint();
const aggregate = aggregateRoutedOd(successful, { mode: "private_review", minimumGroupSize: Number(args.get("--min-group") || 5), bucketSeconds: 300 });
writeFileSync(path.join(output, "aggregate-review.private.json"), JSON.stringify({ ...aggregate, inputCandidateCount: rows, releaseApproved: false, warning: "仅供受控审核；HMAC不是匿名。不得放入public、浏览器接口或软著源码材料。" }, null, 2));
const report = {
  schema: "od-private-routing-audit-v1", status: stopped ? "cancelled_resumable" : "completed", inputFingerprint: fingerprint,
  inputRows: rows, skippedAlreadyProcessedRows: resumeRows, malformedRows, statuses, reasons,
  networkVersion: network.version, networkSourceSha256: network.sourceSha256, restrictionCoverage: network.restrictionCoverage,
  routingVersion: OD_ROUTING_VERSION, qualityOptions: router.settings, diagnostics: router.diagnostics(),
  successfulRouteCount: statuses.routed || 0, routeTimeConflictCount: successful.filter(t => t.warnings.some(w => w.startsWith("候选时间间隔"))).length,
  aggregate: { groupCount: aggregate.groups.length, suppressedGroupCount: aggregate.suppressedGroupCount, minimumDistinctContributors: aggregate.minimumGroupSize, routedRoadPassages: aggregate.routedRoadPassageCount, passedMinimumGroupRoadPassages: aggregate.publishedRoadPassageCount, suppressedRoadPassages: aggregate.suppressedRoadPassageCount },
  elapsedMs: performance.now() - started, publicationStatus: "blocked_pending_source_authorization_and_disclosure_review", actualGpsPathVerified: false,
  policyRouteStatus: "blocked_unknown_attributes_and_unverified_historical_policy", containsOriginalVinPoiSqlIds: false,
};
writeFileSync(path.join(output, "routing-summary.json"), JSON.stringify(report, null, 2));
// Console intentionally excludes record IDs, precise OD, times, and private paths.
console.log(JSON.stringify({ status: report.status, inputRows: rows, statuses, successfulRouteCount: report.successfulRouteCount, routeTimeConflictCount: report.routeTimeConflictCount, aggregate: report.aggregate, elapsedMs: report.elapsedMs, publicationStatus: report.publicationStatus }));
