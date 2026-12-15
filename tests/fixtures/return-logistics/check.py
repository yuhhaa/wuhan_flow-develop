#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""WUHAN FLOW · return-logistics 合成样例检查器（李建强 / branch_lijianqiang）

只做两件事：
  1. 字段级静态校验：唯一 ID、外键、经纬顺序、日期与时区、时窗、枚举、隐私边界。
  2. 核对 cases.csv 自洽：匹配预期、等号边界、负样例可检出、单变量对照。

不做路由算法，不做碳因子，不修改任何数据文件。负样例全部在内存副本上变异，
不写入 orders.json / vehicles.json / context.json，因此不污染正常活动。

运行（Python 3.11+，仅标准库）：
    python -B tests/fixtures/return-logistics/check.py
退出码 0 = 全部通过；非 0 = 存在失败项。
"""
from __future__ import annotations

import copy
import csv
import json
import math
import re
import sys
from pathlib import Path

BASE = Path(__file__).resolve().parent
ROOT = BASE.parents[2]
SAMPLES = ROOT / "data" / "samples" / "return-logistics"

F_CONTEXT = SAMPLES / "context.json"
F_ORDERS = SAMPLES / "orders.json"
F_VEHICLES = SAMPLES / "vehicles.json"
F_CASES = BASE / "cases.csv"

VERSION = "WF-TEAM-1.0"
EXPECTED_ORDERS = 12
EXPECTED_VEHICLES = 4

ORDER_FIELDS = [
    "source_type", "id", "pickup", "delivery", "weightKg", "volumeM3",
    "earliestPickup", "latestPickup", "earliestDelivery", "latestDelivery",
    "pickupServiceS", "dropServiceS", "requiredClass", "requiredEnergy",
]
VEHICLE_FIELDS = [
    "source_type", "id", "vehicleClass", "energy", "capacityKg", "capacityM3",
    "freeKg", "freeM3", "availableAt", "origin", "depot", "maxExtraM",
]
ORDER_NUM = [
    "weightKg", "volumeM3", "earliestPickup", "latestPickup",
    "earliestDelivery", "latestDelivery", "pickupServiceS", "dropServiceS",
]
VEHICLE_NUM = [
    "capacityKg", "capacityM3", "freeKg", "freeM3", "availableAt", "maxExtraM",
]
CONTEXT_KEYS = [
    "source_type", "version", "baseline", "date", "timezone", "crs", "depot",
    "corridor", "stops", "stopNames", "directedMeters", "orderSet", "network",
    "limits", "units",
]

CLASSES = {"light", "medium", "heavy"}
ENERGIES = {"diesel", "electric"}
LON_RANGE = (113.0, 116.0)
LAT_RANGE = (29.0, 32.0)
DAY_SECONDS = 86400
DENSITY_RANGE = (50.0, 5000.0)

RE_ORDER_ID = re.compile(r"^O\d{2}$")
RE_VEHICLE_ID = re.compile(r"^V\d{2}$")
RE_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
RE_PLATE = re.compile(r"[京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼][A-Z][A-Z0-9]{5,6}")
RE_ADDRESS = re.compile(r"\d+\s*(号|路|街|巷|弄|小区|大厦)")
RE_COORDPAIR = re.compile(r"\d{2,3}\.\d{3,}\s*[,，]\s*\d{1,2}\.\d{3,}")

DELETE = object()


class Issue(dict):
    """一条可定位的问题：文件 + 记录序号 + 主键 + 字段 + 规则码。"""

    def __str__(self) -> str:
        loc = f"{self['file']} 记录#{self['record_no']}"
        if self.get("pk"):
            loc += f" (id={self['pk']})"
        if self.get("field"):
            loc += f" 字段 {self['field']}"
        return f"[{self['rule']}] {loc}: {self['message']}"


def add(issues, file, record_no, pk, field, rule, message):
    issues.append(Issue(file=file, record_no=record_no, pk=pk, field=field,
                        rule=rule, message=message))


def is_number(value) -> bool:
    return type(value) in (int, float) and math.isfinite(value)


def load_json(path: Path):
    text = path.read_text(encoding="utf-8")
    return json.loads(text), text


def locate_line(text: str, needle: str):
    """返回 needle 首次出现的行号（1 起）；找不到返回 None。"""
    if not needle:
        return None
    for i, line in enumerate(text.splitlines(), start=1):
        if needle in line:
            return i
    return None


# --------------------------------------------------------------------------
# 校验器
# --------------------------------------------------------------------------

def check_privacy(issues, file, no, pk, field, value):
    if not isinstance(value, str) or not value:
        return
    if RE_PLATE.search(value):
        add(issues, file, no, pk, field, "PRIVACY_PLATE", f"出现车牌样式：{value}")
    if RE_ADDRESS.search(value):
        add(issues, file, no, pk, field, "PRIVACY_ADDRESS", f"出现地址样式：{value}")
    if RE_COORDPAIR.search(value):
        add(issues, file, no, pk, field, "PRIVACY_TRACK", f"出现坐标对样式：{value}")


def validate_context(ctx, issues, file="context.json"):
    for key in CONTEXT_KEYS:
        if key not in ctx:
            add(issues, file, 0, None, key, "MISSING_FIELD", "context 缺少约定键")

    if ctx.get("source_type") != "synthetic":
        add(issues, file, 0, None, "source_type", "SOURCE_TYPE",
            f"必须为 synthetic，实际为 {ctx.get('source_type')!r}")
    if ctx.get("version") != VERSION:
        add(issues, file, 0, None, "version", "VERSION",
            f"必须为 {VERSION}，实际为 {ctx.get('version')!r}")

    date = ctx.get("date")
    if not isinstance(date, str) or not RE_DATE.match(date):
        add(issues, file, 0, None, "date", "DATE_FORMAT", f"日期须为 YYYY-MM-DD，实际为 {date!r}")
    if ctx.get("timezone") != "Asia/Shanghai":
        add(issues, file, 0, None, "timezone", "DATE_TIMEZONE",
            f"时区须为 Asia/Shanghai，实际为 {ctx.get('timezone')!r}")

    crs = ctx.get("crs")
    if not isinstance(crs, str) or "WGS84" not in crs or "longitude,latitude" not in crs:
        add(issues, file, 0, None, "crs", "CRS",
            f"须声明 WGS84 且经度在前，实际为 {crs!r}")

    stops = ctx.get("stops")
    if not isinstance(stops, dict) or not stops:
        add(issues, file, 0, None, "stops", "STOPS", "stops 必须是非空对象")
        stops = {}
    for name, pair in stops.items():
        if not isinstance(pair, list) or len(pair) != 2 or not all(is_number(x) for x in pair):
            add(issues, file, 0, name, f"stops.{name}", "COORD_TYPE",
                f"站点坐标必须是 [经度, 纬度] 两个数字，实际为 {pair!r}")
            continue
        lon, lat = pair
        lon_ok = LON_RANGE[0] < lon < LON_RANGE[1]
        lat_ok = LAT_RANGE[0] < lat < LAT_RANGE[1]
        if lon_ok and lat_ok:
            continue
        swapped_ok = (LON_RANGE[0] < lat < LON_RANGE[1]) and (LAT_RANGE[0] < lon < LAT_RANGE[1])
        if swapped_ok:
            add(issues, file, 0, name, f"stops.{name}", "COORD_ORDER",
                f"经纬度疑似对调：[{lon}, {lat}]，交换后 [{lat}, {lon}] 才落在演示范围内")
        else:
            add(issues, file, 0, name, f"stops.{name}", "COORD_RANGE",
                f"坐标超出演示范围（经度 {LON_RANGE}，纬度 {LAT_RANGE}）：[{lon}, {lat}]")

    names = ctx.get("stopNames")
    if isinstance(stops, dict) and isinstance(names, dict) and set(names) != set(stops):
        add(issues, file, 0, None, "stopNames", "STOP_NAMES", "stopNames 与 stops 的站点集合不一致")

    meters = ctx.get("directedMeters")
    if not isinstance(meters, dict) or not meters:
        add(issues, file, 0, None, "directedMeters", "METERS", "directedMeters 必须是非空对象")
    else:
        for road, value in meters.items():
            if not is_number(value) or value <= 0:
                add(issues, file, 0, road, f"directedMeters.{road}", "METERS",
                    f"有向距离必须为正数，实际为 {value!r}")

    if not isinstance(ctx.get("network"), str) or not ctx.get("network"):
        add(issues, file, 0, None, "network", "NETWORK", "network 不能为空")

    limits = ctx.get("limits")
    if not isinstance(limits, dict):
        add(issues, file, 0, None, "limits", "LIMITS", "limits 必须是对象")
    else:
        for key in ("extraM", "carbonKg", "costCny", "completion", "punctuality"):
            if not is_number(limits.get(key)):
                add(issues, file, 0, None, f"limits.{key}", "LIMITS", f"{key} 必须是数字")

    units = ctx.get("units")
    if not isinstance(units, str) or not all(u in units for u in ("kg", "m", "CNY")):
        add(issues, file, 0, None, "units", "UNITS", f"单位声明不完整：{units!r}")


def validate_orders(orders, ctx, issues, file="orders.json"):
    stops = ctx.get("stops") if isinstance(ctx.get("stops"), dict) else {}
    seen = {}
    for no, rec in enumerate(orders, start=1):
        pk = rec.get("id") if isinstance(rec.get("id"), str) else None

        if not isinstance(rec, dict):
            add(issues, file, no, pk, None, "TYPE_ERROR", "记录必须是对象")
            continue

        for field in ORDER_FIELDS:
            if field not in rec:
                add(issues, file, no, pk, field, "MISSING_FIELD", "缺少必填字段")
        for field in rec:
            if field not in ORDER_FIELDS:
                add(issues, file, no, pk, field, "EXTRA_FIELD", "出现字典之外的字段")

        if rec.get("source_type") != "synthetic":
            add(issues, file, no, pk, "source_type", "SOURCE_TYPE",
                f"必须为 synthetic，实际为 {rec.get('source_type')!r}")

        if not isinstance(rec.get("id"), str) or not RE_ORDER_ID.match(rec["id"]):
            add(issues, file, no, pk, "id", "ID_FORMAT",
                f"订单主键须为 O+两位数字且大小写敏感，实际为 {rec.get('id')!r}")
        elif rec["id"] in seen:
            add(issues, file, no, pk, "id", "DUPLICATE_ID",
                f"主键重复，首次出现于记录#{seen[rec['id']]}")
        else:
            seen[rec["id"]] = no

        for field in ORDER_FIELDS:
            if field not in rec:
                continue
            value = rec[field]
            if value is None or value == "":
                add(issues, file, no, pk, field, "EMPTY_FIELD", "必填字段为空")
                continue
            if field in ORDER_NUM:
                if not is_number(value):
                    add(issues, file, no, pk, field, "TYPE_ERROR", f"必须是数字，实际为 {value!r}")
            else:
                if not isinstance(value, str):
                    add(issues, file, no, pk, field, "TYPE_ERROR", f"必须是字符串，实际为 {value!r}")
                else:
                    check_privacy(issues, file, no, pk, field, value)

        for field in ("pickup", "delivery"):
            if isinstance(rec.get(field), str) and rec[field] not in stops:
                add(issues, file, no, pk, field, "FK_STOP_UNKNOWN",
                    f"站点 {rec[field]!r} 不在 context.stops 中")

        for field in ORDER_NUM:
            value = rec.get(field)
            if not is_number(value):
                continue
            if value < 0:
                add(issues, file, no, pk, field, "NEGATIVE_VALUE", f"不得为负数，实际为 {value}")
            elif field in ("earliestPickup", "latestPickup", "earliestDelivery", "latestDelivery") \
                    and value >= DAY_SECONDS:
                add(issues, file, no, pk, field, "TIME_RANGE",
                    f"时刻 {value} 超过当日 {DAY_SECONDS} 秒，日期会被取模丢失")

        if is_number(rec.get("earliestPickup")) and is_number(rec.get("latestPickup")):
            if rec["earliestPickup"] > rec["latestPickup"]:
                add(issues, file, no, pk, "earliestPickup", "WINDOW_ORDER",
                    f"开始 {rec['earliestPickup']} 大于结束 {rec['latestPickup']}")
        if is_number(rec.get("earliestDelivery")) and is_number(rec.get("latestDelivery")):
            if rec["earliestDelivery"] > rec["latestDelivery"]:
                add(issues, file, no, pk, "earliestDelivery", "WINDOW_ORDER",
                    f"开始 {rec['earliestDelivery']} 大于结束 {rec['latestDelivery']}")

        for field in ("weightKg", "volumeM3"):
            value = rec.get(field)
            if is_number(value) and value == 0:
                add(issues, file, no, pk, field, "POSITIVE_VALUE", "必须大于 0")

        if rec.get("requiredClass") not in CLASSES and isinstance(rec.get("requiredClass"), str):
            add(issues, file, no, pk, "requiredClass", "ENUM_CLASS",
                f"取值须在 {sorted(CLASSES)} 内，实际为 {rec['requiredClass']!r}")
        if rec.get("requiredEnergy") not in ENERGIES and isinstance(rec.get("requiredEnergy"), str):
            add(issues, file, no, pk, "requiredEnergy", "ENUM_ENERGY",
                f"取值须在 {sorted(ENERGIES)} 内，实际为 {rec['requiredEnergy']!r}")

        weight, volume = rec.get("weightKg"), rec.get("volumeM3")
        if is_number(weight) and is_number(volume) and volume > 0:
            density = weight / volume
            if not (DENSITY_RANGE[0] <= density <= DENSITY_RANGE[1]):
                add(issues, file, no, pk, "weightKg", "UNIT_SUSPECT",
                    f"重量/体积 = {density:.2f} kg/m³ 超出合理区间 {DENSITY_RANGE}，疑似单位错误")

    if len(orders) != EXPECTED_ORDERS:
        add(issues, file, 0, None, None, "COUNT_MISMATCH",
            f"订单必须恰好 {EXPECTED_ORDERS} 张，实际 {len(orders)} 张")

    order_set = ctx.get("orderSet")
    if isinstance(order_set, list):
        ids = {r.get("id") for r in orders if isinstance(r, dict)}
        for oid in order_set:
            if oid not in ids:
                add(issues, file, 0, oid, None, "FK_ORDER_UNKNOWN",
                    f"context.orderSet 中的 {oid!r} 在订单表中不存在")


def validate_vehicles(vehicles, ctx, issues, file="vehicles.json"):
    stops = ctx.get("stops") if isinstance(ctx.get("stops"), dict) else {}
    seen = {}
    for no, rec in enumerate(vehicles, start=1):
        pk = rec.get("id") if isinstance(rec.get("id"), str) else None

        if not isinstance(rec, dict):
            add(issues, file, no, pk, None, "TYPE_ERROR", "记录必须是对象")
            continue

        for field in VEHICLE_FIELDS:
            if field not in rec:
                add(issues, file, no, pk, field, "MISSING_FIELD", "缺少必填字段")
        for field in rec:
            if field not in VEHICLE_FIELDS:
                add(issues, file, no, pk, field, "EXTRA_FIELD", "出现字典之外的字段")

        if rec.get("source_type") != "synthetic":
            add(issues, file, no, pk, "source_type", "SOURCE_TYPE",
                f"必须为 synthetic，实际为 {rec.get('source_type')!r}")

        if not isinstance(rec.get("id"), str) or not RE_VEHICLE_ID.match(rec["id"]):
            add(issues, file, no, pk, "id", "ID_FORMAT",
                f"车辆主键须为 V+两位数字且大小写敏感，实际为 {rec.get('id')!r}")
        elif rec["id"] in seen:
            add(issues, file, no, pk, "id", "DUPLICATE_ID",
                f"主键重复，首次出现于记录#{seen[rec['id']]}")
        else:
            seen[rec["id"]] = no

        for field in VEHICLE_FIELDS:
            if field not in rec:
                continue
            value = rec[field]
            if value is None or value == "":
                add(issues, file, no, pk, field, "EMPTY_FIELD", "必填字段为空")
                continue
            if field in VEHICLE_NUM:
                if not is_number(value):
                    add(issues, file, no, pk, field, "TYPE_ERROR", f"必须是数字，实际为 {value!r}")
            else:
                if not isinstance(value, str):
                    add(issues, file, no, pk, field, "TYPE_ERROR", f"必须是字符串，实际为 {value!r}")
                else:
                    check_privacy(issues, file, no, pk, field, value)

        for field in ("origin", "depot"):
            if isinstance(rec.get(field), str) and rec[field] not in stops:
                add(issues, file, no, pk, field, "FK_STOP_UNKNOWN",
                    f"站点 {rec[field]!r} 不在 context.stops 中")

        if rec.get("vehicleClass") not in CLASSES and isinstance(rec.get("vehicleClass"), str):
            add(issues, file, no, pk, "vehicleClass", "ENUM_CLASS",
                f"取值须在 {sorted(CLASSES)} 内，实际为 {rec['vehicleClass']!r}")
        if rec.get("energy") not in ENERGIES and isinstance(rec.get("energy"), str):
            add(issues, file, no, pk, "energy", "ENUM_ENERGY",
                f"取值须在 {sorted(ENERGIES)} 内，实际为 {rec['energy']!r}")

        for unit in ("Kg", "M3"):
            free, cap = rec.get("free" + unit), rec.get("capacity" + unit)
            if is_number(free) and is_number(cap):
                if free < 0 or cap <= 0 or free > cap:
                    add(issues, file, no, pk, "free" + unit, "CAPACITY_RANGE",
                        f"须满足 0 <= free{unit} <= capacity{unit}，实际 {free} / {cap}")

        for field in VEHICLE_NUM:
            value = rec.get(field)
            if is_number(value) and value < 0:
                add(issues, file, no, pk, field, "NEGATIVE_VALUE", f"不得为负数，实际为 {value}")

    if len(vehicles) != EXPECTED_VEHICLES:
        add(issues, file, 0, None, None, "COUNT_MISMATCH",
            f"车辆必须恰好 {EXPECTED_VEHICLES} 辆，实际 {len(vehicles)} 辆")


def validate_all(ctx, orders, vehicles):
    issues = []
    validate_context(ctx, issues)
    validate_orders(orders, ctx, issues)
    validate_vehicles(vehicles, ctx, issues)
    return issues


# --------------------------------------------------------------------------
# 验收规则链（引用公共验收规范，仅用于核对 cases.csv 自洽，不是路由算法）
# --------------------------------------------------------------------------

def decide(vehicle, order, arrival_c, extra_m, access):
    wait_s = max(0, order["earliestPickup"] - arrival_c)
    arrival_d = arrival_c + wait_s + order["pickupServiceS"] + 600
    checks = [
        (order["weightKg"] > vehicle["freeKg"], "EXCESS_KG"),
        (order["volumeM3"] > vehicle["freeM3"], "EXCESS_M3"),
        (order["requiredClass"] != vehicle["vehicleClass"], "CLASS"),
        (order["requiredEnergy"] != vehicle["energy"], "ENERGY"),
        (arrival_c > order["latestPickup"], "PICKUP_LATE"),
        (arrival_d > order["latestDelivery"], "DELIVERY_LATE"),
        (access == "denied", "POLICY"),
        (extra_m > vehicle["maxExtraM"], "EXTRA_DISTANCE"),
        (access == "unknown", "ACCESS_UNKNOWN"),
        (order["earliestPickup"] > arrival_c, "WAIT_300"),
    ]
    for flag, reason in checks:
        if flag:
            status = {"ACCESS_UNKNOWN": "unknown", "WAIT_300": "conditional"}.get(reason, "no")
            return status, reason, wait_s, arrival_d
    return "yes", "FIT", wait_s, arrival_d


# --------------------------------------------------------------------------
# 变异
# --------------------------------------------------------------------------

def parse_value(raw: str):
    raw = raw.strip()
    if raw == "<DELETE>":
        return DELETE
    return json.loads(raw)


def apply_mutation(ctx, orders, vehicles, case):
    """在副本上应用单字段变异，返回 (ctx, orders, vehicles, 目标描述)。"""
    ctx = copy.deepcopy(ctx)
    orders = copy.deepcopy(orders)
    vehicles = copy.deepcopy(vehicles)

    table = case["table"]
    field = case["mutate_field"]
    value = parse_value(case["mutate_value"])

    if table == "context":
        if field.startswith("stops."):
            key = field.split(".", 1)[1]
            if value is DELETE:
                ctx["stops"].pop(key, None)
            else:
                ctx["stops"][key] = value
        else:
            if value is DELETE:
                ctx.pop(field, None)
            else:
                ctx[field] = value
        return ctx, orders, vehicles, f"context.json 字段 {field}"

    rows = orders if table == "Order" else vehicles
    target = next((r for r in rows if r.get("id") == case["base_id"]), None)
    if target is None:
        raise RuntimeError(f"案例 {case['case_id']} 的基础记录 {case['base_id']} 不存在")
    if value is DELETE:
        target.pop(field, None)
    else:
        target[field] = value
    return ctx, orders, vehicles, f"{table} 记录 id={case['base_id']} 字段 {field}"


# --------------------------------------------------------------------------
# 主流程
# --------------------------------------------------------------------------

def main() -> int:
    failures = []
    lines = []

    ctx, _ = load_json(F_CONTEXT)
    orders, _ = load_json(F_ORDERS)
    vehicles, _ = load_json(F_VEHICLES)
    with F_CASES.open(encoding="utf-8", newline="") as fh:
        cases = list(csv.DictReader(fh))

    by_id = {c["case_id"]: c for c in cases}
    order_idx = {r["id"]: r for r in orders}
    vehicle_idx = {r["id"]: r for r in vehicles}

    lines.append("== 1. 静态校验（真实数据文件，合法数据不得误报） ==")
    issues = validate_all(ctx, orders, vehicles)
    if issues:
        for issue in issues:
            lines.append("  FAIL " + str(issue))
        failures.append(f"静态校验出现 {len(issues)} 个问题")
    else:
        lines.append(f"  OK  context.json / orders.json({len(orders)}) / vehicles.json({len(vehicles)}) 零问题")

    lines.append("")
    lines.append("== 2. 匹配案例（11 类原因码，O02 为既有订单不参与插入） ==")
    match_cases = [c for c in cases if c["category"] == "match"]
    covered = set()
    for case in match_cases:
        cid = case["case_id"]
        if case["order_id"] == "O02":
            failures.append(f"{cid} 违规使用既有订单 O02")
            lines.append(f"  FAIL {cid} 使用了 O02")
            continue
        vehicle, order = vehicle_idx[case["vehicle_id"]], order_idx[case["order_id"]]
        status, reason, wait_s, arrival_d = decide(
            vehicle, order, int(case["arrivalC"]), int(case["extraM"]), case["access"])
        covered.add(reason)
        ok = status == case["expect_status"] and reason == case["expect_reason"]
        lines.append(
            f"  {'OK  ' if ok else 'FAIL'} {cid} {case['vehicle_id']}+{case['order_id']}"
            f" -> {status}/{reason}（waitS={wait_s}, arrivalD={arrival_d}）"
            f" 期望 {case['expect_status']}/{case['expect_reason']}")
        if not ok:
            failures.append(f"{cid} 预期 {case['expect_status']}/{case['expect_reason']}，"
                            f"实际 {status}/{reason}")
    expected_reasons = {
        "FIT", "EXCESS_KG", "EXCESS_M3", "CLASS", "ENERGY", "PICKUP_LATE",
        "DELIVERY_LATE", "POLICY", "EXTRA_DISTANCE", "ACCESS_UNKNOWN", "WAIT_300",
    }
    missing = expected_reasons - covered
    if missing:
        failures.append(f"匹配矩阵未覆盖原因码：{sorted(missing)}")
        lines.append(f"  FAIL 未覆盖原因码：{sorted(missing)}")
    else:
        lines.append("  OK  11 类原因码全部覆盖")

    lines.append("")
    lines.append("== 3. 等号边界（等于上限必须通过，多 1 必须拒绝） ==")
    for case in [c for c in cases if c["category"] == "boundary"]:
        cid = case["case_id"]
        vehicle = vehicle_idx[case["vehicle_id"]]
        base_id = case["base_id"] if case["base_id"] != "-" else case["order_id"]
        order = copy.deepcopy(order_idx[base_id])
        arrival_c, extra_m, access = int(case["arrivalC"]), int(case["extraM"]), case["access"]
        if case["table"] == "Order":
            order[case["mutate_field"]] = parse_value(case["mutate_value"])
        status, reason, _, _ = decide(vehicle, order, arrival_c, extra_m, access)
        ok = status == case["expect_status"] and reason == case["expect_reason"]
        lines.append(f"  {'OK  ' if ok else 'FAIL'} {cid} {case['mutate_field']}="
                     f"{case['mutate_value']} -> {status}/{reason}"
                     f" 期望 {case['expect_status']}/{case['expect_reason']}")
        if not ok:
            failures.append(f"{cid} 边界预期 {case['expect_status']}/{case['expect_reason']}，"
                            f"实际 {status}/{reason}")

    lines.append("")
    lines.append("== 4. 负样例（内存变异，必须检出并定位到记录与字段） ==")
    for case in [c for c in cases if c["category"] == "negative"]:
        cid = case["case_id"]
        try:
            m_ctx, m_orders, m_vehicles, target = apply_mutation(ctx, orders, vehicles, case)
        except Exception as exc:  # noqa: BLE001
            failures.append(f"{cid} 变异失败：{exc}")
            lines.append(f"  FAIL {cid} 变异失败：{exc}")
            continue
        found = validate_all(m_ctx, m_orders, m_vehicles)
        hit = [i for i in found if i["rule"] == case["expect_rule"]]
        if hit:
            lines.append(f"  OK   {cid} 检出 {case['expect_rule']} @ {target}")
            lines.append(f"        {hit[0]}")
        else:
            got = sorted({i["rule"] for i in found})
            failures.append(f"{cid} 未检出 {case['expect_rule']}，实际检出 {got}")
            lines.append(f"  FAIL {cid} 未检出 {case['expect_rule']}，实际检出 {got}")

    lines.append("")
    lines.append("== 5. 单变量对照（O01 vs O03） ==")
    control = [c for c in cases if c["category"] == "control"]
    for case in control:
        cid = case["case_id"]
        a, b = order_idx["O01"], order_idx["O03"]
        diff = [f for f in ORDER_FIELDS if f != "id" and a.get(f) != b.get(f)]
        ok = diff == ["weightKg"]
        lines.append(f"  {'OK  ' if ok else 'FAIL'} {cid} O01 与 O03 仅在 {diff} 上不同")
        if not ok:
            failures.append(f"{cid} 单变量对照失败，差异字段为 {diff}")
        v = vehicle_idx["V01"]
        s1, r1, _, _ = decide(v, a, int(case["arrivalC"]), int(case["extraM"]), case["access"])
        s2, r2, _, _ = decide(v, b, int(case["arrivalC"]), int(case["extraM"]), case["access"])
        ok2 = (s1, r1) == ("yes", "FIT") and (s2, r2) == ("no", "EXCESS_KG")
        lines.append(f"  {'OK  ' if ok2 else 'FAIL'} {cid} O01->{s1}/{r1}，O03->{s2}/{r2}"
                     f"（修改 weightKg 即改变预期）")
        if not ok2:
            failures.append(f"{cid} 修改字段未改变预期")

    lines.append("")
    lines.append(f"案例总数：{len(cases)}"
                 f"（匹配 {len(match_cases)}，"
                 f"边界 {len([c for c in cases if c['category'] == 'boundary'])}，"
                 f"负样例 {len([c for c in cases if c['category'] == 'negative'])}，"
                 f"对照 {len(control)}）")
    lines.append(f"故意失败案例：{len([c for c in cases if c['intentional_fail'] == 'yes'])} 个，"
                 f"已在 intentional_fail 列标明")

    print("\n".join(lines))
    print()
    if failures:
        print(f"FAIL 李建强 {VERSION}：{len(failures)} 项未通过")
        for f in failures:
            print("  - " + f)
        print("复现：python -B tests/fixtures/return-logistics/check.py")
        return 1
    print(f"PASS 李建强 {VERSION}：{len(cases)} 个案例全部通过。")
    print("说明：PASS 只证明本目录样例与检查器的断言成立，不替代队友模块的单元测试。")
    print("复现：python -B tests/fixtures/return-logistics/check.py")
    return 0


if __name__ == "__main__":
    sys.exit(main())
