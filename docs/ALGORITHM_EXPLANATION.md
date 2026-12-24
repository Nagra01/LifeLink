# Algorithm Explanation — LifeLink

## 1. Graph Representation of Jammu City
Jammu's driveable road network is represented as a **weighted directed multigraph** `G = (V, E)`:
- **Vertices `V` (`24,776`):** Road intersections and endpoints extracted from OpenStreetMap.
- **Directed Edges `E` (`60,107`):** Driveable road segments preserving `oneway` rules, parallel edges, and complete intermediate lat/lon polyline geometry.
- **Adjacency List:** `Dict[node_id, List[AdjEdge]]` enabling `O(1)` lookup of outgoing roads from any junction and `O(V + E)` memory usage.

## 2. Custom Dijkstra's Algorithm (`backend/algorithms/dijkstra.py`)
1. Initialize `dist[source] = 0`, all others `∞`, empty `settled` set, and push `(0, source)` onto a binary Min-Heap (`heapq`).
2. Pop `(d, u)` with minimum tentative cost (**Extract-Min**).
3. **Stale Entry Handling:** Because Python's `heapq` has no `decrease-key`, better paths push duplicate entries. When popped later, `if u in settled: continue` discards stale entries in `O(1)`.
4. Permanently settle `u`. Stop early when `u == target`.
5. For every outgoing non-blocked edge `(u → v, w)`:
   - Reject negative weights with `ValueError`.
   - **Edge Relaxation:** If `d + w < dist[v]`, update `dist[v]`, record `predecessor[v] = (u, edge)`, and push `(d + w, v)`.
6. Backtrack `predecessor` from `target` to `source` to recover the ordered road segments and full geographical geometry.

### Complexity
- **Theoretical Time:** `O((V + E) log V)`
- **With Lazy Deletion on Multigraph:** `O((V + E) log E)` (equivalent to `O((V + E) log V)` since `E` is bounded polynomially by `V`).
- **Space:** `O(V + E)`

## 3. Three Edge-Weight Objectives (`backend/algorithms/edge_weights.py`)
- **Shortest Distance:** `W = D` (metres)
- **Fastest Delivery:** `W = T_base × F`, where `T_base = (D / 1000 / V) × 60` minutes and `F` is the simulated traffic multiplier (`1.0` to `4.0`).
- **Blood-Sensitive Routing:** `W = T + αR + βS`, where `R = (D / 1000) × (roughness / 10)` scales roughness exposure by road length so splitting a road into extra graph edges does **not** inflate its penalty.

## 4. Yen's K-Shortest Loopless Paths (`backend/algorithms/yen.py`)
To offer up to **3 distinct routes**, Yen's algorithm repeatedly selects spur nodes along previously found paths, temporarily excludes shared outgoing edges and prior root nodes (preventing loops), and invokes our custom Dijkstra algorithm to find optimal detours. A diversity filter prefers visually distinct routes when available.

## 5. Route Resilience Analysis (`backend/algorithms/resilience.py`)
Deterministic sensitivity scan:
1. Compute primary route ETA (`E0`).
2. Group consecutive edges by physical road name.
3. Temporarily remove one road group (both directions if two-way) and re-run custom Dijkstra to obtain backup ETA (`E1`).
4. Compute `Additional Delay = E1 − E0` and `Delay % = ((E1 − E0) / E0) × 100`.
5. Classify: **Low** `<10%`, **Moderate** `10–29%`, **High** `30–59%`, **Critical** `≥60%` or unreachable.

## 6. Dynamic Mid-Edge Rerouting
When a road closes while the simulated vehicle is moving, we anchor Dijkstra at the vehicle's upcoming open junction `v` (or previous open junction `u` if the currently occupied edge itself is closed) and prepend the remaining edge segment geometry so the vehicle never teleports or restarts from GMC Blood Bank.
