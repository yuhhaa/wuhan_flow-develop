/** Fixed-route accounting only. Rates and positive speeds must be supplied by the caller. */
export interface Band {
  end: number;
  speedKmh: number;
}
export interface RateRow {
  vehicleClass: string;
  energy: string;
  road: string;
  minKmh: number;
  maxKmh: number;
  per100km: number;
}
export interface AccountingProfile {
  id: string;
  speeds: Record<string, Band[]>;
  rates: RateRow[];
  factor: {
    kgPerUnit: number;
    year: number;
    geography: string;
    source: string;
    gas: "CO2";
  } | null;
  idlePerHour: number | null;
}
export function integrateEdge(meters: number, start: number, bands: Band[]) {
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(meters) ||
    meters < 0 ||
    !bands.length ||
    bands.at(-1)?.end !== 86400 ||
    bands.some(
      (b, i) =>
        !Number.isFinite(b.speedKmh) ||
        b.speedKmh <= 0 ||
        !Number.isInteger(b.end) ||
        b.end <= (bands[i - 1]?.end ?? 0),
    )
  )
    throw Error("速度时段不完整或速度无效");
  let remaining = meters,
    time = start;
  const pieces: { meters: number; speedKmh: number; end: number }[] = [];
  while (remaining > 0) {
    const day = Math.floor(time / 86400),
      band = bands.find((b) => day * 86400 + b.end > time)!;
    const limit = day * 86400 + band.end,
      available = ((limit - time) * band.speedKmh) / 3.6;
    const length = Math.min(remaining, available);
    time = length === available ? limit : time + (length * 3.6) / band.speedKmh;
    pieces.push({ meters: length, speedKmh: band.speedKmh, end: time });
    remaining -= length;
  }
  return { end: time, pieces };
}
export function profileEstimate(
  edges: { meters: number; level: string }[],
  vehicleClass: string,
  energy: "fuel" | "electric",
  depart: number,
  wait: number,
  profile: AccountingProfile,
) {
  const unit = energy === "electric" ? "kWh" : "L";
  if (!Number.isFinite(wait) || wait < 0) throw Error("场站等待时长无效");
  if (
    wait > 0 &&
    (profile.idlePerHour === null ||
      !Number.isFinite(profile.idlePerHour) ||
      profile.idlePerHour < 0)
  )
    return { unit, energy: null, kg: null, reason: "等待用量缺失" };
  let time = depart,
    usage = wait === 0 ? 0 : (wait * (profile.idlePerHour ?? 0)) / 3600;
  for (const e of edges) {
    const bands = profile.speeds[e.level];
    if (!bands)
      return { unit, energy: null, kg: null, reason: "道路速度资料缺失" };
    const result = integrateEdge(e.meters, time, bands);
    time = result.end;
    for (const p of result.pieces) {
      const rows = profile.rates.filter(
        (r) =>
          r.vehicleClass === vehicleClass &&
          r.energy === energy &&
          r.road === e.level &&
          p.speedKmh >= r.minKmh &&
          p.speedKmh < r.maxKmh,
      );
      if (
        rows.length !== 1 ||
        !Number.isFinite(rows[0].per100km) ||
        rows[0].per100km < 0
      )
        return { unit, energy: null, kg: null, reason: "用量分档缺失或不唯一" };
      usage += (p.meters / 100000) * rows[0].per100km;
    }
  }
  const f = profile.factor;
  const valid =
    f &&
    Number.isFinite(f.kgPerUnit) &&
    f.kgPerUnit >= 0 &&
    f.gas === "CO2" &&
    Number.isInteger(f.year) &&
    f.year > 0 &&
    f.geography.trim() &&
    f.source.trim();
  return {
    unit,
    energy: usage,
    arrive: time,
    kg: valid ? usage * f.kgPerUnit : null,
    reason: valid ? null : "缺少注明年份、地区与来源的 CO₂ 因子",
  };
}
