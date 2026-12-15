import { parse } from "../web/node_modules/csv-parse/lib/sync.js";
import fs from "node:fs/promises";
import { pathToFileURL } from "node:url";
export const columns = [
  "dt",
  "gps_time",
  "plateNo",
  "plateColor",
  "id",
  "alarmState",
  "altitude",
  "direction",
  "latitude",
  "longitude",
  "new_latitude",
  "new_longitude",
  "posTime",
  "recSpeed",
  "vehicleState",
  "create_time",
  "data_from",
  "load_date",
  "source_code",
];
// IDs never become numbers. Records stay in memory and never appear in the diagnostic report.
export function parseRecords(text, { signal, maxBytes = 1024 * 1024 } = {}) {
  if (signal?.aborted) throw Error("CANCELLED");
  if (Buffer.byteLength(text, "utf8") > maxBytes) throw Error("SIZE_LIMIT");
  let parsed;
  try {
    parsed = parse(text, {
      bom: true,
      skip_empty_lines: true,
      relax_column_count: true,
      cast: false,
      trim: false,
    });
  } catch {
    throw Error("CSV_SYNTAX_ERROR");
  }
  const hasHeader =
    parsed[0]?.length === 19 && columns.every((c, i) => parsed[0][i] === c);
  const rows = hasHeader ? parsed.slice(1) : parsed;
  const valid = [],
    errors = [];
  for (let i = 0; i < rows.length; i++) {
    if (signal?.aborted) throw Error("CANCELLED");
    if (rows[i].length !== 19) {
      errors.push({ row: i + (hasHeader ? 2 : 1), kind: "COLUMN_COUNT" });
      continue;
    }
    valid.push(Object.fromEntries(columns.map((c, j) => [c, rows[i][j]])));
  }
  return { records: valid, errors, hasHeader };
}
export function diagnose(text, options) {
  const { records, errors, hasHeader } = parseRecords(text, options);
  const date = (v) => {
    const t = Date.parse(v);
    return Number.isFinite(t) ? t : null;
  };
  let zeroSpeed = 0,
    invalidTime = 0,
    invalidCoordinates = 0,
    outsideWuhan = 0;
  const times = [];
  for (const r of records) {
    const time = date(r.posTime) ?? date(r.gps_time);
    if (time === null) invalidTime++;
    else times.push(time);
    if (r.recSpeed !== "" && Number(r.recSpeed) === 0) zeroSpeed++;
    const lat = Number(r.latitude),
      lon = Number(r.longitude);
    if (
      !r.latitude ||
      !r.longitude ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      Math.abs(lat) > 90 ||
      Math.abs(lon) > 180
    )
      invalidCoordinates++;
    else if (lat < 29.9 || lat > 31.4 || lon < 113.6 || lon > 115.1)
      outsideWuhan++;
  }
  return {
    rows: records.length,
    invalidRows: errors.length,
    errors,
    hasHeader,
    zeroSpeed,
    invalidTime,
    invalidCoordinates,
    outsideWuhan,
    coverage: times.length
      ? {
          start: new Date(Math.min(...times)).toISOString(),
          end: new Date(Math.max(...times)).toISOString(),
        }
      : null,
    crs: "unknown",
    dictionary:
      "plateColor/alarmState/vehicleState unknown; raw values retained in memory",
    columnOrder: "19-field candidate; confirm against export",
    identityOutput: "none",
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  if (!process.argv.includes("--authorized-local")) {
    console.error(
      "需显式使用 --authorized-local；仅在取得小样本本机诊断授权后运行。",
    );
    process.exitCode = 2;
  } else {
    const file = process.argv[process.argv.indexOf("--authorized-local") + 1];
    try {
      const stat = await fs.stat(file);
      if (stat.size > 1024 * 1024) throw Error("SIZE_LIMIT");
      const content = await fs.readFile(file, "utf8");
      console.log(JSON.stringify(diagnose(content), null, 2));
    } catch {
      console.error(
        "诊断失败：文件不可读、超过1 MiB或CSV语法错误；不回显源行。",
      );
      process.exitCode = 1;
    }
  }
}
