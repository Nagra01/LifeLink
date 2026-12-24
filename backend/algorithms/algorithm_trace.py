"""Educational graph generator and Dijkstra trace builder for Algorithm Lab.

Provides:
  - Mode B: A clean 12-node weighted directed educational graph representing
    a simplified emergency road corridor (explicitly labelled as a separate
    classroom example, NOT the real Jammu road graph).
  - Mode A: Batched trace events from the ACTUAL Jammu city road graph.
"""
from __future__ import annotations

from typing import Dict, List

from .dijkstra import AdjEdge, AdjacencyList, run_dijkstra

# 12-node educational graph laid out cleanly on a 0..900 x 0..420 canvas
EDUCATIONAL_NODES = [
    {"id": "S", "label": "Blood Bank (S)", "x": 70, "y": 210},
    {"id": "A", "label": "Node A", "x": 210, "y": 90},
    {"id": "B", "label": "Node B", "x": 215, "y": 230},
    {"id": "C", "label": "Node C", "x": 225, "y": 355},
    {"id": "D", "label": "Node D", "x": 385, "y": 65},
    {"id": "E", "label": "Node E", "x": 395, "y": 195},
    {"id": "F", "label": "Node F", "x": 405, "y": 335},
    {"id": "G", "label": "Node G", "x": 575, "y": 100},
    {"id": "H", "label": "Node H", "x": 580, "y": 235},
    {"id": "I", "label": "Node I", "x": 585, "y": 360},
    {"id": "J", "label": "Node J", "x": 730, "y": 175},
    {"id": "T", "label": "Hospital (T)", "x": 835, "y": 255},
]

# Directed edges with varied weights designed so naive fewest-hops != optimal cost
EDUCATIONAL_EDGES = [
    ("S", "A", 4.0, "North Ave"),
    ("S", "B", 2.0, "Main Blvd"),
    ("S", "C", 6.0, "South Ring"),
    ("A", "D", 3.0, "Ridge Rd"),
    ("A", "E", 5.0, "Park Link"),
    ("B", "A", 1.5, "Cross St"),
    ("B", "E", 4.5, "Central Rd"),
    ("B", "F", 3.5, "Canal Rd"),
    ("C", "F", 2.0, "Market Way"),
    ("D", "G", 2.5, "Flyover"),
    ("E", "D", 2.0, "Loop Rd"),
    ("E", "G", 4.0, "Bridge East"),
    ("E", "H", 2.5, "Hospital Rd"),
    ("F", "H", 3.0, "Bypass N"),
    ("F", "I", 2.5, "Bypass S"),
    ("G", "J", 3.0, "Expressway"),
    ("H", "G", 1.5, "Connector"),
    ("H", "J", 4.0, "Clinic Rd"),
    ("H", "I", 2.0, "Service Way"),
    ("I", "T", 4.5, "South Gate"),
    ("J", "T", 2.0, "Main Gate"),
]


def build_educational_adjacency() -> AdjacencyList:
    adj: AdjacencyList = {n["id"]: [] for n in EDUCATIONAL_NODES}
    for idx, (u, v, w, name) in enumerate(EDUCATIONAL_EDGES):
        edge = AdjEdge(
            edge_id=f"edu_{idx}",
            u=u,
            v=v,
            key=0,
            length_m=w * 100.0,
            attrs={"name": name, "weight": w, "blocked": False},
        )
        adj[u].append(edge)
    return adj


def trace_educational_graph(source: str = "S", target: str = "T", blocked_edge_ids: List[str] | None = None) -> dict:
    adj = build_educational_adjacency()
    blocked_set = set(blocked_edge_ids or [])
    res = run_dijkstra(
        adj,
        source,
        target,
        weight_fn=lambda e: float(e.attrs["weight"]),
        blocked_edges=blocked_set,
        capture_trace=True,
        max_trace_events=500,
        time_fn=lambda e: float(e.attrs["weight"]),
    )

    # Enrich trace steps with full distance/predecessor/settled tables for classroom inspection
    dist_state: Dict[str, float | None] = {n["id"]: None for n in EDUCATIONAL_NODES}
    pred_state: Dict[str, str | None] = {n["id"]: None for n in EDUCATIONAL_NODES}
    settled_state: List[str] = []
    discovered_state: set[str] = {source}
    examined_edges: List[str] = []
    relaxed_edges: List[str] = []

    rich_steps: List[dict] = []
    for ev in res.trace_events or []:
        t = ev["type"]
        if t == "init":
            dist_state[source] = 0.0
        elif t == "settle" and ev.get("current"):
            if ev["current"] not in settled_state:
                settled_state.append(ev["current"])
        elif t == "relax":
            eid = ev.get("edge_id")
            nb = ev.get("neighbor")
            if eid and eid not in examined_edges:
                examined_edges.append(eid)
            if eid and eid not in relaxed_edges:
                relaxed_edges.append(eid)
            if nb:
                discovered_state.add(nb)
                dist_state[nb] = ev.get("new_dist")
                pred_state[nb] = ev.get("predecessor")
        elif t == "examine":
            eid = ev.get("edge_id")
            if eid and eid not in examined_edges:
                examined_edges.append(eid)

        rich_steps.append({
            **ev,
            "distances": dict(dist_state),
            "predecessors": dict(pred_state),
            "settled": list(settled_state),
            "discovered": sorted(discovered_state),
            "examined_edges": list(examined_edges),
            "relaxed_edges": list(relaxed_edges),
        })

    return {
        "mode": "educational",
        "title": "Classroom Example Graph (12 Nodes, 21 Directed Edges)",
        "disclaimer": "Separate simplified educational example for step-by-step viva demonstration.",
        "nodes": EDUCATIONAL_NODES,
        "edges": [
            {
                "id": f"edu_{i}",
                "u": u,
                "v": v,
                "weight": w,
                "name": name,
                "blocked": f"edu_{i}" in blocked_set,
            }
            for i, (u, v, w, name) in enumerate(EDUCATIONAL_EDGES)
        ],
        "source": source,
        "target": target,
        "reachable": res.reachable,
        "path_nodes": res.nodes,
        "path_edges": res.edge_ids,
        "total_cost": None if not res.reachable else round(res.total_cost, 3),
        "metrics": {
            "total_nodes": len(EDUCATIONAL_NODES),
            "total_edges": len(EDUCATIONAL_EDGES),
            "settled_nodes": res.settled_nodes,
            "explored_edges": res.explored_edges,
            "relaxations": res.relaxations,
            "pq_inserts": res.pq_inserts,
            "pq_pops": res.pq_pops,
            "pq_stale_skips": res.pq_stale_skips,
            "execution_time_ms": round(res.execution_time_ms, 4),
            "time_complexity": "O((V + E) log V)",
            "space_complexity": "O(V + E)",
        },
        "steps": rich_steps,
    }
