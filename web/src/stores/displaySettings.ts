import type { VisualPreset, GlowPalette } from "../traffic/visualPresets";
export type RoadLightingMode = "off" | "manual" | "playing";
export type CardPosition = { x: number; y: number } | null;
export const defaultStyle = {
  representation: "aggregate" as "aggregate" | "trips",
  colorBy: "volume" as "volume" | "energy" | "operation" | "speed" | "class",
  visualPreset: "glow" as VisualPreset,
  glowPalette: "aurora" as GlowPalette,
  roadLightingMode: "off" as RoadLightingMode,
  glowIntensity: 1,
  roadOpacity: 1,
  roadWidth: 1,
  particles: true,
  particleDisplayScale: 1,
  particleFollowMap: true,
  trailIntensity: 0.8,
  highlightScope: "major" as "major" | "secondary",
  gestureHint: true,
  carbonVisible: true,
  carbonOpacity: 0.65,
  carbonCardPosition: null as CardPosition,
  weight: 4,
  trail: 5,
  opacity: 0.85,
  brightness: 1,
  buildingOpacity: 0.65,
  buildings: true,
  illustrativeBuildings: true,
  regions: false,
  selectedRegionFill: true,
  regionFillOpacity: 0.12,
  energyColors: { electric: "#FFD166", fuel: "#FF8A72", unknown: "#DEE3EF" },
  modeColors: {
    Idle: "#B7BACF",
    Cruise: "#FFD166",
    Accel: "#FF906C",
    Decel: "#DFA2FF",
    unknown: "#DEE3EF",
  },
};
export type DisplayStyle = typeof defaultStyle;
const number = (v: unknown, fallback: number, lo: number, hi: number) =>
  typeof v === "number" && Number.isFinite(v)
    ? Math.max(lo, Math.min(hi, v))
    : fallback;
/** Only the explicit non-sensitive display whitelist is restored. v2 radius and
 * old lighting defaults migrate once; unrelated saved configuration is untouched. */
export function migrateDisplay(value: unknown): DisplayStyle {
  const d =
    value && typeof value === "object"
      ? (value as Record<string, unknown>)
      : {};
  const s = structuredClone(defaultStyle);
  for (const key of [
    "particles",
    "carbonVisible",
    "buildings",
    "illustrativeBuildings",
    "regions",
    "selectedRegionFill",
    "gestureHint",
    "particleFollowMap",
  ] as const)
    if (typeof d[key] === "boolean") s[key] = d[key];
  for (const [key, lo, hi] of [
    ["weight", 1, 20],
    ["trail", 2, 12],
    ["trailIntensity", 0, 1],
    ["opacity", 0.2, 1],
    ["brightness", 0.5, 1.5],
    ["glowIntensity", 0, 1.3],
    ["roadOpacity", 0.1, 1],
    ["roadWidth", 0.5, 1.3],
    ["buildingOpacity", 0.1, 1],
    ["regionFillOpacity", 0.06, 0.18],
    ["carbonOpacity", 0.55, 0.85],
  ] as const)
    s[key] = number(d[key], s[key], lo, hi);
  for (const [key, allowed] of [
    ["representation", ["aggregate", "trips"]],
    ["colorBy", ["volume", "energy", "operation", "speed", "class"]],
    ["visualPreset", ["glow", "analysis", "detail"]],
    ["glowPalette", ["aurora", "cyan", "violet"]],
  ] as const) {
    if ((allowed as readonly unknown[]).includes(d[key]))
      Object.assign(s, { [key]: d[key] });
  }
  for (const key of ["energyColors", "modeColors"] as const) {
    const legacy: Record<string, string> =
      key === "energyColors"
        ? { electric: "#4FE0BB", fuel: "#F0B76A", unknown: "#95A4B8" }
        : {
            Idle: "#95A4B8",
            Cruise: "#40DCEB",
            Accel: "#F0B76A",
            Decel: "#D898BB",
            unknown: "#728399",
          };
    const colors = d[key] as Record<string, unknown> | undefined;
    for (const name of Object.keys(s[key])) {
      const color = colors?.[name];
      if (
        d.visualVersion !== 5 &&
        typeof color === "string" &&
        color.toUpperCase() === legacy[name].toUpperCase()
      )
        continue;
      if (typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color))
        Object.assign(s[key], { [name]: color });
    }
  }
  if (d.visualVersion === 3 || d.visualVersion === 4 || d.visualVersion === 5) {
    if (["off", "manual", "playing"].includes(String(d.roadLightingMode)))
      s.roadLightingMode = d.roadLightingMode as RoadLightingMode;
    if (d.visualVersion === 4 || d.visualVersion === 5) {
      s.particleDisplayScale = number(d.particleDisplayScale, 1, 0.5, 3);
      s.highlightScope =
        d.highlightScope === "secondary" ? "secondary" : "major";
    }
    const p = d.carbonCardPosition as { x?: unknown; y?: unknown } | null;
    if (
      p &&
      typeof p.x === "number" &&
      Number.isFinite(p.x) &&
      typeof p.y === "number" &&
      Number.isFinite(p.y)
    )
      s.carbonCardPosition = {
        x: number(p.x, 1, 0, 1),
        y: number(p.y, 1, 0, 1),
      };
  }
  return s;
}
export const displayRecord = (style: DisplayStyle) => ({
  visualVersion: 5,
  ...migrateDisplay({ visualVersion: 5, ...style }),
});
export function savedStyle(): DisplayStyle {
  try {
    const style = migrateDisplay(
      JSON.parse(localStorage.getItem("wuhan-flow-style") || "null"),
    );
    localStorage.setItem(
      "wuhan-flow-style",
      JSON.stringify(displayRecord(style)),
    );
    return style;
  } catch {
    return structuredClone(defaultStyle);
  }
}
