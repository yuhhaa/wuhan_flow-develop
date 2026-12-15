import type { ExpressionSpecification } from "maplibre-gl";
export type HighlightScope = "major" | "secondary";
const classes = new Set([
  "motorway",
  "trunk",
  "primary",
  "secondary",
  "tertiary",
  "residential",
  "service",
  "living_street",
  "unclassified",
  "footway",
  "cycleway",
  "path",
  "pedestrian",
  "steps",
]);
/** Explicit source dictionaries. Neither width, name, bridge nor length implies class. */
export function roadClass(
  p: Record<string, unknown>,
  source: "osm" | "openmaptiles" | "reviewed" = "osm",
): string {
  const raw =
    source === "osm"
      ? p.highway
      : source === "openmaptiles"
        ? p.subclass || p.class
        : p.roadLevel;
  const value = typeof raw === "string" ? raw : "unknown";
  if (classes.has(value.replace(/_link$/, ""))) return value;
  return "unknown";
}
export const hierarchy = {
  secondaryStart: 11.5,
  secondaryFull: 14,
  linkStart: 12.5,
  linkFull: 15,
};
export function hierarchyWeight(
  level: string,
  zoom: number,
  scope: HighlightScope,
  connector = false,
) {
  const fade = (a: number, b: number) =>
    Math.max(0, Math.min(1, (zoom - a) / (b - a)));
  if (level.endsWith("_link"))
    return connector &&
      [
        "motorway_link",
        "trunk_link",
        "primary_link",
        "secondary_link",
      ].includes(level)
      ? 0.55 * fade(hierarchy.linkStart, hierarchy.linkFull)
      : 0;
  if (["motorway", "trunk", "primary"].includes(level)) return 1;
  return level === "secondary"
    ? (scope === "secondary" ? 0.8 : 0.6) *
        fade(hierarchy.secondaryStart, hierarchy.secondaryFull)
    : 0;
}
export function roadOpacity(
  opacity: number,
  scope: HighlightScope,
): ExpressionSpecification {
  // Zoom must be the input of a top-level interpolate in MapLibre style expressions.
  const at = (zoom: number): ExpressionSpecification => [
    "*",
    opacity,
    [
      "match",
      ["get", "roadClass"],
      ["motorway", "trunk", "primary"],
      zoom < 14 ? 0.6 : 1,
      "secondary",
      hierarchyWeight("secondary", zoom, scope),
      ["motorway_link", "trunk_link", "primary_link", "secondary_link"],
      [
        "case",
        ["==", ["get", "connector"], true],
        hierarchyWeight("primary_link", zoom, scope, true),
        0,
      ],
      0,
    ],
  ];
  return [
    "interpolate",
    ["linear"],
    ["zoom"],
    10,
    at(10),
    11.5,
    at(11.5),
    12.5,
    at(12.5),
    13,
    at(13),
    14,
    at(14),
    14.5,
    at(14.5),
    15,
    at(15),
    15.5,
    at(15.5),
    16,
    at(16),
    19,
    at(19),
  ];
}
export function roadWidth(
  near: number,
  scale: number,
): ExpressionSpecification {
  return [
    "interpolate",
    ["exponential", 1.4],
    ["zoom"],
    10,
    near * scale * 0.18,
    13,
    near * scale * 0.38,
    15,
    near * scale * 0.72,
    16,
    near * scale,
    18,
    near * scale * 2,
    19,
    near * scale * 3,
  ];
}
