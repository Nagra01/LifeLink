"""Graph-based Route Resilience & Critical Road Segment Analysis.

Performs hypothetical road-failure sensitivity analysis by repeatedly
excluding individual physical road segments along the primary fastest route
and re-executing custom Dijkstra's Algorithm.

NOTE: This is deterministic graph-failure analysis — NOT machine learning.
"""
from __future__ import annotations

from collections import defaultdict
from typing import Callable, Dict, List, Optional, Set, Tuple

from .dijkstra import AdjEdge, AdjacencyList, EdgeId, NodeId, run_dijkstra


def classify_criticality(delay_pct: Optional[float], backup_available: bool) -> str:
    """Configurable academic demonstration thresholds."""
    if not backup_available or delay_pct is None:
        return "Critical"
    if delay_pct < 10.0:
        return "Low"
    if delay_pct < 30.0:
        return "Moderate"
    if delay_pct < 60.0:
        return "High"
    return "Critical"


def analyse_route_resilience(
    adjacency: AdjacencyList,
    edge_lookup: Dict[EdgeId, AdjEdge],
    source: NodeId,
    target: NodeId,
    weight_fn: Callable[[AdjEdge], float],
    time_fn: Callable[[AdjEdge], float],
    blocked_edges: Optional[Set[EdgeId]] = None,
    max_segments: int = 12,
    exclude_bidirectional: bool = True,
) -> dict:
    """Analyse how sensitive the primary route is to individual segment failures."""
    base_blocked = set(blocked_edges) if blocked_edges else set()
    primary = run_dijkstra(
        adjacency,
        source,
        target,
        weight_fn=weight_fn,
        blocked_edges=base_blocked,
        time_fn=time_fn,
    )
    if not primary.reachable:
        return {
            "reachable": False,
            "original_eta_min": None,
            "original_distance_m": None,
            "total_route_edges": 0,
            "analysed_count": 0,
            "exhaustive": True,
            "segments": [],
            "message": "Primary route is currently unreachable.",
        }

    original_eta = primary.total_travel_time_min
    original_dist = primary.total_distance_m

    # Group consecutive edges by physical road name (or individual unnamed major segment)
    # so analysis tests realistic road closures rather than tiny 8-metre splinters.
    groups: List[dict] = []
    for e in primary.edges:
        name = (e.attrs.get("name") or "").strip()
        hw = e.attrs.get("highway", "road")
        if groups and name and groups[-1]["road_name"] == name:
            groups[-1]["edge_ids"].append(e.edge_id)
            groups[-1]["length_m"] += e.length_m
            groups[-1]["edges"].append(e)
        elif groups and not name and groups[-1]["road_name"] == f"Unnamed {hw}" and groups[-1]["length_m"] < 250:
            groups[-1]["edge_ids"].append(e.edge_id)
            groups[-1]["length_m"] += e.length_m
            groups[-1]["edges"].append(e)
        else:
            groups.append({
                "road_name": name if name else f"Unnamed {hw}",
                "highway": hw,
                "edge_ids": [e.edge_id],
                "edges": [e],
                "length_m": e.length_m,
            })

    total_groups = len(groups)
    # Choose up to `max_segments` longest/most significant segments (preserving order)
    if total_groups > max_segments:
        ranked = sorted(range(total_groups), key=lambda idx: groups[idx]["length_m"], reverse=True)[:max_segments]
        selected_indices = sorted(ranked)
        exhaustive = False
    else:
        selected_indices = list(range(total_groups))
        exhaustive = True

    # Build quick reverse-edge lookup for two-way closure simulation
    reverse_map: Dict[Tuple[str, str], List[EdgeId]] = defaultdict(list)
    if exclude_bidirectional:
        for eid, ed in edge_lookup.items():
            reverse_map[(ed.u, ed.v)].append(eid)

    segments_report: List[dict] = []
    for idx in selected_indices:
        grp = groups[idx]
        excluded = set(base_blocked)
        for ed in grp["edges"]:
            excluded.add(ed.edge_id)
            if exclude_bidirectional:
                for rev_id in reverse_map.get((ed.v, ed.u), ()):
                    excluded.add(rev_id)

        alt = run_dijkstra(
            adjacency,
            source,
            target,
            weight_fn=weight_fn,
            blocked_edges=excluded,
            time_fn=time_fn,
        )

        # Representative geometry of the tested road segment
        seg_coords: List[List[float]] = []
        for ed in grp["edges"]:
            geom = ed.attrs.get("geometry", [])
            if geom:
                if seg_coords and seg_coords[-1] == geom[0]:
                    seg_coords.extend(geom[1:])
                else:
                    seg_coords.extend(geom)

        if alt.reachable:
            alt_eta = alt.total_travel_time_min
            add_delay = alt_eta - original_eta
            delay_pct = (add_delay / original_eta * 100.0) if original_eta > 1e-9 else 0.0
            backup_available = True
            # Compute non-overlap fraction for backup quality insight
            primary_ids = set(primary.edge_ids)
            alt_total_len = sum(ed.length_m for ed in alt.edges)
            shared_len = sum(ed.length_m for ed in alt.edges if ed.edge_id in primary_ids)
            overlap_pct = (shared_len / alt_total_len * 100.0) if alt_total_len > 0 else 0.0
            crit = classify_criticality(delay_pct, True)
            backup_coords: List[List[float]] = []
            for ed in alt.edges:
                g = ed.attrs.get("geometry", [])
                if g:
                    if backup_coords and backup_coords[-1] == g[0]:
                        backup_coords.extend(g[1:])
                    else:
                        backup_coords.extend(g)
        else:
            alt_eta = None
            add_delay = None
            delay_pct = None
            backup_available = False
            overlap_pct = 0.0
            crit = "Critical"
            backup_coords = []

        segments_report.append({
            "segment_id": grp["edge_ids"][0],
            "edge_ids": grp["edge_ids"],
            "road_name": grp["road_name"],
            "highway": grp["highway"],
            "length_m": round(grp["length_m"], 1),
            "original_eta_min": round(original_eta, 2),
            "alternative_eta_min": round(alt_eta, 2) if alt_eta is not None else None,
            "additional_delay_min": round(add_delay, 2) if add_delay is not None else None,
            "delay_percentage": round(delay_pct, 1) if delay_pct is not None else None,
            "backup_available": backup_available,
            "backup_overlap_pct": round(overlap_pct, 1),
            "criticality": crit,
            "geometry": seg_coords,
            "backup_geometry": backup_coords if crit in ("Moderate", "High", "Critical") else [],
            "dijkstra_ms": round(alt.execution_time_ms, 3),
        })

    # Sort highest risk first
    crit_rank = {"Critical": 0, "High": 1, "Moderate": 2, "Low": 3}
    segments_report.sort(
        key=lambda s: (
            crit_rank.get(s["criticality"], 4),
            -(s["delay_percentage"] if s["delay_percentage"] is not None else 9999.0),
        )
    )

    counts = {"Critical": 0, "High": 0, "Moderate": 0, "Low": 0}
    for s in segments_report:
        counts[s["criticality"]] = counts.get(s["criticality"], 0) + 1

    return {
        "reachable": True,
        "original_eta_min": round(original_eta, 2),
        "original_distance_m": round(original_dist, 1),
        "total_route_edges": len(primary.edges),
        "total_road_groups": total_groups,
        "analysed_count": len(segments_report),
        "exhaustive": exhaustive,
        "summary": counts,
        "segments": segments_report,
        "note": (
            "Hypothetical deterministic road-failure analysis using repeated custom Dijkstra executions. "
            "Not machine-learning prediction."
        ),
    }
