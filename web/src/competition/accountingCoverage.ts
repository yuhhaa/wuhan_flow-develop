type Estimate = { kg: number | null } | null;

export function accountingCoverage(
  outcomes: Estimate[][],
  from: number,
  to: number,
) {
  let common = 0,
    bothEstimated = 0,
    differenceKg = 0;
  for (const row of outcomes) {
    const a = row[from],
      b = row[to];
    if (!a || !b) continue;
    common++;
    if (
      a.kg === null ||
      b.kg === null ||
      !Number.isFinite(a.kg) ||
      !Number.isFinite(b.kg)
    )
      continue;
    bothEstimated++;
    differenceKg += b.kg - a.kg;
  }
  return {
    common,
    bothEstimated,
    shareOfCommon: common ? bothEstimated / common : null,
    shareOfAll: outcomes.length ? bothEstimated / outcomes.length : null,
    differenceKg: bothEstimated ? differenceKg : null,
  };
}
