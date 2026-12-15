"""Controlled candidate-OD audit. No archive member is extracted to disk.

The default output is aggregate metadata only. Exact points and candidate times
are available only with an explicit private-candidates switch; identity fields
are never copied. This is not a public-data release or a GPS route reconstructor.
"""
from __future__ import annotations

import argparse
from collections import Counter
import csv
from dataclasses import asdict, dataclass, replace
from datetime import datetime, timedelta, timezone
import gzip
import hashlib
import hmac
import io
import json
import math
from pathlib import Path, PurePosixPath
import re
import secrets
import stat
import time
import zipfile

ROOT = Path(__file__).resolve().parents[2]
SHANGHAI = timezone(timedelta(hours=8), "Asia/Shanghai")
BATCHES = {"Jan_2025": 1, "Apr_2025": 4, "July_2025": 7, "Oct_2025": 10}
EXPECTED_DEFINITION = "adjacent_parking_candidates_not_confirmed_activity_od"
AUDIT_VERSION = "candidate-od-audit-v1.0.0"
REQUIRED_FIELDS = {
    "pair_id", "month", "vin", "departure_observed", "arrival_observed",
    "between_candidates_seconds", "o_longitude", "o_latitude", "d_longitude",
    "d_latitude", "basic_connection_pass", "block_reasons",
    "straight_line_distance_m", "od_definition", "raw_travel_trajectory_checked",
}


class ControlledInputError(Exception):
    """Only a stable safe error code may be printed by the CLI."""


class Cancelled(Exception):
    pass


@dataclass(frozen=True)
class Thresholds:
    version: str = "engineering-trial-300m-60s-v1"
    min_distance_m: float = 300.0
    min_duration_seconds: float = 60.0
    max_duration_seconds: float = 86400.0
    max_minimum_speed_kmh: float = 110.0
    duration_tolerance_seconds: float = 1.0
    extent_filter: bool = True


def finite_number(value):
    try:
        n = float(str(value).strip())
        return n if math.isfinite(n) else None
    except (ValueError, TypeError):
        return None


def boolean(value):
    s = str(value or "").strip().casefold()
    if s in {"true", "1", "yes"}:
        return True
    if s in {"false", "0", "no"}:
        return False
    return None


def observed_time(value):
    """No implicit UTC parsing: naive source times are explicitly Shanghai."""
    try:
        dt = datetime.fromisoformat(str(value).strip().replace("Z", "+00:00"))
        assumed = dt.tzinfo is None
        if assumed:
            dt = dt.replace(tzinfo=SHANGHAI)
        epoch = datetime(1970, 1, 1, tzinfo=timezone.utc)
        delta = dt.astimezone(timezone.utc) - epoch
        ms = delta.days * 86400000 + delta.seconds * 1000 + delta.microseconds // 1000
        return ms, dt.astimezone(SHANGHAI).date().isoformat(), assumed
    except (ValueError, TypeError, OverflowError):
        return None, None, False


def distance_m(a, b):
    lng1, lat1, lng2, lat2 = map(math.radians, [*a, *b])
    q = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lng2 - lng1) / 2) ** 2
    return 6371008.8 * 2 * math.atan2(math.sqrt(q), math.sqrt(max(0.0, 1 - q)))


def safe_block_reasons(value):
    """Do not copy arbitrary source text which could contain IDs or POI names."""
    s = str(value or "").strip()
    if s.casefold() in {"", "none", "null", "nan", "[]", "false"}:
        return []
    return ["source_reported_block"]


def coordinate(row, prefix):
    xy = [finite_number(row.get(f"{prefix}_longitude")), finite_number(row.get(f"{prefix}_latitude"))]
    if xy[0] is None or xy[1] is None or not (-180 <= xy[0] <= 180 and -90 <= xy[1] <= 90):
        return None
    return xy


def inside_bbox(point, bbox):
    return bbox is None or bbox[0] <= point[0] <= bbox[2] and bbox[1] <= point[1] <= bbox[3]


def normalize(row, batch, ordinal, key, thresholds, bbox, seen_pairs):
    reasons, warnings = [], ["intermediate_gps_not_verified", "activity_purpose_unknown"]
    origin, destination = coordinate(row, "o"), coordinate(row, "d")
    start, start_date, naive_a = observed_time(row.get("departure_observed"))
    end, end_date, naive_b = observed_time(row.get("arrival_observed"))
    raw_distance = finite_number(row.get("straight_line_distance_m"))
    raw_duration = finite_number(row.get("between_candidates_seconds"))
    source_basic = boolean(row.get("basic_connection_pass"))
    source_checked = boolean(row.get("raw_travel_trajectory_checked"))
    block = safe_block_reasons(row.get("block_reasons"))
    pair = str(row.get("pair_id") or "")
    vin = str(row.get("vin") or "").strip()
    if not pair or pair in seen_pairs:
        reasons.append("missing_or_duplicate_candidate_id")
    seen_pairs.add(pair)
    if str(row.get("month") or "").strip() != batch:
        reasons.append("source_batch_mismatch")
    if origin is None or destination is None:
        reasons.append("invalid_coordinate")
    if start is None or end is None:
        reasons.append("invalid_candidate_time")
    if naive_a or naive_b:
        warnings.append("naive_source_time_explicitly_assumed_asia_shanghai")
    duration = (end - start) / 1000 if start is not None and end is not None else None
    if duration is not None and duration <= 0:
        reasons.append("nonpositive_candidate_interval")
    if raw_duration is None or raw_duration < 0:
        reasons.append("invalid_reported_duration")
    elif duration is not None and abs(duration - raw_duration) > thresholds.duration_tolerance_seconds:
        reasons.append("candidate_interval_disagreement")
    if duration is not None and duration < thresholds.min_duration_seconds:
        reasons.append("below_trial_minimum_duration")
    if duration is not None and thresholds.max_duration_seconds > 0 and duration > thresholds.max_duration_seconds:
        reasons.append("above_trial_maximum_duration")
    if source_basic is False:
        reasons.append("source_basic_connection_failed")
    elif source_basic is None:
        warnings.append("source_basic_connection_unknown")
    if block:
        reasons.append("source_reported_block")
    if raw_distance is None or raw_distance < 0:
        reasons.append("invalid_reported_distance")
    recomputed = distance_m(origin, destination) if origin is not None and destination is not None else None
    if recomputed is not None and recomputed < thresholds.min_distance_m:
        reasons.append("below_trial_minimum_distance")
    if recomputed is not None and raw_distance is not None and abs(recomputed - raw_distance) > max(50, recomputed * 0.1):
        warnings.append("reported_and_geodesic_distance_disagree")
    min_speed = recomputed / duration * 3.6 if recomputed is not None and duration is not None and duration > 0 else None
    if min_speed is not None and min_speed > thresholds.max_minimum_speed_kmh:
        reasons.append("minimum_possible_speed_exceeds_trial_limit")
    in_extent = origin is not None and destination is not None and inside_bbox(origin, bbox) and inside_bbox(destination, bbox)
    if bbox is not None and origin is not None and destination is not None and not in_extent:
        warnings.append("outside_loaded_network_bbox_not_reality_unreachable")
        if thresholds.extent_filter:
            reasons.append("outside_loaded_network_extent")
    definition_ok = row.get("od_definition") == EXPECTED_DEFINITION
    if not definition_ok:
        reasons.append("unsupported_od_definition")
    if boolean(row.get("both_inside_wuhan")) is not True:
        warnings.append("source_city_scope_not_both_confirmed")
    if not vin:
        warnings.append("missing_source_vehicle_group_cannot_pass_distinct_vehicle_release_check")
    # A True source flag is preserved but never promoted to observed-track status.
    if source_checked:
        warnings.append("source_checked_claim_is_not_map_matching_evidence")
    token = lambda content: hmac.new(key, content.encode("utf-8"), hashlib.sha256).hexdigest()[:24]
    candidate = {
        "candidateId": "odc-" + token(batch + "|pair|" + pair),
        "sourceBatch": batch,
        "sourceKind": "controlled_candidate",
        "sourceRowOrdinal": ordinal,
        "origin": origin,
        "destination": destination,
        "departureObservedMs": start,
        "arrivalObservedMs": end,
        "betweenCandidatesSeconds": raw_duration,
        "straightLineDistanceM": raw_distance,
        "recomputedDistanceM": recomputed,
        "basicConnectionPass": source_basic,
        "blockReasons": block,
        "rawTravelTrajectoryChecked": source_checked,
        "odDefinition": EXPECTED_DEFINITION if definition_ok else "unrecognized_candidate_definition",
        "activityPurpose": "unknown",
        "vehicleClass": "unknown",
        "energyType": "unknown",
        "privacyVehicleGroup": "private-group-" + token(batch + "|vehicle|" + vin) if vin else None,
        "quality": {"status": "passed" if not reasons else "rejected", "reasons": sorted(set(reasons)), "warnings": sorted(set(warnings)), "thresholdVersion": thresholds.version},
    }
    diagnostics = {"date": start_date, "arrivalDate": end_date, "coordinateValid": origin is not None and destination is not None, "timeValid": duration is not None and duration > 0,
                   "distance": recomputed, "rawDistance": raw_distance, "duration": duration, "minimumSpeedKmh": min_speed, "insideExtent": in_extent, "vin": vin,
                   "basic": source_basic, "checked": source_checked, "sourceBlock": bool(block), "definitionExpected": definition_ok, "candidate": candidate}
    return candidate, diagnostics


def sha256_file(path):
    digest = hashlib.sha256()
    with Path(path).open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


class LimitedReader(io.RawIOBase):
    def __init__(self, stream, limit):
        self.stream, self.limit, self.count = stream, limit, 0

    def readable(self):
        return True

    def readinto(self, buffer):
        data = self.stream.read(min(len(buffer), self.limit - self.count + 1))
        self.count += len(data)
        if self.count > self.limit:
            raise ControlledInputError("decompressed_member_limit_exceeded")
        buffer[:len(data)] = data
        return len(data)


def validate_members(archive):
    infos = archive.infolist()
    if len(infos) > 256 or sum(i.file_size for i in infos) > 1024 * 1024 * 1024:
        raise ControlledInputError("archive_budget_exceeded")
    seen = set()
    for info in infos:
        name = info.filename
        path = PurePosixPath(name)
        if "\\" in name or path.is_absolute() or ".." in path.parts or re.match(r"^[A-Za-z]:", name):
            raise ControlledInputError("unsafe_archive_path")
        if stat.S_ISLNK(info.external_attr >> 16):
            raise ControlledInputError("archive_symlink_forbidden")
        if name.casefold() in seen:
            raise ControlledInputError("duplicate_archive_member")
        seen.add(name.casefold())
        if info.file_size > 512 * 1024 * 1024:
            raise ControlledInputError("member_budget_exceeded")
    return infos


def json_member(archive, name):
    with archive.open(name) as stream:
        data = stream.read(1024 * 1024 + 1)
    if len(data) > 1024 * 1024:
        raise ControlledInputError("metadata_budget_exceeded")
    def reject_constant(_):
        raise ControlledInputError("nonfinite_metadata_number")
    obj = json.loads(data.decode("utf-8-sig"), parse_constant=reject_constant)
    if not isinstance(obj, dict):
        raise ControlledInputError("metadata_expected_object")
    return obj


def csv_member(archive, name, compressed=False):
    with archive.open(name) as member:
        source = gzip.GzipFile(fileobj=member) if compressed else member
        # Each preview has its own finite inflated-byte budget; no whole ZIP extraction.
        reader = io.TextIOWrapper(io.BufferedReader(LimitedReader(source, 128 * 1024 * 1024)), encoding="utf-8-sig", newline="")
        try:
            yield from csv.DictReader(reader)
        finally:
            reader.close()


def metadata(archive, names, batch):
    find = lambda suffix: next((n for n in names if n.endswith(f"/{batch}_{suffix}")), None)
    inv_name, summ_name, progress_name = (find(s) for s in ["source_inventory.json", "month_summary.json", "export_progress.json"])
    inv = json_member(archive, inv_name) if inv_name else {}
    summ = json_member(archive, summ_name) if summ_name else {}
    progress = json_member(archive, progress_name) if progress_name else {}
    a, b = observed_time(inv.get("min_time"))[1], observed_time(inv.get("max_time"))[1]
    inventory = {"startDate": a, "endDate": b, "elapsedCalendarDaysInclusive": (datetime.fromisoformat(b) - datetime.fromisoformat(a)).days + 1 if a and b else None}
    allowed_counts = ["source_rows", "clean_rows", "candidates", "adjacent_pairs", "inside_pairs_basic_pass", "processed_vin_groups", "vins_with_clean_points", "raw_nonblank_vins", "missing_or_blank_vin_rows"]
    result = {"sourceInventoryDates": inventory, "sourceSummaryCountsOnly": {k: v for k, v in summ.items() if k in allowed_counts and isinstance(v, (int, float)) and not isinstance(v, bool)},
              "sourceExportCompletedClaim": progress.get("completed") if isinstance(progress.get("completed"), bool) else None,
              "warning": "Source summary counts do not provide candidate detail rows; table and database row IDs are excluded."}
    coverage = find("vehicle_coverage.csv")
    result["vehicleCoverageRowsNotOdRows"] = sum(1 for _ in csv_member(archive, coverage)) if coverage else None
    return result


def network_extent(network_path):
    if network_path is None:
        return None, None, None
    obj = json.loads(Path(network_path).read_text(encoding="utf-8-sig"))
    points = [p for w in obj.get("ways", []) for p in w.get("coordinates", []) if isinstance(p, list) and len(p) >= 2]
    if not points:
        raise ControlledInputError("network_has_no_coordinates")
    return [min(p[0] for p in points), min(p[1] for p in points), max(p[0] for p in points), max(p[1] for p in points)], obj.get("version", "unversioned"), sha256_file(network_path)


def private_path(path):
    p = Path(path).resolve()
    permitted = (ROOT / "private" / "od_candidates").resolve()
    if p != permitted and permitted not in p.parents:
        raise ControlledInputError("private_output_must_stay_in_private_od_candidates")
    return p


def internal_report_path(path, suffix, inputs=()):
    """An output option must not replace inputs or write to the browser tree."""
    p = Path(path).resolve()
    allowed = [(ROOT / "docs").resolve(), (ROOT / "private" / "od_candidates").resolve()]
    if p.suffix != suffix or not any(parent in p.parents for parent in allowed) or p in [Path(x).resolve() for x in inputs if x]:
        raise ControlledInputError("report_output_must_stay_in_internal_docs_or_private_with_correct_suffix")
    return p


def atomic_json(path, value):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".part")
    tmp.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(path)


def audit_batch(archive, member, batch, key, thresholds, bbox, cancel_file=None, out_path=None):
    counts, reasons, warnings, basics, checked, buckets = Counter(), Counter(), Counter(), Counter(), Counter(), Counter()
    dates, arrivals, vins, seen_pairs = set(), set(), set(), set()
    # Trial sensitivities are engineering checks, not validated scientific cutoffs.
    sensitivity = {f"distance_{d}m_duration_{s}s": 0 for d in [100, 300, 500] for s in [0, 60, 300]}
    target = Path(out_path).with_suffix(".jsonl.part") if out_path else None
    writer = target.open("w", encoding="utf-8", newline="\n") if target else None
    try:
        for ordinal, row in enumerate(csv_member(archive, member, True), 1):
            if ordinal == 1 and not REQUIRED_FIELDS.issubset(row):
                raise ControlledInputError("candidate_required_fields_missing")
            if ordinal % 128 == 1 and cancel_file and Path(cancel_file).exists():
                raise Cancelled()
            if ordinal > 2000000:
                raise ControlledInputError("candidate_member_row_budget_exceeded")
            c, d = normalize(row, batch, ordinal, key, thresholds, bbox, seen_pairs)
            counts["recordsRead"] += 1
            counts["coordinateValid"] += d["coordinateValid"]
            counts["orderedCandidateTimes"] += d["timeValid"]
            counts["insideLoadedNetworkBbox"] += d["insideExtent"]
            counts["qualityPassed"] += c["quality"]["status"] == "passed"
            counts["qualityRejected"] += c["quality"]["status"] != "passed"
            counts["sourceReportedBlock"] += d["sourceBlock"]
            counts["expectedAdjacentParkingDefinition"] += d["definitionExpected"]
            if d["date"]:
                dates.add(d["date"])
            if d["arrivalDate"]:
                arrivals.add(d["arrivalDate"])
            if d["vin"]:
                vins.add(d["vin"])
            else:
                counts["missingVehicleGrouping"] += 1
            basics[str(d["basic"]).lower()] += 1
            checked[str(d["checked"]).lower()] += 1
            reasons.update(c["quality"]["reasons"])
            warnings.update(c["quality"]["warnings"])
            dist = d["distance"]
            if dist is not None:
                buckets["under100m" if dist < 100 else "100to300m" if dist < 300 else "300to500m" if dist < 500 else "500to1000m" if dist < 1000 else "atLeast1000m"] += 1
                counts["nearZeroUnder100mRecomputed"] += dist < 100
            if d["rawDistance"] is not None:
                counts["nearZeroUnder100mReported"] += d["rawDistance"] < 100
            min_speed = d["minimumSpeedKmh"]
            counts["minimumSpeedOverTrialLimit"] += min_speed is not None and min_speed > thresholds.max_minimum_speed_kmh
            remaining = set(c["quality"]["reasons"]) - {"below_trial_minimum_distance", "below_trial_minimum_duration"}
            if not remaining and dist is not None and d["duration"] is not None:
                for distance in [100, 300, 500]:
                    for seconds in [0, 60, 300]:
                        sensitivity[f"distance_{distance}m_duration_{seconds}s"] += dist >= distance and d["duration"] >= seconds
            if writer and d["coordinateValid"] and d["timeValid"]:
                writer.write(json.dumps(c, ensure_ascii=False, separators=(",", ":")) + "\n")
                counts["privateNormalizedRowsWritten"] += 1
        if writer:
            writer.close()
            target.replace(out_path)
    finally:
        if writer and not writer.closed:
            writer.close()
        if target and target.exists():
            target.unlink()
    return {"sourceBatch": batch, "memberBasename": PurePosixPath(member).name, "counts": dict(counts), "qualityRejectionReasonsNonExclusive": dict(reasons), "warningsNonExclusive": dict(warnings), "basicConnectionPass": dict(basics), "rawTravelTrajectoryChecked": dict(checked), "geodesicDistanceBins": dict(buckets), "previewDepartureDates": sorted(dates), "previewArrivalDates": sorted(arrivals), "previewDistinctVehicleGroups": len(vins), "thresholdSensitivityPassCounts": sensitivity}


def audit_archive(archive_path, network_path=None, thresholds=Thresholds(), work_dir=None, export_private=False, resume=False, cancel_file=None):
    began = time.perf_counter()
    archive_path = Path(archive_path)
    if not archive_path.is_file():
        return {"auditVersion": AUDIT_VERSION, "status": "blocked_missing_archive", "inputAccessible": False, "actualCandidateRows": None, "privateReleaseAuthorized": False, "message": "Archive was not read; no preview count or quality result is claimed."}
    bbox, network_version, network_sha = network_extent(network_path)
    input_sha = sha256_file(archive_path)
    work = private_path(work_dir or ROOT / "private" / "od_candidates")
    work.mkdir(parents=True, exist_ok=True)
    key_path = work / "private-linkage-key.bin"
    if key_path.exists():
        key = key_path.read_bytes()
    else:
        key = secrets.token_bytes(32)
        key_path.write_bytes(key)
    if len(key) != 32:
        raise ControlledInputError("private_linkage_key_must_have_32_bytes")
    identity = {"archiveSha256": input_sha, "thresholds": asdict(thresholds), "networkSha256": network_sha, "auditVersion": AUDIT_VERSION, "exportPrivate": export_private, "linkageKeySha256": hashlib.sha256(key).hexdigest()}
    identity_hash = hashlib.sha256(json.dumps(identity, sort_keys=True).encode()).hexdigest()
    checkpoint = work / "checkpoint.json"
    state = {"identity": identity_hash, "completedBatches": {}}
    if resume and checkpoint.exists():
        cached = json.loads(checkpoint.read_text(encoding="utf-8"))
        if cached.get("identity") == identity_hash:
            state = cached
    batches, cache_hits, cancelled = [], 0, False
    with zipfile.ZipFile(archive_path) as archive:
        infos = validate_members(archive)
        names = [i.filename for i in infos if not i.is_dir()]
        manifest_name = next((n for n in names if n.endswith("/run_manifest.json")), None)
        manifest = json_member(archive, manifest_name) if manifest_name else {}
        members = []
        for batch in BATCHES:
            matches = [n for n in names if re.fullmatch(rf"(?:[^/]+/)*{batch}_od_preview_first\d+\.csv\.gz", n)]
            if len(matches) > 1:
                raise ControlledInputError("multiple_preview_members_for_same_batch")
            members.extend((batch, n) for n in matches)
        for batch, member in members:
            if cancel_file and Path(cancel_file).exists():
                cancelled = True
                break
            private_file = work / f"{identity_hash[:16]}-{batch}.jsonl"
            cached = state["completedBatches"].get(batch)
            if cached and (not export_private or private_file.is_file()):
                result = cached
                cache_hits += 1
            else:
                try:
                    result = audit_batch(archive, member, batch, key, thresholds, bbox, cancel_file, private_file if export_private else None)
                except Cancelled:
                    cancelled = True
                    break
                result.update(metadata(archive, names, batch))
                state["completedBatches"][batch] = result
                atomic_json(checkpoint, state)
            batches.append(result)
        preview_names = {n for _, n in members}
        other_tables = [n for n in names if n.endswith((".csv", ".csv.gz")) and n not in preview_names and not n.endswith("_vehicle_coverage.csv")]
        archive_inventory = {"zipMembers": len(names), "previewGzipMembers": len(members), "vehicleCoverageCsvMembersNotCandidates": sum(n.endswith("_vehicle_coverage.csv") for n in names), "sourceInventoryJsonMembers": sum(n.endswith("_source_inventory.json") for n in names), "fullCandidateDetailFilesPresent": None if other_tables else False, "unhandledOtherTabularMembers": len(other_tables)}
    totals = Counter()
    reason_totals, raw_checked_totals = Counter(), Counter()
    for b in batches:
        totals.update(b["counts"])
        reason_totals.update(b["qualityRejectionReasonsNonExclusive"])
        raw_checked_totals.update(b["rawTravelTrajectoryChecked"])
    totals["invalidCoordinateRows"] = totals["recordsRead"] - totals["coordinateValid"]
    totals["invalidOrNonpositiveTimeRows"] = totals["recordsRead"] - totals["orderedCandidateTimes"]
    totals["outsideLoadedNetworkBbox"] = totals["recordsRead"] - totals["insideLoadedNetworkBbox"]
    if export_private:
        # Never a browser DTO: exact points/times and linkage groups remain private.
        combined = work / "candidates.jsonl"
        part = combined.with_suffix(".jsonl.part")
        with part.open("wb") as out:
            for b in batches:
                p = work / f"{identity_hash[:16]}-{b['sourceBatch']}.jsonl"
                if p.is_file():
                    with p.open("rb") as source:
                        for chunk in iter(lambda: source.read(1024 * 1024), b""):
                            out.write(chunk)
        part.replace(combined)
    flags = {k: manifest.get(k) for k in ["full_fleet_candidate_extraction_completed", "all_four_tables_completed", "independent_accuracy_established", "sql_source_modified", "threshold_retuned"] if isinstance(manifest.get(k), bool)}
    return {"auditVersion": AUDIT_VERSION, "status": "cancelled_resumable" if cancelled else "completed", "inputAccessible": True, "archiveBasename": archive_path.name, "archiveBytes": archive_path.stat().st_size, "archiveSha256": input_sha, "archiveInventory": archive_inventory, "sourceManifestClaimsOnly": flags, "actualCandidateRows": totals["recordsRead"], "totals": dict(totals), "qualityRejectionReasonsNonExclusive": dict(reason_totals), "rawTravelTrajectoryChecked": dict(raw_checked_totals), "batches": batches, "thresholds": asdict(thresholds), "thresholdCaution": "Engineering trial filters only; sensitivity counts are not scientific validation.", "network": {"version": network_version, "sha256": network_sha, "bboxIsCoarseOnly": True, "note": "Inside the loaded road bounding box is not proof of access, road level, connectivity or a route."}, "candidateDetailsArePreviewOnly": True, "privateCandidateExportRequested": export_private, "publicReleaseAuthorized": False, "privacy": {"vinPoiDatabaseIdsCopied": False, "identityOnlyInMemory": True, "privateLinkageIsNotAnonymity": True, "clientReleaseRequiresDistinctVehicleThresholdAndReview": True}, "cache": {"completedBatchesReused": cache_hits, "identityIncludesArchiveThresholdNetworkAndVersion": True, "resumeGranularity": "completed source batch; cancelled partial batch is restarted"}, "durationSeconds": round(time.perf_counter() - began, 4), "routing": {"status": "not_performed_by_audit", "successfulRoutes": None, "unreachableRoutes": None}}


def write_markdown(summary, path):
    rows = []
    for b in summary.get("batches", []):
        dates = b["sourceInventoryDates"]
        rows.append(f"|{b['sourceBatch']}|{b['counts']['recordsRead']}|{b['previewDistinctVehicleGroups']}|{b['counts'].get('nearZeroUnder100mReported',0)}|{b['counts'].get('qualityPassed',0)}|{dates['startDate']}—{dates['endDate']}|{', '.join(b['previewDepartureDates'])}|")
    reason_rows = [f"|{k}|{v}|" for k, v in sorted(summary.get("qualityRejectionReasonsNonExclusive", {}).items())]
    sensitivity_rows = []
    names = sorted(set().union(*(b['thresholdSensitivityPassCounts'] for b in summary.get('batches',[]))))
    for name in names:
        sensitivity_rows.append(f"|{name}|{sum(b['thresholdSensitivityPassCounts'].get(name,0) for b in summary['batches'])}|")
    t = summary.get("totals", {})
    text = f'''# 候选OD输入与数据质量审计

本报告由受控离线工具生成，只含汇总、不含原始VIN、POI、源数据库行号、精确OD点和车辆时间链。状态：{summary['status']}。审计版本：{AUDIT_VERSION}。不连接数据库、不执行研究SQL，不将ZIP成员解压到public。

## 实际访问与文件范围

输入可访问：{summary['inputAccessible']}。实际文件为工作区根目录return_small.zip；用户最初给出的其他目录未找到同名包，按精确文件名在工作区找到后读取。输入文件SHA-256：{summary.get('archiveSha256','未读取')}；{summary.get('archiveBytes','未知')}字节。实际读取候选明细{summary.get('actualCandidateRows','未读取')}行；这不等于源提取汇总里的全部候选。详细机器汇总见od-import-audit-summary.json。

ZIP结构：{json.dumps(summary.get('archiveInventory',{}),ensure_ascii=False)}。vehicle_coverage.csv是车辆覆盖汇总，未作为OD明细。source_inventory中的日期跨度是源表清单范围，不等于已取得每一天完整OD。

|批次|实际预览行|预览独立车辆组数|源报直线距离<100m|暂定门槛通过|源清单日期范围|预览出发日期目录|
|---|---:|---:|---:|---:|---|---|
{chr(10).join(rows)}

每批为原始顺序预览，少数车辆占比明显，不能视为全车队随机代表样本。四个批次也不能称为四个完整自然月。本包没有完整候选OD逐条导出；源manifest“提取完成”等声明只是源程序汇总状态，不会扩写为百万条前端行程。

## 候选定义与质量门槛

候选定义为相邻停车候选点配对，活动目的未知，不能解释为已确认货运订单。原始中间轨迹检查字段统计：{json.dumps(summary.get('rawTravelTrajectoryChecked',{}),ensure_ascii=False)}。该字段保留原语义；基础连接判断为True不会跳过本工具质量门槛，也不会把结果改为observed_track。

本次暂定配置：最小位移{summary.get('thresholds',{}).get('min_distance_m')}m、最短间隔{summary.get('thresholds',{}).get('min_duration_seconds')}s、最长间隔{summary.get('thresholds',{}).get('max_duration_seconds')}s、直线距离/候选间隔所要求最低速度上限{summary.get('thresholds',{}).get('max_minimum_speed_kmh')}km/h。这些是可配置的工程筛选参数，不是已验证科学阈值。时刻显式按+08:00处理；无时区源值只在明确Shanghai假设下解析并记录警告。

有效坐标{t.get('coordinateValid',0)}行，正序候选时间{t.get('orderedCandidateTimes',0)}行；源报距离<100m为{t.get('nearZeroUnder100mReported',0)}行，重新计算球面距离<100m为{t.get('nearZeroUnder100mRecomputed',0)}行；暂定门槛通过{t.get('qualityPassed',0)}行、筛除{t.get('qualityRejected',0)}行。

|筛除原因（可重叠）|行数|
|---|---:|
{chr(10).join(reason_rows)}

下列敏感性只改变最小位移与时长，其余门槛、来源判断与路网粗范围保持一致，不能据通过数选择结论：

|暂定最小距离与间隔|通过数|
|---|---:|
{chr(10).join(sensitivity_rows)}

## 路网覆盖和路由边界

本工具仅使用已加载有向路网几何的外接范围做粗检查；路网版本为{summary.get('network',{}).get('version')}。落在bbox内的{t.get('insideLoadedNetworkBbox',0)}行不等于路段接入成功；道路层级、单行、桥隧、转向及连通性由独立路由阶段检查。此审计没有执行道路求路，路由成功/不可达数不预填，见od-route-integration.md及其受控路由汇总。

没有道路几何或匹配失败时不画OD直线，不平移其他区域轨迹。候选停车间隔与推演行驶时间分别保存；没有中间GPS、地图匹配及已核验历史政策，不把任何路线写成真实历史轨迹。

## 数据安全与恢复

默认仅汇总。显式--private-candidates才生成private/od_candidates/candidates.jsonl，包含供路由用的坐标与候选时刻，仍是敏感内部文件，严禁进入public、网络、日志、Git、截图或软著材料。VIN、POI、源SQL ID及原pair_id不复制。内部候选ID和按批次车辆分组采用本机密钥HMAC；HMAC不是匿名化证明，车辆分组只能用于离线最小群组检查，不能成为客户vehicle_token。

按源批次保存检查点，缓存键包括包哈希、门槛、路网哈希和审计版本。--cancel-file触发取消后保留已完成批次，--resume复用相同版本的完成批次，未完成批次从头重读；不声称已完成百万条生产任务。实际本次审计耗时{summary.get('durationSeconds')}秒；缓存复用批次数{summary.get('cache',{}).get('completedBatchesReused',0)}。

复现：在工程根目录用Python运行tools/od_candidates/audit.py return_small.zip --network web/public/geo/citywide-network.json --summary-out docs/od-import-audit-summary.json --report docs/od-import-data-audit.md。需要受控路由时额外传--private-candidates；原始ZIP及private目录必须由版本忽略和前端文件访问限制保护。以实际数据清单日期选择候选日；不平移到2026全天演示。

仍需：完整授权候选OD明细、代表性抽样说明、经核验车辆属性、有效路网接入证据、原始中间GPS、可核对历史政策版本和聚合发布审核。未经审核不生成真实候选public数据包；安全浏览器测试应使用明确合成的测试候选与道路推演。
'''
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    Path(path).write_text(text, encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--network", type=Path)
    parser.add_argument("--summary-out", type=Path)
    parser.add_argument("--report", type=Path)
    parser.add_argument("--work-dir", type=Path)
    parser.add_argument("--private-candidates", action="store_true")
    parser.add_argument("--resume", action="store_true")
    parser.add_argument("--cancel-file", type=Path)
    parser.add_argument("--min-distance-m", type=float, default=300)
    parser.add_argument("--min-duration-seconds", type=float, default=60)
    parser.add_argument("--max-duration-seconds", type=float, default=86400)
    parser.add_argument("--max-minimum-speed-kmh", type=float, default=110)
    parser.add_argument("--no-extent-filter", action="store_true")
    args = parser.parse_args()
    params = [args.min_distance_m, args.min_duration_seconds, args.max_duration_seconds, args.max_minimum_speed_kmh]
    if any(not math.isfinite(v) or v < 0 for v in params) or args.max_minimum_speed_kmh == 0:
        parser.error("thresholds must be finite nonnegative numbers and speed must be positive")
    thresholds = Thresholds(min_distance_m=args.min_distance_m, min_duration_seconds=args.min_duration_seconds, max_duration_seconds=args.max_duration_seconds, max_minimum_speed_kmh=args.max_minimum_speed_kmh, extent_filter=not args.no_extent_filter)
    try:
        summary = audit_archive(args.archive, args.network, thresholds, args.work_dir, args.private_candidates, args.resume, args.cancel_file)
    except ControlledInputError as exc:
        print(json.dumps({"status": "blocked_invalid_input", "code": str(exc), "raw_values_disclosed": False}))
        return 2
    except (OSError, ValueError, UnicodeError, csv.Error, zipfile.BadZipFile, EOFError, RuntimeError, NotImplementedError):
        print(json.dumps({"status": "blocked_input_parse_error", "raw_values_disclosed": False}))
        return 2
    try:
        if args.summary_out:
            atomic_json(internal_report_path(args.summary_out, ".json", [args.archive, args.network]), summary)
        if args.report:
            write_markdown(summary, internal_report_path(args.report, ".md", [args.archive, args.network]))
    except ControlledInputError as exc:
        print(json.dumps({"status": "blocked_output_location", "code": str(exc), "raw_values_disclosed": False}))
        return 2
    # Deliberately do not print candidates, VINs, POIs, source IDs or exact times.
    print(json.dumps({"status": summary["status"], "archiveBytes": summary.get("archiveBytes"), "previewMembers": summary.get("archiveInventory", {}).get("previewGzipMembers"), "actualCandidateRows": summary.get("actualCandidateRows"), "qualityPassed": summary.get("totals", {}).get("qualityPassed"), "qualityRejected": summary.get("totals", {}).get("qualityRejected"), "nearZeroUnder100mReported": summary.get("totals", {}).get("nearZeroUnder100mReported"), "cacheHits": summary.get("cache", {}).get("completedBatchesReused"), "seconds": summary.get("durationSeconds"), "publicReleaseAuthorized": False}, ensure_ascii=False))
    return 0 if summary["status"] == "completed" else 2


if __name__ == "__main__":
    raise SystemExit(main())
