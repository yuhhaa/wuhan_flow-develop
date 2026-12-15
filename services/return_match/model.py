"""WF-TEAM-1.0 · 匹配服务输入输出模型（synthetic 演示数据）

字段与单位遵循《字段字典》与 contracts.ts：
  时间：Asia/Shanghai 本地午夜起秒；距离 m；质量 kg；体积 m³。
"""
from __future__ import annotations
from dataclasses import dataclass, asdict
from typing import Optional, Any, Tuple

STATUS_YES = "yes"
STATUS_CONDITIONAL = "conditional"
STATUS_NO = "no"
STATUS_UNKNOWN = "unknown"


@dataclass(frozen=True)
class Order:
    source_type: str
    id: str
    pickup: str
    delivery: str
    weightKg: float
    volumeM3: float
    earliestPickup: int
    latestPickup: int
    earliestDelivery: int
    latestDelivery: int
    pickupServiceS: int
    dropServiceS: int
    requiredClass: str
    requiredEnergy: str


@dataclass(frozen=True)
class Vehicle:
    source_type: str
    id: str
    vehicleClass: str
    energy: str
    capacityKg: float
    capacityM3: float
    freeKg: float
    freeM3: float
    availableAt: int
    origin: str
    depot: str
    maxExtraM: int


@dataclass(frozen=True)
class ThresholdCheck:
    name: str
    actual: Any
    threshold: Any
    passed: bool
    basis: str
    op: str = "≤"


@dataclass(frozen=True)
class LegRecord:
    """一段有向行程记录：区分原路/插单路，保留距离、规则依据、结构合法与通行允许。"""
    label: str
    kind: str
    origin: str
    destination: str
    request_s: int
    arrive_s: Any
    drive_s: Any
    meters: Any
    access: str
    basis: str
    valid: bool
    passable: bool


@dataclass(frozen=True)
class MatchResult:
    source_type: str
    id: str
    vehicleId: str
    orderId: str
    before: str
    after: Optional[str]
    status: str
    reason: str
    extraM: int
    waitS: int
    arrivalC: int
    arrivalD: int
    access: str
    replaces: Optional[str]
    evidence: Tuple[ThresholdCheck, ...] = ()
    elapsed_ms: float = 0.0
    segments: Tuple[LegRecord, ...] = ()
    addedDriveS: int = 0
    routeStatus: str = "unknown"
    baseValid: bool = True
    verifySource: str = "self-check(mock)"

    def to_dict(self) -> dict:
        return asdict(self)

    def to_contract(self) -> dict:
        """只含 contracts.ts / verify.py 要求的 14 个字段，供 verify.py 校验。"""
        return {
            "source_type": self.source_type,
            "id": self.id,
            "vehicleId": self.vehicleId,
            "orderId": self.orderId,
            "before": self.before,
            "after": self.after,
            "status": self.status,
            "reason": self.reason,
            "extraM": self.extraM,
            "waitS": self.waitS,
            "arrivalC": self.arrivalC,
            "arrivalD": self.arrivalD,
            "access": self.access,
            "replaces": self.replaces,
        }