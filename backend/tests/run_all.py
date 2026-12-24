"""Run LifeLink backend unit tests and FastAPI integration smoke tests."""
import importlib.util
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(ROOT / "backend"))

spec = importlib.util.spec_from_file_location("ll_test", str(ROOT / "backend" / "tests" / "test_dijkstra.py"))
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

funcs = [k for k in dir(mod) if k.startswith("test_")]
passed = 0
for fn in sorted(funcs):
    t0 = time.perf_counter()
    getattr(mod, fn)()
    print(f"PASS  {fn} ({(time.perf_counter() - t0) * 1000:.1f} ms)")
    passed += 1
print(f"\nUNIT TESTS: {passed}/{len(funcs)} passed\n")

from fastapi.testclient import TestClient
from main import app

with TestClient(app) as client:
    r = client.get("/api/health")
    assert r.status_code == 200
    print(f"API /health              -> {r.json()['nodes']:,} nodes, {r.json()['edges']:,} edges")

    r = client.get("/api/hospitals")
    assert r.status_code == 200 and len(r.json()["hospitals"]) == 15
    print(f"API /hospitals           -> {len(r.json()['hospitals'])} verified hospitals + B01")

    r = client.post("/api/routes/calculate", json={"hospital_id": "H12", "mode": "fastest_delivery", "deadline_min": 20})
    assert r.status_code == 200 and r.json()["reachable"]
    rts = r.json()["routes"]
    print(f"API /routes/calculate    -> H12: {len(rts)} routes, primary {rts[0]['distance_km']} km / {rts[0]['eta_min']} min")

    r = client.post("/api/routes/compare", json={"hospital_id": "H05", "deadline_min": 20})
    assert r.status_code == 200
    m = r.json()["modes"]
    print(
        f"API /routes/compare      -> H05: dist={m['shortest_distance']['eta_min']}m | "
        f"fast={m['fastest_delivery']['eta_min']}m | "
        f"blood={m['blood_sensitive']['eta_min']}m"
    )

    r = client.post("/api/resilience/analyse", json={"hospital_id": "H05", "mode": "fastest_delivery", "max_segments": 6})
    assert r.status_code == 200 and r.json()["reachable"]
    print(f"API /resilience/analyse  -> H05: {r.json()['analysed_count']} segments, summary={r.json()['summary']}")

    r = client.post("/api/algorithm/trace", json={"mode": "educational"})
    assert r.status_code == 200 and len(r.json()["steps"]) > 5
    print(f"API /algorithm/trace edu -> {len(r.json()['steps'])} steps, optimal cost={r.json()['total_cost']}")

    r = client.post("/api/algorithm/trace", json={"mode": "jammu", "hospital_id": "H03", "max_steps": 80})
    assert r.status_code == 200 and r.json()["reachable"]
    print(f"API /algorithm/trace jmu -> {r.json()['total_raw_events']} raw -> {r.json()['sampled_events']} sampled")

    # Test blocking & rerouting from mid-route
    seg = rts[0]["segments"][min(5, len(rts[0]["segments"]) - 1)]
    mid_pt = seg["geometry"][0]
    r_rr = client.post("/api/routes/reroute", json={
        "hospital_id": "H12",
        "current_lat": mid_pt[0],
        "current_lon": mid_pt[1],
        "current_edge_id": seg["edge_id"],
        "mode": "fastest_delivery",
        "deadline_remaining_min": 18,
    })
    assert r_rr.status_code == 200 and r_rr.json()["reachable"]
    print(f"API /routes/reroute      -> H12 mid-route: {r_rr.json()['route']['distance_km']} km remaining")

    r = client.post("/api/analytics/compare-all", json={"runs_per_metric": 2})
    assert r.status_code == 200 and r.json()["hospital_count"] == 15
    s = r.json()["summary"]
    print(
        f"API /analytics/all       -> avg ETA: dist={s['shortest_distance']['avg_eta_min']}m | "
        f"fast={s['fastest_delivery']['avg_eta_min']}m | blood={s['blood_sensitive']['avg_eta_min']}m"
    )

print("\nALL BACKEND UNIT & INTEGRATION TESTS PASSED!")
