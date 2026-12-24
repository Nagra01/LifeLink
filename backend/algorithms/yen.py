"""Yen's K-Shortest Loopless Paths Algorithm built on custom Dijkstra.

Generates up to K genuinely distinct loopless directed paths while preserving
one-way restrictions, parallel multigraph edge IDs, and blocked road exclusions.

Optional diversity filtering avoids returning visually identical micro-detours
on large road networks while clearly tagging `diversity_filtered` metadata.
"""
from __future__ import annotations

import heapq
import time
from typing import Callable, Dict, List, Optional, Set, Tuple

from .dijkstra import AdjEdge, AdjacencyList, DijkstraResult, EdgeId, NodeId, run_dijkstra


def _edge_jaccard_overlap(edges_a: List[EdgeId], edges_b: List[EdgeId]) -> float:
    set_a, set_b = set(edges_a), set(edges_b)
    if not set_a or not set_b:
        return 0.0
    union = len(set_a | set_b)
    return len(set_a & set_b) / union if union else 0.0


def _edge_length_overlap(edges_a: List[AdjEdge], edges_b: List[AdjEdge]) -> float:
    ids_b = {e.edge_id for e in edges_b}
    total_a = sum(e.length_m for e in edges_a)
    if total_a <= 0:
        return 0.0
    shared = sum(e.length_m for e in edges_a if e.edge_id in ids_b)
    return shared / total_a


def find_k_shortest_paths(
    adjacency: AdjacencyList,
    source: NodeId,
    target: NodeId,
    weight_fn: Callable[[AdjEdge], float],
    k: int = 3,
    blocked_edges: Optional[Set[EdgeId]] = None,
    time_fn: Optional[Callable[[AdjEdge], float]] = None,
    max_spur_nodes: int = 85,
    max_overlap_ratio: float = 0.88,
    time_budget_s: float = 3.5,
) -> Tuple[List[DijkstraResult], bool]:
    """Compute up to `k` distinct loopless routes using Yen's algorithm.

    Returns:
        (routes, diversity_filtered)
    """
    t0 = time.perf_counter()
    base_blocked: Set[EdgeId] = set(blocked_edges) if blocked_edges else set()

    first = run_dijkstra(
        adjacency,
        source,
        target,
        weight_fn=weight_fn,
        blocked_edges=base_blocked,
        time_fn=time_fn,
    )
    if not first.reachable or k <= 1:
        return ([first] if first.reachable else [], False)

    shortest_paths: List[DijkstraResult] = [first]
    seen_edge_seqs: Set[Tuple[EdgeId, ...]] = {tuple(first.edge_ids)}
    candidates: List[Tuple[float, int, DijkstraResult]] = []
    candidate_seqs: Set[Tuple[EdgeId, ...]] = set()
    seq_counter = 0
    diversity_filtered = False

    # Pre-index adjacency by (u, edge_id) for fast root cost accumulation
    for path_idx in range(1, k):
        if time.perf_counter() - t0 > time_budget_s:
            break

        prev_path = shortest_paths[path_idx - 1]
        num_edges = len(prev_path.edges)
        if num_edges == 0:
            break

        # Sample spur indices evenly if the urban path has hundreds of segments
        # so Yen's stays responsive during live university demos.
        if num_edges <= max_spur_nodes:
            spur_indices = list(range(num_edges))
        else:
            step = num_edges / float(max_spur_nodes)
            spur_indices = sorted({min(num_edges - 1, int(i * step)) for i in range(max_spur_nodes)})

        # Cumulative prefix cost/distance/time up to each node
        prefix_cost: List[float] = [0.0]
        prefix_dist: List[float] = [0.0]
        prefix_time: List[float] = [0.0]
        for e in prev_path.edges:
            prefix_cost.append(prefix_cost[-1] + weight_fn(e))
            prefix_dist.append(prefix_dist[-1] + e.length_m)
            prefix_time.append(prefix_time[-1] + (time_fn(e) if time_fn else 0.0))

        for i in spur_indices:
            if time.perf_counter() - t0 > time_budget_s:
                break

            spur_node = prev_path.nodes[i]
            root_nodes = prev_path.nodes[: i + 1]
            root_edges = prev_path.edges[:i]
            root_edge_ids = [e.edge_id for e in root_edges]

            # Remove the outgoing edge used by any already-found path sharing this root
            excluded_edges: Set[EdgeId] = set(base_blocked)
            for p in shortest_paths:
                if len(p.nodes) > i and p.nodes[: i + 1] == root_nodes and i < len(p.edge_ids):
                    excluded_edges.add(p.edge_ids[i])

            # Ensure loopless paths by blocking nodes strictly before spur_node
            excluded_nodes: Set[NodeId] = set(root_nodes[:-1])

            spur_res = run_dijkstra(
                adjacency,
                spur_node,
                target,
                weight_fn=weight_fn,
                blocked_edges=excluded_edges,
                blocked_nodes=excluded_nodes,
                time_fn=time_fn,
            )
            if not spur_res.reachable:
                continue

            total_edge_ids = root_edge_ids + spur_res.edge_ids
            edge_sig = tuple(total_edge_ids)
            if edge_sig in seen_edge_seqs or edge_sig in candidate_seqs:
                continue

            combined_edges = root_edges + spur_res.edges
            combined_nodes = root_nodes[:-1] + spur_res.nodes
            combined_cost = prefix_cost[i] + spur_res.total_cost
            combined_dist = prefix_dist[i] + spur_res.total_distance_m
            combined_time = prefix_time[i] + spur_res.total_travel_time_min

            candidate = DijkstraResult(
                source=source,
                target=target,
                reachable=True,
                nodes=combined_nodes,
                edge_ids=total_edge_ids,
                edges=combined_edges,
                total_cost=combined_cost,
                total_distance_m=combined_dist,
                total_travel_time_min=combined_time,
                settled_nodes=spur_res.settled_nodes,
                explored_edges=spur_res.explored_edges,
                relaxations=spur_res.relaxations,
                pq_inserts=spur_res.pq_inserts,
                pq_pops=spur_res.pq_pops,
                pq_stale_skips=spur_res.pq_stale_skips,
                execution_time_ms=spur_res.execution_time_ms,
                reason="Alternative path via Yen's algorithm.",
            )
            seq_counter += 1
            heapq.heappush(candidates, (combined_cost, seq_counter, candidate))
            candidate_seqs.add(edge_sig)

        # Pop the lowest-cost candidate that is meaningfully distinct
        chosen: Optional[DijkstraResult] = None
        fallback_candidate: Optional[DijkstraResult] = None
        while candidates:
            _, _, cand = heapq.heappop(candidates)
            sig = tuple(cand.edge_ids)
            if sig in seen_edge_seqs:
                continue
            overlaps = [
                _edge_length_overlap(cand.edges, existing.edges)
                for existing in shortest_paths
            ]
            max_ov = max(overlaps) if overlaps else 0.0
            if max_ov <= max_overlap_ratio:
                chosen = cand
                break
            else:
                diversity_filtered = True
                if fallback_candidate is None:
                    fallback_candidate = cand

        if chosen is None:
            # Strict Yen fallback if we have no diverse alternative at all
            if fallback_candidate is not None and len(shortest_paths) < 2:
                chosen = fallback_candidate
            else:
                break

        shortest_paths.append(chosen)
        seen_edge_seqs.add(tuple(chosen.edge_ids))

    return shortest_paths, diversity_filtered


def compute_overlap_with_primary(primary: DijkstraResult, alt: DijkstraResult) -> float:
    """Return fraction (0..1) of alt's distance shared with primary route edges."""
    return _edge_length_overlap(alt.edges, primary.edges)
