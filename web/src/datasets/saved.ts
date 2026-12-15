import { create } from "zustand";
import type { Configuration, Draft } from "./configuration";
import {
  standardMapping,
  validateDraft,
  buildConfiguration,
  trustedAssets,
} from "./configuration";
import type { RegionFeature } from "../contracts";
export interface SavedEntry {
  id: string;
  name: string;
  savedAt: string;
  digest: string;
  sessionOnly: boolean;
  coverage: string;
  config?: Configuration;
}
export function timeRange(m: Configuration["manifest"]) {
  const format = (seconds: number) =>
    new Intl.DateTimeFormat("zh-CN", {
      timeZone: m.timezone,
      dateStyle: "short",
      timeStyle: "medium",
    }).format(m.time_origin_ms + seconds * 1000);
  return `${format(m.coverage.start)} — ${format(m.coverage.end)}`;
}
function read(): SavedEntry[] {
  try {
    const list = JSON.parse(
      localStorage.getItem("wuhan-configurations-v1") || "[]",
    );
    return Array.isArray(list)
      ? list
          .filter((e: SavedEntry) =>
            trustedAssets.some(
              (a) => a.digest === e.digest && a.kind === "trajectory",
            ),
          )
          .map((e: SavedEntry) => ({
            id: e.id,
            name: e.name,
            savedAt: e.savedAt,
            digest: e.digest,
            sessionOnly: !!e.sessionOnly,
            coverage: e.coverage,
          }))
      : [];
  } catch {
    return [];
  }
}
function persist(entries: SavedEntry[]) {
  localStorage.setItem(
    "wuhan-configurations-v1",
    JSON.stringify(
      entries
        .filter((e) => !e.config?.localObservations)
        .map((e) => ({
          id: e.id,
          name: e.name,
          savedAt: e.savedAt,
          digest: e.digest,
          sessionOnly: e.sessionOnly,
          coverage: e.coverage,
        })),
    ),
  );
}
export const useSaved = create<{
  entries: SavedEntry[];
  save: (c: Configuration) => boolean;
  remove: (id: string) => void;
}>((set, get) => ({
  entries: read(),
  save: (c) => {
    if (get().entries.some((e) => e.id === c.id && e.config)) return false;
    const entry = {
      id: c.id,
      name: c.name,
      savedAt: get().entries.find((e) => e.id === c.id)?.savedAt || c.savedAt,
      digest: c.digest,
      sessionOnly: c.sessionOnly,
      coverage: timeRange(c.manifest),
      config: c,
    };
    const entries = [...get().entries.filter((e) => e.id !== c.id), entry];
    if (!c.localObservations) persist(entries);
    set({ entries });
    return true;
  },
  remove: (id) => {
    const entries = get().entries.filter((e) => e.id !== id);
    if (!get().entries.find((e) => e.id === id)?.config?.localObservations)
      persist(entries);
    set({ entries });
  },
}));
export async function loadBuiltin(
  file: string,
  regions: RegionFeature[],
  signal?: AbortSignal,
) {
  if (!trustedAssets.some((a) => a.file === file && a.kind === "trajectory"))
    throw Error("未登记资产");
  const response = await fetch(file, { signal });
  if (!response.ok) throw Error("样例加载失败");
  const draft: Draft = {
    revision: 1,
    text: await response.text(),
    filename: file,
    mapping: { ...standardMapping },
    report: null,
    regions: null,
    regionVersion: "research-20260922",
    attributes: null,
    attributeVersion: "embedded",
  };
  draft.report = await validateDraft(draft, signal);
  return buildConfiguration(draft, regions);
}
