import { expect, it, vi } from "vitest";
import type { Map as GLMap } from "maplibre-gl";
import { paintRoadGlow } from "../src/map/RoadGlowLayer";
import {
  defaultStyle,
  displayRecord,
  migrateDisplay,
} from "../src/stores/displaySettings";
import { roadLightingVisible } from "../src/traffic/displayPolicy";

const colors = ["volume", "energy", "speed", "operation"] as const;
function paint(style = defaultStyle, visible = true) {
  const paint = vi.fn(),
    layout = vi.fn();
  paintRoadGlow(
    {
      getSource: () => ({}),
      getContainer: () => ({ dataset: {} }),
      setPaintProperty: paint,
      setLayoutProperty: layout,
    } as unknown as GLMap,
    style,
    visible,
  );
  return { paint: paint.mock.calls, layout: layout.mock.calls };
}
it("all four road sublayers keep identical structure/colors across every particle mode and playback mode", () => {
  const baseline = paint().paint;
  for (const colorBy of colors)
    for (const mode of ["off", "manual", "playing"] as const)
      for (const playing of [false, true]) {
        const visible = roadLightingVisible(mode, playing, true, "ready");
        const result = paint(
          { ...defaultStyle, colorBy, opacity: 0.3, brightness: 0.5 },
          visible,
        );
        expect(result.paint).toEqual(baseline);
        expect(result.layout).toHaveLength(4);
        expect(
          result.layout.every(
            (c) =>
              c[2] ===
              (mode === "manual" || (mode === "playing" && playing)
                ? "visible"
                : "none"),
          ),
        ).toBe(true);
      }
});
it("structural opacity never reads bucket activity; all four children apply the class/zoom policy", () => {
  const calls = paint().paint;
  const opacities = calls.filter((c) => c[1] === "line-opacity");
  expect(opacities).toHaveLength(4);
  for (const [, , expression] of opacities) {
    expect(JSON.stringify(expression)).not.toContain("feature-state");
    expect(JSON.stringify(expression)).toContain("roadClass");
    expect(JSON.stringify(expression)).toContain('"zoom"');
  }
});
it("road appearance persists independently; old saved values acquire only the new opacity default", () => {
  const road = {
    glowPalette: "violet" as const,
    glowIntensity: 0.8,
    roadOpacity: 0.6,
    roadWidth: 0.7,
    roadLightingMode: "manual" as const,
  };
  for (const colorBy of colors) {
    expect(
      migrateDisplay(displayRecord({ ...defaultStyle, ...road, colorBy })),
    ).toMatchObject(road);
    expect(paint({ ...defaultStyle, ...road, colorBy }).paint).toEqual(
      paint({ ...defaultStyle, ...road }).paint,
    );
  }
  expect(
    migrateDisplay({
      visualVersion: 4,
      glowPalette: "cyan",
      particleDisplayScale: 2,
      roadLightingMode: "playing",
    }),
  ).toMatchObject({
    roadOpacity: 1,
    glowPalette: "cyan",
    particleDisplayScale: 2,
    roadLightingMode: "playing",
  });
  expect(paint({ ...defaultStyle, ...road }).paint).not.toEqual(paint().paint);
});
