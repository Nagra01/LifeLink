"""Simulated traffic scenario and manual road-condition service.

Supports 10 deterministic scenarios clearly labelled as simulated.
Manual edge overrides remain active until explicitly reset.
"""
from __future__ import annotations

import math
import random
from typing import Dict, List, Optional

from services.graph_service import GraphService

SCENARIO_DESCRIPTIONS: Dict[str, dict] = {
    "normal": {
        "label": "Normal Traffic",
        "description": "Balanced daytime city flow across Jammu main corridors.",
    },
    "morning_rush": {
        "label": "Morning Rush Hour",
        "description": "Heavy congestion near Bakshi Nagar, Rehari, Amphalla, and Shalamar.",
    },
    "afternoon": {
        "label": "Afternoon Traffic",
        "description": "Moderate city traffic with lighter movement along bypass corridors.",
    },
    "evening_rush": {
        "label": "Evening Rush Hour",
        "description": "Peak congestion across Gandhi Nagar, Trikuta Nagar, Narwal, and Satwari.",
    },
    "night": {
        "label": "Night Traffic",
        "description": "Free-flowing roads city-wide with minimal congestion.",
    },
    "heavy_rainfall": {
        "label": "Heavy Rainfall Scenario",
        "description": "Reduced effective speeds and elevated congestion city-wide.",
    },
    "road_construction": {
        "label": "Road Construction Scenario",
        "description": "Simulated construction bottlenecks along key arterial links.",
    },
    "accident": {
        "label": "Accident Scenario",
        "description": "Severe localized slowdown around central corridor intersections.",
    },
    "random": {
        "label": "Random Traffic Simulation",
        "description": "Seeded geographically coherent variation across road segments.",
    },
    "custom": {
        "label": "Custom Traffic Scenario",
        "description": "User-modified road conditions preserved via manual overrides.",
    },
}

# Approximate focal zones in Jammu (lat, lon, radius_deg, multiplier_boost)
HOTSPOTS = {
    "morning_rush": [
        (32.735, 74.855, 0.015, 2.5),  # Bakshi Nagar / Maheshpura
        (32.743, 74.863, 0.012, 2.4),  # Rehari / Amphalla
        (32.733, 74.862, 0.010, 2.6),  # Shalamar
    ],
    "evening_rush": [
        (32.705, 74.860, 0.016, 2.6),  # Gandhi Nagar
        (32.700, 74.885, 0.018, 2.5),  # Trikuta Nagar / Narwal
        (32.685, 74.845, 0.015, 2.3),  # Satwari
        (32.733, 74.860, 0.012, 2.2),  # Jewel / Shalamar
    ],
    "road_construction": [
        (32.718, 74.862, 0.010, 3.2),  # Canal/Tawi bridge approach
        (32.742, 74.872, 0.010, 2.9),  # Amphalla-Sidhra approach
    ],
    "accident": [
        (32.725, 74.858, 0.009, 3.8),  # Central Jammu corridor incident
    ],
}


def _edge_midpoint(geom: List[List[float]]) -> tuple[float, float]:
    if not geom:
        return (32.72, 74.86)
    mid = geom[len(geom) // 2]
    return float(mid[0]), float(mid[1])


class TrafficService:
    def __init__(self, graph: GraphService) -> None:
        self.graph = graph
        self.active_scenario: str = "normal"
        self.seed: int = 42
        self.auto_paused: bool = False
        self.apply_scenario("normal", seed=42, preserve_manual=False)

    def list_scenarios(self) -> List[dict]:
        return [{"id": k, **v} for k, v in SCENARIO_DESCRIPTIONS.items()]

    def apply_scenario(
        self,
        scenario: str,
        seed: int = 42,
        preserve_manual: bool = True,
    ) -> dict:
        if scenario not in SCENARIO_DESCRIPTIONS:
            raise ValueError(f"Unknown traffic scenario: {scenario}")
        self.active_scenario = scenario
        self.seed = seed

        if scenario == "custom":
            return self.get_status()

        rng = random.Random(seed + hash(scenario) % 10000)
        hotspots = HOTSPOTS.get(scenario, [])

        for eid, ed in self.graph.edges.items():
            if preserve_manual and eid in self.graph.manual_overrides:
                continue
            hw = ed.attrs["highway"].replace("_link", "")
            lat, lon = _edge_midpoint(ed.attrs["geometry"])

            if scenario == "night":
                mult = 1.0 if rng.random() < 0.85 else 1.2
            elif scenario == "normal":
                if hw in ("primary", "secondary"):
                    mult = rng.choice([1.0, 1.2, 1.2, 1.5])
                else:
                    mult = rng.choice([1.0, 1.0, 1.2])
            elif scenario == "afternoon":
                if hw in ("primary", "secondary", "trunk"):
                    mult = rng.choice([1.2, 1.5, 1.5])
                else:
                    mult = rng.choice([1.0, 1.2])
            elif scenario == "heavy_rainfall":
                base = 1.5 if hw in ("primary", "secondary", "trunk") else 1.2
                mult = base + rng.choice([0.0, 0.3, 0.7, 1.0])
            elif scenario == "random":
                # Smooth spatial wave so congestion clusters geographically
                wave = (math.sin(lat * 190.0 + seed) + math.cos(lon * 190.0 - seed)) * 0.5
                if wave > 0.45:
                    mult = rng.choice([2.5, 4.0])
                elif wave > 0.0:
                    mult = rng.choice([1.5, 2.5])
                elif wave > -0.4:
                    mult = 1.2
                else:
                    mult = 1.0
            else:
                # Hotspot-driven scenarios
                mult = 1.2 if hw in ("primary", "secondary") else 1.0
                for hlat, hlon, radius, boost in hotspots:
                    d = math.hypot(lat - hlat, lon - hlon)
                    if d < radius:
                        factor = 1.0 - (d / radius)
                        candidate = 1.0 + (boost - 1.0) * (0.45 + 0.55 * factor)
                        mult = max(mult, candidate)
                # Quantize cleanly to standard levels
                if mult >= 3.3:
                    mult = 4.0
                elif mult >= 2.0:
                    mult = 2.5
                elif mult >= 1.35:
                    mult = 1.5
                elif mult >= 1.1:
                    mult = 1.2
                else:
                    mult = 1.0

            ed.attrs["traffic_multiplier"] = round(mult, 2)

        return self.get_status()

    def update_edge(
        self,
        edge_id: str,
        traffic_multiplier: Optional[float] = None,
        roughness_score: Optional[float] = None,
        speed_breakers: Optional[int] = None,
        blocked: Optional[bool] = None,
        bidirectional: bool = True,
    ) -> dict:
        if edge_id not in self.graph.edges:
            raise KeyError(f"Unknown edge_id: {edge_id}")

        targets = [edge_id]
        if bidirectional:
            targets.extend(self.graph.get_reverse_edge_ids(edge_id))

        for tid in targets:
            ed = self.graph.edges[tid]
            if traffic_multiplier is not None:
                ed.attrs["traffic_multiplier"] = round(float(traffic_multiplier), 2)
            if roughness_score is not None:
                ed.attrs["roughness_score"] = round(float(roughness_score), 2)
            if speed_breakers is not None:
                ed.attrs["speed_breakers"] = int(speed_breakers)
            if blocked is not None:
                ed.attrs["blocked"] = bool(blocked)
                if blocked:
                    self.graph.blocked_edges.add(tid)
                    self.graph.blocked_reasons[tid] = "Manual road closure"
                else:
                    self.graph.blocked_edges.discard(tid)
                    self.graph.blocked_reasons.pop(tid, None)
            self.graph.manual_overrides.add(tid)

        return {
            "updated_edge_ids": targets,
            "edge": self._edge_info(edge_id),
            "blocked_count": len(self.graph.blocked_edges),
        }

    def block_road(self, edge_id: str, bidirectional: bool = True, reason: str = "Manual road blockage") -> dict:
        if edge_id not in self.graph.edges:
            raise KeyError(f"Unknown edge_id: {edge_id}")
        targets = [edge_id]
        if bidirectional:
            targets.extend(self.graph.get_reverse_edge_ids(edge_id))
        for tid in targets:
            self.graph.edges[tid].attrs["blocked"] = True
            self.graph.blocked_edges.add(tid)
            self.graph.blocked_reasons[tid] = reason
            self.graph.manual_overrides.add(tid)
        return {
            "blocked_edge_ids": targets,
            "blocked_count": len(self.graph.blocked_edges),
            "reason": reason,
        }

    def unblock_road(self, edge_id: str, bidirectional: bool = True) -> dict:
        if edge_id not in self.graph.edges:
            raise KeyError(f"Unknown edge_id: {edge_id}")
        targets = [edge_id]
        if bidirectional:
            targets.extend(self.graph.get_reverse_edge_ids(edge_id))
        for tid in targets:
            self.graph.edges[tid].attrs["blocked"] = False
            self.graph.blocked_edges.discard(tid)
            self.graph.blocked_reasons.pop(tid, None)
            self.graph.manual_overrides.discard(tid)
        return {
            "unblocked_edge_ids": targets,
            "blocked_count": len(self.graph.blocked_edges),
        }

    def reset_all(self, clear_blockages: bool = True) -> dict:
        for eid, ed in self.graph.edges.items():
            base = self.graph.baseline_edge_state[eid]
            ed.attrs["roughness_score"] = base["roughness_score"]
            ed.attrs["speed_breakers"] = base["speed_breakers"]
            ed.attrs["traffic_multiplier"] = 1.0
            if clear_blockages:
                ed.attrs["blocked"] = False
        self.graph.manual_overrides.clear()
        if clear_blockages:
            self.graph.blocked_edges.clear()
            self.graph.blocked_reasons.clear()
        self.active_scenario = "normal"
        self.apply_scenario("normal", seed=self.seed, preserve_manual=False)
        return self.get_status()

    def _edge_info(self, edge_id: str) -> dict:
        ed = self.graph.edges[edge_id]
        a = ed.attrs
        return {
            "edge_id": edge_id,
            "name": a["name"] or f"Unnamed {a['highway']}",
            "highway": a["highway"],
            "length_m": a["length_m"],
            "speed_kmph": a["speed_kmph"],
            "traffic_multiplier": a["traffic_multiplier"],
            "roughness_score": a["roughness_score"],
            "speed_breakers": a["speed_breakers"],
            "blocked": a["blocked"],
            "oneway": a["oneway"],
        }

    def get_status(self) -> dict:
        return {
            "scenario": self.active_scenario,
            "scenario_label": SCENARIO_DESCRIPTIONS[self.active_scenario]["label"],
            "seed": self.seed,
            "simulated": True,
            "manual_override_count": len(self.graph.manual_overrides),
            "blocked_count": len(self.graph.blocked_edges),
            "auto_paused": self.auto_paused,
        }
