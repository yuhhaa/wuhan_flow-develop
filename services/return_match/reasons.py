"""WF-TEAM-1.0 · 匹配原因码与四态映射。"""
from __future__ import annotations

EXCESS_KG = "EXCESS_KG"
EXCESS_M3 = "EXCESS_M3"
CLASS = "CLASS"
ENERGY = "ENERGY"
PICKUP_LATE = "PICKUP_LATE"
DELIVERY_LATE = "DELIVERY_LATE"
POLICY = "POLICY"
EXTRA_DISTANCE = "EXTRA_DISTANCE"
ACCESS_UNKNOWN = "ACCESS_UNKNOWN"
WAIT_300 = "WAIT_300"
MISSING_DATA = "MISSING_DATA"
ROUTE_ERROR = "ROUTE_ERROR"
INPUT_INVALID = "INPUT_INVALID"
FIT = "FIT"


def status_for(reason: str) -> str:
    if reason == FIT:
        return "yes"
    if reason == WAIT_300:
        return "conditional"
    if reason in (ACCESS_UNKNOWN, MISSING_DATA, ROUTE_ERROR, INPUT_INVALID):
        return "unknown"
    return "no"