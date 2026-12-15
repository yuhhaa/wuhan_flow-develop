export const syntheticRecipe = {
  format: "wuhan-flow-synthetic-recipe-v1",
  dataset_id: "demo_wuhan_v1",
  seed: 20260922,
  count: 18000,
};
export function validatePackage(input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw Error("仅接受内置合成配方包");
  const record = input as Record<string, unknown>;
  if (
    Object.keys(record).sort().join(",") !==
    Object.keys(syntheticRecipe).sort().join(",")
  )
    throw Error("存在非允许字段；拒绝导入");
  for (const key of Object.keys(
    syntheticRecipe,
  ) as (keyof typeof syntheticRecipe)[]) {
    if (record[key] !== syntheticRecipe[key])
      throw Error("仅接受已知合成配方；文件自称 approved 不构成发布许可");
  }
  return syntheticRecipe;
}
// Explicit mapping, never spread controlled-source rows into client responses.
export function toPublicMetric(input: Record<string, unknown>) {
  const value =
    typeof input.value === "number" &&
    Number.isFinite(input.value) &&
    input.status !== "suppressed"
      ? input.value
      : null;
  return {
    value,
    unit:
      typeof input.unit === "string" &&
      ["辆", "段", "模拟车次", "km/h"].includes(input.unit)
        ? input.unit
        : "",
    status:
      input.status === "suppressed"
        ? "suppressed"
        : value === null
          ? "empty"
          : "ready",
  };
}
export function resolveRelease(requested: string) {
  return requested === "public_demo"
    ? { profile: "public_demo", status: "ready" }
    : {
        profile: null,
        status: "blocked",
        reason: "缺受信发布服务；客户端不能升级权限",
      };
}
