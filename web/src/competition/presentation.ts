import {scenarioNames,readableError} from "../components/terminology";
import type { Policy, Rule } from "./customPolicy";
import { defaultPolicy } from "./customPolicy";
import type { Request } from "./planner";
export const areas = [
  ["LT-01", "三阳路合围区域"],
  ["LT-02", "东湖合围区域"],
  ["LT-03", "澳门路合围区域"],
  ["LS-02", "珞狮路—东湖"],
  ["LS-03", "杨春湖路—团结大道"],
  ["LS-04", "临江大道—建设八路"],
  ["LS-05", "东西湖"],
  ["LS-07", "江夏纸坊"],
];
export const ways = [
  ["osm-145511240", "国博大道"],
  ["osm-104136185", "三环线"],
  ["osm-50538707", "龟山南路"],
  ["osm-177621052", "友谊南路"],
  ["osm-27402443", "白沙洲长江大桥"],
];

export const minuteText = (n: number) =>
  Number.isFinite(n)
    ? String(Math.floor(n / 60)).padStart(2, "0") +
      ":" +
      String(n % 60).padStart(2, "0")
    : "";
export function parseMinute(s: string) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(s)) return NaN;
  const [h, m] = s.split(":").map(Number);
  return h * 60 + m;
}

export const names = scenarioNames;
export const pairNames = [
  "三环线至龟山南路",
  "龟山南路返回三环线",
  "国博大道短途运输",
  "三环线至友谊南路限行区",
  "东湖路至黄鹂路",
  "团结大道至白云路",
  "东西湖片区配送",
  "武昌大道至兴苑街",
];
export const stopNames: Record<string, string> = {
  "4739304773": "三环线 · 跨区运输点",
  "1230843748": "龟山南路 · 跨区运输点",
  "1589270156": "国博大道 · 短途起点",
  "1589270150": "国博大道 · 短途终点",
  "1877156670": "友谊南路 · 区内运输点",
  "1370793070": "东湖路",
  "2401101706": "黄鹂路",
  "13819742856": "团结大道",
  "1192679546": "白云路",
  "3589215666": "东西湖片区 · 运输起点",
  "3044755163": "吴祁街与二雅路交会处",
  "10000052101": "武昌大道",
  "4513931652": "兴苑街与阳光大道交会处",
};
export const vehicles = {
  light: "轻型",
  medium: "中型",
  heavy: "重型",
  unknown: "未知",
};
export const weekSets = {
  每天: [1, 2, 3, 4, 5, 6, 0],
  工作日: [1, 2, 3, 4, 5],
  周末: [6, 0],
};
export function weekMode(days: number[]) {
  return (
    (Object.keys(weekSets) as (keyof typeof weekSets)[]).find(
      (k) =>
        days.length === weekSets[k].length &&
        days.every((n) => weekSets[k].includes(n)),
    ) ?? "自定义"
  );
}
export const scopeName = (r: Rule) =>
  (r.scope === "region" ? areas : ways).find(([id]) => id === r.target)?.[1] ??
  "指定道路段";
export function summary(r: Rule) {
  const week = weekMode(r.weekdays),
    when =
      week === "自定义"
        ? "周" + r.weekdays.map((d) => "日一二三四五六"[d]).join("、")
        : week;
  const localDate = (s: string) =>
    s.replace(/^(\d{4})-(\d\d)-(\d\d)$/, "$1年$2月$3日");
  const days =
    r.from === r.to
      ? localDate(r.from)
      : localDate(r.from) + " 至 " + localDate(r.to);
  return (
    days +
    " · " +
    when +
    " " +
    minuteText(r.start) +
    "–" +
    (r.end < r.start ? "次日 " : "") +
    minuteText(r.end) +
    "，" +
    scopeName(r) +
    (r.direction === "both" ? "" : "（指定单向）") +
    "对" +
    r.classes.map((c) => vehicles[c]).join("、") +
    r.energies.map((e) => (e === "fuel" ? "燃油" : "纯电")).join("及") +
    "货车" +
    (r.access === "entry" ? "限制进入。" : "限制通行。")
  );
}
export function plannerPolicy(q: Request) {
  if (q.customPolicy) return q.customPolicy;
  const p = defaultPolicy(q.date),
    r = p.rules[0];
  r.start = q.startHour * 60;
  r.end = q.endHour * 60;
  if (q.applicability === "heavy") r.classes = ["heavy"];
  return p;
}
export function userReason(text: string, policy?: Policy) {
  if(text==="请求枚举无效")return "请选择列表中的车型、动力类型、算法及路线目标。";
  if(text==="端点不一致")return "路线与所选起终点不匹配，请重新计算。";
  const ruleName = (id: string) => {
    const i = policy?.rules.findIndex((r) => r.id === id) ?? -1;
    return i < 0
      ? "假设政策"
      : "限行规则 " + (i + 1) + "（" + scopeName(policy!.rules[i]) + "）";
  };
  const overlap = /^(\S+) 与 (\S+) 重叠/.exec(text);
  if (overlap)
    return (
      ruleName(overlap[1]) +
      "与" +
      ruleName(overlap[2]) +
      "同时限制部分车辆，车辆须同时满足两条规则。"
    );
  if (text.includes("osm-") && text.includes("@"))
    return ruleName(text.split(":")[0]) + "限制车辆在预计经过时刻通行";
  const id = policy?.rules.find((r) => text.startsWith(r.id + " "));
  return id ? text.replace(id.id, ruleName(id.id)) : readableError(text,"操作未完成，请核对输入并重试。");
}
export function difference(n: number, unit: string, precision = 2) {
  const v = Math.abs(n).toFixed(precision);
  return +v === 0 ? "无变化" : (n > 0 ? "增加 " : "减少 ") + v + " " + unit;
}
export function localClock(t: number) {
  return Number.isFinite(t)
    ? (t >= 86400 ? "次日 " : "") + minuteText(Math.floor(t / 60) % 1440)
    : "—";
}
export function secondClock(t: number) {
  return localClock(t) + ":" + String(Math.floor(t) % 60).padStart(2, "0");
}
export function parseDeparture(value: string) {
  if (!/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(value)) return NaN;
  const [hour, minute, second = 0] = value.split(":").map(Number);
  return hour * 3600 + minute * 60 + second;
}
