"""Query OpenStreetMap Overpass API for real hospitals and clinics in Jammu City."""
import json
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

OVERPASS_ENDPOINTS = [
    "https://overpass.private.coffee/api/interpreter",
    "https://lz4.overpass-api.de/api/interpreter",
    "https://z.overpass-api.de/api/interpreter",
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]

# Jammu urban area bounding box (south, west, north, east)
BBOX = (32.65, 74.78, 32.78, 74.94)

QUERY = f"""
[out:json][timeout:60];
(
  node["amenity"="hospital"]({BBOX[0]},{BBOX[1]},{BBOX[2]},{BBOX[3]});
  way["amenity"="hospital"]({BBOX[0]},{BBOX[1]},{BBOX[2]},{BBOX[3]});
  relation["amenity"="hospital"]({BBOX[0]},{BBOX[1]},{BBOX[2]},{BBOX[3]});
  node["healthcare"="hospital"]({BBOX[0]},{BBOX[1]},{BBOX[2]},{BBOX[3]});
  way["healthcare"="hospital"]({BBOX[0]},{BBOX[1]},{BBOX[2]},{BBOX[3]});
  node["amenity"="clinic"]["name"~"Hospital|Heart|Cancer|Maternity|Chest|Bone|Medicity|Cure",i]({BBOX[0]},{BBOX[1]},{BBOX[2]},{BBOX[3]});
  way["amenity"="clinic"]["name"~"Hospital|Heart|Cancer|Maternity|Chest|Bone|Medicity|Cure",i]({BBOX[0]},{BBOX[1]},{BBOX[2]},{BBOX[3]});
);
out center tags;
"""


def fetch_overpass(query: str) -> dict:
    data = urllib.parse.urlencode({"data": query}).encode("utf-8")
    last_err = None
    for url in OVERPASS_ENDPOINTS:
        try:
            print(f"Trying {url} ...", flush=True)
            req = urllib.request.Request(
                url,
                data=data,
                headers={"User-Agent": "LifeLink-Academic-DSA-Project/1.0"},
            )
            with urllib.request.urlopen(req, timeout=75) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except Exception as e:
            last_err = e
            print(f"  Failed ({url}): {e}", flush=True)
            time.sleep(1.5)
    raise RuntimeError(f"All Overpass endpoints failed: {last_err}")


def main() -> None:
    out_dir = Path(__file__).resolve().parent.parent / "data" / "network"
    out_dir.mkdir(parents=True, exist_ok=True)
    result = fetch_overpass(QUERY)
    elements = result.get("elements", [])
    print(f"Found {len(elements)} hospital/clinic features in Jammu bbox.")
    rows = []
    for el in elements:
        tags = el.get("tags", {})
        name = tags.get("name") or tags.get("name:en")
        if not name:
            continue
        lat = el.get("lat") or el.get("center", {}).get("lat")
        lon = el.get("lon") or el.get("center", {}).get("lon")
        if lat is None or lon is None:
            continue
        rows.append({
            "osm_type": el["type"],
            "osm_id": el["id"],
            "name": name,
            "lat": round(float(lat), 6),
            "lon": round(float(lon), 6),
            "amenity": tags.get("amenity", ""),
            "healthcare": tags.get("healthcare", ""),
            "addr_street": tags.get("addr:street", ""),
            "addr_suburb": tags.get("addr:suburb", ""),
            "operator": tags.get("operator", ""),
        })
    rows.sort(key=lambda r: r["name"].lower())
    out_path = out_dir / "osm_hospitals_raw.json"
    out_path.write_text(json.dumps(rows, indent=2), encoding="utf-8")
    for r in rows:
        print(f"  [{r['osm_type']}/{r['osm_id']}] {r['name']} -> ({r['lat']}, {r['lon']}) {r['addr_street']}")
    print(f"Saved to {out_path}")


if __name__ == "__main__":
    main()
