"""Package just the public routing inputs for the GitHub Pages worker."""

import gzip
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from algorithms.algorithm_trace import EDUCATIONAL_EDGES, EDUCATIONAL_NODES
from services.traffic_service import HOTSPOTS, SCENARIO_DESCRIPTIONS


def read_data(name):
    return json.loads((ROOT / "data" / f"{name}.json").read_text(encoding="utf-8"))


def main():
    # The order matches the tuple destructured by load() in services/graph.js.
    fields = (
        "edge_id", "u", "v", "name", "highway", "length_m", "speed_kmph",
        "roughness_score", "speed_breakers", "oneway", "roundabout", "geometry",
    )
    graph = read_data("network/jammu_graph")
    payload = {
        "edges": [[edge[field] for field in fields] for edge in graph["edges"]],
        "major": [road["edge_id"] for road in read_data("network/jammu_major_roads")],
        "facilities": read_data("hospitals"),
        "stock": read_data("inventory"),
        "scenarios": SCENARIO_DESCRIPTIONS,
        "hotspots": HOTSPOTS,
        "eduNodes": EDUCATIONAL_NODES,
        "eduEdges": EDUCATIONAL_EDGES,
    }
    # Use a binary extension so a static host won't treat the file as HTTP gzip.
    target = ROOT / "frontend" / "dist-pages" / "jammu.bin"
    raw = json.dumps(payload, separators=(",", ":")).encode()
    target.write_bytes(gzip.compress(raw, compresslevel=8, mtime=0))
    print(f"Packaged {len(graph['edges']):,} road edges in {target.stat().st_size:,} bytes.")


if __name__ == "__main__":
    main()
