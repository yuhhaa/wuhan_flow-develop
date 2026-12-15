"""Supplementary leak-scanner tests use fictional sentinel text only."""
import json
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from privacy_scan import check_files, source_needles
from test_audit import package
import audit


class PrivacyScanTests(unittest.TestCase):
    def setUp(self):
        self.private_root = (audit.ROOT / "private" / "od_candidates").resolve()
        self.private_root.mkdir(parents=True, exist_ok=True)
        self.temp = tempfile.TemporaryDirectory(prefix="synthetic-scan-", dir=self.private_root)
        self.dir = Path(self.temp.name).resolve()
        self.assertTrue(self.dir.is_relative_to(self.private_root))

    def tearDown(self):
        self.assertTrue(self.dir.is_relative_to(self.private_root))
        self.temp.cleanup()

    def test_real_values_are_reported_by_category_without_echoing_them(self):
        archive = self.dir / "synthetic.zip"
        package(archive)
        client = self.dir / "client.json"
        client.write_text('{"vehicle_token":"SYNTHETIC_PRIVATE_SOURCE_GROUP"}', encoding="utf-8")
        result = check_files([client], source_needles(archive))
        self.assertEqual(result["potentialMatchedFiles"][0]["categories"], ["vin"])
        self.assertNotIn("SYNTHETIC_PRIVATE_SOURCE_GROUP", json.dumps(result))

    def test_forbidden_field_names_without_values_do_not_claim_a_leak(self):
        client = self.dir / "contract.ts"
        client.write_text('const blocked = ["vin", "o_nearby_poi", "o_last_sql_id"];', encoding="utf-8")
        result = check_files([client], {"vin": {b"SYNTHETIC_PRIVATE_GROUP"}})
        self.assertEqual(result["potentialMatchedFiles"], [])

    def test_utf8_poi_values_are_found_and_not_echoed(self):
        client = self.dir / "client.json"
        marker = "完全虚构的测试设施名称"
        client.write_text(json.dumps({"label": marker}, ensure_ascii=False), encoding="utf-8")
        result = check_files([client], {"poi": {marker.encode("utf-8")}})
        self.assertEqual(result["potentialMatchedFiles"][0]["categories"], ["poi"])
        self.assertNotIn(marker, json.dumps(result, ensure_ascii=False))

    def test_chunk_boundaries_do_not_hide_exact_source_values(self):
        client = self.dir / "client.log"
        marker = b"SYNTHETIC_PRIVATE_GROUP"
        client.write_bytes(b"x" * (1024 * 1024 - 4) + marker + b"y")
        result = check_files([client], {"vin": {marker}})
        self.assertEqual(result["potentialMatchedFiles"][0]["categories"], ["vin"])

    def test_raw_archive_is_not_treated_as_browser_text(self):
        archive = self.dir / "synthetic.zip"
        package(archive)
        result = check_files([archive], {"vin": {b"SYNTHETIC_PRIVATE_GROUP"}})
        self.assertEqual(result["checkedTextFiles"], 0)


if __name__ == "__main__":
    unittest.main()
