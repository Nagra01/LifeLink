"""Comprehensive unit tests for LifeLink's custom Dijkstra algorithm.

Cross-checks optimal costs against NetworkX ONLY inside tests (never in production).
"""
import math
import sys
from pathlib import Path

import networkx as nx
try:
    import pytest
except ImportError:
    class _FakeRaises:
        def __init__(self, exc, match=None): self.exc = exc
        def __enter__(self): return self
        def __exit__(self, et, ev, tb): return et is not None and issubclass(et, self.exc)
    class _FakePytest:
        def raises(self, exc, match=None): return _FakeRaises(exc, match)
    pytest = _FakePytest()

ROOT = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(ROOT / "backend"))

from algorithms.dijkstra import AdjEdge, run_dijkstra
from algorithms.yen import find_k_shortest_paths
from services.graph_service import GraphService
from services.inventory_service import InventoryService
from services import inventory_service
from tempfile import TemporaryDirectory
from unittest.mock import patch
from services.routing_service import RoutingService


def _build_adj(edges):
    adj = {}
    for eid, u, v, w in edges:
        adj.setdefault(u, [])
        adj.setdefault(v, [])
        adj[u].append(AdjEdge(edge_id=eid, u=u, v=v, key=0, length_m=w, attrs={"weight": w, "blocked": False}))
    return adj


def test_known_shortest_path():
    adj = _build_adj([
        ("e1", "A", "B", 4),
        ("e2", "A", "C", 2),
        ("e3", "C", "B", 1),
        ("e4", "B", "D", 5),
        ("e5", "C", "D", 8),
    ])
    res = run_dijkstra(adj, "A", "D", weight_fn=lambda e: e.attrs["weight"])
    assert res.reachable is True
    assert math.isclose(res.total_cost, 8.0)
    assert res.nodes == ["A", "C", "B", "D"]


def test_directed_restriction():
    adj = _build_adj([("e1", "A", "B", 3)])
    res = run_dijkstra(adj, "B", "A", weight_fn=lambda e: e.attrs["weight"])
    assert res.reachable is False


def test_source_equals_destination():
    adj = _build_adj([("e1", "A", "B", 5)])
    res = run_dijkstra(adj, "A", "A", weight_fn=lambda e: e.attrs["weight"])
    assert res.reachable is True
    assert res.total_cost == 0.0
    assert res.nodes == ["A"]


def test_zero_weight_edge():
    adj = _build_adj([
        ("e1", "A", "B", 0.0),
        ("e2", "B", "C", 2.0),
        ("e3", "A", "C", 5.0),
    ])
    res = run_dijkstra(adj, "A", "C", weight_fn=lambda e: e.attrs["weight"])
    assert res.reachable is True
    assert math.isclose(res.total_cost, 2.0)


def test_parallel_edges_selects_cheaper():
    adj = _build_adj([
        ("e_slow", "A", "B", 12.0),
        ("e_fast", "A", "B", 3.5),
    ])
    res = run_dijkstra(adj, "A", "B", weight_fn=lambda e: e.attrs["weight"])
    assert res.reachable is True
    assert math.isclose(res.total_cost, 3.5)
    assert res.edge_ids == ["e_fast"]


def test_blocked_edge_excluded():
    adj = _build_adj([
        ("e1", "A", "B", 1.0),
        ("e2", "A", "C", 4.0),
        ("e3", "C", "B", 4.0),
    ])
    res = run_dijkstra(adj, "A", "B", weight_fn=lambda e: e.attrs["weight"], blocked_edges={"e1"})
    assert res.reachable is True
    assert math.isclose(res.total_cost, 8.0)
    assert "e1" not in res.edge_ids


def test_disconnected_graph():
    adj = _build_adj([("e1", "A", "B", 1.0), ("e2", "C", "D", 1.0)])
    res = run_dijkstra(adj, "A", "D", weight_fn=lambda e: e.attrs["weight"])
    assert res.reachable is False


def test_negative_weight_rejected():
    adj = _build_adj([("e1", "A", "B", -2.0)])
    with pytest.raises(ValueError, match="Negative edge weight"):
        run_dijkstra(adj, "A", "B", weight_fn=lambda e: e.attrs["weight"])


def test_equal_cost_paths_accepted():
    adj = _build_adj([
        ("e1", "A", "B", 2.0),
        ("e2", "B", "D", 3.0),
        ("e3", "A", "C", 2.0),
        ("e4", "C", "D", 3.0),
    ])
    res = run_dijkstra(adj, "A", "D", weight_fn=lambda e: e.attrs["weight"])
    assert res.reachable is True
    assert math.isclose(res.total_cost, 5.0)
    assert res.nodes in (["A", "B", "D"], ["A", "C", "D"])


def test_yen_k_shortest_paths():
    adj = _build_adj([
        ("e1", "A", "B", 2.0),
        ("e2", "B", "D", 2.0),
        ("e3", "A", "C", 3.0),
        ("e4", "C", "D", 2.0),
        ("e5", "A", "E", 4.0),
        ("e6", "E", "D", 3.0),
    ])
    paths, _ = find_k_shortest_paths(adj, "A", "D", weight_fn=lambda e: e.attrs["weight"], k=3, max_overlap_ratio=0.99)
    assert len(paths) == 3
    costs = [p.total_cost for p in paths]
    assert costs == sorted(costs)
    assert math.isclose(costs[0], 4.0)
    assert math.isclose(costs[1], 5.0)
    assert math.isclose(costs[2], 7.0)


def test_jammu_graph_matches_networkx_reference():
    gs = GraphService()
    rs = RoutingService(gs)
    src = gs.get_source_node()

    # Build reference MultiDiGraph purely for test verification
    G_ref = nx.MultiDiGraph()
    for eid, ed in gs.edges.items():
        G_ref.add_edge(ed.u, ed.v, key=ed.key, weight=ed.length_m)

    for hid in ["H01", "H02", "H03", "H05", "H12", "H15"]:
        h = gs.get_hospital(hid)
        tgt = h["road_node_id"]
        ours = run_dijkstra(gs.adjacency, src, tgt, weight_fn=lambda e: e.length_m)
        ref_cost = nx.shortest_path_length(G_ref, src, tgt, weight="weight")
        assert ours.reachable is True
        assert math.isclose(ours.total_cost, ref_cost, rel_tol=1e-6, abs_tol=1e-4)

    # All 15 hospitals reachable in all 3 modes
    for h in gs.hospitals_payload["hospitals"]:
        cmp_res = rs.compare_modes(h["id"])
        for mode in ("shortest_distance", "fastest_delivery", "blood_sensitive"):
            assert cmp_res["modes"][mode]["reachable"] is True, f"{h['id']} unreachable in {mode}"


def test_inventory_reservation_lifecycle():
    with TemporaryDirectory() as folder, patch.object(inventory_service, "DB_PATH", Path(folder) / "inventory.db"):
        _inventory_reservation_lifecycle()


def _inventory_reservation_lifecycle():
    inv = InventoryService()
    inv.reset()
    snap0 = inv.get_snapshot()
    start_a = snap0["groups"]["A+"]

    # Over-request rejected
    with pytest.raises(ValueError):
        inv.reserve("T-OVER", "A+", start_a + 10)

    # Reserve -> duplicate reserve is idempotent -> cancel restores exactly once
    inv.reserve("T-1", "A+", 5)
    inv.reserve("T-1", "A+", 5)
    assert inv.get_snapshot()["groups"]["A+"] == start_a - 5
    assert inv.cancel("T-1") is True
    assert inv.cancel("T-1") is False
    assert inv.get_snapshot()["groups"]["A+"] == start_a

    # Reserve -> complete consumes once
    inv.reserve("T-2", "O+", 3)
    o_after = inv.get_snapshot()["groups"]["O+"]
    assert inv.complete("T-2") is True
    assert inv.complete("T-2") is False
    assert inv.get_snapshot()["groups"]["O+"] == o_after
    inv.reset()
