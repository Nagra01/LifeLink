"""Core routing service connecting custom Dijkstra, Yen's algorithm,
resilience analysis, deadline checks, and dynamic mid-edge rerouting.
"""
from __future__ import annotations

import math
from typing import Dict, List, Optional, Tuple

from algorithms.dijkstra import AdjEdge, DijkstraResult, run_dijkstra
from algorithms.edge_weights import (
    RoutingMode,
    WeightParams,
    compute_edge_weight,
    compute_roughness_exposure_km,
    compute_travel_time_min,
    multiplier_to_traffic_label,
    roughness_to_category,
)
from algorithms.resilience import analyse_route_resilience
from algorithms.yen import compute_overlap_with_primary, find_k_shortest_paths
from services.graph_service import GraphService, haversine_m


def _stitch_geometry(edges: List[AdjEdge]) -> List[List[float]]:
    coords: List[List[float]] = []
    for e in edges:
        geom = e.attrs.get("geometry", [])
        for pt in geom:
            if not coords or coords[-1][0] != pt[0] or coords[-1][1] != pt[1]:
                coords.append([pt[0], pt[1]])
    return coords


def _major_road_names(edges: List[AdjEdge], limit: int = 4) -> List[str]:
    totals: Dict[str, float] = {}
    for e in edges:
        name = (e.attrs.get("name") or "").strip()
        if not name:
            continue
        totals[name] = totals.get(name, 0.0) + e.length_m
    ranked = sorted(totals.items(), key=lambda kv: kv[1], reverse=True)
    return [name for name, _ in ranked[:limit]]


def _bearing_deg(p1: List[float], p2: List[float]) -> float:
    lat1, lon1 = math.radians(p1[0]), math.radians(p1[1])
    lat2, lon2 = math.radians(p2[0]), math.radians(p2[1])
    dlon = lon2 - lon1
    x = math.sin(dlon) * math.cos(lat2)
    y = math.cos(lat1) * math.sin(lat2) - math.sin(lat1) * math.cos(lat2) * math.cos(dlon)
    return (math.degrees(math.atan2(x, y)) + 360.0) % 360.0


def _turn_label(delta_deg: float, roundabout: bool = False) -> str:
    if roundabout:
        return "Take roundabout exit"
    if delta_deg > 180:
        delta_deg -= 360
    if delta_deg < -180:
        delta_deg += 360
    ad = abs(delta_deg)
    if ad < 28:
        return "Continue straight"
    if 28 <= ad < 65:
        return "Keep right" if delta_deg > 0 else "Keep left"
    if 65 <= ad < 135:
        return "Turn right" if delta_deg > 0 else "Turn left"
    return "Make a U-turn"


def build_turn_instructions(edges: List[AdjEdge]) -> List[dict]:
    """Generate realistic navigation steps from road geometry and OSM names."""
    if not edges:
        return []
    steps: List[dict] = []
    cum_dist = 0.0
    prev_bearing: Optional[float] = None

    for idx, e in enumerate(edges):
        name = (e.attrs.get("name") or "").strip() or f"{e.attrs.get('highway', 'road').replace('_', ' ').title()} road"
        geom = e.attrs.get("geometry", [])
        if len(geom) >= 2:
            start_b = _bearing_deg(geom[0], geom[min(1, len(geom) - 1)])
            end_b = _bearing_deg(geom[max(0, len(geom) - 2)], geom[-1])
        else:
            start_b, end_b = 0.0, 0.0

        is_rb = bool(e.attrs.get("roundabout", False))
        if idx == 0:
            action = f"Head onto {name}"
        elif steps and steps[-1]["road_name"] == name and not is_rb:
            steps[-1]["distance_m"] = round(steps[-1]["distance_m"] + e.length_m, 1)
            prev_bearing = end_b
            cum_dist += e.length_m
            continue
        else:
            diff = start_b - (prev_bearing if prev_bearing is not None else start_b)
            turn = _turn_label(diff, roundabout=is_rb)
            action = f"{turn} onto {name}"

        steps.append({
            "index": len(steps),
            "at_distance_m": round(cum_dist, 1),
            "distance_m": round(e.length_m, 1),
            "road_name": name,
            "action": action,
            "highway": e.attrs.get("highway", "road"),
        })
        prev_bearing = end_b
        cum_dist += e.length_m

    steps.append({
        "index": len(steps),
        "at_distance_m": round(cum_dist, 1),
        "distance_m": 0.0,
        "road_name": "Destination",
        "action": "You have arrived at the destination hospital",
        "highway": "destination",
    })
    return steps


def evaluate_deadline(eta_min: float, deadline_min: Optional[float]) -> dict:
    if deadline_min is None:
        return {"deadline_min": None, "buffer_min": None, "status": "UNSPECIFIED"}
    buf = round(deadline_min - eta_min, 2)
    if buf > 5.0:
        status = "ON TRACK"
    elif buf >= 0.0:
        status = "AT RISK"
    else:
        status = "DELAYED"
    return {
        "deadline_min": round(deadline_min, 2),
        "buffer_min": buf,
        "status": status,
    }


class RoutingService:
    def __init__(self, graph: GraphService) -> None:
        self.graph = graph

    def _edge_time_fn(self, edge: AdjEdge) -> float:
        return compute_travel_time_min(
            edge.length_m,
            edge.attrs["speed_kmph"],
            edge.attrs["traffic_multiplier"],
        )

    def _make_weight_fn(self, params: WeightParams):
        return lambda edge: compute_edge_weight(edge.attrs, params)

    def _serialize_route(
        self,
        res: DijkstraResult,
        params: WeightParams,
        route_index: int = 0,
        deadline_min: Optional[float] = None,
        fastest_eta_min: Optional[float] = None,
        overlap_pct: Optional[float] = None,
    ) -> dict:
        edges = res.edges
        total_dist_m = sum(e.length_m for e in edges)
        total_time_min = sum(self._edge_time_fn(e) for e in edges)
        total_roughness_exp = sum(
            compute_roughness_exposure_km(e.length_m, e.attrs["roughness_score"]) for e in edges
        )
        avg_roughness = (
            (total_roughness_exp / (total_dist_m / 1000.0) * 10.0) if total_dist_m > 0 else 0.0
        )
        total_breakers = sum(int(e.attrs["speed_breakers"]) for e in edges)
        # Combined academic optimisation cost evaluated consistently across modes
        combined_cost = (
            total_time_min
            + params.alpha_roughness * total_roughness_exp
            + params.beta_speed_breaker * total_breakers
        )
        weighted_mult = (
            sum(e.attrs["traffic_multiplier"] * e.length_m for e in edges) / total_dist_m
            if total_dist_m > 0
            else 1.0
        )

        # Per-edge segments for coloured traffic rendering & live vehicle speeds
        segments = []
        cum_d = 0.0
        cum_t = 0.0
        for e in edges:
            t_min = self._edge_time_fn(e)
            cum_d += e.length_m
            cum_t += t_min
            segments.append({
                "edge_id": e.edge_id,
                "name": e.attrs["name"] or f"Unnamed {e.attrs['highway']}",
                "highway": e.attrs["highway"],
                "length_m": round(e.length_m, 2),
                "speed_kmph": e.attrs["speed_kmph"],
                "traffic_multiplier": round(e.attrs["traffic_multiplier"], 2),
                "live": e.attrs.get("live", False),
                "traffic_label": multiplier_to_traffic_label(e.attrs["traffic_multiplier"]),
                "travel_time_min": round(t_min, 4),
                "roughness_score": round(e.attrs["roughness_score"], 2),
                "speed_breakers": int(e.attrs["speed_breakers"]),
                "blocked": bool(e.attrs["blocked"]),
                "oneway": bool(e.attrs["oneway"]),
                "geometry": e.attrs["geometry"],
                "cum_dist_m": round(cum_d, 2),
                "cum_time_min": round(cum_t, 4),
            })

        return {
            "route_index": route_index,
            "mode": params.mode,
            "reachable": True,
            "source_node": res.source,
            "target_node": res.target,
            "nodes": res.nodes,
            "edge_ids": res.edge_ids,
            "major_roads": _major_road_names(edges),
            "geometry": _stitch_geometry(edges),
            "segments": segments,
            "instructions": build_turn_instructions(edges),
            "distance_m": round(total_dist_m, 1),
            "distance_km": round(total_dist_m / 1000.0, 2),
            "eta_min": round(total_time_min, 2),
            "avg_traffic_multiplier": round(weighted_mult, 2),
            "traffic_label": multiplier_to_traffic_label(weighted_mult),
            "roughness_exposure_km": round(total_roughness_exp, 3),
            "avg_roughness": round(avg_roughness, 2),
            "road_condition": roughness_to_category(avg_roughness),
            "speed_breakers": total_breakers,
            "objective_cost": round(res.total_cost, 3),
            "combined_cost": round(combined_cost, 3),
            "alpha_roughness": params.alpha_roughness,
            "beta_speed_breaker": params.beta_speed_breaker,
            "deadline": evaluate_deadline(total_time_min, deadline_min),
            "extra_time_vs_fastest_min": (
                round(total_time_min - fastest_eta_min, 2) if fastest_eta_min is not None else 0.0
            ),
            "overlap_pct": round(overlap_pct, 1) if overlap_pct is not None else None,
            "metrics": {
                "settled_nodes": res.settled_nodes,
                "explored_edges": res.explored_edges,
                "relaxations": res.relaxations,
                "pq_inserts": res.pq_inserts,
                "pq_pops": res.pq_pops,
                "pq_stale_skips": res.pq_stale_skips,
                "execution_time_ms": round(res.execution_time_ms, 3),
            },
        }

    def calculate_routes(
        self,
        hospital_id: str,
        mode: RoutingMode = "fastest_delivery",
        alpha_roughness: float = 1.5,
        beta_speed_breaker: float = 0.3,
        deadline_min: Optional[float] = None,
        k_alternatives: int = 3,
        origin_node: Optional[str] = None,
    ) -> dict:
        hospital = self.graph.get_hospital(hospital_id)
        source = origin_node or self.graph.get_source_node()
        target = hospital["road_node_id"]
        params = WeightParams(
            mode=mode,
            alpha_roughness=alpha_roughness,
            beta_speed_breaker=beta_speed_breaker,
        )
        weight_fn = self._make_weight_fn(params)

        paths, diversity_filtered = find_k_shortest_paths(
            self.graph.adjacency,
            source,
            target,
            weight_fn=weight_fn,
            k=k_alternatives,
            blocked_edges=self.graph.blocked_edges,
            time_fn=self._edge_time_fn,
        )

        if not paths:
            return {
                "hospital": hospital,
                "blood_bank": self.graph.blood_bank,
                "mode": mode,
                "reachable": False,
                "routes": [],
                "diversity_filtered": False,
                "deadline_advisory": None,
                "message": f"No open road route connects the selected origin to {hospital['name']}. Some access roads may be blocked.",
            }

        # Check fastest route for deadline comparison and trade-off advisory
        fastest_params = WeightParams(
            mode="fastest_delivery",
            alpha_roughness=alpha_roughness,
            beta_speed_breaker=beta_speed_breaker,
        )
        fastest_res = run_dijkstra(
            self.graph.adjacency,
            source,
            target,
            weight_fn=self._make_weight_fn(fastest_params),
            blocked_edges=self.graph.blocked_edges,
            time_fn=self._edge_time_fn,
        )
        fastest_eta = fastest_res.total_travel_time_min if fastest_res.reachable else None

        primary = paths[0]
        serialized = []
        for idx, p in enumerate(paths):
            ov = None if idx == 0 else compute_overlap_with_primary(primary, p) * 100.0
            serialized.append(
                self._serialize_route(
                    p,
                    params,
                    route_index=idx,
                    deadline_min=deadline_min,
                    fastest_eta_min=fastest_eta,
                    overlap_pct=ov,
                )
            )

        # Emergency deadline advisory when blood-sensitive route misses deadline
        advisory = None
        if deadline_min is not None and serialized:
            sel = serialized[0]
            if mode == "blood_sensitive" and sel["eta_min"] > deadline_min and fastest_res.reachable:
                f_eta = round(fastest_res.total_travel_time_min, 2)
                if f_eta <= deadline_min:
                    advisory = {
                        "type": "switch_to_fastest",
                        "message": (
                            f"Blood-Sensitive route ({sel['eta_min']} min) exceeds the {deadline_min} min deadline. "
                            f"Fastest Delivery meets it in {f_eta} min (saves {round(sel['eta_min'] - f_eta, 2)} min)."
                        ),
                        "fastest_eta_min": f_eta,
                        "time_saved_min": round(sel["eta_min"] - f_eta, 2),
                    }
                else:
                    advisory = {
                        "type": "deadline_impossible",
                        "message": (
                            f"Even the fastest available route ({f_eta} min) exceeds the {deadline_min} min deadline "
                            f"by {round(f_eta - deadline_min, 2)} min."
                        ),
                        "fastest_eta_min": f_eta,
                        "delay_min": round(f_eta - deadline_min, 2),
                    }
            elif sel["eta_min"] > deadline_min:
                advisory = {
                    "type": "deadline_impossible",
                    "message": (
                        f"Estimated travel time ({sel['eta_min']} min) exceeds the {deadline_min} min deadline "
                        f"by {round(sel['eta_min'] - deadline_min, 2)} min."
                    ),
                    "fastest_eta_min": round(fastest_eta, 2) if fastest_eta is not None else sel["eta_min"],
                    "delay_min": round(sel["eta_min"] - deadline_min, 2),
                }

        return {
            "hospital": hospital,
            "blood_bank": self.graph.blood_bank,
            "mode": mode,
            "reachable": True,
            "routes": serialized,
            "diversity_filtered": diversity_filtered,
            "deadline_advisory": advisory,
            "blocked_edge_count": len(self.graph.blocked_edges),
        }

    def compare_modes(
        self,
        hospital_id: str,
        alpha_roughness: float = 1.5,
        beta_speed_breaker: float = 0.3,
        deadline_min: Optional[float] = None,
        origin_node: Optional[str] = None,
    ) -> dict:
        hospital = self.graph.get_hospital(hospital_id)
        source = origin_node or self.graph.get_source_node()
        target = hospital["road_node_id"]
        modes: List[RoutingMode] = ["shortest_distance", "fastest_delivery", "blood_sensitive"]
        results: Dict[str, dict] = {}
        raw_res: Dict[str, DijkstraResult] = {}

        for m in modes:
            p = WeightParams(mode=m, alpha_roughness=alpha_roughness, beta_speed_breaker=beta_speed_breaker)
            r = run_dijkstra(
                self.graph.adjacency,
                source,
                target,
                weight_fn=self._make_weight_fn(p),
                blocked_edges=self.graph.blocked_edges,
                time_fn=self._edge_time_fn,
            )
            raw_res[m] = r
            if r.reachable:
                results[m] = self._serialize_route(r, p, route_index=0, deadline_min=deadline_min)
            else:
                results[m] = {"mode": m, "reachable": False, "metrics": {"execution_time_ms": round(r.execution_time_ms, 3)}}

        # Honest note if modes converge on the same physical road path
        identical_pairs = []
        if raw_res["shortest_distance"].reachable and raw_res["fastest_delivery"].reachable:
            if raw_res["shortest_distance"].edge_ids == raw_res["fastest_delivery"].edge_ids:
                identical_pairs.append("Shortest Distance and Fastest Delivery selected the exact same route.")
        if raw_res["fastest_delivery"].reachable and raw_res["blood_sensitive"].reachable:
            if raw_res["fastest_delivery"].edge_ids == raw_res["blood_sensitive"].edge_ids:
                identical_pairs.append("Fastest Delivery and Blood-Sensitive Routing selected the exact same route.")

        return {
            "hospital": hospital,
            "blood_bank": self.graph.blood_bank,
            "modes": results,
            "identical_notes": identical_pairs,
        }

    def reroute_from_position(
        self,
        hospital_id: str,
        current_lat: float,
        current_lon: float,
        current_edge_id: Optional[str] = None,
        mode: RoutingMode = "fastest_delivery",
        alpha_roughness: float = 1.5,
        beta_speed_breaker: float = 0.3,
        deadline_remaining_min: Optional[float] = None,
    ) -> dict:
        """Recalculate route from current vehicle coordinates without restarting from B01."""
        hospital = self.graph.get_hospital(hospital_id)
        target = hospital["road_node_id"]
        params = WeightParams(mode=mode, alpha_roughness=alpha_roughness, beta_speed_breaker=beta_speed_breaker)
        weight_fn = self._make_weight_fn(params)

        # If vehicle is on an unblocked edge, anchor at its destination intersection `v`
        # and prepend the remaining geometry of the current edge so there is zero teleportation.
        anchor_node: str
        prefix_edge_geom: List[List[float]] = []
        prefix_dist_m = 0.0
        prefix_time_min = 0.0
        current_edge_blocked = False

        if current_edge_id and current_edge_id in self.graph.edges:
            cur_edge = self.graph.edges[current_edge_id]
            current_edge_blocked = bool(cur_edge.attrs["blocked"])
            if current_edge_blocked:
                # If the road underneath the vehicle is blocked, reroute from the
                # behind/nearest open intersection (`u`) without driving through closure.
                anchor_node = cur_edge.u
            else:
                anchor_node = cur_edge.v
                v_node = self.graph.nodes[cur_edge.v]
                prefix_dist_m = haversine_m(current_lat, current_lon, v_node["lat"], v_node["lon"])
                prefix_time_min = compute_travel_time_min(
                    prefix_dist_m,
                    cur_edge.attrs["speed_kmph"],
                    cur_edge.attrs["traffic_multiplier"],
                )
                prefix_edge_geom = [[round(current_lat, 6), round(current_lon, 6)], [v_node["lat"], v_node["lon"]]]
        else:
            anchor_node, _ = self.graph.nearest_node(current_lat, current_lon)

        res = run_dijkstra(
            self.graph.adjacency,
            anchor_node,
            target,
            weight_fn=weight_fn,
            blocked_edges=self.graph.blocked_edges,
            time_fn=self._edge_time_fn,
        )
        if not res.reachable:
            return {
                "reachable": False,
                "anchor_node": anchor_node,
                "current_edge_blocked": current_edge_blocked,
                "route": None,
                "message": "No open route remains from the vehicle's current location. Pause delivery and reopen a road to retry.",
            }

        route = self._serialize_route(res, params, route_index=0, deadline_min=deadline_remaining_min)
        if prefix_edge_geom and route["geometry"]:
            route["geometry"] = [prefix_edge_geom[0]] + route["geometry"]
            route["distance_m"] = round(route["distance_m"] + prefix_dist_m, 1)
            route["distance_km"] = round(route["distance_m"] / 1000.0, 2)
            route["eta_min"] = round(route["eta_min"] + prefix_time_min, 2)
            route["deadline"] = evaluate_deadline(route["eta_min"], deadline_remaining_min)

        return {
            "reachable": True,
            "anchor_node": anchor_node,
            "current_edge_blocked": current_edge_blocked,
            "route": route,
        }

    def analyse_resilience(
        self,
        hospital_id: str,
        mode: RoutingMode = "fastest_delivery",
        alpha_roughness: float = 1.5,
        beta_speed_breaker: float = 0.3,
        max_segments: int = 12,
        bidirectional: bool = True,
    ) -> dict:
        hospital = self.graph.get_hospital(hospital_id)
        params = WeightParams(mode=mode, alpha_roughness=alpha_roughness, beta_speed_breaker=beta_speed_breaker)
        result = analyse_route_resilience(
            self.graph.adjacency,
            self.graph.edges,
            source=self.graph.get_source_node(),
            target=hospital["road_node_id"],
            weight_fn=self._make_weight_fn(params),
            time_fn=self._edge_time_fn,
            blocked_edges=self.graph.blocked_edges,
            max_segments=max_segments,
            exclude_bidirectional=bidirectional,
        )
        result["hospital"] = hospital
        result["mode"] = mode
        return result

    def trace_jammu_route(
        self,
        hospital_id: str,
        mode: RoutingMode = "fastest_delivery",
        alpha_roughness: float = 1.5,
        beta_speed_breaker: float = 0.3,
        max_steps: int = 220,
    ) -> dict:
        """Run custom Dijkstra on the real Jammu graph and return a sampled trace for Algorithm Lab."""
        hospital = self.graph.get_hospital(hospital_id)
        source = self.graph.get_source_node()
        target = hospital["road_node_id"]
        params = WeightParams(mode=mode, alpha_roughness=alpha_roughness, beta_speed_breaker=beta_speed_breaker)
        res = run_dijkstra(
            self.graph.adjacency,
            source,
            target,
            weight_fn=self._make_weight_fn(params),
            blocked_edges=self.graph.blocked_edges,
            capture_trace=True,
            max_trace_events=2500,
            time_fn=self._edge_time_fn,
        )
        raw_events = res.trace_events or []
        # Evenly downsample events so the browser stays smooth on a multi-thousand-node city graph
        if len(raw_events) > max_steps:
            stride = (len(raw_events) - 1) / float(max_steps - 1)
            idxs = sorted({round(i * stride) for i in range(max_steps)})
            idxs[0] = 0
            idxs[-1] = len(raw_events) - 1
            events = [raw_events[i] for i in idxs]
        else:
            events = raw_events

        # Attach lat/lon for settled node markers on map preview
        settled_coords = []
        for ev in events:
            nid = ev.get("current")
            if nid and nid in self.graph.nodes:
                nd = self.graph.nodes[nid]
                ev["lat"] = nd["lat"]
                ev["lon"] = nd["lon"]
                if ev["type"] == "settle":
                    settled_coords.append([nd["lat"], nd["lon"]])
            nb = ev.get("neighbor")
            if nb and nb in self.graph.nodes:
                ndb = self.graph.nodes[nb]
                ev["neighbor_lat"] = ndb["lat"]
                ev["neighbor_lon"] = ndb["lon"]

        return {
            "mode": "jammu",
            "title": f"Actual Jammu Road Network: GMC Blood Bank → {hospital['name']}",
            "disclaimer": "Genuine execution trace from custom Dijkstra on the cached OpenStreetMap Jammu graph (sampled for smooth rendering).",
            "source": source,
            "target": target,
            "hospital": hospital,
            "blood_bank": self.graph.blood_bank,
            "reachable": res.reachable,
            "path_coords": _stitch_geometry(res.edges) if res.reachable else [],
            "total_cost": None if not res.reachable else round(res.total_cost, 3),
            "distance_km": round(res.total_distance_m / 1000.0, 2) if res.reachable else None,
            "eta_min": round(res.total_travel_time_min, 2) if res.reachable else None,
            "total_raw_events": len(raw_events),
            "sampled_events": len(events),
            "metrics": {
                "total_nodes": len(self.graph.nodes),
                "total_edges": len(self.graph.edges),
                "settled_nodes": res.settled_nodes,
                "explored_edges": res.explored_edges,
                "relaxations": res.relaxations,
                "pq_inserts": res.pq_inserts,
                "pq_pops": res.pq_pops,
                "pq_stale_skips": res.pq_stale_skips,
                "execution_time_ms": round(res.execution_time_ms, 3),
                "time_complexity": "O((V + E) log V)",
                "space_complexity": "O(V + E)",
            },
            "steps": events,
        }
