import { it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { decodeIndependentWindow } from "../src/simulation/prebuiltCodec";
import { stateAt } from "../src/demo/DemoOdSchedule";
import { pathKm } from "../src/emissions/DemoEmissionProvider";

it("follows fixed public synthetic IDs across a 5-minute bucket and two independent hour files", () => {
  const base =
    "public/demo/daily-v2.0.2-citywide-independent-demand-2000/independent-windows-v1/";
  const load = (hour: string) =>
    decodeIndependentWindow(
      JSON.parse(
        gunzipSync(readFileSync(base + "policy-" + hour + ".json.gz")).toString(
          "utf8",
        ),
      ),
    );
  const before = load("08"),
    after = load("09");
  const byId = new Map(after.vehicles.map((v) => [v.id, v]));
  const fleet = before.vehicles
    .filter((v) => {
      const s = stateAt(v, 32399);
      return s && s.speed > 8 && byId.has(v.id);
    })
    .slice(0, 16);
  expect(fleet).toHaveLength(16);
  let steps = 0,
    maxMeters = 0;
  for (const vehicle of fleet) {
    let last = stateAt(vehicle, 32399)!;
    for (let frame = 1; frame <= 120; frame++) {
      const time = 32399 + frame / 60;
      const next = stateAt(
        time < 32400 ? vehicle : byId.get(vehicle.id)!,
        time,
      );
      expect(next?.id).toBe(vehicle.id);
      const meters = pathKm([last.position, next!.position]) * 1000;
      maxMeters = Math.max(maxMeters, meters);
      expect(meters).toBeLessThan(1); // 216 km/h over a 1/60s step.
      last = next!;
      steps++;
    }
  }
  console.log(
    JSON.stringify({ syntheticIds: fleet.map((v) => v.id), steps, maxMeters }),
  );
}, 60000);
