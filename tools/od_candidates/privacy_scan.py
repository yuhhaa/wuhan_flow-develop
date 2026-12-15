"""Exact source-value leak check; prints locations/counts, never matched values.

This is a supplementary check. It does not certify anonymity and does not OCR
screenshots or prove absence of inferred identities/precise trajectory chains.
"""
import argparse
import ast
from collections import Counter
import json
from pathlib import Path
import re
import time
import zipfile

try:
    from .audit import csv_member, validate_members, internal_report_path, atomic_json
except ImportError:
    from audit import csv_member, validate_members, internal_report_path, atomic_json

TEXT_EXTENSIONS = {".json", ".jsonl", ".js", ".mjs", ".ts", ".tsx", ".css", ".html", ".md", ".csv", ".txt", ".map", ".log"}


def strings_in(value):
    if isinstance(value, str):
        yield value
    elif isinstance(value, (tuple, list)):
        for part in value:
            yield from strings_in(part)
    elif isinstance(value, dict):
        for part in value.values():
            yield from strings_in(part)


def source_needles(archive_path):
    raw = {"vin": set(), "poi": set(), "source_database_row": set()}
    with zipfile.ZipFile(archive_path) as archive:
        infos = validate_members(archive)
        for info in infos:
            if not re.search(r"_od_preview_first\d+\.csv\.gz$", info.filename):
                continue
            for row in csv_member(archive, info.filename, True):
                vin = str(row.get("vin") or "").strip()
                if vin:
                    raw["vin"].add(vin)
                for field in ["o_nearby_poi", "d_nearby_poi"]:
                    value = str(row.get(field) or "").strip()
                    if len(value) >= 4 and value.casefold() not in {"unknown", "none", "null", "nan"}:
                        raw["poi"].add(value)
                        # Source fields may contain a literal list/tuple of names.
                        if len(value) < 8192:
                            try:
                                parsed = ast.literal_eval(value)
                                raw["poi"].update(s for s in strings_in(parsed) if len(s.strip()) >= 4)
                            except (ValueError, SyntaxError, MemoryError, RecursionError):
                                pass
                for field in ["o_last_sql_id", "d_first_sql_id"]:
                    value = str(row.get(field) or "").strip()
                    if value.isdigit() and len(value) >= 7:
                        # Quote delimiters reduce accidental substring hits in floats.
                        raw["source_database_row"].update({f'"{value}"', f"'{value}'"})
    return {category: {value.encode("utf-8") for value in values} for category, values in raw.items()}


def check_files(paths, needles):
    patterns = {category: re.compile(b"|".join(re.escape(x) for x in sorted(values))) for category, values in needles.items() if values}
    max_length = max([len(x) for values in needles.values() for x in values] or [1])
    files = set()
    for path in paths:
        p = Path(path)
        if p.is_file() and p.suffix.casefold() in TEXT_EXTENSIONS:
            files.add(p.resolve())
        elif p.is_dir():
            files.update(x.resolve() for x in p.rglob("*") if x.is_file() and x.suffix.casefold() in TEXT_EXTENSIONS)
    findings, bytes_read = [], 0
    for p in sorted(files):
        categories = set()
        previous = b""
        with p.open("rb") as stream:
            for chunk in iter(lambda: stream.read(1024 * 1024), b""):
                bytes_read += len(chunk)
                data = previous + chunk
                for category, pattern in patterns.items():
                    if category not in categories and pattern.search(data):
                        categories.add(category)
                previous = data[-max_length:]
        if categories:
            findings.append({"file": str(p), "categories": sorted(categories), "values_disclosed": False})
    return {"checkedTextFiles": len(files), "checkedBytes": bytes_read, "potentialMatchedFiles": findings, "rawValuesDisclosed": False,
            "method": "Exact source VIN/full POI field and parseable POI label values; quoted source database ID candidates. No values printed.",
            "limitations": ["No screenshot OCR", "Does not certify anonymity or test trajectory-chain inference", "Database numeric coincidences require manual review", "Binary source archives are not considered browser outputs"]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("paths", nargs="+", type=Path)
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()
    started = time.perf_counter()
    result = check_files(args.paths, source_needles(args.archive))
    result["seconds"] = round(time.perf_counter() - started, 4)
    if args.out:
        atomic_json(internal_report_path(args.out, ".json", [args.archive]), result)
    print(json.dumps(result, ensure_ascii=False))
    return 1 if result["potentialMatchedFiles"] else 0


if __name__ == "__main__":
    raise SystemExit(main())
