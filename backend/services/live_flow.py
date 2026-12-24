"""Bounded TomTom Flow Segment sampling for an opt-in dispatch route."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from copy import copy
from dataclasses import dataclass, replace
from http.client import HTTPSConnection, HTTPException
import json
import math
import os
from threading import Lock
import time
from urllib.parse import urlencode
from uuid import uuid4

from services.graph_service import GraphService, ROOT

HOST = "api.tomtom.com"
PATH = "/traffic/services/4/flowSegmentData/absolute/18/json"
MAX_SAMPLES = 6
TTL = 150


class FlowError(Exception):
    """Safe for display. Do not include upstream URLs or credentials."""


def configured_key():
    key = os.getenv("TOMTOM_API_KEY", "").strip()
    if key:
        return key
    path = ROOT / ".env"
    if path.is_file():
        for line in path.read_text(encoding="utf-8-sig").splitlines():
            name, _, value = line.partition("=")
            if name.strip() == "TOMTOM_API_KEY":
                return value.strip().strip('"').strip("'")
    return ""


@dataclass(frozen=True)
class Reading:
    shape: list[tuple[float, float]]
    current: float
    free: float

    @property
    def multiplier(self):
        return round(min(6, max(1, self.free / max(1, self.current))), 2)


class ProviderUnavailable(Exception):
    """Temporary network or provider failure, distinct from no coverage."""


def fetch_flow(connection, key, point):
    query = urlencode({"key": key, "point": "%.6f,%.6f" % point, "unit": "kmph"})
    try:
        if connection.sock is None:
            # Retry a failed connection before sending any request or spending quota.
            try:
                connection.connect()
            except OSError:
                connection.close()
                connection.connect()
        connection.request("GET", f"{PATH}?{query}", headers={"Accept": "application/json"})
        with connection.getresponse() as response:
            status = response.status
            raw = response.read()
    except (OSError, HTTPException):
        connection.close()
        raise ProviderUnavailable() from None
    if status in (401, 403):
        raise FlowError("TomTom rejected the key. Check Traffic API access.")
    if status == 429:
        raise FlowError("TomTom request limit reached. Try again later.")
    if status in (204, 404):
        return None
    if status != 200:
        raise ProviderUnavailable()
    try:
        flow = json.loads(raw)["flowSegmentData"]
        free, current = float(flow["freeFlowSpeed"]), float(flow["currentSpeed"])
        confidence = float(flow["confidence"])
        if not (0 < free <= 300 and 0 <= current <= 300 and 0.4 <= confidence <= 1):
            return None
        if flow.get("roadClosure"):
            # A point sample cannot reliably identify a closure on the OSM graph.
            return None
        shape = [(float(p["latitude"]), float(p["longitude"]))
                 for p in flow["coordinates"]["coordinate"]]
        if len(shape) < 2 or not all(-90 <= a <= 90 and -180 <= b <= 180 for a, b in shape):
            return None
        return Reading(shape, current, free)
    except (KeyError, ValueError, TypeError, OverflowError, AttributeError):
        return None


def midpoint(edge):
    shape = edge.attrs["geometry"]
    i = len(shape) // 2
    return tuple((a + b) / 2 for a, b in zip(shape[i - 1], shape[i]))


def match_distance(edge, shape):
    """Local metres at Jammu latitude. Reject crossing and opposite directions."""
    lat, lon = midpoint(edge)
    a, b = edge.attrs["geometry"][0], edge.attrs["geometry"][-1]
    dx, dy = (b[1] - a[1]) * 93600, (b[0] - a[0]) * 111200
    best = math.inf
    for p, q in zip(shape, shape[1:]):
        x, y = (p[1] - lon) * 93600, (p[0] - lat) * 111200
        u, v = (q[1] - p[1]) * 93600, (q[0] - p[0]) * 111200
        if dx * u + dy * v <= 0.75 * math.hypot(dx, dy) * math.hypot(u, v):
            continue
        t = min(1, max(0, -(x * u + y * v) / (u * u + v * v)))
        best = min(best, math.hypot(x + t * u, y + t * v))
    return best


class LiveFlow:
    def __init__(self, graph: GraphService):
        self.graph = graph
        self.key = configured_key()
        self.lock = Lock()
        self.next_request = 0
        self.snapshots = {}

    def sample(self, edge_ids):
        if not self.key:
            raise FlowError("Set TOMTOM_API_KEY in the project .env and restart the backend.")
        edges = [self.graph.edges[e] for e in dict.fromkeys(edge_ids)
                 if e in self.graph.edges and e not in self.graph.manual_overrides
                 and e not in self.graph.blocked_edges]
        if not edges:
            raise FlowError("No eligible roads on this route.")
        with self.lock:
            now = time.monotonic()
            if now < self.next_request:
                raise FlowError("Traffic refresh is limited to once every 30 seconds.")
            self.next_request = now + 30

        # Probe the longest edge in each section to avoid tiny junction links.
        n = min(MAX_SAMPLES, len(edges))
        probes = [max(edges[i*len(edges)//n:(i+1)*len(edges)//n], key=lambda e: e.length_m)
                  for i in range(n)]
        # Keep TLS connections open across probes. A missing reading must not
        # discard good samples from the rest of the route.
        def sample_group(group):
            readings = []
            unavailable = False
            with closing(HTTPSConnection(HOST, timeout=4)) as connection:
                for edge in group:
                    try:
                        reading = fetch_flow(connection, self.key, midpoint(edge))
                        if reading:
                            readings.append(reading)
                    except ProviderUnavailable:
                        unavailable = True
            return readings, unavailable

        workers = min(3, n)
        with ThreadPoolExecutor(max_workers=workers) as pool:
            batches = list(pool.map(sample_group, [probes[i::workers] for i in range(workers)]))
        flows = [reading for readings, _ in batches for reading in readings]
        if not flows and any(failed for _, failed in batches):
            raise FlowError("Could not reach TomTom. Check the internet connection and try again.")

        weights, speeds = {}, {}
        for edge in edges:
            distance, flow = min(((match_distance(edge, f.shape), f) for f in flows),
                                 key=lambda pair: pair[0], default=(math.inf, None))
            if distance <= 22:
                weights[edge.edge_id] = flow.multiplier
                speeds[edge.edge_id] = {"current_kmph": flow.current, "free_flow_kmph": flow.free}
        if not weights:
            raise FlowError("TomTom returned no reliable readings for roads on this route.")
        token = uuid4().hex
        with self.lock:
            self.snapshots = {k: v for k, v in self.snapshots.items() if v[0] > time.monotonic()}
            self.snapshots[token] = (time.monotonic() + TTL, weights)
        return {"traffic_id": token, "weights": weights, "speeds": speeds, "samples": len(flows),
                "requested": n, "expires_in": TTL}

    def graph_for(self, token):
        """Copy only modified edges. Other sessions and analytics stay simulated."""
        with self.lock:
            expiry, weights = self.snapshots.get(token, (0, {}))
        if expiry <= time.monotonic():
            raise FlowError("Traffic readings expired. Refresh traffic or select simulation.")
        g = copy(self.graph)
        g.edges = g.edges.copy()
        g.adjacency = g.adjacency.copy()
        changed = set()
        for eid, mult in weights.items():
            if eid in g.manual_overrides or eid in g.blocked_edges:
                continue
            edge = g.edges[eid]
            g.edges[eid] = replace(edge, attrs={**edge.attrs, "traffic_multiplier": mult, "live": True})
            changed.add(edge.u)
        for node in changed:
            g.adjacency[node] = [g.edges[e.edge_id] for e in g.adjacency[node]]
        return g
