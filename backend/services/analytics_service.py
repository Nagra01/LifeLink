"""Performance comparison analytics across all 15 verified hospitals.

Measures real custom-Dijkstra runtime using median of repeated runs
(excluding HTTP serialization and map rendering). Never uses hardcoded results.
"""
from __future__ import annotations

import statistics
from typing import List

from algorithms.dijkstra import run_dijkstra
from algorithms.edge_weights import (
    RoutingMode,
    WeightParams,
    compute_edge_weight,
    compute_roughness_exposure_km,
)
from services.graph_service import GraphService
from services.routing_service import RoutingService, evaluate_deadline


class AnalyticsService:
    def __init__(self, graph: GraphService, routing: RoutingService) -> None:
        self.graph = graph
        self.routing = routing

    def compare_all_hospitals(
        self,
        alpha_roughness: float = 1.5,
        beta_speed_breaker: float = 0.3,
        deadline_min: float = 20.0,
        runs_per_metric: int = 3,
    ) -> dict:
        source = self.graph.get_source_node()
        modes: List[RoutingMode] = ["shortest_distance", "fastest_delivery", "blood_sensitive"]
        rows = []

        agg = {
            m: {
                "total_distance_km": 0.0,
                "total_eta_min": 0.0,
                "total_roughness_exp": 0.0,
                "total_speed_breakers": 0,
                "total_combined_cost": 0.0,
                "total_settled": 0,
                "total_explored": 0,
                "runtimes_ms": [],
                "on_track": 0,
                "at_risk": 0,
                "delayed": 0,
                "reachable_count": 0,
            }
            for m in modes
        }

        for h in self.graph.hospitals_payload["hospitals"]:
            target = h["road_node_id"]
            h_modes = {}
            for m in modes:
                params = WeightParams(mode=m, alpha_roughness=alpha_roughness, beta_speed_breaker=beta_speed_breaker)
                wfn = lambda e, p=params: compute_edge_weight(e.attrs, p)
                runtimes = []
                last_res = None
                for _ in range(runs_per_metric):
                    r = run_dijkstra(
                        self.graph.adjacency,
                        source,
                        target,
                        weight_fn=wfn,
                        blocked_edges=self.graph.blocked_edges,
                        time_fn=self.routing._edge_time_fn,
                    )
                    runtimes.append(r.execution_time_ms)
                    last_res = r

                med_ms = statistics.median(runtimes) if runtimes else 0.0
                if last_res and last_res.reachable:
                    dist_km = last_res.total_distance_m / 1000.0
                    eta_min = last_res.total_travel_time_min
                    rough_exp = sum(
                        compute_roughness_exposure_km(e.length_m, e.attrs["roughness_score"])
                        for e in last_res.edges
                    )
                    breakers = sum(int(e.attrs["speed_breakers"]) for e in last_res.edges)
                    combined = eta_min + alpha_roughness * rough_exp + beta_speed_breaker * breakers
                    dl = evaluate_deadline(eta_min, deadline_min)

                    h_modes[m] = {
                        "reachable": True,
                        "distance_km": round(dist_km, 2),
                        "eta_min": round(eta_min, 2),
                        "roughness_exposure_km": round(rough_exp, 3),
                        "speed_breakers": breakers,
                        "combined_cost": round(combined, 3),
                        "settled_nodes": last_res.settled_nodes,
                        "explored_edges": last_res.explored_edges,
                        "median_runtime_ms": round(med_ms, 3),
                        "deadline_status": dl["status"],
                        "buffer_min": dl["buffer_min"],
                    }

                    a = agg[m]
                    a["reachable_count"] += 1
                    a["total_distance_km"] += dist_km
                    a["total_eta_min"] += eta_min
                    a["total_roughness_exp"] += rough_exp
                    a["total_speed_breakers"] += breakers
                    a["total_combined_cost"] += combined
                    a["total_settled"] += last_res.settled_nodes
                    a["total_explored"] += last_res.explored_edges
                    a["runtimes_ms"].append(med_ms)
                    if dl["status"] == "ON TRACK":
                        a["on_track"] += 1
                    elif dl["status"] == "AT RISK":
                        a["at_risk"] += 1
                    else:
                        a["delayed"] += 1
                else:
                    h_modes[m] = {"reachable": False, "median_runtime_ms": round(med_ms, 3)}

            # Time saved: Fastest vs Shortest Distance baseline
            time_saved = None
            pct_saved = None
            sd = h_modes["shortest_distance"]
            fd = h_modes["fastest_delivery"]
            if sd.get("reachable") and fd.get("reachable") and sd["eta_min"] > 1e-6:
                time_saved = round(sd["eta_min"] - fd["eta_min"], 2)
                pct_saved = round((sd["eta_min"] - fd["eta_min"]) / sd["eta_min"] * 100.0, 2)

            rows.append({
                "hospital_id": h["id"],
                "hospital_name": h["name"],
                "area": h["area"],
                "modes": h_modes,
                "time_saved_fastest_vs_shortest_min": time_saved,
                "pct_time_saved_fastest_vs_shortest": pct_saved,
            })

        summary = {}
        for m in modes:
            a = agg[m]
            n = max(1, a["reachable_count"])
            summary[m] = {
                "reachable_count": a["reachable_count"],
                "avg_distance_km": round(a["total_distance_km"] / n, 2),
                "avg_eta_min": round(a["total_eta_min"] / n, 2),
                "avg_roughness_exposure_km": round(a["total_roughness_exp"] / n, 3),
                "avg_speed_breakers": round(a["total_speed_breakers"] / n, 1),
                "avg_combined_cost": round(a["total_combined_cost"] / n, 3),
                "avg_settled_nodes": round(a["total_settled"] / n, 0),
                "avg_explored_edges": round(a["total_explored"] / n, 0),
                "median_runtime_ms": round(statistics.median(a["runtimes_ms"]), 3) if a["runtimes_ms"] else 0.0,
                "on_track": a["on_track"],
                "at_risk": a["at_risk"],
                "delayed": a["delayed"],
            }

        return {
            "hospital_count": len(rows),
            "runs_per_metric": runs_per_metric,
            "deadline_min": deadline_min,
            "alpha_roughness": alpha_roughness,
            "beta_speed_breaker": beta_speed_breaker,
            "summary": summary,
            "hospitals": rows,
        }
