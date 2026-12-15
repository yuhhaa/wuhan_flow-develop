# Controlled candidate OD audit

This is an offline Python standard-library tool, separate from the browser Provider. It reads the user-supplied archive without extracting members. It never reconstructs a GPS track, assigns a real vehicle an energy type, or publishes real candidate paths.

From the project root:

```powershell
python tools/od_candidates/audit.py return_small.zip --network web/public/geo/citywide-network.json --summary-out docs/od-import-audit-summary.json --report docs/od-import-data-audit.md
python -m unittest discover -s tools/od_candidates/tests -v
python tools/od_candidates/validate.py
```

Use the Python runtime available in the environment. The tested runtime is the Codex bundled Python 3.12 environment. No Python package installation is required.

## Controlled routing hand-off

Only when the local operator needs exact candidate points for offline routing, append `--private-candidates`. The output stays under `private/od_candidates/`, outside the browser asset tree. That folder and the original archive must remain ignored by version control and denied by the development file server. No identity or exact-candidate file belongs in `public`, browser fixtures, request responses, screenshots, or software copyright materials.

`private/od_candidates/candidates.jsonl` contains normalized internal records:

```text
candidateId                HMAC of source batch and source pair, no raw source pair
sourceBatch                Jan_2025 / Apr_2025 / July_2025 / Oct_2025
sourceKind                 controlled_candidate
sourceRowOrdinal           preview CSV ordinal, never a source SQL row ID
origin / destination       WGS84 [longitude, latitude], private only
departureObservedMs        candidate parking-reference epoch milliseconds
arrivalObservedMs          candidate parking-reference epoch milliseconds
betweenCandidatesSeconds   reported candidate interval
straightLineDistanceM      reported distance
recomputedDistanceM        geodesic distance recomputed from endpoints
basicConnectionPass        independent source flag
blockReasons               safe enumeration, never arbitrary source text
rawTravelTrajectoryChecked independent source flag, never changed to True
odDefinition               adjacent_parking_candidates_not_confirmed_activity_od
activityPurpose            unknown
vehicleClass / energyType  unknown
privacyVehicleGroup        keyed per-batch grouping, private only; never vehicle_token
quality                    status, reasons, warnings, thresholdVersion
```

Only `quality.status == "passed"` records should be submitted to routing. Records whose coordinates or candidate times cannot be parsed remain in the audit totals but are not emitted into this hand-off file. Source VIN, POI labels, raw pair IDs, event IDs, table names, SQL IDs and other source columns are excluded from every emitted candidate. The private HMAC key lives only in the private folder. HMAC identifiers are not an anonymity guarantee. The private group supports distinct-vehicle release checks; many OD rows from one source vehicle must not count as many independent vehicles.

Baseline/policy routing, road access, directional matching, bridge/tunnel level, restriction and route-length/travel-time feasibility are checked by the separate routing stage. This tool only applies a coarse network envelope test. A point inside that envelope is not a verified snapped road point.

## Engineering filters and provenance

The configurable default minimum displacement is 300 m, minimum candidate interval 60 s, maximum interval 86,400 s, and maximum *minimum possible speed* 110 km/h. These are provisional engineering filters, not validated scientific thresholds. Rejection reasons overlap. The report includes a 100/300/500 m by 0/60/300 s sensitivity grid with the other quality gates unchanged.

Times with an offset are parsed as absolute time; naive source values are explicitly interpreted as Asia/Shanghai and warned. Source inventory dates, actual preview dates and a software simulation date are separate concepts. `vehicle_coverage.csv` rows and manifest extraction totals are never treated as individual candidate OD rows. Only recognized preview gzip members are read by this V1 adapter. Unknown extra tabular files are counted as unhandled, not silently treated as full OD data.

## Cancellation and bounded caching

`--cancel-file private/od_candidates/STOP` checks for a marker at batch boundaries and at most every 128 candidate rows. On cancellation, the partial batch file is discarded and already completed batch checkpoints are retained. Remove the marker and rerun with `--resume`; completed batches are reused, the interrupted batch restarts. The key includes archive hash, network hash, full threshold values, audit version, private-export choice and linkage-key version. No cache entry is a claim that a complete source database has been loaded.

The tool bounds archive members, member sizes, metadata bytes, inflated CSV bytes and candidate row count. It rejects path traversal, absolute/drive paths, duplicate members and archive symlinks, even though nothing is extracted. Reports can only be written with the expected suffix below the internal `docs` or guarded private directory. They cannot replace an input file or be written into the browser tree.

## Supplementary output leak check

After a build or browser evidence capture, the controlled operator can inspect explicit text output locations:

```powershell
python tools/od_candidates/privacy_scan.py return_small.zip web/src web/public web/dist docs/od-browser-evidence --out docs/od-release-privacy-scan.json
```

The scanner reads source identity values in controlled memory and reports only matching files and categories. It checks exact VINs, POI field/parseable name strings and quoted database-row candidates without printing matched values. A numeric coincidence may need review. It does not OCR screenshots, detect indirect re-identification, or certify anonymity, and cannot replace the release review. The original ZIP is not itself a browser output.
