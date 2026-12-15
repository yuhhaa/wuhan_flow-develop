import { afterEach, expect, it, vi } from "vitest";
import type { Map as GLMap } from "maplibre-gl";
import {
  defaultStyle,
  migrateDisplay,
  displayRecord,
} from "../src/stores/displaySettings";
import {
  roadLightingVisible,
  particleHeadStyle,
} from "../src/traffic/displayPolicy";
import {
  normalizeBearing,
  nearestBearing,
  bindOrientation,
  orient,
  setDimension,
  orientationSnapshot,
} from "../src/map/orientation";
import { placeFloating, overlaps } from "../src/map/floatingLayout";

afterEach(() => vi.unstubAllGlobals());
it("migrates old lighting/radius once while preserving unrelated display choices and whitelisting storage", () => {
  const old = migrateDisplay({
    visualVersion: 2,
    roadHighlight: true,
    size: 1.8,
    weight: 5,
    carbonVisible: false,
    colorBy: "energy",
    privatePayload: "excluded",
  });
  expect(old).toMatchObject({
    roadLightingMode: "off",
    particleDisplayScale: 1,
    weight: 5,
    carbonVisible: false,
    colorBy: "energy",
    carbonCardPosition: null,
  });
  const saved = displayRecord({
    ...old,
    roadLightingMode: "manual",
    particleDisplayScale: 2,
    carbonCardPosition: { x: 0.8, y: 0.9 },
  });
  expect(migrateDisplay(saved)).toEqual({
    ...old,
    roadLightingMode: "manual",
    particleDisplayScale: 2,
    carbonCardPosition: { x: 0.8, y: 0.9 },
  });
  expect(saved).not.toHaveProperty("privatePayload");
  expect(saved).not.toHaveProperty("roadHighlight");
  expect(
    migrateDisplay({
      visualVersion: 4,
      particleDisplayScale: 30,
      carbonCardPosition: { x: 9, y: -4 },
    }),
  ).toMatchObject({
    particleDisplayScale: 3,
    carbonCardPosition: { x: 1, y: 0 },
  });
  expect(defaultStyle.roadLightingMode).toBe("off");
});
it("lights every thematic layer only for the chosen policy and ready query data", () => {
  for (const playing of [false, true]) {
    expect(roadLightingVisible("off", playing, true, "ready")).toBe(false);
    expect(roadLightingVisible("manual", playing, true, "ready")).toBe(true);
    expect(roadLightingVisible("playing", playing, true, "ready")).toBe(
      playing,
    );
    for (const mode of ["off", "manual", "playing"] as const) {
      expect(roadLightingVisible(mode, playing, false, "empty")).toBe(false);
      expect(roadLightingVisible(mode, playing, true, "loading")).toBe(false);
      expect(roadLightingVisible(mode, playing, true, "blocked")).toBe(false);
    }
  }
});
it("geographic symbols share scale with a tiny distant-view visibility guard", () => {
  for (const scale of [0.5, 1, 2, 3])
    expect(particleHeadStyle(scale)).toMatchObject({
      getRadius: 16 * scale,
      radiusUnits: "meters",
      radiusMinPixels: 1,
      billboard: false,
      lineWidthUnits: "meters",
    });
});
it("wraps through north by the shortest rotation in either direction", () => {
  expect(nearestBearing(359, 1)).toBe(361);
  expect(nearestBearing(1, 359)).toBe(-1);
  expect(nearestBearing(270, 315)).toBe(315);
  expect(normalizeBearing(-90)).toBe(270);
  expect(normalizeBearing(360)).toBe(0);
});
it("camera commands preserve center/zoom and north preserves pitch, with gesture feedback and cleanup", () => {
  vi.stubGlobal("localStorage", { setItem: vi.fn() });
  let testTime = 0;
  vi.stubGlobal("performance", { now: () => (testTime += 100) });
  let bearing = 91,
    pitch = 30;
  const callbacks = new Map<string, () => void>();
  const center = { lng: 114.29, lat: 30.58 };
  const m = {
    on: vi.fn((name, fn) => callbacks.set(name, fn)),
    off: vi.fn(),
    stop: vi.fn(),
    getCenter: () => center,
    getZoom: () => 15.9,
    getBearing: () => bearing,
    getPitch: () => pitch,
    easeTo: vi.fn((p) => {
      if (p.pitch === 0) {
        pitch = 0.6;
        callbacks.get("move")?.();
      }
      bearing = p.bearing ?? bearing;
      pitch = p.pitch ?? pitch;
      callbacks.get("moveend")?.();
    }),
  };
  const unbind = bindOrientation(m as unknown as GLMap);
  orient({ bearing: 0 });
  expect(m.easeTo).toHaveBeenLastCalledWith({
    center,
    zoom: 15.9,
    bearing: 0,
    duration: 0,
  });
  expect(orientationSnapshot()).toMatchObject({ bearing: 0, pitch: 30 });
  setDimension(false);
  expect(pitch).toBe(0);
  setDimension(true);
  expect(pitch).toBe(30);
  bearing = -90;
  pitch = 60;
  callbacks.get("moveend")?.();
  expect(orientationSnapshot()).toMatchObject({ bearing: 270, pitch: 60 });
  unbind();
  expect(m.off).toHaveBeenCalledTimes(2);
  const calls = m.easeTo.mock.calls.length;
  orient({ bearing: 180 });
  expect(m.easeTo).toHaveBeenCalledTimes(calls);
});
it("packs cards inside measured map space, away from timeline/tools, and clamps stale positions", () => {
  const bounds = { x: 290, y: 12, width: 700, height: 600 };
  const obstacles = [
    { x: 910, y: 20, width: 70, height: 330 },
    { x: 300, y: 490, width: 280, height: 100 },
  ];
  for (const target of [
    undefined,
    { x: 9999, y: 9999 },
    { x: -100, y: -100 },
  ]) {
    const card = placeFloating(
      bounds,
      obstacles,
      { width: 250, height: 174 },
      target,
    )!;
    expect(card).not.toBeNull();
    expect(card.x).toBeGreaterThanOrEqual(bounds.x);
    expect(card.y).toBeGreaterThanOrEqual(bounds.y);
    expect(card.x + card.width).toBeLessThanOrEqual(bounds.x + bounds.width);
    expect(card.y + card.height).toBeLessThanOrEqual(bounds.y + bounds.height);
    expect(obstacles.some((o) => overlaps(card, o, 8))).toBe(false);
  }
  expect(
    placeFloating(bounds, obstacles, { width: 1000, height: 1000 }),
  ).toBeNull();
});
