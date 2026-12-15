import { expect, it } from "vitest";
import {
  solidVertices,
  exactIntegerPaint,
} from "../src/map/sandbox/buildingBuffers";

it("preserves signed positions, all three normal components, and the roof bit", () => {
  const input = new Int16Array([
    -64, 8192, -15731, -2210, 0, 864, -64, 8192, -15730, -2210, 0, 941, 30, 76,
    1, 0, 16384, 0,
  ]);
  expect([...solidVertices(input)]).toEqual([
    -64, 8192, -15731, -2210, 0, -64, 8192, -15730, -2210, 0, 30, 76, 1, 0,
    16384,
  ]);
  expect(input[5]).toBe(864);
});
it("only uses a smaller attribute representation when every float is exactly representable", () => {
  expect(exactIntegerPaint(new Float32Array([0, 255]))).toEqual(
    new Uint8Array([0, 255]),
  );
  expect(exactIntegerPaint(new Float32Array([256, 65535]))).toEqual(
    new Uint16Array([256, 65535]),
  );
  for (const v of [3.1, -1, -0, 65536, NaN])
    expect(exactIntegerPaint(new Float32Array([v]))).toBeUndefined();
});
