import test from "node:test";
import assert from "node:assert/strict";
import { columns, parseRecords, diagnose } from "./csv-diagnostic.mjs";
const row = [
  "2026-09-22",
  "2026-09-22T08:00:00+08:00",
  "SYNTHETIC-PLATE",
  "93",
  "99999999999999999991",
  "4",
  "0",
  "0",
  "30.58",
  "114.29",
  "30.58",
  "114.29",
  "2026-09-22T08:00:00+08:00",
  "0",
  "unknown",
  "2026-09-23",
  "synthetic,source",
  "2026-09-23",
  "demo",
];
const line = row.map((v) => `"${v.replaceAll('"', '""')}"`).join(",");
test("BOM, quotes, blank lines, no header retains first row and long string id", () => {
  const p = parseRecords("\uFEFF" + line + "\n\n" + line);
  assert.equal(p.records.length, 2);
  assert.equal(p.records[0].id, row[4]);
  assert.equal(p.records[0].data_from, "synthetic,source");
  assert.equal(p.hasHeader, false);
});
test("header recognized; malformed rows sanitized and per batch quality recomputed", () => {
  const p = parseRecords(columns.join(",") + "\n" + line + "\na,b");
  assert.equal(p.records.length, 1);
  assert.equal(p.errors.length, 1);
  const report = diagnose(line + "\na,b");
  assert.equal(report.zeroSpeed, 1);
  assert.equal(report.invalidRows, 1);
  assert.equal(JSON.stringify(report).includes(row[2]), false);
  assert.equal(JSON.stringify(report).includes(row[4]), false);
  assert.equal(diagnose("").rows, 0);
});
test("size limit, cancellation and parser errors do not echo data", () => {
  assert.throws(() => parseRecords(line, { maxBytes: 1 }), /SIZE_LIMIT/);
  assert.throws(
    () => parseRecords(line, { signal: AbortSignal.abort() }),
    /CANCELLED/,
  );
  assert.throws(
    () => parseRecords('"SYNTHETIC secret'),
    /^Error: CSV_SYNTAX_ERROR$/,
  );
});
