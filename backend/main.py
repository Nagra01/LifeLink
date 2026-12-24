"""LifeLink FastAPI Backend Application.

Intelligent Blood Delivery and Resilient Route Optimisation System
Using Custom Dijkstra's Algorithm on Real Jammu City Road Data.
"""
from __future__ import annotations

import uuid
from contextlib import asynccontextmanager
from typing import Dict

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from algorithms.algorithm_trace import trace_educational_graph
from models.schemas import (
    AlgorithmTraceRequest,
    LiveTrafficRequest,
    CompareAllRequest,
    DeliveryActionRequest,
    DeliveryStartRequest,
    EdgeUpdateRequest,
    InventoryUpdateRequest,
    RerouteRequest,
    ResilienceRequest,
    RoadBlockRequest,
    RouteRequest,
    TrafficScenarioRequest,
)
from services.live_flow import FlowError, LiveFlow
from services.analytics_service import AnalyticsService
from services.graph_service import GraphService
from services.inventory_service import InventoryService
from services.routing_service import RoutingService
from services.traffic_service import TrafficService

# Application state (populated once at startup from cached OSM graph)
state: Dict[str, object] = {}


@asynccontextmanager
async def lifespan(app: FastAPI):
    graph = GraphService()
    traffic = TrafficService(graph)
    routing = RoutingService(graph)
    inventory = InventoryService()
    analytics = AnalyticsService(graph, routing)

    state["graph"] = graph
    state["traffic"] = traffic
    state["flow"] = LiveFlow(graph)
    state["routing"] = routing
    state["inventory"] = inventory
    state["analytics"] = analytics
    state["active_deliveries"] = {}
    state["session_history"] = []
    yield
    state.clear()


app = FastAPI(
    title="LifeLink API",
    description=(
        "Academic DSA prototype for intelligent blood delivery routing in Jammu City "
        "using a custom Dijkstra's Algorithm implementation."
    ),
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _g() -> GraphService:
    return state["graph"]  # type: ignore[return-value]


def _t() -> TrafficService:
    return state["traffic"]  # type: ignore[return-value]


def _r() -> RoutingService:
    return state["routing"]  # type: ignore[return-value]


def _flow() -> LiveFlow:
    return state["flow"]  # type: ignore[return-value]


def _dispatch(traffic_id):
    if not traffic_id:
        return _r()
    try:
        return RoutingService(_flow().graph_for(traffic_id))
    except FlowError as exc:
        raise HTTPException(409, str(exc)) from None


def _gps_node(lat, lon):
    node, distance = _g().nearest_node(lat, lon)
    if distance > 350:
        raise HTTPException(422, "No Jammu road junction within 350 m. Move closer or use simulation.")
    return node


@app.post("/api/traffic/live")
def live_traffic(req: LiveTrafficRequest):
    try:
        return _flow().sample(req.edge_ids)
    except FlowError as exc:
        raise HTTPException(503, str(exc)) from None


def _inv() -> InventoryService:
    return state["inventory"]  # type: ignore[return-value]


def _an() -> AnalyticsService:
    return state["analytics"]  # type: ignore[return-value]


@app.get("/api/health")
def health():
    g = _g()
    t = _t()
    return {
        "status": "ok",
        "project": "LifeLink",
        "local_api_version": 2,
        "region": "Jammu City, Jammu and Kashmir, India",
        "nodes": len(g.nodes),
        "edges": len(g.edges),
        "traffic": {**t.get_status(), "live_configured": bool(_flow().key)},
        "blocked_edges": len(g.blocked_edges),
    }


@app.get("/api/hospitals")
def list_hospitals():
    return _g().hospitals_payload


@app.get("/api/network/metadata")
def network_metadata():
    g = _g()
    return {
        **g.metadata,
        "traffic_status": _t().get_status(),
        "blocked_roads": g.get_blocked_summary(),
    }


@app.get("/api/network/major-roads")
def major_roads():
    g = _g()
    return {
        "count": len(g.major_roads),
        "roads": g.get_major_roads_state(),
        "blocked": g.get_blocked_summary(),
    }


@app.get("/api/traffic/scenarios")
def traffic_scenarios():
    return {
        "status": _t().get_status(),
        "scenarios": _t().list_scenarios(),
    }


@app.post("/api/traffic/scenario")
def set_traffic_scenario(req: TrafficScenarioRequest):
    try:
        status = _t().apply_scenario(req.scenario, seed=req.seed, preserve_manual=True)
        return {
            "status": status,
            "roads": _g().get_major_roads_state(),
            "blocked": _g().get_blocked_summary(),
        }
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.put("/api/traffic/edge")
def update_edge_traffic(req: EdgeUpdateRequest):
    try:
        res = _t().update_edge(
            edge_id=req.edge_id,
            traffic_multiplier=req.traffic_multiplier,
            roughness_score=req.roughness_score,
            speed_breakers=req.speed_breakers,
            blocked=req.blocked,
            bidirectional=req.bidirectional,
        )
        return {**res, "traffic_status": _t().get_status()}
    except KeyError as e:
        raise HTTPException(status_code=404, detail=str(e))


@app.post("/api/traffic/reset")
def reset_traffic():
    status = _t().reset_all(clear_blockages=True)
    return {
        "status": status,
        "roads": _g().get_major_roads_state(),
        "blocked": _g().get_blocked_summary(),
    }


@app.post("/api/roads/block")
def block_road(req: RoadBlockRequest):
    try:
        res = _t().block_road(req.edge_id, bidirectional=req.bidirectional, reason=req.reason)
        return {**res, "blocked": _g().get_blocked_summary()}
    except KeyError as e:
        raise HTTPException(status_code=404, detail=str(e))


@app.post("/api/roads/unblock")
def unblock_road(req: RoadBlockRequest):
    try:
        res = _t().unblock_road(req.edge_id, bidirectional=req.bidirectional)
        return {**res, "blocked": _g().get_blocked_summary()}
    except KeyError as e:
        raise HTTPException(status_code=404, detail=str(e))


@app.get("/api/roads/blocked")
def get_blocked_roads():
    return {"blocked": _g().get_blocked_summary()}


def _dispatch_origin(req):
    """A GPS fix controls the vehicle position, never the inventory owner."""
    if req.hospital_id == req.supplier_id:
        raise HTTPException(400, "Choose a supplier other than the receiving hospital.")
    supplier = _g().blood_bank if req.supplier_id == "B01" else _g().get_hospital(req.supplier_id)
    return _gps_node(req.origin.lat, req.origin.lon) if req.origin else supplier["road_node_id"]


@app.post("/api/routes/calculate")
def calculate_routes(req: RouteRequest):
    try:
        return _dispatch(req.traffic_id).calculate_routes(
            origin_node=_dispatch_origin(req),
            hospital_id=req.hospital_id,
            mode=req.mode,
            alpha_roughness=req.alpha_roughness,
            beta_speed_breaker=req.beta_speed_breaker,
            deadline_min=req.deadline_min,
            k_alternatives=req.k_alternatives,
        )
    except KeyError as e:
        raise HTTPException(status_code=404, detail=str(e))


@app.post("/api/routes/alternatives")
def route_alternatives(req: RouteRequest):
    try:
        return _dispatch(req.traffic_id).calculate_routes(
            origin_node=_dispatch_origin(req),
            hospital_id=req.hospital_id,
            mode=req.mode,
            alpha_roughness=req.alpha_roughness,
            beta_speed_breaker=req.beta_speed_breaker,
            deadline_min=req.deadline_min,
            k_alternatives=3,
        )
    except KeyError as e:
        raise HTTPException(status_code=404, detail=str(e))


@app.post("/api/routes/compare")
def compare_routes(req: RouteRequest):
    try:
        return _dispatch(req.traffic_id).compare_modes(
            origin_node=_dispatch_origin(req),
            hospital_id=req.hospital_id,
            alpha_roughness=req.alpha_roughness,
            beta_speed_breaker=req.beta_speed_breaker,
            deadline_min=req.deadline_min,
        )
    except KeyError as e:
        raise HTTPException(status_code=404, detail=str(e))


@app.post("/api/routes/reroute")
def reroute(req: RerouteRequest):
    try:
        if req.gps:
            _gps_node(req.current_lat, req.current_lon)
        return _dispatch(req.traffic_id).reroute_from_position(
            hospital_id=req.hospital_id,
            current_lat=req.current_lat,
            current_lon=req.current_lon,
            current_edge_id=None if req.gps else req.current_edge_id,
            mode=req.mode,
            alpha_roughness=req.alpha_roughness,
            beta_speed_breaker=req.beta_speed_breaker,
            deadline_remaining_min=req.deadline_remaining_min,
        )
    except KeyError as e:
        raise HTTPException(status_code=404, detail=str(e))


@app.post("/api/resilience/analyse")
def resilience_analyse(req: ResilienceRequest):
    try:
        return _r().analyse_resilience(
            hospital_id=req.hospital_id,
            mode=req.mode,
            alpha_roughness=req.alpha_roughness,
            beta_speed_breaker=req.beta_speed_breaker,
            max_segments=req.max_segments,
            bidirectional=req.bidirectional,
        )
    except KeyError as e:
        raise HTTPException(status_code=404, detail=str(e))


@app.post("/api/algorithm/trace")
def algorithm_trace(req: AlgorithmTraceRequest):
    try:
        if req.mode == "educational":
            return trace_educational_graph(
                source=req.source,
                target=req.target,
                blocked_edge_ids=req.blocked_edge_ids,
            )
        return _r().trace_jammu_route(
            hospital_id=req.hospital_id,
            mode=req.routing_mode,
            alpha_roughness=req.alpha_roughness,
            beta_speed_breaker=req.beta_speed_breaker,
            max_steps=req.max_steps,
        )
    except KeyError as e:
        raise HTTPException(status_code=404, detail=str(e))


@app.get("/api/inventory")
def get_inventory():
    return _inv().get_snapshot()


@app.put("/api/inventory")
def update_inventory(req: InventoryUpdateRequest):
    try:
        return _inv().update(req.groups, req.low_stock_threshold, req.facility_id)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.post("/api/inventory/reset")
def reset_inventory(facility_id: str = "B01"):
    try:
        return _inv().reset(facility_id)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.post("/api/delivery/start")
def start_delivery(req: DeliveryStartRequest):
    try:
        route_resp = _dispatch(req.traffic_id).calculate_routes(
            origin_node=_dispatch_origin(req),
            hospital_id=req.hospital_id,
            mode=req.mode,
            alpha_roughness=req.alpha_roughness,
            beta_speed_breaker=req.beta_speed_breaker,
            deadline_min=req.deadline_min,
            k_alternatives=max(1, req.route_index + 1),
        )
    except KeyError as e:
        raise HTTPException(status_code=404, detail=str(e))

    if not route_resp["reachable"] or not route_resp["routes"]:
        raise HTTPException(
            status_code=409,
            detail="Cannot start delivery: destination is unreachable due to road closures.",
        )

    if req.origin and not route_resp["routes"][0]["segments"]:
        raise HTTPException(409, "Already at the destination junction.")
    delivery_id = f"LL-{uuid.uuid4().hex[:6].upper()}"
    try:
        _inv().reserve(delivery_id, req.blood_group, req.units, req.supplier_id, req.hospital_id)
    except ValueError as e:
        raise HTTPException(status_code=409, detail=str(e))

    selected_idx = min(req.route_index, len(route_resp["routes"]) - 1)
    selected_route = route_resp["routes"][selected_idx]

    active = state["active_deliveries"]  # type: ignore[assignment]
    record = {
        "delivery_id": delivery_id,
        "hospital": route_resp["hospital"],
        "supplier_id": req.supplier_id,
        "blood_group": req.blood_group,
        "units": req.units,
        "priority": req.priority,
        "deadline_min": req.deadline_min,
        "mode": req.mode,
        "status": "in_transit",
        "route": selected_route,
    }
    active[delivery_id] = record  # type: ignore[index]
    return {
        **record,
        "inventory": _inv().get_snapshot(),
    }


@app.post("/api/delivery/pause")
def pause_delivery(req: DeliveryActionRequest):
    active = state["active_deliveries"]  # type: ignore[assignment]
    rec = active.get(req.delivery_id)  # type: ignore[union-attr]
    if not rec:
        raise HTTPException(status_code=404, detail="Delivery not found.")
    rec["status"] = "paused"
    return {"delivery_id": req.delivery_id, "status": "paused"}


@app.post("/api/delivery/resume")
def resume_delivery(req: DeliveryActionRequest):
    active = state["active_deliveries"]  # type: ignore[assignment]
    rec = active.get(req.delivery_id)  # type: ignore[union-attr]
    if not rec:
        raise HTTPException(status_code=404, detail="Delivery not found.")
    rec["status"] = "in_transit"
    return {"delivery_id": req.delivery_id, "status": "in_transit"}


@app.post("/api/delivery/cancel")
def cancel_delivery(req: DeliveryActionRequest):
    active = state["active_deliveries"]  # type: ignore[assignment]
    rec = active.get(req.delivery_id)  # type: ignore[union-attr]
    if not rec:
        return {"delivery_id": req.delivery_id, "status": "cancelled", "inventory": _inv().get_snapshot()}
    released = _inv().cancel(req.delivery_id)
    rec["status"] = "cancelled"
    return {
        "delivery_id": req.delivery_id,
        "status": "cancelled",
        "units_released": released,
        "inventory": _inv().get_snapshot(),
    }


@app.post("/api/delivery/complete")
def complete_delivery(req: DeliveryActionRequest):
    active = state["active_deliveries"]  # type: ignore[assignment]
    rec = active.get(req.delivery_id)  # type: ignore[union-attr]
    if not rec:
        raise HTTPException(status_code=404, detail="Delivery not found.")
    consumed = _inv().complete(req.delivery_id)
    rec["status"] = "completed"
    if consumed:
        hist = state["session_history"]  # type: ignore[assignment]
        sim_time = round(float(req.elapsed_sim_min or rec["route"]["eta_min"]), 2)
        dl_status = "ON TRACK" if sim_time <= rec["deadline_min"] - 5 else ("AT RISK" if sim_time <= rec["deadline_min"] else "DELAYED")
        hist.insert(0, {  # type: ignore[union-attr]
            "delivery_id": req.delivery_id,
            "hospital_name": rec["hospital"]["name"],
            "supplier_id": rec["supplier_id"],
            "blood_group": rec["blood_group"],
            "units": rec["units"],
            "priority": rec["priority"],
            "mode": rec["mode"],
            "eta_min": rec["route"]["eta_min"],
            "completion_min": sim_time,
            "distance_km": rec["route"]["distance_km"],
            "reroutes": int(req.reroute_count or 0),
            "deadline_status": dl_status,
            "status": "Completed (Simulated)",
        })
    return {
        "delivery_id": req.delivery_id,
        "status": "completed",
        "units_consumed": consumed,
        "inventory": _inv().get_snapshot(),
        "session_history": state["session_history"],
    }


@app.get("/api/delivery/history-preview")
def history_preview():
    return {
        "label": "Future Product Feature – Demonstration Preview",
        "session_records": state["session_history"],
        "sample_records": [
            {
                "delivery_id": "DEMO-101",
                "hospital_name": "SMGS Hospital",
                "blood_group": "O+",
                "units": 4,
                "priority": "emergency",
                "mode": "fastest_delivery",
                "eta_min": 4.2,
                "completion_min": 4.5,
                "distance_km": 1.65,
                "reroutes": 0,
                "deadline_status": "ON TRACK",
                "status": "Sample Preview",
            },
            {
                "delivery_id": "DEMO-102",
                "hospital_name": "ASCOMS Hospital",
                "blood_group": "A-",
                "units": 2,
                "priority": "routine",
                "mode": "blood_sensitive",
                "eta_min": 14.8,
                "completion_min": 15.6,
                "distance_km": 8.40,
                "reroutes": 1,
                "deadline_status": "ON TRACK",
                "status": "Sample Preview",
            },
            {
                "delivery_id": "DEMO-103",
                "hospital_name": "Sudan Heart Care Centre",
                "blood_group": "AB-",
                "units": 1,
                "priority": "emergency",
                "mode": "fastest_delivery",
                "eta_min": 18.9,
                "completion_min": 19.7,
                "distance_km": 11.20,
                "reroutes": 2,
                "deadline_status": "AT RISK",
                "status": "Sample Preview",
            },
        ],
    }


@app.post("/api/analytics/compare-all")
def compare_all(req: CompareAllRequest):
    return _an().compare_all_hospitals(
        alpha_roughness=req.alpha_roughness,
        beta_speed_breaker=req.beta_speed_breaker,
        deadline_min=req.deadline_min,
        runs_per_metric=req.runs_per_metric,
    )
