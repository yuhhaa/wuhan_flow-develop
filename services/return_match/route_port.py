"""WF-TEAM-1.0 · 路由端口（route_provider）。"""
from __future__ import annotations
import math
from dataclasses import dataclass
from typing import Protocol, Any

ACCESS_OK = "mock_ok"
ACCESS_ALLOWED = "allowed"
ACCESS_DENIED = "denied"
ACCESS_UNKNOWN = "unknown"
ALLOWED_ACCESS = frozenset({ACCESS_OK, ACCESS_ALLOWED, ACCESS_DENIED, ACCESS_UNKNOWN})
PASSABLE = frozenset({ACCESS_OK, ACCESS_ALLOWED})


@dataclass(frozen=True)
class Segment:
    origin: str
    destination: str
    meters: int
    drive_s: int
    access: str
    basis: str = ""


class RouteProvider(Protocol):
    def segment(self, origin: str, destination: str, vehicle: Any, order: Any,
                current_s: int, prev: Any = None) -> Segment: ...


DEMO_SEGMENTS = {
    ("A", "B"): (12000, 1200),
    ("B", "A"): (12000, 1200),
    ("A", "C"): (9000, 900),
    ("B", "C"): (3000, 360),
    ("C", "D"): (5000, 600),
    ("D", "A"): (7000, 840),
}


def _finite_num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


class TableRouteProvider:
    """segments=None 用演示走廊；segments={} 显式空表（不回填）。

    prohibitions: [(from,to,start,end), ...] [start,end) 内禁止占用；start/end 须有限且 start<end。
    turns: [(prev_from,prev_to,from,to), ...] 前一边→当前边 禁转。
    segment_filter: 仅供故障注入；不得抹掉禁行/禁转等硬限制。
    """

    def __init__(self, segments=None, prohibitions=None, order_overrides=None,
                 segment_filter=None, turns=None):
        self.segments = dict(DEMO_SEGMENTS if segments is None else segments)
        self.prohibitions = []
        for frm, to, start, end in (prohibitions or []):
            if not (_finite_num(start) and _finite_num(end)) or start >= end:
                raise ValueError(f"非法禁行窗 {frm}→{to} [{start},{end})：须为有限且起点<终点")
            self.prohibitions.append((frm, to, start, end))
        self.order_overrides = dict(order_overrides or {})
        self.segment_filter = segment_filter
        self.turns = set(turns or [])

    def _is_prohibited(self, frm, to, enter_s, drive_s):
        leave_s = enter_s + drive_s
        for a, b, start, end in self.prohibitions:
            if (a, b) == (frm, to) and enter_s < end and leave_s > start:
                return True
        return False

    def _turn_denied(self, prev, origin, destination):
        if not prev:
            return False
        return (prev[0], prev[1], origin, destination) in self.turns

    def segment(self, origin, destination, vehicle, order, current_s, prev=None):
        key = (origin, destination)
        if key not in self.segments:
            raise ValueError(f"演示走廊没有路段 {origin}→{destination}")
        meters, drive_s = self.segments[key]
        hard_denied = False
        if self._is_prohibited(origin, destination, current_s, drive_s):
            access, basis, hard_denied = ACCESS_DENIED, "禁行窗", True
        elif self._turn_denied(prev, origin, destination):
            access, basis, hard_denied = ACCESS_DENIED, "禁转", True
        else:
            access, basis = ACCESS_OK, "无禁行窗"
        ov = self.order_overrides.get(order.id, {})
        if "meters" in ov:
            meters = ov["meters"].get(key, meters)
        if "access" in ov and basis == "无禁行窗":
            access, basis = ov["access"], "订单覆盖"
        seg = Segment(origin, destination, meters, drive_s, access, basis)
        if self.segment_filter is not None:
            seg = self.segment_filter(seg, origin, destination, order, current_s)
        if hard_denied and seg.access != ACCESS_DENIED:
            seg = Segment(seg.origin, seg.destination, seg.meters, seg.drive_s, ACCESS_DENIED, basis)
        return seg


def demo_provider(order_overrides=None):
    return TableRouteProvider(order_overrides=order_overrides or {})