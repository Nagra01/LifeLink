# LifeLink — Intelligent Blood Delivery and Resilient Route Optimisation System

*Every Drop Matters. Every Minute Counts.*

An academic B.Tech Data Structures & Algorithms prototype for Jammu City, Jammu and Kashmir, India.

[GPL-3.0-only](LICENSE) · [OpenStreetMap data and attribution](data/LICENSE.md) · [Setup](#4-quick-start-windows)

---

## 1. Overview & Problem Statement
Transporting blood from a central blood bank to hospitals suffers delays from urban congestion, road blockages, speed breakers, and poor road surfaces. Conventional shortest-distance routing ignores these factors and frequently misses emergency deadlines.

**LifeLink** models the **actual OpenStreetMap road network of Jammu City** (`24,776` intersections, `60,107` directed road segments) as a weighted directed multigraph and computes optimal, alternative, and resilient blood delivery routes using a **custom, from-scratch Dijkstra's Algorithm**.

## 2. Three Core USPs
1. **USP 1 — Blood-Sensitive Route Optimisation:** Multi-parameter edge weight `W = T + αR + βS` balancing traffic-adjusted travel time (`T`), distance-scaled simulated road roughness (`R`), and simulated speed breakers (`S`). Adjustable `α` and `β` controls let students demonstrate genuine trade-offs honestly.
2. **USP 2 — Emergency Deadline-Aware Delivery:** Live countdown, time buffer (`Remaining Deadline − Remaining ETA`), `ON TRACK / AT RISK / DELAYED` classification, and automatic advisories when switching from Blood-Sensitive to Fastest Delivery saves a critical deadline.
3. **USP 3 — Route Resilience Analysis:** Deterministic hypothetical road-failure sensitivity scan that temporarily removes individual road segments along the primary route, re-runs custom Dijkstra, measures percentage delay, and visualizes critical roads & backup detours directly on the map.

## 3. Technology Stack
- **Frontend:** React 18, TypeScript, Vite, Tailwind CSS, Leaflet.js / React Leaflet, Recharts, Lucide React
- **Backend:** Python 3.10+, FastAPI, Uvicorn, Pydantic, SQLite (simulated inventory persistence)
- **Geospatial Data:** © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), cached JSON graph under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). The preparation script can also generate GraphML.
- **Algorithms (From Scratch):** Custom Binary Min-Heap Dijkstra (`heapq`), Yen's K-Shortest Loopless Paths, Graph Resilience Analyzer

## 4. Quick Start (Windows)
Install Python 3.10+ and Node.js 22 LTS or newer with npm. Clone the repository and open its root folder.

```powershell
git clone https://github.com/Nagra01/LifeLink.git
cd LifeLink
```

Simulation runs without a TomTom key. Keep local credentials in the ignored `.env` file. Never add a real key to `.env.example`, frontend code, screenshots or issues.

### Option A: One-Click Scripts
1. Run `setup.bat` once to install Python and Node dependencies (cached Jammu graph is already included).
2. Double-click `start.bat` to launch both servers and open `http://localhost:5173`.

### Option B: Manual Commands
```powershell
# Terminal 1, from the repository root
python -m venv backend\.venv
backend\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
backend\.venv\Scripts\python.exe -m uvicorn main:app --app-dir backend --host 127.0.0.1 --port 8000

# Terminal 2, from the repository root
npm --prefix frontend ci
npm --prefix frontend run dev
```

### Optional live sources

Open Dispatch on localhost or HTTPS. Both sources default to simulation.

- **Live GPS** uses the location of the device running this browser. Grant location access and keep the page open. The marker shows the device fix with its accuracy circle. Dispatch routes from the nearest Jammu junction within 350 m. A device outside the graph can still use simulation. Switch back before starting, or cancel an active GPS trip to stop tracking. Live progress uses location, not the speed control. Confirm arrival near the destination.
- **Live traffic** works with either vehicle mode. Set `TOMTOM_API_KEY` in the server environment or copy `.env.example` to `.env` in the project root and fill the empty key. Restart the backend and reload the page. Use a key with [TomTom Traffic API access](https://docs.tomtom.com/traffic-api/documentation/tomtom-maps/v1/traffic-flow/flow-segment-data). Keep the key on the backend.
- Select live traffic before or after choosing GPS. The first request waits for a route. Each refresh sends up to six sampled road points to TomTom, initially and every 90 seconds while enabled. Provider quotas and charges may apply. Matched edges use traffic speed ratios in dispatch routing and ETA. Other edges use the selected simulation. Changing origin mode or hospital clears old readings and requests new ones after the 30-second rate limit. The map's Traffic button only controls the overlay.
- **Privacy** The browser sends fixes to the local backend for route calculations. The app does not save a GPS track. Map providers receive tile requests. Traffic queries use road coordinates and do not include blood group or inventory. This is a foreground academic prototype with simulated inventory, not an emergency service.

## 5. Geographical Data Preparation (Optional Refresh)
The Jammu road network is already downloaded and cached in `data/network/`. To refresh from OpenStreetMap:
```powershell
python scripts\download_network.py --force
python scripts\prepare_graph.py
```

## 6. Running Automated Tests
```powershell
python backend\tests\run_all.py
```
Compares custom Dijkstra results against NetworkX *solely inside the test suite*, verifies Yen's K-shortest paths, edge cases (negative weights, parallel edges, zero weights, blocked edges, disconnected graphs), inventory reservation lifecycle, and FastAPI endpoint integration.

For the GPS and traffic regression suite run `backend\.venv\Scripts\python.exe -m pytest -q backend/tests`. To check desktop and mobile in Chrome with emulated GPS and offline traffic fixtures, build with `npm --prefix frontend run build` and run `python scripts/check_dispatch.py` on Windows with Playwright installed.

## 7. Data Integrity Disclaimer
> *Academic simulation using geographical road data and simulated operational conditions. Not intended for real emergency dispatch or clinical decision-making.*

- **Real:** Jammu OSM road graph, geometries, lengths, one-way restrictions, verified B01 + 15 hospital coordinates.
- **Simulated by default:** Traffic and vehicle motion. Roughness, speed breakers, manual closures, inventory and deadlines remain simulated.
- **Calculated:** Dijkstra paths, Yen's alternatives, resilience delays, runtime benchmarks.

See [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md), [docs/ALGORITHM_EXPLANATION.md](docs/ALGORITHM_EXPLANATION.md), and [docs/VIVA_QUESTIONS.md](docs/VIVA_QUESTIONS.md) for complete academic reference material.

## 8. License

Copyright © 2026 Nagra01 and LifeLink contributors.

LifeLink's original software and documentation are licensed under the [GNU General Public License, version 3 only](LICENSE) (`GPL-3.0-only`). The software comes without warranty.

The included Jammu road and facility databases are © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) and licensed separately under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). See [data licensing details](data/LICENSE.md). Third-party dependencies retain their respective licenses.
