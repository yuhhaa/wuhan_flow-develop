"""Run only synthetic audit/privacy tests and write a non-sensitive result file."""
from datetime import datetime, timezone
import hashlib
import io
import json
from pathlib import Path
import sys
import unittest

from audit import ROOT, atomic_json


def main():
    here = Path(__file__).resolve().parent
    stream = io.StringIO()
    suite = unittest.defaultTestLoader.discover(str(here / "tests"))
    result = unittest.TextTestRunner(stream=stream, verbosity=2).run(suite)
    report = {
        "checkedAtUtc": datetime.now(timezone.utc).isoformat(),
        "command": "python tools/od_candidates/validate.py",
        "testsRun": result.testsRun,
        "failures": len(result.failures),
        "errors": len(result.errors),
        "passed": result.wasSuccessful(),
        "syntheticInputsOnly": True,
        "sourceArchiveNotUsedByUnitTests": True,
        "covered": ["ZIP traversal, symlinks, duplicate members and inflate budgets", "nested gzip/UTF8 and coverage CSV separation", "coordinate/time/basic flag gates", "candidate unknown attributes and source raw-check semantics", "identity field stripping and private keyed distinct-vehicle groups", "guarded outputs and no default exact-point export", "cancel/restart and input/threshold/key cache invalidation", "exact VIN/POI scanner without disclosure, chunk boundaries and raw-archive exclusion"],
        "toolSha256": {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(here.glob("*.py"))},
        "limits": ["Not a routing test", "Not an authorization or anonymity certificate", "No production database access"]
    }
    atomic_json(ROOT / "docs" / "od-import-tool-validation.json", report)
    print(stream.getvalue())
    print(json.dumps(report, ensure_ascii=False))
    return 0 if result.wasSuccessful() else 1


if __name__ == "__main__":
    raise SystemExit(main())
