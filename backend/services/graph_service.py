"""Graph loading, adjacency list management, and hospital access service.

Loads the locally cached Jammu road network (`data/network/jammu_graph.json`)
once at startup. Exposes our custom adjacency list to Dijkstra, Yen, and
resilience modules — never calling NetworkX shortest-path functions.
"""
from __future__ import annotations

import json
import math
from collections import defaultdict
from pathlib import Path
from typing import Dict, List, Optional, Tuple

from algorithms.dijkstra import AdjEdge, AdjacencyList

ROOT = Path(__file__).resolve().parent.parent.parent
DATA_DIR = ROOT / "data"
NET_DIR = DATA_DIR / "network"


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2.0 * r * math.asin(min(1.0, math.sqrt(a)))


class GraphService:
    """In-memory runtime store for the Jammu City directed weighted multigraph."""

    def __init__(self) -> None:
        self.nodes: Dict[str, dict] = {}
        self.adjacency: AdjacencyList = {}
        self.edges: Dict[str, AdjEdge] = {}
        self.pair_edges: Dict[Tuple[str, str], List[str]] = defaultdict(list)
        self.major_roads: List[dict] = []
        self.metadata: dict = {}
        self.hospitals_payload: dict = {}
        self.blood_bank: dict = {}
        self.hospitals_by_id: Dict[str, dict] = {}
        # Baseline simulated values saved for instant reset
        self.baseline_edge_state: Dict[str, dict] = {}
        self.manual_overrides: set[str] = set()
        self.blocked_edges: set[str] = set()
        self.blocked_reasons: Dict[str, str] = {}
        self._load()

    def _load(self) -> None:
        hosp_path = DATA_DIR / "hospitals.json"
        graph_path = NET_DIR / "jammu_graph.json"
        major_path = NET_DIR / "jammu_major_roads.json"
        meta_path = NET_DIR / "metadata.json"

        if not graph_path.exists():
            raise FileNotFoundError(
                f"Cached graph not found at {graph_path}. "
                "Run scripts/download_network.py and scripts/prepare_graph.py first."
            )

        self.hospitals_payload = json.loads(hosp_path.read_text(encoding="utf-8"))
        self.blood_bank = self.hospitals_payload["blood_bank"]
        self.hospitals_by_id = {h["id"]: h for h in self.hospitals_payload["hospitals"]}

        self.metadata = json.loads(meta_path.read_text(encoding="utf-8")) if meta_path.exists() else {}
        self.major_roads = json.loads(major_path.read_text(encoding="utf-8")) if major_path.exists() else []

        raw_graph = json.loads(graph_path.read_text(encoding="utf-8"))
        for n in raw_graph["nodes"]:
            nid = n["id"]
            self.nodes[nid] = n
            self.adjacency[nid] = []

        for e in raw_graph["edges"]:
            eid = e["edge_id"]
            attrs = {
                "edge_id": eid,
                "way_id": e["way_id"],
                "name": e["name"],
                "highway": e["highway"],
                "length_m": float(e["length_m"]),
                "speed_kmph": float(e["speed_kmph"]),
                "speed_is_osm": bool(e["speed_is_osm"]),
                "base_time_min": float(e["base_time_min"]),
                "traffic_multiplier": 1.0,
                "roughness_score": float(e["roughness_score"]),
                "speed_breakers": int(e["speed_breakers"]),
                "blocked": False,
                "oneway": bool(e["oneway"]),
                "bridge": bool(e["bridge"]),
                "roundabout": bool(e["roundabout"]),
                "geometry": e["geometry"],
            }
            adj_edge = AdjEdge(
                edge_id=eid,
                u=e["u"],
                v=e["v"],
                key=int(e["key"]),
                length_m=float(e["length_m"]),
                attrs=attrs,
            )
            self.edges[eid] = adj_edge
            self.adjacency[e["u"]].append(adj_edge)
            self.pair_edges[(e["u"], e["v"])].append(eid)
            self.baseline_edge_state[eid] = {
                "traffic_multiplier": 1.0,
                "roughness_score": float(e["roughness_score"]),
                "speed_breakers": int(e["speed_breakers"]),
                "blocked": False,
            }

    def get_source_node(self) -> str:
        return self.blood_bank["road_node_id"]

    def get_hospital(self, hospital_id: str) -> dict:
        h = self.hospitals_by_id.get(hospital_id)
        if not h:
            raise KeyError(f"Unknown hospital id: {hospital_id}")
        return h

    def get_reverse_edge_ids(self, edge_id: str) -> List[str]:
        ed = self.edges.get(edge_id)
        if not ed:
            return []
        return list(self.pair_edges.get((ed.v, ed.u), ()))

    def nearest_node(self, lat: float, lon: float) -> Tuple[str, float]:
        best_id = ""
        best_d = float("inf")
        for nid, n in self.nodes.items():
            if abs(n["lat"] - lat) > 0.015 or abs(n["lon"] - lon) > 0.018:
                continue
            d = haversine_m(lat, lon, n["lat"], n["lon"])
            if d < best_d:
                best_d = d
                best_id = nid
        if not best_id:
            for nid, n in self.nodes.items():
                d = haversine_m(lat, lon, n["lat"], n["lon"])
                if d < best_d:
                    best_d = d
                    best_id = nid
        return best_id, best_d

    def get_major_roads_state(self) -> List[dict]:
        """Return lightweight major road segments enriched with live traffic/blockage status."""
        out = []
        for item in self.major_roads:
            eid = item["edge_id"]
            ed = self.edges.get(eid)
            if not ed:
                continue
            rev_ids = self.get_reverse_edge_ids(eid)
            rev_blocked = any(self.edges[rid].attrs["blocked"] for rid in rev_ids if rid in self.edges)
            a = ed.attrs
            out.append({
                "edge_id": eid,
                "u": item["u"],
                "v": item["v"],
                "name": item["name"],
                "highway": item["highway"],
                "length_m": a["length_m"],
                "speed_kmph": a["speed_kmph"],
                "traffic_multiplier": round(a["traffic_multiplier"], 2),
                "roughness_score": round(a["roughness_score"], 2),
                "speed_breakers": a["speed_breakers"],
                "blocked": bool(a["blocked"] or rev_blocked),
                "oneway": a["oneway"],
                "manual_override": eid in self.manual_overrides,
                "coords": item["coords"],
            })
        return out

    def get_blocked_summary(self) -> List[dict]:
        items = []
        for eid in sorted(self.blocked_edges):
            ed = self.edges.get(eid)
            if not ed:
                continue
            items.append({
                "edge_id": eid,
                "u": ed.u,
                "v": ed.v,
                "name": ed.attrs["name"] or f"Unnamed {ed.attrs['highway']}",
                "highway": ed.attrs["highway"],
                "length_m": ed.length_m,
                "reason": self.blocked_reasons.get(eid, "Road closure"),
                "geometry": ed.attrs["geometry"],
            })
        return items

    def reset_edge_to_baseline(self, edge_id: str, bidirectional: bool = True) -> None:
        targets = [edge_id]
        if bidirectional:
            targets.extend(self.get_reverse_edge_ids(edge_id))
        for tid in targets:
            ed = self.edges.get(tid)
            base = self.baseline_edge_state.get(tid)
            if ed and base:
                ed.attrs["traffic_multiplier"] = base["traffic_multiplier"]
                ed.attrs["roughness_score"] = base["roughness_score"]
                ed.attrs["speed_breakers"] = base["speed_breakers"]
                ed.attrs["blocked"] = False
                self.manual_overrides.discard(tid)
                self.blocked_edges.discard(tid)
                self.blocked_reasons.pop(tid, None)
