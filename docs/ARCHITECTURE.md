# Architecture & Future Scope

## Architecture Summary
- **Data Pipeline (`scripts/`):** `verify_hospitals.py` -> `download_network.py` -> `prepare_graph.py` -> cached GraphML + JSON graph.
- **Algorithm Layer (`backend/algorithms/`):** Pure Python `dijkstra.py`, `yen.py`, `edge_weights.py`, `resilience.py`, `algorithm_trace.py`. Zero external routing engine calls.
- **Service Layer (`backend/services/`):** `graph_service.py`, `traffic_service.py`, `routing_service.py`, `inventory_service.py` (SQLite), `analytics_service.py`.
- **API Layer (`backend/main.py`):** FastAPI REST endpoints under `/api/*`.
- **Presentation Layer (`frontend/src/`):** React + TypeScript + Vite SPA with Leaflet interactive map, custom SVG Algorithm Lab canvas, and Recharts analytics.

## Dispatch inputs
- Browser geolocation watches are opt-in. The client projects fixes onto route geometry for progress. The backend snaps a GPS origin to the cached graph for calculations, comparisons, dispatch and rerouting.
- `POST /api/traffic/live` accepts road edge IDs. The server samples TomTom through `live_flow.py` and returns a short-lived snapshot ID. Dispatch requests can pass `traffic_id` to apply a copy of the affected edges to Dijkstra and Yen. Analytics and classroom experiments stay simulated.
- The local API uses one worker with in-memory snapshots. Each snapshot expires after 150 seconds. Provider batches are limited to one per 30 seconds per process.

## Future Scope (Not Implemented in Current Prototype)
- Remote fleet telemetry across multiple devices
- Multi-blood-bank hub-and-spoke dispatch across J&K
- IoT cold-chain temperature monitoring inside blood transport boxes
- Secure role-based authentication & encrypted audit trails
- Permanent database-backed delivery history & downloadable reports
- Native mobile companion app for drivers and hospital reception desks
- Multi-vehicle fleet route optimisation and hospital-system integration
