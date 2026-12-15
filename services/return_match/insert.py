"""WF-TEAM-1.0 · 单车单单匹配核心逻辑。

逐段推进；分离结构/通行/独立核验；算术前校验对象、非空标识、端点类型与有限数值；
allowed 仅作通行输入，独立核验必须来自与路线/时间/规则版本绑定的独立证据。
"""
from __future__ import annotations
import math
import time
from typing import Optional

import model
import reasons
import route_port

_DEMO_STOPS = frozenset({"A", "B", "C", "D"})
_RULE_VERSION = "WF-TEAM-1.0"


def _num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def _check(name, actual, threshold, passed, basis, op="≤"):
    return model.ThresholdCheck(name, actual, threshold, passed, basis, op)


def _safe_fail(reason, detail):
    return model.MatchResult(
        source_type="synthetic", id="", vehicleId="", orderId="",
        before="", after=None, status="unknown", reason=reason,
        extraM=0, waitS=0, arrivalC=0, arrivalD=0,
        access=route_port.ACCESS_UNKNOWN, replaces=None,
        evidence=(model.ThresholdCheck("对象", "null/类型错误", "Vehicle/Order", False, detail),
                  model.ThresholdCheck("独立核验", "self-check(mock)", "independent", False, "无独立核验（结果未核验）"),),
        elapsed_ms=0.0, segments=(), addedDriveS=0,
        routeStatus="unknown", baseValid=False, verifySource="self-check(mock)",
    )


def _validate_vehicle(vehicle):
    if not isinstance(vehicle.id, str) or not vehicle.id:
        return False, "id 须为非空字符串"
    for name, val in (("capacityKg", vehicle.capacityKg), ("capacityM3", vehicle.capacityM3),
                      ("freeKg", vehicle.freeKg), ("freeM3", vehicle.freeM3),
                      ("availableAt", vehicle.availableAt), ("maxExtraM", vehicle.maxExtraM)):
        if not _num(val) or val < 0:
            return False, name + "=" + repr(val) + " 非法"
    if vehicle.freeKg > vehicle.capacityKg:
        return False, "freeKg(" + str(vehicle.freeKg) + ")>capacityKg(" + str(vehicle.capacityKg) + ")"
    if vehicle.freeM3 > vehicle.capacityM3:
        return False, "freeM3(" + str(vehicle.freeM3) + ")>capacityM3(" + str(vehicle.capacityM3) + ")"
    return True, ""


def _validate_order(order):
    if not isinstance(order.id, str) or not order.id:
        return False, "id 须为非空字符串"
    if not isinstance(order.pickup, str) or not isinstance(order.delivery, str):
        return False, "pickup/delivery 须为字符串"
    for name, val in (("weightKg", order.weightKg), ("volumeM3", order.volumeM3)):
        if not _num(val) or val <= 0:
            return False, name + "=" + repr(val) + " 非法(须>0)"
    for name, val in (("earliestPickup", order.earliestPickup), ("latestPickup", order.latestPickup),
                      ("earliestDelivery", order.earliestDelivery), ("latestDelivery", order.latestDelivery),
                      ("pickupServiceS", order.pickupServiceS), ("dropServiceS", order.dropServiceS)):
        if not _num(val) or val < 0:
            return False, name + "=" + repr(val) + " 非法(须≥0)"
    return True, ""


def _segment_problems(seg):
    problems = []
    if not _num(seg.meters) or seg.meters < 0:
        problems.append("meters=" + repr(seg.meters))
    if not _num(seg.drive_s) or seg.drive_s < 0:
        problems.append("drive_s=" + repr(seg.drive_s))
    return problems


def _ask(provider, origin, dest, vehicle, order, current_s, checks, label, prev=None):
    seg = provider.segment(origin, dest, vehicle, order, current_s, prev)
    endpoint_ok = (seg.origin == origin and seg.destination == dest)
    enum_ok = seg.access in route_port.ALLOWED_ACCESS
    problems = _segment_problems(seg)
    structural = endpoint_ok and enum_ok and not problems
    notes = []
    if not endpoint_ok:
        notes.append("端点不符(" + str(seg.origin) + "→" + str(seg.destination) + ")")
    if not enum_ok:
        notes.append("路权值未识别(" + repr(seg.access) + ")")
    notes.extend(problems)
    checks.append(_check(label + "·结构", str(origin) + "→" + str(dest), "端点连续/枚举合法/数值合法",
                         structural, "；".join(notes) if notes else "结构合法"))
    passage = (seg.access in route_port.PASSABLE)
    checks.append(_check(label + "·通行", seg.access, "mock_ok/allowed", passage, "路权允许" if passage else "路权非允许"))
    basis = getattr(seg, "basis", "") or ("无禁行窗" if seg.access == route_port.ACCESS_OK else "路权非允许")
    return seg, structural, passage, basis


def match(vehicle: model.Vehicle, order: model.Order,
          provider: route_port.RouteProvider,
          scenario: str = "COOP",
          replaces: Optional[str] = "BASE-V02",
          verifier=None) -> model.MatchResult:
    if not isinstance(vehicle, model.Vehicle) or not isinstance(order, model.Order):
        return _safe_fail(reasons.INPUT_INVALID, "vehicle/order 缺失或类型错误")
    t0 = time.perf_counter()
    checks = []
    legs = []

    def finish(status_reason, arrival_c, arrival_d, extra_m=0, wait_s=0, access=route_port.ACCESS_UNKNOWN, added_drive=0, route_status="unverified", base_valid=True, verify_source="self-check(mock)"):
        elapsed = (time.perf_counter() - t0) * 1000.0
        fit = (status_reason == reasons.FIT)
        arrival_c = arrival_c if _num(arrival_c) else 0
        arrival_d = arrival_d if _num(arrival_d) else 0
        if not any(c.name == "独立核验" for c in checks):
            checks.append(_check("独立核验", verify_source, "independent", False, "无独立核验（结果未核验）"))
        return model.MatchResult(
            source_type="synthetic",
            id="M" + (order.id[1:] if isinstance(order.id, str) else ""),
            vehicleId=vehicle.id if isinstance(vehicle.id, str) else "",
            orderId=order.id if isinstance(order.id, str) else "",
            before=f"BASE-{vehicle.id}",
            after=(f"{scenario}-{vehicle.id}" if fit else None),
            status=reasons.status_for(status_reason),
            reason=status_reason,
            extraM=extra_m,
            waitS=wait_s,
            arrivalC=arrival_c,
            arrivalD=arrival_d,
            access=access,
            replaces=(replaces if fit else None),
            evidence=tuple(checks),
            elapsed_ms=elapsed,
            segments=tuple(legs),
            addedDriveS=added_drive,
            routeStatus=route_status,
            baseValid=base_valid,
            verifySource=verify_source,
        )

    veh_ok, veh_detail = _validate_vehicle(vehicle)
    checks.append(_check("车辆数值域", str(vehicle.freeKg) + "/" + str(vehicle.capacityKg), "0≤余量≤额定", veh_ok, veh_detail or "车辆数值合法"))
    ord_ok, ord_detail = _validate_order(order)
    checks.append(_check("订单数值域", str(order.weightKg) + "/" + str(order.volumeM3), ">0", ord_ok, ord_detail or "订单数值合法"))
    if not veh_ok or not ord_ok:
        return finish(reasons.INPUT_INVALID, vehicle.availableAt, vehicle.availableAt, route_status="unknown", base_valid=False)
    site_ok = (order.pickup in _DEMO_STOPS and order.delivery in _DEMO_STOPS)
    checks.append(_check("站点", f"{order.pickup}→{order.delivery}", "A/B/C/D", site_ok, "取送点须为已知站点", "∈"))
    if not site_ok:
        return finish(reasons.MISSING_DATA, vehicle.availableAt, vehicle.availableAt, route_status="unknown", base_valid=False)
    window_ok = (order.earliestPickup <= order.latestPickup and order.earliestDelivery <= order.latestDelivery)
    checks.append(_check("时窗有效", str(order.earliestPickup) + "-" + str(order.latestPickup), "最早≤最晚", window_ok, "时窗有效"))

    base_valid = False
    try:
        base_seg, base_struct, base_pass, base_basis = _ask(provider, vehicle.origin, vehicle.depot, vehicle, order, vehicle.availableAt, checks, "原返程 B→A")
        if not base_struct:
            return finish(reasons.INPUT_INVALID, vehicle.availableAt, vehicle.availableAt, route_status="unknown", base_valid=False)
        base_valid = base_pass
        base_m = base_seg.meters
        base_drive = base_seg.drive_s
        legs.append(model.LegRecord("原返程 B→A", "original", vehicle.origin, vehicle.depot, vehicle.availableAt,
                                    vehicle.availableAt + base_seg.drive_s,
                                    base_seg.drive_s, base_seg.meters,
                                    base_seg.access, base_basis, base_struct, base_pass))

        t = vehicle.availableAt
        leg1, s1, p1, b1 = _ask(provider, vehicle.origin, order.pickup, vehicle, order, t, checks, "段 B→C")
        if not s1:
            return finish(reasons.INPUT_INVALID, vehicle.availableAt, vehicle.availableAt, route_status="unknown", base_valid=base_valid)
        arrive_c = t + leg1.drive_s
        wait_c = max(0, order.earliestPickup - arrive_c)
        pickup_start = arrive_c + wait_c
        depart_c = pickup_start + order.pickupServiceS
        legs.append(model.LegRecord("B→C", "inserted", vehicle.origin, order.pickup, t, arrive_c, leg1.drive_s, leg1.meters, leg1.access, b1, s1, p1))

        leg2, s2, p2, b2 = _ask(provider, order.pickup, order.delivery, vehicle, order, depart_c, checks, "段 C→D",
                                prev=(vehicle.origin, order.pickup))
        if not s2:
            return finish(reasons.INPUT_INVALID, vehicle.availableAt, vehicle.availableAt, route_status="unknown", base_valid=base_valid)
        arrive_d = depart_c + leg2.drive_s
        wait_d = max(0, order.earliestDelivery - arrive_d)
        drop_start = arrive_d + wait_d
        depart_d = drop_start + order.dropServiceS
        legs.append(model.LegRecord("C→D", "inserted", order.pickup, order.delivery, depart_c, arrive_d, leg2.drive_s, leg2.meters, leg2.access, b2, s2, p2))

        leg3, s3, p3, b3 = _ask(provider, order.delivery, vehicle.depot, vehicle, order, depart_d, checks, "段 D→A",
                                prev=(order.pickup, order.delivery))
        if not s3:
            return finish(reasons.INPUT_INVALID, vehicle.availableAt, vehicle.availableAt, route_status="unknown", base_valid=base_valid)
        arrive_a = depart_d + leg3.drive_s
        legs.append(model.LegRecord("D→A", "inserted", order.delivery, vehicle.depot, depart_d, arrive_a, leg3.drive_s, leg3.meters, leg3.access, b3, s3, p3))
    except Exception as exc:
        checks.append(_check("路由端口", "error", "可返回", False, "路由端口报错：" + str(exc), "ok"))
        return finish(reasons.ROUTE_ERROR, vehicle.availableAt, vehicle.availableAt, route_status="unknown", base_valid=base_valid)

    new_m = leg1.meters + leg2.meters + leg3.meters
    extra_m = new_m - base_m
    added_drive = leg1.drive_s + leg2.drive_s + leg3.drive_s - base_drive
    structural_all = s1 and s2 and s3
    passage_all = p1 and p2 and p3
    legs3 = (leg1, leg2, leg3)
    any_denied = any(seg.access == route_port.ACCESS_DENIED for seg in legs3)
    any_unknown = any(seg.access == route_port.ACCESS_UNKNOWN for seg in legs3)
    all_allowed = all(seg.access == route_port.ACCESS_ALLOWED for seg in legs3)

    if any_denied:
        access = route_port.ACCESS_DENIED
    elif any_unknown:
        access = route_port.ACCESS_UNKNOWN
    elif all_allowed:
        access = route_port.ACCESS_ALLOWED
    else:
        access = route_port.ACCESS_OK

    self_check = structural_all and passage_all and not any_denied and not any_unknown
    independent = False
    if self_check and all_allowed and verifier is not None:
        record = {
            "segments": tuple(legs),
            "arrival_c": arrive_c,
            "arrival_d": drop_start,
            "rule_version": _RULE_VERSION,
        }
        try:
            res = verifier(record)
        except Exception:
            res = None
        independent = (res is True)
    if any_denied:
        route_status = "failed"
    elif any_unknown:
        route_status = "unknown"
    elif self_check and independent:
        route_status = "verified"
    else:
        route_status = "unverified"
    verify_source = "independent" if independent else "self-check(mock)"

    checks.append(_check("重量", order.weightKg, vehicle.freeKg, order.weightKg <= vehicle.freeKg, "重量≤余量"))
    checks.append(_check("体积", order.volumeM3, vehicle.freeM3, order.volumeM3 <= vehicle.freeM3, "体积≤余量"))
    checks.append(_check("车型", order.requiredClass, vehicle.vehicleClass, order.requiredClass == vehicle.vehicleClass, "车型一致", "=="))
    checks.append(_check("能源", order.requiredEnergy, vehicle.energy, order.requiredEnergy == vehicle.energy, "能源一致", "=="))
    checks.append(_check("取货时间", pickup_start, order.latestPickup, pickup_start <= order.latestPickup, "服务开始≤最晚取货"))
    checks.append(_check("送达时间", drop_start, order.latestDelivery, drop_start <= order.latestDelivery, "服务开始≤最晚送达"))
    checks.append(_check("禁行", access, "passable", not any_denied, "全程无禁行"))
    checks.append(_check("绕行", extra_m, vehicle.maxExtraM, extra_m <= vehicle.maxExtraM, "绕行≤上限"))
    checks.append(_check("路权未知", access, "passable", not any_unknown, "路权非未知"))
    checks.append(_check("等待", wait_c + wait_d, 0, (wait_c + wait_d) == 0, "无需等待"))
    checks.append(_check("整程自检", route_status, "passable", self_check, "模拟自检=" + route_status))
    checks.append(_check("独立核验", verify_source, "independent", independent, "独立核验=" + verify_source))
    checks.append(_check("原方案对照", base_seg.access if base_valid else "—", "mock_ok/allowed", base_valid, "原方案可对照"))

    if not structural_all:
        reason = reasons.INPUT_INVALID
    elif not window_ok:
        reason = reasons.MISSING_DATA
    elif order.weightKg > vehicle.freeKg:
        reason = reasons.EXCESS_KG
    elif order.volumeM3 > vehicle.freeM3:
        reason = reasons.EXCESS_M3
    elif order.requiredClass != vehicle.vehicleClass:
        reason = reasons.CLASS
    elif order.requiredEnergy != vehicle.energy:
        reason = reasons.ENERGY
    elif pickup_start > order.latestPickup:
        reason = reasons.PICKUP_LATE
    elif drop_start > order.latestDelivery:
        reason = reasons.DELIVERY_LATE
    elif any_denied:
        reason = reasons.POLICY
    elif extra_m > vehicle.maxExtraM:
        reason = reasons.EXTRA_DISTANCE
    elif any_unknown:
        reason = reasons.ACCESS_UNKNOWN
    elif (wait_c + wait_d) > 0:
        reason = reasons.WAIT_300
    else:
        reason = reasons.FIT

    return finish(reason, arrive_c, drop_start, extra_m=extra_m, wait_s=wait_c + wait_d,
                  access=access, added_drive=added_drive, route_status=route_status,
                  base_valid=base_valid, verify_source=verify_source)