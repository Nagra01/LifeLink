"""Edge-weight calculation models for LifeLink routing modes.

All three routing modes share the exact same custom Dijkstra implementation;
only the edge-weight function changes:
  1. shortest_distance : W = D (road length in metres)
  2. fastest_delivery  : W = T = (D / 1000 / V) * 60 * F (traffic-adjusted minutes)
  3. blood_sensitive   : W = T + alpha * R + beta * S (cost-minutes, academic model)

IMPORTANT: Blood-sensitive optimisation cost is NOT an actual ETA and does NOT
measure clinical safety or blood damage. It is a configurable academic
transport-quality optimisation score.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Dict, Literal

RoutingMode = Literal["shortest_distance", "fastest_delivery", "blood_sensitive"]

# Assumed free-flow speeds (km/h) when OpenStreetMap maxspeed is absent.
# Clearly labelled as academic assumptions in docs and API responses.
DEFAULT_SPEEDS_KMPH: Dict[str, float] = {
    "motorway": 70.0,
    "motorway_link": 45.0,
    "trunk": 55.0,
    "trunk_link": 40.0,
    "primary": 45.0,
    "primary_link": 35.0,
    "secondary": 38.0,
    "secondary_link": 30.0,
    "tertiary": 30.0,
    "tertiary_link": 25.0,
    "unclassified": 24.0,
    "residential": 20.0,
    "living_street": 15.0,
    "service": 15.0,
}

# Road condition categories mapped to simulated roughness scores (0-10 scale)
ROAD_CONDITION_ROUGHNESS: Dict[str, float] = {
    "Excellent": 1.0,
    "Good": 2.5,
    "Average": 5.0,
    "Poor": 7.5,
    "Very Poor": 9.5,
}

TRAFFIC_MULTIPLIERS: Dict[str, float] = {
    "free_flow": 1.0,
    "light": 1.2,
    "moderate": 1.5,
    "heavy": 2.5,
    "severe": 4.0,
}


def roughness_to_category(roughness: float) -> str:
    if roughness <= 1.8:
        return "Excellent"
    if roughness <= 3.7:
        return "Good"
    if roughness <= 6.2:
        return "Average"
    if roughness <= 8.4:
        return "Poor"
    return "Very Poor"


def multiplier_to_traffic_label(multiplier: float) -> str:
    if multiplier <= 1.05:
        return "Free Flow"
    if multiplier <= 1.35:
        return "Light Traffic"
    if multiplier <= 1.9:
        return "Moderate Traffic"
    if multiplier <= 3.2:
        return "Heavy Traffic"
    return "Severe Congestion"


def multiplier_to_color(multiplier: float, blocked: bool = False) -> str:
    if blocked:
        return "#111827"
    if multiplier <= 1.05:
        return "#16A34A"
    if multiplier <= 1.35:
        return "#65A30D"
    if multiplier <= 1.9:
        return "#F59E0B"
    if multiplier <= 3.2:
        return "#DC2626"
    return "#7F1D1D"


@dataclass(frozen=True)
class WeightParams:
    """Configurable parameters for edge-weight evaluation."""
    mode: RoutingMode = "fastest_delivery"
    alpha_roughness: float = 1.5      # cost-minutes per roughness-exposure km
    beta_speed_breaker: float = 0.3   # cost-minutes per simulated speed breaker


def compute_base_travel_time_min(length_m: float, speed_kmph: float) -> float:
    """T_base = (D / 1000) / V * 60 (minutes)."""
    safe_speed = max(speed_kmph, 5.0)
    return (length_m / 1000.0) / safe_speed * 60.0


def compute_travel_time_min(
    length_m: float,
    speed_kmph: float,
    traffic_multiplier: float,
) -> float:
    """T = T_base * F (minutes)."""
    base = compute_base_travel_time_min(length_m, speed_kmph)
    return base * max(traffic_multiplier, 0.5)


def compute_roughness_exposure_km(length_m: float, roughness_score: float) -> float:
    """R = (length in km) * (roughness_score / 10).

    Scaling by road length ensures splitting a physical road into multiple
    graph edges does NOT artificially multiply its roughness penalty.
    """
    return (length_m / 1000.0) * (max(0.0, min(10.0, roughness_score)) / 10.0)


def compute_edge_weight(edge_attrs: dict, params: WeightParams) -> float:
    """Return non-negative edge traversal cost for the given routing mode."""
    length_m = max(0.0, float(edge_attrs.get("length_m", 0.0)))
    if params.mode == "shortest_distance":
        return length_m

    speed_kmph = float(edge_attrs.get("speed_kmph", 30.0))
    traffic_mult = float(edge_attrs.get("traffic_multiplier", 1.0))
    travel_time_min = compute_travel_time_min(length_m, speed_kmph, traffic_mult)

    if params.mode == "fastest_delivery":
        return travel_time_min

    # blood_sensitive: W = T + alpha * R + beta * S
    roughness_score = float(edge_attrs.get("roughness_score", 2.5))
    speed_breakers = max(0.0, float(edge_attrs.get("speed_breakers", 0.0)))
    roughness_exposure = compute_roughness_exposure_km(length_m, roughness_score)
    cost = (
        travel_time_min
        + max(0.0, params.alpha_roughness) * roughness_exposure
        + max(0.0, params.beta_speed_breaker) * speed_breakers
    )
    return cost
