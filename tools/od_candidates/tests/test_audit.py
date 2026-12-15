"""Synthetic inputs only. No real VIN, POI or database identifier is embedded."""
import csv
import gzip
import importlib.util
import io
import json
from pathlib import Path
import stat
import sys
import tempfile
import unittest
from unittest.mock import patch
import warnings
import zipfile

MODULE_PATH = Path(__file__).resolve().parents[1] / "audit.py"
spec = importlib.util.spec_from_file_location("candidate_audit_test_module", MODULE_PATH)
audit = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = audit
spec.loader.exec_module(audit)


def synthetic_row(**changes):
    row = {"pair_id": "SYNTHETIC_PAIR_ALPHA", "month": "Jan_2025", "vin": "SYNTHETIC_PRIVATE_SOURCE_GROUP",
           "departure_observed": "2025-01-06T08:00:00+08:00", "arrival_observed": "2025-01-06T08:10:00+08:00",
           "between_candidates_seconds": "600", "o_longitude": "114.20", "o_latitude": "30.50", "d_longitude": "114.21", "d_latitude": "30.51",
           "o_nearby_poi": "SYNTHETIC_PRIVATE_POI", "d_nearby_poi": "SYNTHETIC_PRIVATE_POI_B",
           "o_last_sql_id": "SYNTHETIC_DATABASE_ROW", "d_first_sql_id": "SYNTHETIC_DATABASE_ROW_B",
           "both_inside_wuhan": "True", "basic_connection_pass": "True", "block_reasons": "[]", "straight_line_distance_m": "1467",
           "od_definition": audit.EXPECTED_DEFINITION, "activity_purpose": "unknown", "raw_travel_trajectory_checked": "False"}
    row.update(changes)
    return row


def package(path, batches=None):
    batches = batches or {"Jan_2025": [synthetic_row()]}
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        for batch, rows in batches.items():
            data = io.StringIO(newline="")
            writer = csv.DictWriter(data, fieldnames=list(rows[0]))
            writer.writeheader()
            writer.writerows(rows)
            z.writestr(f"return_small/{batch}_od_preview_first200.csv.gz", gzip.compress(data.getvalue().encode("utf-8-sig")))
            z.writestr(f"return_small/{batch}_source_inventory.json", json.dumps({"min_time": "2025-01-06T00:00:00+08:00", "max_time": "2025-01-12T23:59:59+08:00", "table": "SYNTHETIC_PRIVATE_TABLE", "min_id": "SYNTHETIC_DATABASE_ROW", "rows": 99999}))
            z.writestr(f"return_small/{batch}_month_summary.json", json.dumps({"source_rows": 99999, "adjacent_pairs": 10000, "processed_vin_groups": 200}))
            z.writestr(f"return_small/{batch}_export_progress.json", json.dumps({"completed": True, "last_id": "SYNTHETIC_DATABASE_ROW"}))
            z.writestr(f"return_small/{batch}_vehicle_coverage.csv", "vin,n\nSYNTHETIC_PRIVATE_SOURCE_GROUP,4\nSYNTHETIC_PRIVATE_SOURCE_GROUP_B,6\n")
        z.writestr("return_small/run_manifest.json", json.dumps({"full_fleet_candidate_extraction_completed": True, "identity": "SYNTHETIC_PRIVATE_PERSON", "independent_accuracy_established": False}))


class CandidateAuditTests(unittest.TestCase):
    def setUp(self):
        self.private_root = (audit.ROOT / "private" / "od_candidates").resolve()
        self.private_root.mkdir(parents=True, exist_ok=True)
        self.temp = tempfile.TemporaryDirectory(prefix="synthetic-unit-", dir=self.private_root)
        self.dir = Path(self.temp.name).resolve()
        self.assertTrue(self.dir.is_relative_to(self.private_root))
        self.key = b"synthetic-unit-key-only"

    def tearDown(self):
        # Verify the absolute recursive-cleanup target remains in our own test area.
        self.assertTrue(self.dir.is_relative_to(self.private_root))
        self.temp.cleanup()

    def normalize(self, row, **options):
        return audit.normalize(row, "Jan_2025", 1, self.key, options.get("thresholds", audit.Thresholds()), options.get("bbox"), options.get("seen", set()))

    def test_valid_candidate_keeps_unknown_attributes_and_unverified_track(self):
        c, _ = self.normalize(synthetic_row())
        self.assertEqual(c["quality"]["status"], "passed")
        self.assertEqual(c["vehicleClass"], "unknown")
        self.assertEqual(c["energyType"], "unknown")
        self.assertFalse(c["rawTravelTrajectoryChecked"])
        self.assertEqual(c["activityPurpose"], "unknown")
        self.assertNotIn("geometry", c)

    def test_sensitive_source_values_are_not_in_candidate(self):
        raw = synthetic_row()
        c, _ = self.normalize(raw)
        text = json.dumps(c)
        for key in ["vin", "o_nearby_poi", "d_nearby_poi", "o_last_sql_id", "d_first_sql_id", "pair_id"]:
            self.assertNotIn(raw[key], text)
            self.assertNotIn(f'"{key}"', text)
        self.assertTrue(c["privacyVehicleGroup"].startswith("private-group-"))

    def test_candidate_and_private_vehicle_groups_are_deterministic_but_separate(self):
        a, _ = self.normalize(synthetic_row())
        b, _ = self.normalize(synthetic_row(pair_id="SYNTHETIC_PAIR_BETA"))
        c, _ = self.normalize(synthetic_row())
        self.assertNotEqual(a["candidateId"], b["candidateId"])
        self.assertEqual(a["privacyVehicleGroup"], b["privacyVehicleGroup"])
        self.assertEqual(a, c)

    def test_basic_true_does_not_bypass_near_zero_threshold(self):
        c, _ = self.normalize(synthetic_row(d_longitude="114.20001", d_latitude="30.50001", straight_line_distance_m="1.5"))
        self.assertEqual(c["quality"]["status"], "rejected")
        self.assertIn("below_trial_minimum_distance", c["quality"]["reasons"])

    def test_short_duration_is_rejected(self):
        c, _ = self.normalize(synthetic_row(arrival_observed="2025-01-06T08:00:20+08:00", between_candidates_seconds="20"))
        self.assertIn("below_trial_minimum_duration", c["quality"]["reasons"])

    def test_time_order_and_reported_interval_are_separate_checks(self):
        c, _ = self.normalize(synthetic_row(arrival_observed="2025-01-06T07:00:00+08:00"))
        self.assertIn("nonpositive_candidate_interval", c["quality"]["reasons"])
        self.assertIn("candidate_interval_disagreement", c["quality"]["reasons"])

    def test_explicit_shanghai_time_is_not_utc_date_shift(self):
        a, date, assumed = audit.observed_time("2025-01-06T00:00:00+08:00")
        self.assertEqual(a, 1736092800000)
        self.assertEqual(date, "2025-01-06")
        self.assertFalse(assumed)
        self.assertEqual(audit.observed_time("2025-01-06 00:00:00")[:2], (a, date))
        self.assertTrue(audit.observed_time("2025-01-06 00:00:00")[2])

    def test_invalid_or_nonfinite_coordinates_do_not_get_clamped(self):
        for change in [{"o_latitude": "114.2"}, {"o_longitude": "NaN"}, {"d_latitude": "Infinity"}]:
            c, d = self.normalize(synthetic_row(**change))
            self.assertFalse(d["coordinateValid"])
            self.assertIn("invalid_coordinate", c["quality"]["reasons"])

    def test_bbox_failure_is_not_labeled_reality_unreachable(self):
        c, _ = self.normalize(synthetic_row(), bbox=[113, 29, 113.5, 30])
        self.assertIn("outside_loaded_network_extent", c["quality"]["reasons"])
        self.assertIn("outside_loaded_network_bbox_not_reality_unreachable", c["quality"]["warnings"])

    def test_source_block_text_is_not_copied(self):
        c, _ = self.normalize(synthetic_row(block_reasons="SYNTHETIC_PRIVATE_POI_AND_ROW"))
        self.assertEqual(c["blockReasons"], ["source_reported_block"])
        self.assertNotIn("SYNTHETIC_PRIVATE_POI_AND_ROW", json.dumps(c))

    def test_source_checked_true_is_not_observed_track_evidence(self):
        c, _ = self.normalize(synthetic_row(raw_travel_trajectory_checked="True"))
        self.assertTrue(c["rawTravelTrajectoryChecked"])
        self.assertIn("source_checked_claim_is_not_map_matching_evidence", c["quality"]["warnings"])
        self.assertNotIn("observed_track", json.dumps(c))

    def test_duplicate_pair_rejected_without_printing_original_id(self):
        seen = set()
        first, _ = self.normalize(synthetic_row(), seen=seen)
        second, _ = self.normalize(synthetic_row(), seen=seen)
        self.assertEqual(first["quality"]["status"], "passed")
        self.assertIn("missing_or_duplicate_candidate_id", second["quality"]["reasons"])

    def test_nested_gzip_and_vehicle_summary_are_not_confused(self):
        p = self.dir / "synthetic.zip"
        package(p)
        result = audit.audit_archive(p, work_dir=self.dir / "work")
        self.assertEqual(result["actualCandidateRows"], 1)
        self.assertEqual(result["archiveInventory"]["vehicleCoverageCsvMembersNotCandidates"], 1)
        self.assertEqual(result["batches"][0]["vehicleCoverageRowsNotOdRows"], 2)
        self.assertEqual(result["batches"][0]["sourceSummaryCountsOnly"]["adjacent_pairs"], 10000)
        self.assertFalse(result["archiveInventory"]["fullCandidateDetailFilesPresent"])
        self.assertNotIn("SYNTHETIC_PRIVATE", json.dumps(result))
        self.assertNotIn("SYNTHETIC_DATABASE", json.dumps(result))

    def test_default_audit_does_not_emit_exact_candidate_file(self):
        p = self.dir / "synthetic.zip"
        package(p)
        result = audit.audit_archive(p, work_dir=self.dir / "work")
        self.assertFalse((self.dir / "work" / "candidates.jsonl").exists())
        self.assertFalse(result["privateCandidateExportRequested"])
        self.assertFalse(result["publicReleaseAuthorized"])

    def test_private_export_has_no_raw_identity_fields(self):
        p = self.dir / "synthetic.zip"
        package(p)
        audit.audit_archive(p, work_dir=self.dir / "work", export_private=True)
        data = (self.dir / "work" / "candidates.jsonl").read_text(encoding="utf-8")
        self.assertEqual(len(data.splitlines()), 1)
        self.assertNotIn("SYNTHETIC_PRIVATE", data)
        self.assertNotIn("SYNTHETIC_DATABASE", data)

    def test_private_output_outside_guarded_folder_is_refused(self):
        with self.assertRaisesRegex(audit.ControlledInputError, "private_output"):
            audit.private_path(audit.ROOT / "web" / "public" / "od")

    def test_report_outputs_cannot_replace_inputs_or_enter_browser_tree(self):
        for path, suffix in [(audit.ROOT / "web" / "public" / "audit.json", ".json"), (audit.ROOT / "return_small.zip", ".json"), (audit.ROOT / "docs" / "wrong.zip", ".json")]:
            with self.assertRaisesRegex(audit.ControlledInputError, "report_output"):
                audit.internal_report_path(path, suffix)
        p = audit.ROOT / "docs" / "synthetic-audit.json"
        with self.assertRaisesRegex(audit.ControlledInputError, "report_output"):
            audit.internal_report_path(p, ".json", [p])

    def test_unknown_extra_table_is_not_claimed_absent_or_loaded(self):
        p = self.dir / "synthetic.zip"
        package(p)
        with zipfile.ZipFile(p, "a") as z:
            z.writestr("return_small/Jan_2025_od_full.csv", "unrecognized,table\n1,2\n")
        report = audit.audit_archive(p, work_dir=self.dir / "work")
        self.assertEqual(report["actualCandidateRows"], 1)
        self.assertEqual(report["archiveInventory"]["unhandledOtherTabularMembers"], 1)
        self.assertIsNone(report["archiveInventory"]["fullCandidateDetailFilesPresent"])

    def test_nonfinite_metadata_is_refused(self):
        p = self.dir / "bad-number.zip"
        with zipfile.ZipFile(p, "w") as z:
            z.writestr("return_small/a.json", '{"count":NaN}')
        with zipfile.ZipFile(p) as z, self.assertRaisesRegex(audit.ControlledInputError, "nonfinite_metadata"):
            audit.json_member(z, "return_small/a.json")

    def test_private_key_rotation_invalidates_cached_candidate_ids(self):
        p = self.dir / "synthetic.zip"
        package(p)
        work = self.dir / "work"
        audit.audit_archive(p, work_dir=work, export_private=True)
        before = json.loads((work / "candidates.jsonl").read_text())
        (work / "private-linkage-key.bin").write_bytes(b"x" * 32)
        changed = audit.audit_archive(p, work_dir=work, export_private=True, resume=True)
        after = json.loads((work / "candidates.jsonl").read_text())
        self.assertEqual(changed["cache"]["completedBatchesReused"], 0)
        self.assertNotEqual(before["candidateId"], after["candidateId"])

    def test_zip_slip_paths_are_refused(self):
        for index, name in enumerate(["../escape.csv", "/absolute.csv", "C:/drive.csv", "folder\\..\\escape.csv"]):
            p = self.dir / f"bad-{index}.zip"
            with zipfile.ZipFile(p, "w") as z:
                z.writestr(name, "safe synthetic marker")
            with zipfile.ZipFile(p) as z, self.assertRaisesRegex(audit.ControlledInputError, "unsafe_archive_path"):
                audit.validate_members(z)

    def test_symlink_and_duplicate_archive_members_are_refused(self):
        p = self.dir / "symlink.zip"
        info = zipfile.ZipInfo("return_small/link")
        info.create_system = 3
        info.external_attr = (stat.S_IFLNK | 0o777) << 16
        with zipfile.ZipFile(p, "w") as z:
            z.writestr(info, "synthetic-target")
        with zipfile.ZipFile(p) as z, self.assertRaisesRegex(audit.ControlledInputError, "symlink"):
            audit.validate_members(z)
        p = self.dir / "duplicate.zip"
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", UserWarning)
            with zipfile.ZipFile(p, "w") as z:
                z.writestr("return_small/a", "a")
                z.writestr("return_small/a", "b")
        with zipfile.ZipFile(p) as z, self.assertRaisesRegex(audit.ControlledInputError, "duplicate_archive_member"):
            audit.validate_members(z)

    def test_inflated_member_budget_is_enforced(self):
        reader = io.BufferedReader(audit.LimitedReader(io.BytesIO(b"12345"), 3))
        with self.assertRaisesRegex(audit.ControlledInputError, "decompressed_member_limit"):
            reader.read()

    def test_missing_archive_does_not_claim_800_rows(self):
        result = audit.audit_archive(self.dir / "missing.zip")
        self.assertFalse(result["inputAccessible"])
        self.assertIsNone(result["actualCandidateRows"])
        self.assertFalse(result["privateReleaseAuthorized"])

    def test_completed_batches_resume_without_reparsing(self):
        p = self.dir / "synthetic.zip"
        package(p)
        first = audit.audit_archive(p, work_dir=self.dir / "work")
        with patch.object(audit, "audit_batch", side_effect=AssertionError("cache should be reused")):
            second = audit.audit_archive(p, work_dir=self.dir / "work", resume=True)
        self.assertEqual(second["actualCandidateRows"], first["actualCandidateRows"])
        self.assertEqual(second["cache"]["completedBatchesReused"], 1)

    def test_threshold_or_input_change_invalidates_resume_cache(self):
        p = self.dir / "synthetic.zip"
        package(p)
        audit.audit_archive(p, work_dir=self.dir / "work")
        changed = audit.audit_archive(p, work_dir=self.dir / "work", resume=True, thresholds=audit.Thresholds(min_distance_m=500))
        self.assertEqual(changed["cache"]["completedBatchesReused"], 0)
        package(p, {"Jan_2025": [synthetic_row(), synthetic_row(pair_id="SYNTHETIC_PAIR_BETA")]})
        again = audit.audit_archive(p, work_dir=self.dir / "work", resume=True)
        self.assertEqual(again["actualCandidateRows"], 2)
        self.assertEqual(again["cache"]["completedBatchesReused"], 0)

    def test_cancelled_partial_batch_keeps_completed_batch_resume(self):
        p = self.dir / "synthetic.zip"
        package(p, {"Jan_2025": [synthetic_row()], "Apr_2025": [synthetic_row(month="Apr_2025")]})
        original = audit.audit_batch
        def cancel_second(*args, **kwargs):
            if args[2] == "Apr_2025":
                raise audit.Cancelled()
            return original(*args, **kwargs)
        with patch.object(audit, "audit_batch", side_effect=cancel_second):
            stopped = audit.audit_archive(p, work_dir=self.dir / "work")
        self.assertEqual(stopped["status"], "cancelled_resumable")
        self.assertEqual(stopped["actualCandidateRows"], 1)
        resumed = audit.audit_archive(p, work_dir=self.dir / "work", resume=True)
        self.assertEqual(resumed["status"], "completed")
        self.assertEqual(resumed["actualCandidateRows"], 2)
        self.assertEqual(resumed["cache"]["completedBatchesReused"], 1)

    def test_threshold_sensitivity_does_not_replicate_source_rows(self):
        p = self.dir / "synthetic.zip"
        package(p, {"Jan_2025": [synthetic_row(), synthetic_row(pair_id="SYNTHETIC_SHORT", d_longitude="114.20001", d_latitude="30.50001", straight_line_distance_m="1.5")]})
        summary = audit.audit_archive(p, work_dir=self.dir / "work")
        self.assertEqual(summary["actualCandidateRows"], 2)
        self.assertEqual(summary["totals"]["qualityPassed"], 1)
        self.assertEqual(summary["totals"]["qualityRejected"], 1)
        self.assertTrue(all(n <= 2 for n in summary["batches"][0]["thresholdSensitivityPassCounts"].values()))


if __name__ == "__main__":
    unittest.main()
