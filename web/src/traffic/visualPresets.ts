export type VisualPreset = "glow" | "analysis" | "detail";
export type GlowPalette = "aurora" | "cyan" | "violet";
export const glowPalettes = {
  aurora: { name: "青绿极光", low: "#23aeaa", high: "#78e7dd" },
  cyan: { name: "青蓝科技", low: "#268dd1", high: "#80dfff" },
  violet: { name: "紫光夜景", low: "#8855c9", high: "#edbfff" },
};
export const visualPresets = {
  glow: {
    name: "道路辉光",
    glowIntensity: 1,
    roadWidth: 1,
    trail: 5,
  },
  analysis: {
    name: "简洁分析",
    glowIntensity: 0.3,
    roadWidth: 0.8,
    trail: 3,
  },
  detail: {
    name: "轨迹细览",
    glowIntensity: 0.6,
    roadWidth: 0.8,
    trail: 8,
  },
};
