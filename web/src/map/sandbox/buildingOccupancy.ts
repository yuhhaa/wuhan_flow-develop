import index from "./buildingOccupancy.json";

/** A false result requires evidence from decoding a tile in this exact release. */
export function hasBuildingFragments(z: number, x: number, y: number) {
  const parentScale = 2 ** Math.max(0, z - 15);
  const level = index.levels[String(Math.min(z,15)) as keyof typeof index.levels];
  if (!level) return true;
  const col = Math.floor(x / parentScale) - level.x;
  const row = Math.floor(y / parentScale) - level.y;
  if (col < 0 || row < 0 || col >= level.width || row >= level.height) return true;
  const i = row * level.width + col;
  const offset = (i >> 3) * 2;
  return Boolean(parseInt(level.bits.slice(offset,offset+2),16) & (1 << (i & 7)));
}
