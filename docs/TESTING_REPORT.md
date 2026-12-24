# LifeLink — Genuine Testing & Verification Report

**Date:** `2026-12-23`  
**Environment:** Windows 11, Python 3.14.4, Node v24.18.0, Chrome (Playwright)  

## 1. Automated Unit & Integration Tests (`python backend/tests/run_all.py`)
**Result: PASSED (12/12 unit tests + 9/9 API integration checks)**

| Test Name | Status | Notes |
|---|---|---|
| `test_known_shortest_path` | PASS | Exact cost `8.0` and path `A→C→B→D` |
| `test_directed_restriction` | PASS | Reverse path on one-way edge unreachable |
| `test_source_equals_destination` | PASS | Cost `0.0`, single-node path |
| `test_zero_weight_edge` | PASS | Exact cost `2.0` |
| `test_parallel_edges_selects_cheaper` | PASS | Picked `e_fast` (`3.5`) over `e_slow` (`12.0`) |
| `test_blocked_edge_excluded` | PASS | Rerouted cleanly around blocked `e1` |
| `test_disconnected_graph` | PASS | Returned `reachable = False` |
| `test_negative_weight_rejected` | PASS | Raised `ValueError` as required |
| `test_equal_cost_paths_accepted` | PASS | Accepted valid optimal tie path |
| `test_yen_k_shortest_paths` | PASS | 3 distinct sorted paths (`4.0`, `5.0`, `7.0`) |
| `test_jammu_graph_matches_networkx_reference` | PASS | Matched NetworkX across H01, H02, H03, H05, H12, H15 on real 24,776-node graph; all 15 hospitals reachable in all 3 modes |
| `test_inventory_reservation_lifecycle` | PASS | Over-request rejected, idempotent reserve/complete/cancel verified |
| FastAPI `/api/health`, `/api/hospitals`, `/api/routes/*`, `/api/resilience/analyse`, `/api/algorithm/trace`, `/api/analytics/compare-all` | PASS | All returned HTTP 200 with verified payloads |

## 2. Frontend Build Verification (`npm --prefix frontend run build`)
- **Result: PASS** — `tsc` succeeded with 0 TypeScript errors; Vite bundled cleanly into `frontend/dist/`.

## 3. Headless Browser Visual QA (`python scripts/visual_qa.py`)
- **Desktop Viewport (`1440×900`):** Verified Dispatch Dashboard (Standard + Hybrid Satellite), Active Delivery animation & turn-by-turn banner, Dark Mode (with muted OSM tiles), Algorithm Lab (12-node classroom graph step-by-step relaxation + stale Min-Heap entry), Analytics (live 15-hospital Recharts charts), Route Resilience (critical road map + backup detour table).
- **Mobile Viewport (`390×844`):** Verified responsive layout, hospital dropdown, map interaction, zero horizontal overflow.
- **Runtime Errors:** `0` console errors (fixed favicon 404 from initial pass), `0` uncaught page errors, `0` failed `/api/*` requests.

## 4. Defects Found & Resolved During QA
1. Initial `favicon.ico` 404 console warning → added inline SVG blood-drop favicon.
2. Traffic legend pill opacity used invalid Tailwind v3 step `bg-white/92` → changed to `bg-white/95 dark:bg-slate-900/95`.
3. Mobile initial render briefly showed "O+ out of stock" before `/api/inventory` resolved → guarded `stockError` until `inventory !== null`.
4. Dark mode OSM tiles were too bright next to dark navy panels → applied muted invert filter exclusively to `.dark .ll-map-standard .leaflet-tile-pane` (satellite imagery untouched).
5. Analytics showed blank container during multi-second live benchmark → lowered default `runs_per_metric` to `1` for snappy interactive response and added explicit loading spinner card.

## 5. Known Limitations / Untested Items
- End-to-end clicking through all 8 Demo Mode dropdown scenarios manually in the browser was not individually screenshotted (backend endpoints and Scenarios 1–3 logic were verified).
- OSM turn-restriction relations (`type=restriction`) remain out of scope. The optional TomTom integration has offline fixture coverage. Provider credentials and physical GPS still require field verification.
- Initial graph refresh (`scripts/download_network.py`) requires internet access; runtime routing works 100% offline from the cached `data/network/` files.
