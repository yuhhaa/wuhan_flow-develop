"""WF-TEAM-1.0 · 单车单单匹配边界测试。

运行（项目根目录执行）：
    python -B tests/return_match/test_insert.py
"""
from __future__ import annotations
import math
import sys
from pathlib import Path

_HERE = Path(__file__).resolve().parent
_SERVICE_DIR = _HERE.parent.parent / "services" / "return_match"
sys.path.insert(0, str(_SERVICE_DIR))

import model
import route_port
from insert import match


def make_order(oid, **overrides):
    data = dict(
        source_type="synthetic", id=oid,
        pickup="C", delivery="D",
        weightKg=1200, volumeM3=6,
        earliestPickup=30660, latestPickup=31200,
        earliestDelivery=31000, latestDelivery=32040,
        pickupServiceS=120, dropServiceS=120,
        requiredClass="medium", requiredEnergy="diesel",
    )
    data.update(overrides)
    return model.Order(**data)


def make_vehicle(**overrides):
    data = dict(
        source_type="synthetic", id="V01",
        vehicleClass="medium", energy="diesel",
        capacityKg=3000, capacityM3=16,
        freeKg=3000, freeM3=16,
        availableAt=30300, origin="B", depot="A",
        maxExtraM=4000,
    )
    data.update(overrides)
    return model.Vehicle(**data)


V01 = make_vehicle()

DEMO = route_port.TableRouteProvider(order_overrides={
    "O06": {"access": "denied"},
    "O09": {"access": "unknown"},
    "O07": {"meters": {("D", "A"): 8500}},
})


def get_check(r, name):
    for c in r.evidence:
        if c.name == name:
            return c
    return None


def _access_filter(access):
    def f(seg, origin, dest, order, current_s):
        if (origin, dest) == ("C", "D"):
            return route_port.Segment(seg.origin, seg.destination, seg.meters, seg.drive_s, access)
        return seg
    return f


def _meters_filter(m):
    def f(seg, origin, dest, order, current_s):
        if (origin, dest) == ("C", "D"):
            return route_port.Segment(seg.origin, seg.destination, m, seg.drive_s, seg.access)
        return seg
    return f


def _drive_filter(d):
    def f(seg, origin, dest, order, current_s):
        if (origin, dest) == ("C", "D"):
            return route_port.Segment(seg.origin, seg.destination, seg.meters, d, seg.access)
        return seg
    return f


def _force_mock(seg, origin, dest, order, current_s):
    return route_port.Segment(seg.origin, seg.destination, seg.meters, seg.drive_s, "mock_ok")


CASES = [
    ({}, "yes", "FIT", 3000, 0, 30660, 31380, "mock_ok"),
    (dict(id="O03", weightKg=3100), "no", "EXCESS_KG", 3000, 0, 30660, 31380, "mock_ok"),
    (dict(id="O04", volumeM3=17), "no", "EXCESS_M3", 3000, 0, 30660, 31380, "mock_ok"),
    (dict(id="O05", earliestPickup=30300, latestPickup=30659), "no", "PICKUP_LATE", 3000, 0, 30660, 31380, "mock_ok"),
    (dict(id="O06"), "no", "POLICY", 3000, 0, 30660, 31380, "denied"),
    (dict(id="O07"), "no", "EXTRA_DISTANCE", 4500, 0, 30660, 31380, "mock_ok"),
    (dict(id="O08", earliestPickup=30960), "conditional", "WAIT_300", 3000, 300, 30660, 31680, "mock_ok"),
    (dict(id="O09"), "unknown", "ACCESS_UNKNOWN", 3000, 0, 30660, 31380, "unknown"),
    (dict(id="O10", requiredClass="heavy"), "no", "CLASS", 3000, 0, 30660, 31380, "mock_ok"),
    (dict(id="O11", latestDelivery=31379), "no", "DELIVERY_LATE", 3000, 0, 30660, 31380, "mock_ok"),
    (dict(id="O12", requiredEnergy="electric"), "no", "ENERGY", 3000, 0, 30660, 31380, "mock_ok"),
]


def test_demo_matrix():
    for overrides, status, reason, extra, wait, arrC, arrD, access in CASES:
        oid = overrides.get("id", "O01")
        r = match(V01, make_order(oid, **overrides), DEMO)
        assert r.status == status, (oid, r.status, status)
        assert r.reason == reason, (oid, r.reason, reason)
        assert r.extraM == extra, (oid, r.extraM, extra)
        assert r.waitS == wait, (oid, r.waitS, wait)
        assert r.arrivalC == arrC and r.arrivalD == arrD, (oid, r.arrivalC, r.arrivalD)
        assert r.access == access, (oid, r.access, access)


def test_evidence():
    r = match(V01, make_order("O01"), DEMO)
    for name in ("站点", "重量", "体积", "车型", "能源", "取货时间", "送达时间",
                 "禁行", "绕行", "路权未知", "等待", "整程自检", "独立核验", "原方案对照"):
        assert get_check(r, name) is not None, name
    assert get_check(r, "重量").actual == 1200
    assert get_check(r, "重量").threshold == 3000
    assert r.routeStatus == "unverified"
    assert r.verifySource == "self-check(mock)"
    assert get_check(r, "整程自检").passed is True
    assert get_check(r, "独立核验").passed is False
    assert r.baseValid is True
    assert r.addedDriveS == 600
    assert len(r.segments) == 4
    assert r.segments[0].kind == "original" and r.segments[1].kind == "inserted"


class ExtraMStub:
    def __init__(self, da_meters):
        self.da_meters = da_meters
    def segment(self, origin, destination, vehicle, order, current_s, prev=None):
        table = {("B", "A"): (12000, 1200), ("B", "C"): (3000, 360),
                 ("C", "D"): (5000, 600), ("D", "A"): (self.da_meters, 840)}
        meters, drive_s = table[(origin, destination)]
        return route_port.Segment(origin, destination, meters, drive_s, "mock_ok")


def test_boundaries():
    assert match(V01, make_order("O01", weightKg=3000), DEMO).status == "yes"
    assert match(V01, make_order("O01", weightKg=3001), DEMO).reason == "EXCESS_KG"
    assert match(V01, make_order("O01", volumeM3=16), DEMO).status == "yes"
    assert match(V01, make_order("O01", volumeM3=17), DEMO).reason == "EXCESS_M3"
    assert match(V01, make_order("O01"), ExtraMStub(8000)).status == "yes"
    assert match(V01, make_order("O01"), ExtraMStub(8001)).reason == "EXTRA_DISTANCE"


def test_unknown_endpoint():
    r = match(V01, make_order("O01", pickup="Z"), DEMO)
    assert r.status == "unknown" and r.reason == "MISSING_DATA"


def test_time_restriction_by_actual_time():
    provider = route_port.TableRouteProvider(prohibitions=[("C", "D", 30780, 31500)])
    r = match(V01, make_order("O01"), provider)
    assert r.status == "no" and r.reason == "POLICY"


class ReversedCTD:
    def __init__(self):
        self.base = route_port.TableRouteProvider()
    def segment(self, origin, destination, vehicle, order, current_s, prev=None):
        seg = self.base.segment(origin, destination, vehicle, order, current_s, prev)
        if (origin, destination) == ("C", "D"):
            return route_port.Segment(seg.destination, seg.origin, seg.meters, seg.drive_s, seg.access)
        return seg


def test_reversed_endpoint():
    r = match(V01, make_order("O01"), ReversedCTD())
    assert r.status == "unknown"
    assert get_check(r, "段 C→D·结构").passed is False


def test_unverified_access():
    r = match(V01, make_order("O01"), route_port.TableRouteProvider(segment_filter=_access_filter("unverified")))
    assert r.status == "unknown"
    assert get_check(r, "段 C→D·结构").passed is False


def test_base_denied_marks_invalid():
    provider = route_port.TableRouteProvider(prohibitions=[("B", "A", 0, 10**9)])
    r = match(V01, make_order("O01"), provider)
    assert r.baseValid is False
    assert get_check(r, "原方案对照").passed is False


def test_earliest_delivery_wait():
    r = match(V01, make_order("O01", earliestDelivery=31680), DEMO)
    assert r.arrivalD == 31680
    assert r.waitS == 300
    assert r.status == "conditional" and r.reason == "WAIT_300"
    assert get_check(r, "送达时间").actual == 31680


def test_invalid_window():
    r = match(V01, make_order("O01", earliestPickup=99999, latestPickup=31200), DEMO)
    assert r.status == "unknown" and r.reason == "MISSING_DATA"


def test_override_not_by_order_id():
    provider = route_port.TableRouteProvider(prohibitions=[("C", "D", 30780, 31500)])
    r1 = match(V01, make_order("O01"), provider)
    r2 = match(V01, make_order("O99"), provider)
    assert r1.status == r2.status == "no"
    assert r1.reason == r2.reason == "POLICY"


class MissingDirectionStub:
    def segment(self, origin, destination, vehicle, order, current_s, prev=None):
        if (origin, destination) == ("B", "C"):
            raise ValueError("缺少方向信息")
        return route_port.Segment(origin, destination, 3000, 360, route_port.ACCESS_OK)


def test_missing_direction():
    r = match(V01, make_order("O01"), MissingDirectionStub())
    assert r.status == "unknown" and r.reason == "ROUTE_ERROR"


def test_missing_policy():
    class UnknownAccessStub:
        def segment(self, origin, destination, vehicle, order, current_s, prev=None):
            table = {("B", "A"): (12000, 1200), ("B", "C"): (3000, 360),
                     ("C", "D"): (5000, 600), ("D", "A"): (7000, 840)}
            meters, drive_s = table[(origin, destination)]
            return route_port.Segment(origin, destination, meters, drive_s, route_port.ACCESS_UNKNOWN)
    r = match(V01, make_order("O01"), UnknownAccessStub())
    assert r.status == "unknown" and r.reason == "ACCESS_UNKNOWN"


def test_denied_segment_evidence():
    r = match(V01, make_order("O01"), route_port.TableRouteProvider(segment_filter=_access_filter("denied")))
    assert r.status == "no" and r.reason == "POLICY"
    assert r.routeStatus == "failed"
    assert get_check(r, "段 C→D·结构").passed is True
    assert get_check(r, "段 C→D·通行").passed is False
    assert get_check(r, "整程自检").passed is False
    assert get_check(r, "独立核验").passed is False


def test_unknown_segment_evidence():
    r = match(V01, make_order("O01"), route_port.TableRouteProvider(segment_filter=_access_filter("unknown")))
    assert r.status == "unknown" and r.reason == "ACCESS_UNKNOWN"
    assert r.routeStatus == "unknown"
    assert get_check(r, "段 C→D·通行").passed is False
    assert get_check(r, "整程自检").passed is False


def test_segment_meters_negative():
    r = match(V01, make_order("O01"), route_port.TableRouteProvider(segment_filter=_meters_filter(-1)))
    assert r.status == "unknown" and r.reason == "INPUT_INVALID"


def test_segment_meters_none():
    r = match(V01, make_order("O01"), route_port.TableRouteProvider(segment_filter=_meters_filter(None)))
    assert r.status == "unknown" and r.reason == "INPUT_INVALID"


def test_free_exceeds_capacity():
    v = make_vehicle(freeKg=4000)
    r = match(v, make_order("O01", weightKg=3001), DEMO)
    assert r.status == "unknown" and r.reason == "INPUT_INVALID"


def test_empty_segments_no_fallback():
    r = match(V01, make_order("O01"), route_port.TableRouteProvider(segments={}))
    assert r.status == "unknown" and r.reason == "ROUTE_ERROR"


def test_inverted_window_rejected():
    try:
        route_port.TableRouteProvider(prohibitions=[("C", "D", 86100, 300)])
    except ValueError:
        return
    assert False, "应拒绝非法窗口 [86100,300)"


def test_cross_day_window_accepted():
    provider = route_port.TableRouteProvider(prohibitions=[("C", "D", 86100, 86700)])
    seg = provider.segment("C", "D", V01, make_order("O01"), 86100)
    assert seg.access == "denied"


def test_override_cannot_erase_prohibition():
    provider = route_port.TableRouteProvider(
        prohibitions=[("C", "D", 30780, 31500)],
        order_overrides={"O01": {"access": "mock_ok"}},
    )
    r = match(V01, make_order("O01"), provider)
    assert r.status == "no" and r.reason == "POLICY"
    assert r.routeStatus == "failed"
    assert get_check(r, "段 C→D·通行").passed is False
    assert get_check(r, "整程自检").passed is False
    assert r.after is None


def test_none_vehicle():
    r = match(None, make_order("O01"), DEMO)
    assert r.status == "unknown" and r.reason == "INPUT_INVALID"


def test_none_order():
    r = match(V01, None, DEMO)
    assert r.status == "unknown" and r.reason == "INPUT_INVALID"


def test_nan_order_weight():
    r = match(V01, make_order("O01", weightKg=float("nan")), DEMO)
    assert r.status == "unknown" and r.reason == "INPUT_INVALID"


def test_nan_vehicle_available():
    v = make_vehicle(availableAt=float("nan"))
    r = match(v, make_order("O01"), DEMO)
    assert r.status == "unknown" and r.reason == "INPUT_INVALID"
    assert isinstance(r.arrivalC, (int, float)) and math.isfinite(r.arrivalC)
    assert isinstance(r.arrivalD, (int, float)) and math.isfinite(r.arrivalD)


def test_nan_segment_meters():
    r = match(V01, make_order("O01"), route_port.TableRouteProvider(segment_filter=_meters_filter(float("nan"))))
    assert r.status == "unknown" and r.reason == "INPUT_INVALID"


def test_nan_segment_drive():
    r = match(V01, make_order("O01"), route_port.TableRouteProvider(segment_filter=_drive_filter(float("nan"))))
    assert r.status == "unknown" and r.reason == "INPUT_INVALID"


def test_inf_latest_delivery():
    r = match(V01, make_order("O01", latestDelivery=float("inf")), DEMO)
    assert r.status == "unknown" and r.reason == "INPUT_INVALID"


def test_turn_prohibited():
    provider = route_port.TableRouteProvider(turns=[("B", "C", "C", "D")])
    r = match(V01, make_order("O01"), provider)
    assert r.status == "no" and r.reason == "POLICY"
    assert r.routeStatus == "failed"
    assert get_check(r, "段 C→D·通行").passed is False


def test_allowed_alone_not_verified():
    provider = route_port.TableRouteProvider(order_overrides={"O01": {"access": "allowed"}})
    r = match(V01, make_order("O01"), provider)
    assert r.status == "yes" and r.reason == "FIT"
    assert r.routeStatus == "unverified"
    assert r.verifySource == "self-check(mock)"
    assert get_check(r, "独立核验").passed is False


def test_nan_prohibition_window():
    try:
        route_port.TableRouteProvider(prohibitions=[("C", "D", float("nan"), 31500)])
    except ValueError:
        return
    assert False, "应拒绝非有限禁行窗"


def test_filter_cannot_erase_prohibition():
    provider = route_port.TableRouteProvider(
        prohibitions=[("C", "D", 30780, 31500)],
        segment_filter=_force_mock,
    )
    r = match(V01, make_order("O01"), provider)
    assert r.status == "no" and r.reason == "POLICY"
    assert r.routeStatus == "failed"
    assert get_check(r, "段 C→D·通行").passed is False
    assert r.after is None


def test_filter_cannot_erase_turn():
    provider = route_port.TableRouteProvider(
        turns=[("B", "C", "C", "D")],
        segment_filter=_force_mock,
    )
    r = match(V01, make_order("O01"), provider)
    assert r.status == "no" and r.reason == "POLICY"
    assert r.routeStatus == "failed"


def test_empty_order_id():
    r = match(V01, make_order(""), DEMO)
    assert r.status == "unknown" and r.reason == "INPUT_INVALID"


def test_empty_vehicle_id():
    v = make_vehicle(id="")
    r = match(v, make_order("O01"), DEMO)
    assert r.status == "unknown" and r.reason == "INPUT_INVALID"


def test_pickup_not_string():
    r = match(V01, make_order("O01", pickup=[]), DEMO)
    assert r.status == "unknown" and r.reason == "INPUT_INVALID"


# ---- 第五轮：核验回调协议 + 模拟证据边界 ----

_O01_SEQ = [("B", "C"), ("C", "D"), ("D", "A")]
_O01_TIMES = [(30300, 30660), (30780, 31380), (31500, 32340)]
_O01_ARRIVAL_C = 30660
_O01_ARRIVAL_D = 31380
_RULE = "WF-TEAM-1.0"
_ANSWER_STATES = [None, False, {"passed": False}, "failed", (False, "bad"), True]


def _substantive_verifier(seq, times, arrival_c, arrival_d, rule_version):
    def verify(record):
        if record["rule_version"] != rule_version:
            return False
        inserted = [l for l in record["segments"] if getattr(l, "kind", "") == "inserted"]
        if [(l.origin, l.destination) for l in inserted] != seq:
            return False
        if [(l.request_s, l.arrive_s) for l in inserted] != times:
            return False
        if record["arrival_c"] != arrival_c or record["arrival_d"] != arrival_d:
            return False
        return True
    return verify


def _const_verifier(value):
    def verify(record):
        return value
    return verify


def test_positive_independent():
    provider = route_port.TableRouteProvider(order_overrides={"O01": {"access": "allowed"}})
    verifier = _substantive_verifier(_O01_SEQ, _O01_TIMES, _O01_ARRIVAL_C, _O01_ARRIVAL_D, _RULE)
    r = match(V01, make_order("O01"), provider, verifier=verifier)
    assert r.routeStatus == "verified"
    assert r.verifySource == "independent"
    assert get_check(r, "独立核验").passed is True


def test_stale_evidence_time():
    provider = route_port.TableRouteProvider(order_overrides={"O01": {"access": "allowed"}})
    verifier = _substantive_verifier(_O01_SEQ, _O01_TIMES, _O01_ARRIVAL_C, _O01_ARRIVAL_D, _RULE)
    r = match(make_vehicle(availableAt=30400), make_order("O01"), provider, verifier=verifier)
    assert r.routeStatus != "verified"
    assert r.verifySource != "independent"
    assert get_check(r, "独立核验").passed is False


def test_stale_evidence_rule():
    provider = route_port.TableRouteProvider(order_overrides={"O01": {"access": "allowed"}})
    verifier = _substantive_verifier(_O01_SEQ, _O01_TIMES, _O01_ARRIVAL_C, _O01_ARRIVAL_D, "WF-TEAM-2.0")
    r = match(V01, make_order("O01"), provider, verifier=verifier)
    assert r.routeStatus != "verified"
    assert r.verifySource != "independent"


def test_stale_evidence_path():
    provider = route_port.TableRouteProvider(order_overrides={"O01": {"access": "allowed"}})
    verifier = _substantive_verifier(_O01_SEQ, _O01_TIMES, _O01_ARRIVAL_C, _O01_ARRIVAL_D, _RULE)
    r = match(V01, make_order("O01", pickup="A", delivery="B"), provider, verifier=verifier)
    assert r.routeStatus != "verified"
    assert r.verifySource != "independent"
    assert get_check(r, "独立核验").passed is False


def test_verifier_bool_protocol_rejects_truthy():
    for access in ("allowed", "mock_ok"):
        for answer in ({"passed": False}, "failed", (False, "bad")):
            provider = route_port.TableRouteProvider(order_overrides={"O01": {"access": access}})
            r = match(V01, make_order("O01"), provider, verifier=_const_verifier(answer))
            assert r.routeStatus != "verified", (access, answer, r.routeStatus)
            assert r.verifySource != "independent", (access, answer)
            assert get_check(r, "独立核验").passed is False, (access, answer)
    provider = route_port.TableRouteProvider(order_overrides={"O01": {"access": "mock_ok"}})
    r = match(V01, make_order("O01"), provider, verifier=_const_verifier(True))
    assert r.routeStatus != "verified"
    assert r.verifySource != "independent"


def test_verification_matrix_30():
    verified_count = 0
    for access in ("allowed", "mock_ok", "denied", "unknown", "unverified"):
        for answer in _ANSWER_STATES:
            provider = route_port.TableRouteProvider(order_overrides={"O01": {"access": access}})
            kw = {} if answer is None else {"verifier": _const_verifier(answer)}
            r = match(V01, make_order("O01"), provider, **kw)
            chk = get_check(r, "独立核验")
            if access == "allowed" and answer is True:
                verified_count += 1
                assert r.routeStatus == "verified", (access, answer, r.routeStatus)
                assert r.verifySource == "independent", (access, answer)
                assert chk is not None and chk.passed is True
            else:
                assert r.routeStatus != "verified", (access, answer, r.routeStatus)
                assert r.verifySource != "independent", (access, answer, r.verifySource)
                assert chk is not None and chk.passed is False, (access, answer)
    assert verified_count == 1


def print_table():
    print("\n案例 | 状态 | 原因 | 额外米 | 等待秒 | 到达C | 到达D | 复核 | 原方案 | 耗时ms")
    print("-" * 96)
    for overrides, *_ in CASES:
        oid = overrides.get("id", "O01")
        r = match(V01, make_order(oid, **overrides), DEMO)
        print(f"{oid} | {r.status} | {r.reason} | {r.extraM} | {r.waitS} | {r.arrivalC} | {r.arrivalD} | {r.routeStatus} | {r.baseValid} | {r.elapsed_ms:.3f}")


def print_matrix():
    print("\n30 组核验矩阵（access × verifier）")
    print("access | verifier | routeStatus | verifySource | 独立核验")
    print("-" * 80)
    for access in ("allowed", "mock_ok", "denied", "unknown", "unverified"):
        for answer in _ANSWER_STATES:
            provider = route_port.TableRouteProvider(order_overrides={"O01": {"access": access}})
            kw = {} if answer is None else {"verifier": _const_verifier(answer)}
            r = match(V01, make_order("O01"), provider, **kw)
            chk = get_check(r, "独立核验")
            chk_s = "None" if chk is None else str(chk.passed)
            print(f"{access} | {answer!r} | {r.routeStatus} | {r.verifySource} | {chk_s}")
    provider = route_port.TableRouteProvider(order_overrides={"O01": {"access": "allowed"}})
    verifier = _substantive_verifier(_O01_SEQ, _O01_TIMES, _O01_ARRIVAL_C, _O01_ARRIVAL_D, _RULE)
    pos = match(V01, make_order("O01"), provider, verifier=verifier)
    stale = match(make_vehicle(availableAt=30400), make_order("O01"), provider, verifier=verifier)
    print("\n正例(有独立证据):", pos.routeStatus, pos.verifySource, get_check(pos, "独立核验").passed)
    print("失效证据(时间变):", stale.routeStatus, stale.verifySource, get_check(stale, "独立核验").passed)


if __name__ == "__main__":
    test_demo_matrix()
    test_evidence()
    test_boundaries()
    test_unknown_endpoint()
    test_time_restriction_by_actual_time()
    test_reversed_endpoint()
    test_unverified_access()
    test_base_denied_marks_invalid()
    test_earliest_delivery_wait()
    test_invalid_window()
    test_override_not_by_order_id()
    test_missing_direction()
    test_missing_policy()
    test_denied_segment_evidence()
    test_unknown_segment_evidence()
    test_segment_meters_negative()
    test_segment_meters_none()
    test_free_exceeds_capacity()
    test_empty_segments_no_fallback()
    test_inverted_window_rejected()
    test_cross_day_window_accepted()
    test_override_cannot_erase_prohibition()
    test_none_vehicle()
    test_none_order()
    test_nan_order_weight()
    test_nan_vehicle_available()
    test_nan_segment_meters()
    test_nan_segment_drive()
    test_inf_latest_delivery()
    test_turn_prohibited()
    test_allowed_alone_not_verified()
    test_nan_prohibition_window()
    test_filter_cannot_erase_prohibition()
    test_filter_cannot_erase_turn()
    test_empty_order_id()
    test_empty_vehicle_id()
    test_pickup_not_string()
    test_positive_independent()
    test_stale_evidence_time()
    test_stale_evidence_rule()
    test_stale_evidence_path()
    test_verifier_bool_protocol_rejects_truthy()
    test_verification_matrix_30()
    print("PASS 张珂欣 匹配服务 11+边界+结构/通行+数值域+空表/非法窗+禁行覆盖+NaN+转向+独立核验+30组矩阵+失效证据 用例")
    print_table()
    print_matrix()