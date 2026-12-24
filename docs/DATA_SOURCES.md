# Data Sources & Academic Assumptions

## 1. Real Geographical Data
- **Road Network Source:** OpenStreetMap contributors (ODbL 1.0), extracted via Overpass API (`lz4.overpass-api.de`) on `2026-12-22`.
- **Bounding Box (SW–NE):** `32.652, 74.800` to `32.770, 74.935` (Jammu City urban area + buffer).
- **Extracted Raw Data:** `103,873` nodes, `14,182` driveable ways (`10.22 MB` cached in `data/network/jammu_osm_raw.json`).
- **Topologically Simplified Largest Strongly Connected Component:** `24,776` nodes, `60,107` directed edges (`2,510` named edges, `172` with explicit OSM `maxspeed` tags).
- **Hospital Verification:** Verified against OpenStreetMap Overpass API and Nominatim. See `data/hospitals.json` and the **About Project** tab for exact OSM refs, coordinates, snap distances (`12.0 m` to `94.5 m`), and 4 documented same-campus substitutions.

## 2. Map Tile Providers & Attribution
- **Standard Road Map:** OpenStreetMap (`© OpenStreetMap contributors`), free, no API key required.
- **Satellite Imagery:** Esri World Imagery (`© Esri, Maxar, Earthstar Geographics`), publicly accessible for academic viewing.
- **Hybrid Overlay:** Esri World Transportation & World Boundaries reference tiles layered above World Imagery.
- No unauthorised Google Maps tile endpoints are used.

## 3. Simulated Parameters & Fallback Assumptions
- **Fallback Free-Flow Speeds (km/h):** `motorway 70`, `trunk 55`, `primary 45`, `secondary 38`, `tertiary 30`, `unclassified 24`, `residential 20`, `living_street/service 15`.
- **Traffic Multipliers:** Free Flow `1.0×`, Light `1.2×`, Moderate `1.5×`, Heavy `2.5×`, Severe `4.0×`.
- **Road Roughness (0–10) & Speed Breakers:** Deterministically generated with `SIMULATION_SEED = 42` conditioned loosely on road class.
- **Blood-Sensitive Weights:** Defaults `α = 1.5` cost-min/roughness-km, `β = 0.3` cost-min/speed-breaker.
- **Deadline Thresholds:** ON TRACK `> 5 min`, AT RISK `0–5 min`, DELAYED `< 0 min`.
- **Simulated Blood Inventory:** Initialized from `data/inventory.json`, persisted locally in SQLite (`data/lifelink_inventory.db`), default low-stock threshold `10` units.

## 4. Known Verification Limitations
- Turn-restriction relations (`type=restriction`) from OSM are not enforced.
- Snapping links hospital coordinates to the nearest driveable intersection node in the largest SCC (`12–94.5 m`).
- Academic scenario only — no real delivery agreement with GMC Blood Bank is claimed.

## 5. Optional dispatch sources

The browser supplies a foreground location estimate. Fixes expire after 30 seconds. An accuracy radius over 100 m enables approximate mode with automatic retries. Users can preview routes, sample traffic and start a trip from the estimate. Turn guidance and automatic off-route detection resume when accuracy improves to 100 m or better. Arrival still requires manual confirmation near the destination and accuracy within 60 m. The vehicle marker stays at the browser position. Projecting it onto the planned road geometry estimates progress, which can be ambiguous near parallel streets.

TomTom Flow Segment Data supplies current and free-flow speeds for sampled road points. A match requires a route edge midpoint within 22 m of similarly directed geometry and confidence of at least 0.4. These are prototype heuristics. The multiplier is the ratio of free-flow to current speed, bounded to 1 through 6. Low-confidence readings and reported closures are skipped. Manual overrides take precedence. Matching is approximate and does not verify road safety, incidents or closures. No coverage across the full city is assumed.
