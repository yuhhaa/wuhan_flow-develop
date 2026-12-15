import { it, expect } from "vitest";
import fs from "node:fs";
import {
  parseCsv,
  parseTabular,
  suggestMapping,
  validateTabular,
} from "../src/datasets/tabular";
import {
  buildConfiguration,
  trustedAssets,
} from "../src/datasets/configuration";
const options = {
  origin: "2026-09-22T08:00",
  timeUnit: "seconds" as const,
  speedUnit: "kmh" as const,
  crsConfirmed: true,
};
it("parses RFC4180 quoting/BOM/newlines and rejects corrupt CSV", () => {
  expect(parseCsv('\uFEFFa,b\r\n"one,two","x""y"\r\n')).toEqual([
    { a: "one,two", b: 'x"y' },
  ]);
  expect(() => parseCsv("a,b\n1")).toThrow();
  expect(() => parseCsv('a\n"oops')).toThrow();
});
for (const extension of ["csv", "json", "geojson"])
  it(
    "maps, validates and enables registered " + extension + " content",
    async () => {
      const text = fs.readFileSync(
        new URL(
          "../public/packages/sample-import." + extension,
          import.meta.url,
        ),
        "utf8",
      );
      const rows = parseTabular(text, "sample." + extension),
        mapping = suggestMapping(rows);
      const { draft, report } = await validateTabular(
        text,
        rows,
        mapping,
        options,
        new AbortController().signal,
      );
      expect(report.issues.filter((i) => i.severity === "error")).toEqual([]);
      expect(report.valid).toBe(40);
      expect(trustedAssets.some((a) => a.digest === report.digest)).toBe(true);
    const config=buildConfiguration(draft, []);
    expect(config.segments).toHaveLength(40);
    expect(config.validationStatus).toBe('passed');
    expect(config.validationReport?.valid).toBe(40);
    expect(config.sourceFile?.digest).toBe(report.digest);
    },
  );
it("blocks unknown source, invalid coordinates/times/units and cancelled imports", async () => {
  const text = fs.readFileSync(
    new URL("../public/packages/sample-import.csv", import.meta.url),
    "utf8",
  );
  const rows = parseTabular(text, "sample.csv"),
    mapping = suggestMapping(rows);
  const changed = JSON.stringify(rows);
  const { draft } = await validateTabular(
    changed,
    rows,
    mapping,
    options,
    new AbortController().signal,
  );
  expect(() => buildConfiguration(draft, [])).toThrow();
  const bad = structuredClone(rows);
  bad[0].path = "[[999,30],[999,31]]";
  bad[1].start_time = "nonsense";
  await expect(
    validateTabular(text, bad, mapping, options, new AbortController().signal),
  ).rejects.toThrow();
  await expect(
    validateTabular(
      text,
      rows,
      mapping,
      { ...options, crsConfirmed: false },
      new AbortController().signal,
    ),
  ).rejects.toThrow();
  const abort = new AbortController();
  abort.abort();
  await expect(
    validateTabular(text, rows, mapping, options, abort.signal),
  ).rejects.toThrow();
});
