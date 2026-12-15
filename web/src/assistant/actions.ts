import type { AssistantAction, RegionFeature } from "../contracts";
export function parseCommand(
  input: string,
  regions: RegionFeature[],
): AssistantAction | null {
  const text = input.trim();
  if (text === "只看新能源") return { type: "energy", value: ["electric"] };
  if (text === "切二维") return { type: "dimension", value: false };
  if (text === "缩短尾迹") return { type: "trail", value: 8 };
  const r = regions.find(
    (r) =>
      text === `定位${r.properties.name}` ||
      text === `定位${r.properties.code}`,
  );
  return r ? { type: "region", value: r.properties.code } : null;
}
