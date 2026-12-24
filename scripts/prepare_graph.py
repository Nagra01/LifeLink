"""Build a cached, topologically simplified directed weighted multigraph
from raw OpenStreetMap JSON downloaded by `download_network.py`.

Outputs:
  - data/network/jammu_graph.graphml   : Standard NetworkX GraphML archive
  - data/network/jammu_graph.json      : Fast-loading runtime graph (nodes + edges + full road geometry)
  - data/network/jammu_roads_major.geojson : Lightweight major-road overlay for initial map display
  - data/network/metadata.json         : Node/edge counts, extraction date, speed assumptions, hospital snap audit
  - data/hospitals.json                : Updated with `road_node_id`, `snap_distance_m`, and `snap_lat`/`snap_lon`
"""
from __future__ import annotations

import json
import math
import random
import sys
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

import networkx as nx

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))

from algorithms.edge_weights import (
    DEFAULT_SPEEDS_KMPH,
    compute_base_travel_time_min,
)

# Deterministic seed for reproducible simulated road attributes
SIMULATION_SEED = 42

HIGHWAY_MAJOR = {
    "motorway", "motorway_link", "trunk", "trunk_link",
    "primary", "primary_link", "secondary", "secondary_link",
    "tertiary", "tertiary_link",
}


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2.0 * r * math.asin(min(1.0, math.sqrt(a)))


def parse_maxspeed(raw_speed: str | None, highway: str) -> tuple[float, bool]:
    """Return (speed_kmph, is_osm_tagged)."""
    if raw_speed:
        s = str(raw_speed).lower().strip()
        # Handle values like "40", "40 km/h", "30 mph", "40;50"
        part = s.split(";")[0].split(",")[0].strip()
        is_mph = "mph" in part
        num = "".join(ch for ch in part if ch.isdigit() or ch == ".")
        try:
            val = float(num)
            if is_mph:
                val *= 1.60934
            if 5.0 <= val <= 120.0:
                return round(val, 1), True
        except ValueError:
            pass
    return DEFAULT_SPEEDS_KMPH.get(highway, 24.0), False


def is_oneway(tags: dict) -> str:
    """Return 'forward', 'reverse', or 'both'."""
    ow = str(tags.get("oneway", "")).lower().strip()
    if ow in ("yes", "1", "true"):
        return "forward"
    if ow == "-1":
        return "reverse"
    if ow in ("no", "0", "false"):
        return "both"
    if tags.get("junction") in ("roundabout", "circular"):
        return "forward"
    if tags.get("highway") in ("motorway", "motorway_link"):
        return "forward"
    return "both"


def deterministic_roughness(rng: random.Random, highway: str) -> float:
    """Simulated road roughness (0-10 scale) conditioned loosely on road class."""
    ranges = {
        "motorway": (1.0, 2.5),
        "trunk": (1.2, 3.2),
        "primary": (1.5, 4.2),
        "secondary": (2.2, 5.8),
        "tertiary": (3.0, 7.2),
        "unclassified": (3.8, 8.2),
        "residential": (4.0, 8.8),
        "living_street": (4.5, 8.5),
        "service": (4.5, 9.0),
    }
    base_hw = highway.replace("_link", "")
    lo, hi = ranges.get(base_hw, (3.0, 7.0))
    return round(rng.uniform(lo, hi), 2)


def deterministic_speed_breakers(rng: random.Random, highway: str, length_m: float) -> int:
    """Simulated speed breakers roughly proportional to road length and class."""
    base_hw = highway.replace("_link", "")
    prob_per_250m = {
        "motorway": 0.0,
        "trunk": 0.05,
        "primary": 0.14,
        "secondary": 0.28,
        "tertiary": 0.42,
        "unclassified": 0.50,
        "residential": 0.62,
        "living_street": 0.70,
        "service": 0.45,
    }.get(base_hw, 0.30)
    expected = (length_m / 250.0) * prob_per_250m
    whole = int(expected)
    frac = expected - whole
    extra = 1 if rng.random() < frac else 0
    return min(6, whole + extra)


def simplify_coords(coords: list[list[float]], max_points: int = 24) -> list[list[float]]:
    """Keep geometry accurate while capping pathological micro-vertex density."""
    if len(coords) <= max_points:
        return [[round(c[0], 6), round(c[1], 6)] for c in coords]
    step = (len(coords) - 1) / float(max_points - 1)
    idxs = [round(i * step) for i in range(max_points)]
    idxs[0] = 0
    idxs[-1] = len(coords) - 1
    return [[round(coords[i][0], 6), round(coords[i][1], 6)] for i in sorted(set(idxs))]


def main() -> None:
    net_dir = ROOT / "data" / "network"
    raw_path = net_dir / "jammu_osm_raw.json"
    if not raw_path.exists():
        raise FileNotFoundError(f"Missing {raw_path}. Run scripts/download_network.py first.")

    print("Loading raw OSM JSON...")
    payload = json.loads(raw_path.read_text(encoding="utf-8"))
    osm_meta = payload.get("_lifelink_meta", {})
    elements = payload.get("elements", [])

    # 1. Index raw OSM node coordinates
    node_coords: dict[int, tuple[float, float]] = {}
    ways: list[dict] = []
    for el in elements:
        etype = el.get("type")
        if etype == "node":
            node_coords[el["id"]] = (float(el["lat"]), float(el["lon"]))
        elif etype == "way" and el.get("nodes"):
            ways.append(el)

    print(f"Indexed {len(node_coords):,} raw nodes and {len(ways):,} ways.")

    # 2. Identify junction/endpoint nodes (nodes appearing in >=2 ways or at way ends)
    node_degree_ways: Counter[int] = Counter()
    endpoint_nodes: set[int] = set()
    for w in ways:
        nds = w["nodes"]
        if len(nds) < 2:
            continue
        endpoint_nodes.add(nds[0])
        endpoint_nodes.add(nds[-1])
        # Count internal appearances including loops
        for nid in nds:
            node_degree_ways[nid] += 1

    # Nodes retained as graph vertices: way endpoints or intersections (degree >= 2)
    junction_nodes: set[int] = {
        nid for nid, cnt in node_degree_ways.items()
        if (cnt >= 2 or nid in endpoint_nodes) and nid in node_coords
    }

    print(f"Retained {len(junction_nodes):,} intersection/endpoint nodes (topological simplification).")

    # 3. Build MultiDiGraph keeping ALL intermediate road geometry along every edge
    G = nx.MultiDiGraph()
    for nid in junction_nodes:
        lat, lon = node_coords[nid]
        G.add_node(str(nid), lat=round(lat, 6), lon=round(lon, 6))

    rng = random.Random(SIMULATION_SEED)
    edge_counter = 0

    for w in ways:
        tags = w.get("tags", {})
        highway = str(tags.get("highway", "unclassified"))
        name = str(tags.get("name") or tags.get("name:en") or tags.get("ref") or "").strip()
        speed_kmph, speed_is_osm = parse_maxspeed(tags.get("maxspeed"), highway)
        ow = is_oneway(tags)
        is_bridge = str(tags.get("bridge", "")).lower() in ("yes", "1", "true", "viaduct")
        is_roundabout = tags.get("junction") in ("roundabout", "circular")
        nds = w["nodes"]

        # Split way at every retained junction node
        seg_start = 0
        while seg_start < len(nds) - 1:
            if nds[seg_start] not in junction_nodes:
                seg_start += 1
                continue
            seg_end = seg_start + 1
            while seg_end < len(nds) - 1 and nds[seg_end] not in junction_nodes:
                seg_end += 1
            if nds[seg_end] not in junction_nodes:
                break

            u_id = nds[seg_start]
            v_id = nds[seg_end]
            if u_id == v_id:
                seg_start = seg_end
                continue

            sub_nodes = nds[seg_start: seg_end + 1]
            coords: list[list[float]] = []
            valid = True
            for sn in sub_nodes:
                if sn not in node_coords:
                    valid = False
                    break
                lat, lon = node_coords[sn]
                coords.append([round(lat, 6), round(lon, 6)])

            if not valid or len(coords) < 2:
                seg_start = seg_end
                continue

            length_m = sum(
                haversine_m(coords[i][0], coords[i][1], coords[i + 1][0], coords[i + 1][1])
                for i in range(len(coords) - 1)
            )
            if length_m < 1.0:
                seg_start = seg_end
                continue

            roughness = deterministic_roughness(rng, highway)
            breakers = deterministic_speed_breakers(rng, highway, length_m)
            base_time_min = compute_base_travel_time_min(length_m, speed_kmph)

            fwd_geom = coords
            rev_geom = list(reversed(coords))

            def _add_dir(a: str, b: str, geom: list[list[float]]) -> None:
                nonlocal edge_counter
                key = G.new_edge_key(a, b)
                edge_id = f"e_{edge_counter}"
                edge_counter += 1
                G.add_edge(
                    a,
                    b,
                    key=key,
                    edge_id=edge_id,
                    way_id=w["id"],
                    name=name,
                    highway=highway,
                    length_m=round(length_m, 2),
                    speed_kmph=speed_kmph,
                    speed_is_osm=speed_is_osm,
                    base_time_min=round(base_time_min, 4),
                    traffic_multiplier=1.0,
                    roughness_score=roughness,
                    speed_breakers=breakers,
                    blocked=False,
                    oneway=(ow != "both"),
                    bridge=is_bridge,
                    roundabout=is_roundabout,
                    geometry=geom,
                )

            if ow == "forward":
                _add_dir(str(u_id), str(v_id), fwd_geom)
            elif ow == "reverse":
                _add_dir(str(v_id), str(u_id), rev_geom)
            else:
                _add_dir(str(u_id), str(v_id), fwd_geom)
                _add_dir(str(v_id), str(u_id), rev_geom)

            seg_start = seg_end

    print(f"Raw simplified graph: {G.number_of_nodes():,} nodes, {G.number_of_edges():,} directed edges.")

    # 4. Keep largest strongly connected component so routing stays realistic and
    # dead-end islands don't break hospital snapping.
    sccs = list(nx.strongly_connected_components(G))
    largest_scc = max(sccs, key=len)
    G = G.subgraph(largest_scc).copy()
    print(f"Largest strongly connected component: {G.number_of_nodes():,} nodes, {G.number_of_edges():,} directed edges.")

    # 5. Snap Blood Bank (B01) and all 15 hospitals to nearest road node in G
    hosp_path = ROOT / "data" / "hospitals.json"
    hosp_data = json.loads(hosp_path.read_text(encoding="utf-8"))

    # Prefer snapping to nodes touching at least one main/secondary/tertiary/residential edge
    node_list = [
        (nid, float(d["lat"]), float(d["lon"]))
        for nid, d in G.nodes(data=True)
    ]

    def snap_to_road(lat: float, lon: float) -> tuple[str, float, float, float]:
        best_nid = ""
        best_dist = float("inf")
        best_lat = lat
        best_lon = lon
        for nid, nlat, nlon in node_list:
            # Fast bbox pre-filter (~0.01 deg ~ 1 km)
            if abs(nlat - lat) > 0.012 or abs(nlon - lon) > 0.015:
                continue
            d = haversine_m(lat, lon, nlat, nlon)
            if d < best_dist:
                best_dist = d
                best_nid = nid
                best_lat = nlat
                best_lon = nlon
        if not best_nid:
            # Fallback full scan
            for nid, nlat, nlon in node_list:
                d = haversine_m(lat, lon, nlat, nlon)
                if d < best_dist:
                    best_dist = d
                    best_nid = nid
                    best_lat = nlat
                    best_lon = nlon
        return best_nid, round(best_dist, 1), best_lat, best_lon

    snap_audit = []
    bb = hosp_data["blood_bank"]
    bn, bd, blat, blon = snap_to_road(bb["lat"], bb["lon"])
    bb["road_node_id"] = bn
    bb["snap_distance_m"] = bd
    bb["snap_lat"] = blat
    bb["snap_lon"] = blon
    snap_audit.append({"id": bb["id"], "name": bb["name"], "road_node_id": bn, "snap_distance_m": bd})

    for h in hosp_data["hospitals"]:
        hn, hd, hlat, hlon = snap_to_road(h["lat"], h["lon"])
        h["road_node_id"] = hn
        h["snap_distance_m"] = hd
        h["snap_lat"] = hlat
        h["snap_lon"] = hlon
        snap_audit.append({"id": h["id"], "name": h["name"], "road_node_id": hn, "snap_distance_m": hd})

    hosp_path.write_text(json.dumps(hosp_data, indent=2), encoding="utf-8")

    # 6. Export compact runtime JSON graph (fast startup, no re-parsing 10MB XML/GraphML)
    nodes_out = [
        {"id": nid, "lat": float(d["lat"]), "lon": float(d["lon"])}
        for nid, d in G.nodes(data=True)
    ]
    edges_out = []
    major_features = []
    seen_undir_major: set[tuple[str, str]] = set()
    named_edges = 0
    osm_speed_edges = 0

    for u, v, k, d in G.edges(keys=True, data=True):
        if d.get("name"):
            named_edges += 1
        if d.get("speed_is_osm"):
            osm_speed_edges += 1
        edges_out.append({
            "edge_id": d["edge_id"],
            "u": u,
            "v": v,
            "key": int(k),
            "way_id": int(d["way_id"]),
            "name": d["name"],
            "highway": d["highway"],
            "length_m": float(d["length_m"]),
            "speed_kmph": float(d["speed_kmph"]),
            "speed_is_osm": bool(d["speed_is_osm"]),
            "base_time_min": float(d["base_time_min"]),
            "roughness_score": float(d["roughness_score"]),
            "speed_breakers": int(d["speed_breakers"]),
            "oneway": bool(d["oneway"]),
            "bridge": bool(d["bridge"]),
            "roundabout": bool(d["roundabout"]),
            "geometry": d["geometry"],
        })

        # Deduplicate reverse copies for the lightweight major-road traffic overlay
        if d["highway"] in HIGHWAY_MAJOR:
            pair = (min(u, v), max(u, v))
            if pair not in seen_undir_major:
                seen_undir_major.add(pair)
                geom_latlon = simplify_coords(d["geometry"], max_points=18)
                major_features.append({
                    "edge_id": d["edge_id"],
                    "u": u,
                    "v": v,
                    "name": d["name"] or f"Unnamed {d['highway']}",
                    "highway": d["highway"],
                    "length_m": float(d["length_m"]),
                    "speed_kmph": float(d["speed_kmph"]),
                    "roughness_score": float(d["roughness_score"]),
                    "speed_breakers": int(d["speed_breakers"]),
                    "oneway": bool(d["oneway"]),
                    "coords": geom_latlon,
                })

    graph_json_path = net_dir / "jammu_graph.json"
    graph_json_path.write_text(
        json.dumps({"nodes": nodes_out, "edges": edges_out}),
        encoding="utf-8",
    )

    major_json_path = net_dir / "jammu_major_roads.json"
    major_json_path.write_text(json.dumps(major_features), encoding="utf-8")

    # 7. Save standard GraphML archive (stringify geometry list for GraphML compatibility)
    G_gml = nx.MultiDiGraph()
    for nid, d in G.nodes(data=True):
        G_gml.add_node(nid, lat=float(d["lat"]), lon=float(d["lon"]))
    for u, v, k, d in G.edges(keys=True, data=True):
        G_gml.add_edge(
            u,
            v,
            key=k,
            edge_id=d["edge_id"],
            name=d["name"],
            highway=d["highway"],
            length_m=float(d["length_m"]),
            speed_kmph=float(d["speed_kmph"]),
            base_time_min=float(d["base_time_min"]),
            roughness_score=float(d["roughness_score"]),
            speed_breakers=int(d["speed_breakers"]),
            oneway=bool(d["oneway"]),
            geometry_json=json.dumps(d["geometry"]),
        )
    graphml_path = net_dir / "jammu_graph.graphml"
    nx.write_graphml(G_gml, graphml_path)

    metadata = {
        "region": "Jammu City, Jammu and Kashmir, India",
        "source": osm_meta.get("source", "OpenStreetMap via Overpass API"),
        "downloaded_at": osm_meta.get("downloaded_at", ""),
        "prepared_at": datetime.now(timezone.utc).isoformat(),
        "bbox_swne": osm_meta.get("bbox_swne", []),
        "nodes": G.number_of_nodes(),
        "edges": G.number_of_edges(),
        "major_overlay_segments": len(major_features),
        "named_edges": named_edges,
        "osm_maxspeed_edges": osm_speed_edges,
        "total_road_length_km": round(sum(e["length_m"] for e in edges_out) / 1000.0, 2),
        "simulation_seed": SIMULATION_SEED,
        "assumed_speeds_kmph": DEFAULT_SPEEDS_KMPH,
        "hospital_snap_audit": snap_audit,
        "graph_json_mb": round(graph_json_path.stat().st_size / (1024 * 1024), 2),
        "graphml_mb": round(graphml_path.stat().st_size / (1024 * 1024), 2),
    }
    meta_path = net_dir / "metadata.json"
    meta_path.write_text(json.dumps(metadata, indent=2), encoding="utf-8")

    print("\n=== JAMMU GRAPH SUMMARY ===")
    print(f"Nodes              : {metadata['nodes']:,}")
    print(f"Directed Edges     : {metadata['edges']:,}")
    print(f"Named Edges        : {metadata['named_edges']:,}")
    print(f"OSM Maxspeed Edges : {metadata['osm_maxspeed_edges']:,}")
    print(f"Major Overlay Segs : {metadata['major_overlay_segments']:,}")
    print(f"Graph JSON size    : {metadata['graph_json_mb']} MB")
    print(f"GraphML size       : {metadata['graphml_mb']} MB")
    print("\nHospital Road-Node Snap Audit:")
    for item in snap_audit:
        print(f"  {item['id']} {item['name'][:38]:38s} -> node {item['road_node_id']} ({item['snap_distance_m']} m)")


if __name__ == "__main__":
    main()
