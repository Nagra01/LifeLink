# LifeLink

**Blood delivery and resilient route optimisation in Jammu, India**

[Open the GitHub Pages demo](https://nagra01.github.io/LifeLink/) · [Deployment history](https://github.com/Nagra01/LifeLink/actions/workflows/pages.yml) · [Project licence](LICENSE) · [Data credits](data/LICENSE.md)

LifeLink is an academic simulator for exploring how a delivery route changes when a hospital needs blood, a road closes, or the nearest supplier runs short. It runs Dijkstra’s algorithm on a Jammu street network with **24,776 nodes and 60,107 directed edges**. The map connects **15 receiving hospitals** and **GMC Blood Bank**.

> [!IMPORTANT]
> All inventory, supplier relationships, deadlines and deliveries are fictional simulation inputs. LifeLink cannot verify clinical suitability, actual availability or hospital agreements. Never use it for emergency dispatch, transfusion decisions or medical transportation.

## Try a hospital transfer

1. In **Dispatch**, leave location on **Simulated**. Choose **H12 — SDDM Hospital** as the receiving hospital and request **2 units of O+**.
2. Under **Supply from**, select **H03 — Government Hospital, Gandhi Nagar**. The list shows the available units for that group at each location. **Nearest** picks the closest stocked supplier by straight-line distance to the recipient.
3. Click **Compare** to see how the three route preferences affect distance, ETA and road quality. Change the traffic scenario to **Evening Rush Hour** and calculate again.
4. Choose **Start Simulated Delivery**. Use **50x** to speed up the trip or **Block Road** to test a detour.
5. Check **Stock** at both locations and review **History**. Starting reserves units at H03. Cancelling restores them. Completing the trip credits H12, which can then supply another hospital.

The **Liquid Glass** appearance is enabled by default. **Settings** lets you switch to solid panels or change between light and dark mode. Appearance preferences stay in the browser.

## How the supply network works

Every mapped hospital can request its exact blood group from **any other mapped hospital or GMC** with enough simulated stock. Each location has its own counts for eight blood groups. A transfer must come from one facility, and the recipient cannot supply itself. The nearest shortcut does not account for road closures or driving time. Check the route preview before starting.

| Simulation role | Locations | What it means in LifeLink |
| --- | --- | --- |
| Mother bank | B01 GMC, H01 SMGS, H03 Gandhi Nagar, H05 ASCOMS | Larger starting inventories |
| Storage centre | H02 Super Speciality, H04 Sarwal, H13 JK Medicity | Smaller inventories with suggested replenishment links |
| Hospital | H06–H12, H14, H15 | Can request blood and transfer available stock |

The suggestions in [the stock fixture](data/inventory.json) are optional. For example, H02 lists GMC and SMGS, and H12 lists Gandhi Nagar and ASCOMS. The existing [15 mapped destinations](data/hospitals.json) are preserved. H06–H09 refer to Bee Enn, Maxx Lyfe, Rajiv Gandhi and National Hospital. No unverified location has been added as a pickup point.

## Routing and analysis

The routing engine keeps a directed adjacency list and a binary min-heap. It skips closed edges and uses non-negative costs. The primary path minimises the sum of the selected cost over all its road segments.

| Preference | Cost per segment |
| --- | --- |
| **Shortest** | Road length in metres |
| **Fastest** | Estimated free-flow minutes multiplied by the traffic factor |
| **Blood-sensitive** | Traffic-adjusted minutes plus `α × roughness exposure + β × speed breakers` |

Roughness exposure is distance in kilometres multiplied by the simulated roughness score divided by 10. The default penalties are **α = 1.5** and **β = 0.3**. They illustrate a trade-off between time and road quality and have no clinical interpretation. The displayed ETA excludes these penalties.

- **Dispatch** offers up to three routes. The browser uses a bounded Yen-style search, sampling up to 32 spur points per pass and filtering heavily overlapping alternatives. Some destinations have fewer distinct options.
- **Lab** steps through the priority queue, settled nodes and path reconstruction on a 12-node teaching graph or the Jammu network.
- **Analytics** compares the three preferences across all 15 destinations and exports results as CSV.
- **Resilience** temporarily removes road segments and measures delays or loss of connectivity.
- **About** shows each facility’s map reference and distance to its routing junction.

The guided scenarios and network benchmarks use GMC as a common starting point. Individual dispatches use the chosen supplier, or the device position when Live GPS is on.

## GitHub Pages and local features

**GitHub Pages is the only public deployment.** The [Pages workflow](.github/workflows/pages.yml) builds the React app and packages the road graph on pushes to `main`. It publishes only `frontend/dist` under `/LifeLink/`. A Web Worker calculates routes in each visitor’s browser. No Python server or traffic key is deployed.

| Feature | GitHub Pages | Local app |
| --- | --- | --- |
| Routing | JavaScript Web Worker | Python and FastAPI |
| Location | Simulated or Live GPS | Simulated or Live GPS |
| Traffic | Ten simulated scenarios | Same scenarios plus optional TomTom samples |
| Inventory and history | Separate for each tab, reset on reload | SQLite inventory and server-session history |
| External resources | Map tiles and fonts | Map tiles, fonts and optional TomTom traffic |

**Live GPS** requires browser permission and a recent position near the Jammu network. On Pages, the app processes coordinates in the tab. Locally, the browser sends them to FastAPI. GPS represents the vehicle after pickup. The selected supplier still owns the reserved stock. If you are outside Jammu, use **Simulated** to explore the network.

Map providers receive tile requests for the area in view. Road geometry comes from a fixed OpenStreetMap snapshot. Most speed limits are estimates. Congestion, surface quality, speed breakers and closures are simulated on Pages. Travel times can differ across the browser and Python implementations.

## Development for authorised users

Use Node.js 22, npm and Python 3.12. The prepared network is included. A current browser with Web Workers and gzip decompression support is required for the Pages build.

### Preview the Pages build

Run these commands from the repository root with Python available as `python`.

```sh
npm ci --prefix frontend
npm run build:pages --prefix frontend
npm run preview:pages --prefix frontend
```

Open [localhost on port 4173](http://localhost:4173/LifeLink/). The [packaging script](scripts/build_pages.py) reads the checked-in JSON and simulation constants using the Python standard library. It creates a compressed `jammu.bin` file for the worker. Opening the HTML directly from disk bypasses the required HTTP paths.

### Run the local FastAPI app

On Windows, run `setup.bat` once, then `start.bat`. For manual setup, create a virtual environment from the repository root.

```sh
python -m venv backend/.venv
# Windows PowerShell
.\backend\.venv\Scripts\Activate.ps1
# macOS or Linux shells
# source backend/.venv/bin/activate
python -m pip install -r backend/requirements.txt
python -m uvicorn main:app --app-dir backend --host 127.0.0.1 --port 8000
```

In a second terminal, run `npm ci --prefix frontend` and `npm run dev --prefix frontend`. Open [the local app](http://localhost:5173/) or [the API reference](http://127.0.0.1:8000/docs).

**Optional local traffic.** Set `TOMTOM_API_KEY` in the server environment or the ignored root `.env` file using [the example](.env.example). Restart FastAPI and select **Live traffic**. The backend samples up to six road locations per refresh. Unmatched roads retain simulated conditions. Keep the key out of client code, `VITE_*` variables, repository files and Pages build artifacts.

### Tests and code guide

Run `python -m pytest -q backend/tests` with the backend environment active. The suite covers routing, GPS range checks, mocked traffic responses and hospital stock transfers. Run `npm run build:pages --prefix frontend` to type-check the interface and build the public app.

| Source | Purpose |
| --- | --- |
| [Browser routing](frontend/src/services/graph.js) and [worker](frontend/src/services/runtime.js) | Pages routing, traffic, stock and session state |
| [React screens](frontend/src/pages) and [components](frontend/src/components) | Map, dispatch, analysis and settings |
| [Python algorithms](backend/algorithms) and [services](backend/services) | Local routing, live traffic adapter and inventory |
| [Network metadata](data/network/metadata.json) and [data sources](docs/DATA_SOURCES.md) | Geographic coverage, preparation and assumptions |
| [Algorithm notes](docs/ALGORITHM_EXPLANATION.md) | Weight formulas and routing concepts |

## Licence and attribution

**Copyright © 2026 Nishkarsh Singh Nagra. All rights reserved.**

The [LifeLink Proprietary Software License](LICENSE) governs the original project materials. Public access does not grant general permission to use, modify, redistribute or host them. The licence preserves applicable statutory rights, GitHub platform permissions and rights validly granted under earlier licences. Contact [Nishkarsh Singh Nagra](https://github.com/Nagra01) for written permission.

Road and facility databases are © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). See [data licensing](data/LICENSE.md) for scope and attribution. Map tiles, third-party packages and external services retain their respective terms.
