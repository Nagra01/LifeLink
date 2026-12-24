"""Exercise dispatch using the real Jammu graph, offline provider fixtures and isolated stock."""
import json
from pathlib import Path
import sys
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from main import app, state
from services import inventory_service, live_flow


def test_provider_parsing():
    data = {"freeFlowSpeed": 60, "currentSpeed": 20, "confidence": 0.92,
            "coordinates": {"coordinate": [{"latitude": 32.7, "longitude": 74.8},
                                           {"latitude": 32.71, "longitude": 74.81}]}}
    for extra, expected in [({}, 3), ({"roadClosure": True}, None), ({"confidence": 0.1}, None),
                            ({"currentSpeed": -2}, None), ({"coordinates": {}}, None)]:
        connection = MagicMock()
        response = connection.getresponse.return_value.__enter__.return_value
        response.status = 200
        response.read.return_value = json.dumps({"flowSegmentData": {**data, **extra}}).encode()
        result = live_flow.fetch_flow(connection, "test", (32.7, 74.8))
        assert (result.multiplier if result else None) == expected
        assert "point=32.700000%2C74.800000" in connection.request.call_args.args[1]


def test_connection_retry_and_safe_errors():
    connection = MagicMock()
    connection.sock = None
    connection.connect.side_effect = [TimeoutError("private-key"), None]
    response = connection.getresponse.return_value.__enter__.return_value
    response.status = 401
    with pytest.raises(live_flow.FlowError, match="rejected") as error:
        live_flow.fetch_flow(connection, "private-key", (32.7, 74.8))
    assert "private-key" not in str(error.value)
    assert connection.connect.call_count == 2
    assert connection.request.call_count == 1
    connection.sock = object()
    response.status = 429
    with pytest.raises(live_flow.FlowError, match="request limit"):
        live_flow.fetch_flow(connection, "private-key", (32.7, 74.8))


@pytest.fixture(scope="module")
def client(tmp_path_factory):
    db = tmp_path_factory.mktemp("stock") / "test.db"
    with patch.object(inventory_service, "DB_PATH", db), patch.object(live_flow, "configured_key", return_value=""):
        with TestClient(app) as api:
            yield api


def test_gps_start_and_range(client):
    req = {"hospital_id": "H12", "k_alternatives": 1, "origin": {"lat": 0, "lon": 0}}
    assert client.post("/api/routes/calculate", json=req).status_code == 422
    trip = dict(hospital_id="H12", priority="routine", units=1, blood_group="A+", deadline_min=22)
    stock = client.get("/api/inventory").json()["groups"]
    assert client.post("/api/delivery/start", json={**trip, "origin": req["origin"]}).status_code == 422
    assert client.get("/api/inventory").json()["groups"] == stock
    graph = state["graph"]
    start = graph.get_hospital("H05")["road_node_id"]
    node = graph.nodes[start]
    req["origin"] = {"lat": node["lat"], "lon": node["lon"]}
    route = client.post("/api/routes/calculate", json=req).json()["routes"][0]
    assert route["source_node"] == start
    result = client.post("/api/delivery/start", json={**trip, "origin": req["origin"]}).json()
    assert result["route"]["source_node"] == start
    client.post("/api/delivery/cancel", json={"delivery_id": result["delivery_id"]})
    assert client.get("/api/inventory").json()["groups"] == stock


def test_traffic_isolation_and_expiry(client):
    req = {"hospital_id": "H12", "k_alternatives": 1, "mode": "shortest_distance"}
    def route(**kwargs):
        return client.post("/api/routes/calculate", json={**req, **kwargs}).json()["routes"][0]
    before = route()
    eid = max(before["segments"], key=lambda s: s["length_m"])["edge_id"]
    payload = {"edge_ids": [eid]}
    service = state["flow"]
    assert client.post("/api/traffic/live", json=payload).status_code == 503
    shape = service.graph.edges[eid].attrs["geometry"]
    with patch.object(service, "key", "private-key"), patch.object(live_flow, "fetch_flow", return_value=live_flow.Reading(shape, 10, 50)):
        response = client.post("/api/traffic/live", json=payload)
        assert "private-key" not in response.text
        assert response.json()["speeds"][eid] == {"current_kmph": 10, "free_flow_kmph": 50}
        token = response.json()["traffic_id"]
        assert client.post("/api/traffic/live", json=payload).status_code == 503
    assert route(traffic_id=token)["eta_min"] > before["eta_min"]
    assert route()["eta_min"] == before["eta_min"]
    service.graph.manual_overrides.add(eid)
    assert service.graph_for(token).edges[eid] is service.graph.edges[eid]
    service.graph.manual_overrides.remove(eid)
    service.snapshots[token] = (0, {})
    assert client.post("/api/routes/calculate", json={**req, "traffic_id": token}).status_code == 409


def test_hospital_transfer_and_stock_guards(client):
    def balances():
        return {k: v["groups"]["O+"] for k, v in client.get("/api/inventory").json()["locations"].items()}

    before = balances()
    assert len(before) == 16
    req = dict(hospital_id="H12", supplier_id="H03", priority="routine", units=2, blood_group="O+", deadline_min=22)
    assert client.post("/api/delivery/start", json={**req, "supplier_id": "H12"}).status_code == 400
    assert client.post("/api/delivery/start", json={**req, "units": 50}).status_code == 409
    assert balances() == before
    for action in ("cancel", "complete"):
        trip = client.post("/api/delivery/start", json=req).json()
        assert trip["route"]["source_node"] == state["graph"].get_hospital("H03")["road_node_id"]
        assert balances() == {**before, "H03": before["H03"] - 2}
        assert client.post("/api/inventory/reset?facility_id=H03").status_code == 400
        for _ in range(2):
            assert client.post("/api/delivery/" + action, json={"delivery_id": trip["delivery_id"]}).is_success
        if action == "cancel":
            assert balances() == before
    assert balances() == {**before, "H03": before["H03"] - 2, "H12": before["H12"] + 2}
    assert client.put("/api/inventory", json={"facility_id":"H06", "groups":{"O+":7}}).is_success
    assert balances()["H06"] == 7
    assert client.post("/api/inventory/reset?facility_id=H06").is_success
    assert balances()["H06"] == before["H06"]


def test_partial_outage_and_coverage_errors(client):
    graph = state["graph"]
    first = next(iter(graph.edges.values()))
    second = next(e for e in graph.edges.values() if live_flow.midpoint(e) != live_flow.midpoint(first))
    edges = [first, second]
    ids = [edge.edge_id for edge in edges]
    service = live_flow.LiveFlow(graph)
    service.key = "test"
    reading = live_flow.Reading(edges[0].attrs["geometry"], 25, 50)

    def partial(connection, key, point):
        if point == live_flow.midpoint(edges[0]):
            return reading
        raise live_flow.ProviderUnavailable()

    with patch.object(live_flow, "fetch_flow", side_effect=partial):
        result = service.sample(ids)
        assert result["weights"][ids[0]] == 2
        assert result["requested"] == 2 and result["samples"] == 1
    service.next_request = 0
    with patch.object(live_flow, "fetch_flow", side_effect=live_flow.ProviderUnavailable):
        with pytest.raises(live_flow.FlowError, match="reach TomTom"):
            service.sample(ids)
    service.next_request = 0
    with patch.object(live_flow, "fetch_flow", return_value=None):
        with pytest.raises(live_flow.FlowError, match="no reliable readings"):
            service.sample(ids)
