"""FastAPI Pydantic schemas for LifeLink."""
from __future__ import annotations

from typing import Dict, List, Literal, Optional
from pydantic import BaseModel, Field

RoutingMode = Literal["shortest_distance", "fastest_delivery", "blood_sensitive"]
BloodGroup = Literal["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]
Priority = Literal["routine", "emergency"]

TrafficScenarioName = Literal[
    "normal",
    "morning_rush",
    "afternoon",
    "evening_rush",
    "night",
    "heavy_rainfall",
    "road_construction",
    "accident",
    "random",
    "custom",
]


class GPSOrigin(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)


class LiveTrafficRequest(BaseModel):
    edge_ids: List[str] = Field(min_length=1, max_length=1000)


class DispatchOptions(BaseModel):
    supplier_id: str = "B01"
    origin: Optional[GPSOrigin] = None
    traffic_id: Optional[str] = None


class RouteRequest(DispatchOptions):
    hospital_id: str = Field(..., description="Destination hospital code (e.g., H01)")
    mode: RoutingMode = "fastest_delivery"
    alpha_roughness: float = Field(1.5, ge=0.0, le=20.0)
    beta_speed_breaker: float = Field(0.3, ge=0.0, le=10.0)
    deadline_min: Optional[float] = Field(None, ge=1.0, le=240.0)
    k_alternatives: int = Field(3, ge=1, le=5)


class RerouteRequest(BaseModel):
    traffic_id: Optional[str] = None
    gps: bool = False
    hospital_id: str
    current_lat: float = Field(ge=-90, le=90)
    current_lon: float = Field(ge=-180, le=180)
    current_edge_id: Optional[str] = None
    mode: RoutingMode = "fastest_delivery"
    alpha_roughness: float = Field(1.5, ge=0.0, le=20.0)
    beta_speed_breaker: float = Field(0.3, ge=0.0, le=10.0)
    deadline_remaining_min: Optional[float] = Field(None, ge=0.0, le=240.0)


class TrafficScenarioRequest(BaseModel):
    scenario: TrafficScenarioName
    seed: int = 42


class EdgeUpdateRequest(BaseModel):
    edge_id: str
    traffic_multiplier: Optional[float] = Field(None, ge=1.0, le=6.0)
    roughness_score: Optional[float] = Field(None, ge=0.0, le=10.0)
    speed_breakers: Optional[int] = Field(None, ge=0, le=12)
    blocked: Optional[bool] = None
    bidirectional: bool = True


class RoadBlockRequest(BaseModel):
    edge_id: str
    bidirectional: bool = True
    reason: str = "Manual road blockage"


class ResilienceRequest(BaseModel):
    hospital_id: str
    mode: RoutingMode = "fastest_delivery"
    alpha_roughness: float = Field(1.5, ge=0.0, le=20.0)
    beta_speed_breaker: float = Field(0.3, ge=0.0, le=10.0)
    max_segments: int = Field(12, ge=3, le=25)
    bidirectional: bool = True


class InventoryUpdateRequest(BaseModel):
    facility_id: str = "B01"
    groups: Dict[BloodGroup, int]
    low_stock_threshold: Optional[int] = Field(None, ge=0, le=100)


class DeliveryStartRequest(DispatchOptions):
    hospital_id: str
    blood_group: BloodGroup
    units: int = Field(..., ge=1, le=50)
    priority: Priority = "emergency"
    deadline_min: float = Field(..., ge=1.0, le=240.0)
    mode: RoutingMode = "fastest_delivery"
    alpha_roughness: float = Field(1.5, ge=0.0, le=20.0)
    beta_speed_breaker: float = Field(0.3, ge=0.0, le=10.0)
    route_index: int = Field(0, ge=0, le=4)


class DeliveryActionRequest(BaseModel):
    delivery_id: str
    reason: Optional[str] = None
    elapsed_sim_min: Optional[float] = None
    reroute_count: Optional[int] = None


class AlgorithmTraceRequest(BaseModel):
    mode: Literal["educational", "jammu"] = "educational"
    hospital_id: str = "H03"
    routing_mode: RoutingMode = "fastest_delivery"
    source: str = "S"
    target: str = "T"
    blocked_edge_ids: List[str] = Field(default_factory=list)
    alpha_roughness: float = Field(1.5, ge=0.0, le=20.0)
    beta_speed_breaker: float = Field(0.3, ge=0.0, le=10.0)
    max_steps: int = Field(220, ge=20, le=800)


class CompareAllRequest(BaseModel):
    alpha_roughness: float = Field(1.5, ge=0.0, le=20.0)
    beta_speed_breaker: float = Field(0.3, ge=0.0, le=10.0)
    deadline_min: float = Field(20.0, ge=1.0, le=240.0)
    runs_per_metric: int = Field(3, ge=1, le=7)
