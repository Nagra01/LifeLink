# LifeLink — 32 Project-Specific Viva Questions & Answers

1. **Why did you choose Dijkstra's Algorithm?**  
   Road lengths, travel times, and our blood-sensitive penalties are all non-negative. Dijkstra guarantees globally optimal shortest paths in `O((V + E) log V)` with early stopping when the destination hospital is settled.

2. **Why not use BFS (Breadth-First Search)?**  
   BFS minimizes the *number of road edges (hops)*, not distance or travel time. A short highway edge and a 2 km congested alley look identical to BFS.

3. **Why not use DFS (Depth-First Search)?**  
   DFS explores arbitrarily deep branches and does not guarantee shortest paths even in unweighted graphs.

4. **Why not use Bellman-Ford?**  
   Bellman-Ford supports negative edge weights (which cannot exist for physical road travel) and runs in `O(VE)`, which would be far too slow on Jammu's 24,776 nodes × 60,107 edges.

5. **How is A\* different from Dijkstra?**  
   A\* adds an admissible heuristic `h(n)` (e.g., straight-line distance to the hospital) to focus exploration toward the target. Dijkstra is A\* with `h(n) = 0`; we chose pure Dijkstra to directly showcase the textbook DSA requirement and inspect its full search wave.

6. **Why are negative edge weights unsupported in Dijkstra?**  
   Dijkstra assumes that once a node is popped from the Min-Heap with minimum distance, no later path can reduce it. A negative edge downstream could violate that greedy invariant. Our implementation explicitly raises `ValueError` on negative weights.

7. **What is edge relaxation?**  
   Checking if going through the current node `u` offers a cheaper path to neighbor `v`: if `dist[u] + weight(u, v) < dist[v]`, we update `dist[v]` and set `predecessor[v] = u`.

8. **How does the binary Min-Heap improve performance?**  
   Finding the unvisited node with minimum distance drops from `O(V)` linear scan (`O(V²)` overall) to `O(log V)` per pop (`O((V + E) log V)` overall)—crucial for a 24,776-node city graph.

9. **How do you handle the lack of `decrease-key` in Python's `heapq`?**  
   We use **lazy deletion**: push the new `(smaller_cost, seq, v)` entry onto the heap and skip outdated duplicate pops via `if u in settled: continue`.

10. **Why store a tie-breaker counter in `(cost, counter, node_id)`?**  
    So Python never compares string/node objects when two heap entries share the exact same cost.

11. **What data structures are used in `dijkstra.py`?**  
    Adjacency list (`dict` of lists), Min-Heap (`heapq`), distance dictionary, predecessor dictionary, and settled `set`.

12. **Why use a `MultiDiGraph` instead of a simple graph?**  
    Real roads can be one-way (directed) and occasionally have parallel connecting segments between the same pair of intersections (`Multi`).

13. **Why does the route follow actual curves instead of straight lines?**  
    During OSM topological simplification, we retain intersection nodes as graph vertices while storing every intermediate lat/lon coordinate inside each edge's `geometry` array.

14. **How is traffic congestion represented mathematically?**  
    As a multiplicative factor `F` (`1.0` Free Flow up to `4.0` Severe) applied to base travel time: `T = ((D / 1000) / V) × 60 × F`.

15. **How are blocked roads handled?**  
    Their `blocked` flag is checked during edge exploration so Dijkstra skips them cleanly without deleting them from the underlying graph (allowing instant reopening).

16. **Why does `R = km × (roughness / 10)` scale roughness by length?**  
    So splitting a physical road into multiple smaller graph edges does not artificially multiply its roughness penalty.

17. **Does Blood-Sensitive cost represent clinical blood safety or real ETA?**  
    No. It is an academic transport-quality optimisation cost (`W = T + αR + βS`). Actual estimated travel time (`T`) is always displayed separately.

18. **How are multiple alternative routes generated?**  
    Using **Yen's K-Shortest Loopless Paths Algorithm** (`backend/algorithms/yen.py`), which calls our custom Dijkstra repeatedly on spur nodes while blocking previously used root edges and nodes.

19. **How does Route Resilience Analysis work?**  
    It temporarily excludes each major physical road segment along the primary route, re-runs custom Dijkstra, and calculates `Delay % = ((Alt ETA − Orig ETA) / Orig ETA) × 100`.

20. **Is Route Resilience a machine-learning model?**  
    No. It is a deterministic graph-based hypothetical road-failure sensitivity analysis.

21. **How does dynamic rerouting avoid teleporting the vehicle?**  
    It anchors Dijkstra at the vehicle's current upcoming open junction `v` (or prior junction `u` if the current edge itself is closed) and prepends remaining edge geometry.

22. **How are emergency deadlines monitored?**  
    `Time Buffer = Remaining Deadline − Remaining ETA`. `>5 min` = ON TRACK, `0–5 min` = AT RISK, `<0 min` = DELAYED. Both countdown and vehicle use the same clamped simulation clock.

23. **How do you prevent duplicate inventory deductions?**  
    Each dispatch gets a unique `delivery_id` guarded in `InventoryService` so `reserve`, `complete`, and `cancel` are strictly idempotent.

24. **Why did you substitute 4 hospitals from the initial proposed list?**  
    Verification against OpenStreetMap showed Maternity Hospital Gandhi Nagar shares H03's campus, and Bone & Joint Hospital / Chest Diseases Hospital / State Cancer Institute share GMC Bakshi Nagar's campus. We substituted distinct verified Jammu hospitals and documented every change.

25. **Which data in LifeLink is real vs simulated?**  
    *Real:* Jammu road network, geometries, lengths, one-way tags, verified hospital coordinates. *Simulated:* Traffic, roughness, speed breakers, closures, blood inventory, deadlines, vehicle animation.

26. **Did you use NetworkX or Google Directions API for routing?**  
    No. All production routes come strictly from our custom `backend/algorithms/dijkstra.py`. NetworkX is used solely during graph preparation (GraphML export) and independent automated testing.

27. **What happens if a destination becomes completely disconnected?**  
    The heap empties before settling the target; Dijkstra returns `reachable = False` and the UI halts the vehicle safely with a clear warning instead of driving through a closed road.

28. **How do you verify your custom Dijkstra implementation is correct?**  
    In `backend/tests/test_dijkstra.py`, we test unit edge cases (zero weight, parallel edges, directed rules, source=target, negative rejection) and cross-check optimal path costs against NetworkX on the real 24,776-node Jammu graph.

29. **What is the space complexity of the whole routing engine?**  
    `O(V + E)` — approximately 24.7k nodes and 60.1k directed edges loaded once into memory at FastAPI startup.

30. **Why is caching the road graph locally important?**  
    So the app starts in ~2 seconds and works smoothly during live demonstrations without re-downloading 10+ MB from Overpass on every run.

31. **What are the biggest limitations of this academic prototype?**  
    Traffic is sampled on selected roads when enabled. Other traffic, road roughness, speed breakers, and blood stock are simulated. most OSM edges lack explicit `maxspeed` tags (fallback speeds are used); turn-restriction relations are not modeled; and GPS tracks the current browser only. There is no hospital authentication.

32. **How could LifeLink scale into a real-world production system?**  
    By integrating wider traffic coverage, remote telemetry from multiple blood transport vans, cold-chain IoT temperature sensors, multi-depot dispatch across multiple blood banks, role-based auth, and encrypted persistent delivery audit logs.
