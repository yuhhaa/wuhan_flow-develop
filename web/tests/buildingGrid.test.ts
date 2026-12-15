import { expect, it } from "vitest";
import type { Map as GLMap } from "maplibre-gl";
import { installStableBuildingGrid } from "../src/map/sandbox/buildingGrid";

it("changes only tile selection during the update and restores the camera used for picking", () => {
  const view = { zoom: 10.4, pitch: 48, tileSize: 512 };
  const seen: number[] = [];
  const manager = {
    transform: view,
    update(t: typeof view) {
      this.transform = t;
      seen.push(t.tileSize);
      expect(t.zoom).toBe(view.zoom);
    },
  };
  const original = manager.update;
  const map = {
    style: {
      tileManagers: { buildings: manager },
      projection: { name: "mercator" },
    },
  };
  const remove = installStableBuildingGrid(
    map as unknown as GLMap,
    "buildings",
  );
  manager.update(view);
  expect(manager.transform).toBe(view);
  expect(view.tileSize).toBe(512);
  view.pitch = 60;
  manager.update(view);
  expect(seen).toEqual([2048, 512]);
  remove();
  expect(manager.update).toBe(original);
});
