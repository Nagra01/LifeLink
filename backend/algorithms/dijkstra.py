"""Custom Dijkstra's Shortest-Path Algorithm for LifeLink.

Written from scratch without using NetworkX/OSMnx shortest-path functions.

Data Structures Used:
  - Adjacency List  : Dict[node_id, List[DirectedEdge]]
  - Priority Queue  : Binary Min-Heap via Python's `heapq` storing
                      (tentative_cost, tie_breaker, node_id)
  - Distance Dict   : Best known cost from source to each discovered node
  - Predecessor Dict: Stores (prev_node, edge_id, edge_cost) for path reconstruction
  - Settled Set     : Nodes whose minimum cost is permanently finalized

Stale Heap Entry Handling:
  Because Python's `heapq` does not offer an O(log V) decrease-key operation,
  whenever a better path to node `v` is found we push a new entry
  `(new_dist, counter, v)` onto the heap. The older, worse entry remains in
  the heap as a "stale" entry. When popped later, `if node in settled: continue`
  (equivalently `if current_dist > dist[node]: continue`) skips it in O(1).

Complexity:
  - Conventional theoretical time complexity: O((V + E) log V)
  - With lazy deletion (duplicate heap entries) on a directed multigraph:
    heap size is O(E), giving O((V + E) log E) which is O((V + E) log V)
    whenever E is polynomially bounded by V.
  - Space complexity: O(V + E) for the adjacency list, distance map,
    predecessor map, settled set, and priority queue.
"""
from __future__ import annotations

import heapq
import time
from dataclasses import dataclass, field
from typing import Callable, Dict, List, Optional, Set, Tuple

NodeId = str
EdgeId = str


@dataclass(frozen=True)
class AdjEdge:
    """One directed edge in the adjacency list (supports parallel multigraph edges)."""
    edge_id: EdgeId
    u: NodeId
    v: NodeId
    key: int
    length_m: float
    attrs: dict


AdjacencyList = Dict[NodeId, List[AdjEdge]]


@dataclass
class DijkstraResult:
    """Complete result and execution metrics returned by custom Dijkstra."""
    source: NodeId
    target: NodeId
    reachable: bool
    nodes: List[NodeId] = field(default_factory=list)
    edge_ids: List[EdgeId] = field(default_factory=list)
    edges: List[AdjEdge] = field(default_factory=list)
    total_cost: float = float("inf")
    total_distance_m: float = 0.0
    total_travel_time_min: float = 0.0
    settled_nodes: int = 0
    explored_edges: int = 0
    relaxations: int = 0
    pq_inserts: int = 0
    pq_pops: int = 0
    pq_stale_skips: int = 0
    execution_time_ms: float = 0.0
    reason: str = ""
    # Optional trace events when capture_trace=True
    trace_events: Optional[List[dict]] = None


def run_dijkstra(
    adjacency: AdjacencyList,
    source: NodeId,
    target: NodeId,
    weight_fn: Callable[[AdjEdge], float],
    blocked_edges: Optional[Set[EdgeId]] = None,
    blocked_nodes: Optional[Set[NodeId]] = None,
    capture_trace: bool = False,
    max_trace_events: int = 1200,
    time_fn: Optional[Callable[[AdjEdge], float]] = None,
) -> DijkstraResult:
    """Execute custom Dijkstra's Algorithm from `source` to `target`.

    Raises:
        ValueError: If any traversed non-blocked edge has a negative weight.
    """
    t_start = time.perf_counter()

    if source not in adjacency:
        return DijkstraResult(
            source=source,
            target=target,
            reachable=False,
            execution_time_ms=(time.perf_counter() - t_start) * 1000.0,
            reason=f"Source node '{source}' does not exist in graph.",
        )

    if target not in adjacency:
        return DijkstraResult(
            source=source,
            target=target,
            reachable=False,
            execution_time_ms=(time.perf_counter() - t_start) * 1000.0,
            reason=f"Target node '{target}' does not exist in graph.",
        )

    if blocked_nodes and (source in blocked_nodes or target in blocked_nodes):
        return DijkstraResult(
            source=source,
            target=target,
            reachable=False,
            execution_time_ms=(time.perf_counter() - t_start) * 1000.0,
            reason="Source or target node is blocked.",
        )

    # Edge case: source equals destination
    if source == target:
        trace = []
        if capture_trace:
            trace.append({
                "step": 0,
                "type": "done",
                "line": 12,
                "current": source,
                "message": "Source equals destination. Cost is 0.",
                "dist": {source: 0.0},
                "pq": [],
                "settled": [source],
            })
        return DijkstraResult(
            source=source,
            target=target,
            reachable=True,
            nodes=[source],
            edge_ids=[],
            edges=[],
            total_cost=0.0,
            total_distance_m=0.0,
            total_travel_time_min=0.0,
            settled_nodes=1,
            execution_time_ms=(time.perf_counter() - t_start) * 1000.0,
            reason="Source equals destination.",
            trace_events=trace if capture_trace else None,
        )

    # Initialize core Dijkstra structures
    dist: Dict[NodeId, float] = {source: 0.0}
    predecessor: Dict[NodeId, Tuple[NodeId, AdjEdge]] = {}
    settled: Set[NodeId] = set()

    # Min-Heap storing (tentative_cost, insertion_seq, node_id)
    counter = 0
    heap: List[Tuple[float, int, NodeId]] = [(0.0, counter, source)]
    pq_inserts = 1
    pq_pops = 0
    pq_stale_skips = 0
    explored_edges = 0
    relaxations = 0

    trace: Optional[List[dict]] = [] if capture_trace else None

    def _pq_snapshot(limit: int = 16) -> List[dict]:
        """Sorted snapshot of top heap entries for visual debugging."""
        items = sorted(heap)[:limit]
        return [
            {
                "node": nid,
                "cost": round(c, 4),
                "stale": (nid in settled) or (c > dist.get(nid, float("inf")) + 1e-12),
            }
            for c, _, nid in items
        ]

    if trace is not None:
        trace.append({
            "step": 0,
            "type": "init",
            "line": 2,
            "current": source,
            "pq": _pq_snapshot(),
            "settled_count": 0,
            "message": f"Initialize dist[{source}] = 0 and push ({source}, 0) to Min-Heap.",
        })

    found = False
    while heap:
        # Extract-Min operation from binary heap
        current_cost, _, u = heapq.heappop(heap)
        pq_pops += 1

        # Skip stale duplicate entries
        if u in settled or current_cost > dist.get(u, float("inf")) + 1e-12:
            pq_stale_skips += 1
            if trace is not None and len(trace) < max_trace_events:
                trace.append({
                    "step": len(trace),
                    "type": "stale",
                    "line": 6,
                    "current": u,
                    "current_cost": round(current_cost, 4),
                    "best_cost": round(dist.get(u, float("inf")), 4),
                    "pq": _pq_snapshot(),
                    "message": f"Skip stale heap entry ({u}, {current_cost:.3f}); already settled or better path exists.",
                })
            continue

        # Permanently settle node u
        settled.add(u)

        if trace is not None and len(trace) < max_trace_events:
            trace.append({
                "step": len(trace),
                "type": "settle",
                "line": 5,
                "current": u,
                "current_cost": round(current_cost, 4),
                "pq": _pq_snapshot(),
                "settled_count": len(settled),
                "message": f"Extract-Min & settle node {u} with finalized cost {current_cost:.3f}.",
            })

        # Early termination once target node is settled
        if u == target:
            found = True
            break

        # Explore all outgoing directed edges from u
        for edge in adjacency.get(u, ()):
            # Respect road blockages and blocked nodes
            if blocked_edges and edge.edge_id in blocked_edges:
                continue
            if edge.attrs.get("blocked", False):
                continue
            if blocked_nodes and edge.v in blocked_nodes:
                continue
            if edge.v in settled:
                continue

            weight = weight_fn(edge)
            if weight < 0.0:
                raise ValueError(
                    f"Negative edge weight ({weight}) detected on edge {edge.edge_id} "
                    f"({edge.u} -> {edge.v}). Dijkstra's Algorithm requires non-negative weights."
                )

            explored_edges += 1
            new_cost = current_cost + weight
            old_cost = dist.get(edge.v, float("inf"))

            # Edge Relaxation
            if new_cost < old_cost - 1e-12:
                dist[edge.v] = new_cost
                predecessor[edge.v] = (u, edge)
                counter += 1
                heapq.heappush(heap, (new_cost, counter, edge.v))
                pq_inserts += 1
                relaxations += 1

                if trace is not None and len(trace) < max_trace_events:
                    trace.append({
                        "step": len(trace),
                        "type": "relax",
                        "line": 9,
                        "current": u,
                        "neighbor": edge.v,
                        "edge_id": edge.edge_id,
                        "edge_name": edge.attrs.get("name", ""),
                        "weight": round(weight, 4),
                        "old_dist": None if old_cost == float("inf") else round(old_cost, 4),
                        "new_dist": round(new_cost, 4),
                        "predecessor": u,
                        "pq": _pq_snapshot(),
                        "message": (
                            f"Relax {u}->{edge.v}: "
                            f"{current_cost:.3f} + {weight:.3f} = {new_cost:.3f} "
                            f"< {'∞' if old_cost == float('inf') else f'{old_cost:.3f}'}"
                        ),
                    })
            elif trace is not None and len(trace) < max_trace_events:
                trace.append({
                    "step": len(trace),
                    "type": "examine",
                    "line": 8,
                    "current": u,
                    "neighbor": edge.v,
                    "edge_id": edge.edge_id,
                    "weight": round(weight, 4),
                    "old_dist": None if old_cost == float("inf") else round(old_cost, 4),
                    "new_dist": round(new_cost, 4),
                    "message": (
                        f"Examine {u}->{edge.v}: "
                        f"{current_cost:.3f} + {weight:.3f} = {new_cost:.3f} "
                        f"≥ {old_cost:.3f} (no update)"
                    ),
                })

    elapsed_ms = (time.perf_counter() - t_start) * 1000.0

    if not found:
        if trace is not None:
            trace.append({
                "step": len(trace),
                "type": "unreachable",
                "line": 12,
                "current": None,
                "message": f"Destination {target} is unreachable from {source}.",
            })
        return DijkstraResult(
            source=source,
            target=target,
            reachable=False,
            settled_nodes=len(settled),
            explored_edges=explored_edges,
            relaxations=relaxations,
            pq_inserts=pq_inserts,
            pq_pops=pq_pops,
            pq_stale_skips=pq_stale_skips,
            execution_time_ms=elapsed_ms,
            reason="No open directed path connects source to destination.",
            trace_events=trace,
        )

    # Path Reconstruction by backtracking predecessors from target to source
    rev_nodes: List[NodeId] = [target]
    rev_edges: List[AdjEdge] = []
    cur = target
    while cur != source:
        prev_u, edge = predecessor[cur]
        rev_edges.append(edge)
        rev_nodes.append(prev_u)
        cur = prev_u

    nodes = list(reversed(rev_nodes))
    edges = list(reversed(rev_edges))
    edge_ids = [e.edge_id for e in edges]
    total_distance_m = sum(e.length_m for e in edges)
    total_time_min = sum(time_fn(e) for e in edges) if time_fn else 0.0

    if trace is not None:
        trace.append({
            "step": len(trace),
            "type": "done",
            "line": 12,
            "current": target,
            "path_nodes": nodes,
            "path_edges": edge_ids,
            "total_cost": round(dist[target], 4),
            "message": f"Target {target} settled! Reconstructed path with {len(nodes)} nodes, cost {dist[target]:.3f}.",
        })

    return DijkstraResult(
        source=source,
        target=target,
        reachable=True,
        nodes=nodes,
        edge_ids=edge_ids,
        edges=edges,
        total_cost=dist[target],
        total_distance_m=total_distance_m,
        total_travel_time_min=total_time_min,
        settled_nodes=len(settled),
        explored_edges=explored_edges,
        relaxations=relaxations,
        pq_inserts=pq_inserts,
        pq_pops=pq_pops,
        pq_stale_skips=pq_stale_skips,
        execution_time_ms=elapsed_ms,
        reason="Optimal path found.",
        trace_events=trace,
    )
