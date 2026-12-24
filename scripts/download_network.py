"""Download real driveable road network for Jammu City from OpenStreetMap Overpass API.

Saves the raw OSM JSON locally so the application never needs to re-download
the road network on startup.
"""
import json
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

OVERPASS_ENDPOINTS = [
    "https://overpass.private.coffee/api/interpreter",
    "https://lz4.overpass-api.de/api/interpreter",
    "https://z.overpass-api.de/api/interpreter",
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]

# Tight urban Jammu bounding box covering GMC Bakshi Nagar, Sarwal, Amphalla,
# Shalamar, Rehari, Sidhra (ASCOMS), Gandhi Nagar, Trikuta Nagar, Channi Himmat,
# Narwal, Talab Tillo, Bhagwati Nagar, and Rohi Morh / Satwari / Gadigarh,
# with a ~1.5 km buffer for alternative routing corridors.
BBOX = (32.652, 74.800, 32.770, 74.935)

# Include driveable highway classes (excluding footways, paths, steps, cycleways, tracks)
DRIVE_HIGHWAYS = (
    "motorway|motorway_link|trunk|trunk_link|primary|primary_link|"
    "secondary|secondary_link|tertiary|tertiary_link|"
    "unclassified|residential|living_street|service"
)

# For dense urban area, exclude private/parking_aisle/driveway service ways to keep
# graph clean and realistic for emergency blood delivery vehicles.
QUERY = f"""
[out:json][timeout:120];
(
  way["highway"~"^({DRIVE_HIGHWAYS})$"]
     ["access"!~"^(private|no)$"]
     ["service"!~"^(parking_aisle|driveway|alley)$"]
     ({BBOX[0]},{BBOX[1]},{BBOX[2]},{BBOX[3]});
);
(._;>;);
out body;
"""


def fetch_overpass(query: str) -> tuple[dict, str]:
    data = urllib.parse.urlencode({"data": query}).encode("utf-8")
    last_err = None
    for url in OVERPASS_ENDPOINTS:
        for attempt in range(2):
            try:
                print(f"Downloading Jammu road network from {url} (attempt {attempt + 1})...", flush=True)
                req = urllib.request.Request(
                    url,
                    data=data,
                    headers={"User-Agent": "LifeLink-Academic-DSA-Project/1.0"},
                )
                with urllib.request.urlopen(req, timeout=150) as resp:
                    payload = json.loads(resp.read().decode("utf-8"))
                    if payload.get("elements"):
                        return payload, url
                    raise RuntimeError("Empty Overpass response")
            except Exception as e:
                last_err = e
                print(f"  Error from {url}: {e}", flush=True)
                time.sleep(2.5)
    raise RuntimeError(f"Failed to download Jammu road network from all Overpass mirrors: {last_err}")


def main() -> None:
    root = Path(__file__).resolve().parent.parent
    net_dir = root / "data" / "network"
    net_dir.mkdir(parents=True, exist_ok=True)
    raw_path = net_dir / "jammu_osm_raw.json"

    if raw_path.exists() and "--force" not in sys.argv:
        size_mb = raw_path.stat().st_size / (1024 * 1024)
        print(f"Raw OSM cache already exists at {raw_path} ({size_mb:.2f} MB). Use --force to re-download.")
        return

    payload, source_url = fetch_overpass(QUERY)
    elements = payload.get("elements", [])
    n_nodes = sum(1 for el in elements if el.get("type") == "node")
    n_ways = sum(1 for el in elements if el.get("type") == "way")

    meta = {
        "source": "OpenStreetMap via Overpass API",
        "endpoint": source_url,
        "downloaded_at": datetime.now(timezone.utc).isoformat(),
        "bbox_swne": list(BBOX),
        "raw_nodes": n_nodes,
        "raw_ways": n_ways,
    }
    payload["_lifelink_meta"] = meta

    raw_path.write_text(json.dumps(payload), encoding="utf-8")
    size_mb = raw_path.stat().st_size / (1024 * 1024)
    print(f"Downloaded {n_nodes:,} nodes and {n_ways:,} ways ({size_mb:.2f} MB) -> {raw_path}")


if __name__ == "__main__":
    main()
