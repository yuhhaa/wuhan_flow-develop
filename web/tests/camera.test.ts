import { afterEach, expect, it, vi } from "vitest";
import type { Map as GLMap } from "maplibre-gl";
import { focusCamera } from "../src/map/camera";

afterEach(() => vi.unstubAllGlobals());
it("clears retained padding before each bounds calculation and issues one transition", () => {
  vi.stubGlobal("getComputedStyle", () => ({ display: "block" }));
  const rectangles: Record<string, object> = {
    ".filters": { right: 280 },
    ".analysis:not(.compact)": { left: 1120 },
    ".timeline": { top: 780 },
  };
  let padding = { top: 90, bottom: 190, left: 290, right: 340 };
  const container = {
    clientWidth: 1440,
    clientHeight: 836,
    dataset: {},
    getBoundingClientRect: () => ({ left: 0, right: 1440, bottom: 900 }),
    parentElement: {
      querySelector: (selector: string) => ({
        getBoundingClientRect: () => rectangles[selector],
      }),
    },
  };
  const mock = {
    stop: vi.fn(),
    resize: vi.fn(),
    getZoom: () => 15.9,
    getBearing: () => 90,
    getPitch: () => 30,
    getPadding: () => padding,
    setPadding: vi.fn((p) => {
      padding = p;
    }),
    getContainer: () => container,
    cameraForBounds: vi.fn(() => {
      expect(padding).toEqual({ top: 0, bottom: 0, left: 0, right: 0 });
      return { center: [114.29, 30.58], zoom: 13.3, bearing: 0 };
    }),
    easeTo: vi.fn(),
    getMinZoom: () => 10,
    getMaxZoom: () => 19,
    getStyle: () => ({ sources: {}, layers: [] }),
  };
  for (let i = 0; i < 3; i++)
    focusCamera(
      mock as unknown as GLMap,
      [114.27, 30.56, 114.32, 30.61],
      false,
      "test-overview",
    );
  expect(mock.easeTo).toHaveBeenCalledTimes(3);
  expect(mock.cameraForBounds.mock.calls).toHaveLength(3);
  expect(mock.easeTo.mock.calls[0]).toEqual(mock.easeTo.mock.calls[2]);
});
