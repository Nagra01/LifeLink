import {
  edges,
  nodes,
  adj,
  shortest,
  describe,
  status,
  modes,
  opposite,
  round,
  sum,
  overlap,
} from './graph';
const median = (xs) => {
  xs.sort((a, b) => a - b);
  return (xs[Math.floor(xs.length / 2)] + xs[Math.floor((xs.length - 1) / 2)]) / 2;
};
export function analytics(source, hospitals, p) {
  const rows = hospitals.map((h) => {
    const results = {};
    for (const mode of modes) {
      const params = { ...p, mode },
        times = [];
      let path;
      for (let i = 0; i < p.runs_per_metric; i++) {
        path = shortest(source, h.road_node_id, params);
        times.push(path.metrics.execution_time_ms);
      }
      const r = describe(path, params, source, h.road_node_id);
      results[mode] = {
        ...r.metrics,
        reachable: r.reachable,
        eta_min: r.eta_min,
        distance_km: r.distance_km,
        combined_cost: r.combined_cost,
        speed_breakers: r.speed_breakers,
        roughness_exposure_km: r.roughness_exposure_km,
        deadline_status: r.deadline?.status,
        buffer_min: r.deadline?.buffer_min,
        median_runtime_ms: round(median(times), 3),
      };
    }
    const a = results.shortest_distance.eta_min,
      b = results.fastest_delivery.eta_min;
    return {
      hospital_id: h.id,
      hospital_name: h.name,
      area: h.area,
      modes: results,
      time_saved_fastest_vs_shortest_min: a ? round(a - b) : null,
      pct_time_saved_fastest_vs_shortest: a ? round(((a - b) * 100) / a) : null,
    };
  });
  const summary = {};
  for (const mode of modes) {
    const list = rows.map((r) => r.modes[mode]).filter((x) => x.reachable);
    const count = (s) => list.filter((x) => x.deadline_status === s).length;
    const s = (summary[mode] = {
      reachable_count: list.length,
      on_track: count('ON TRACK'),
      at_risk: count('AT RISK'),
      delayed: count('DELAYED'),
      median_runtime_ms: list.length ? round(median(list.map((x) => x.median_runtime_ms)), 3) : 0,
    });
    for (const field of [
      'distance_km',
      'eta_min',
      'roughness_exposure_km',
      'speed_breakers',
      'combined_cost',
      'settled_nodes',
      'explored_edges',
    ])
      s['avg_' + field] = round(sum(list, (r) => r[field]) / (list.length || 1), 3);
  }
  return { ...p, hospitals: rows, hospital_count: rows.length, summary };
}

export function trace(source, hospital, p, data) {
  const small = p.mode === 'educational',
    graph = small ? new Map(data.eduNodes.map((n) => [n.id, []])) : adj;
  const demo = data.eduEdges.map(([u, v, weight, name], i) => {
    const id = 'edu_' + i;
    const e = { u, v, weight, name, id, edge_id: id, blocked: p.blocked_edge_ids?.includes(id) };
    if (small) graph.get(u).push(e);
    return e;
  });
  const s = small ? p.source : source,
    t = small ? p.target : hospital.road_node_id;
  const opts = { ...p, mode: p.routing_mode };
  const path = shortest(s, t, opts, new Set(), new Set(), graph, true);
  const route = small ? {} : describe(path, opts, s, t);
  const raw = path.steps,
    size = Math.min(raw.length, p.max_steps || 220);
  return {
    ...route,
    mode: p.mode,
    title: small ? 'Classroom example · 12 nodes' : 'Jammu road network',
    nodes: small ? data.eduNodes : undefined,
    edges: small ? demo : undefined,
    disclaimer: 'Classroom example uses a separate graph.',
    metrics: path.metrics,
    steps: Array.from({ length: size }, (_, i) => raw[Math.round((i * (raw.length - 1)) / (size - 1))]),
    total_raw_events: raw.length,
    sampled_events: size,
    source: s,
    target: t,
    reachable: path.reachable,
    path_edges: path.route.map((e) => e.edge_id),
    path_nodes: path.reachable ? [s, ...path.route.map((e) => e.v)] : [],
    path_coords: route.geometry || [],
    total_cost: path.cost,
  };
}

export function resilience(source, hospital, p) {
  const t = hospital.road_node_id,
    first = shortest(source, t, p);
  const r = describe(first, p, source, t);
  if (!r.reachable) return { reachable: false, segments: [], message: 'Destination unreachable.' };
  const groups = [];
  for (const e of first.route) {
    let g = groups.at(-1);
    const name = e.name || 'Unnamed ' + e.highway;
    if (!g || g.road_name !== name || (!e.name && g.length_m >= 250)) {
      g = {
        road_name: name,
        length_m: 0,
        segment_id: 'seg_' + groups.length,
        edge_ids: [],
        geometry: [],
      };
      groups.push(g);
    }
    g.edge_ids.push(e.edge_id);
    g.geometry.push(...e.geometry);
    g.length_m += e.length_m;
  }
  const summary = { Low: 0, Moderate: 0, High: 0, Critical: 0 };
  const segments = groups
    .sort((a, b) => b.length_m - a.length_m)
    .slice(0, p.max_segments || 12)
    .map((g) => {
      const skip = new Set(g.edge_ids);
      if (p.bidirectional !== false)
        for (const id of g.edge_ids) for (const e of opposite(edges.get(id))) skip.add(e.edge_id);
      const path = shortest(source, t, p, skip),
        alt = describe(path, p, source, t);
      const delay = alt.reachable ? round(alt.eta_min - r.eta_min) : null;
      const pct = alt.reachable ? round((delay * 100) / Math.max(0.01, r.eta_min)) : null;
      const criticality =
        pct == null || pct >= 60 ? 'Critical' : pct >= 30 ? 'High' : pct >= 10 ? 'Moderate' : 'Low';
      summary[criticality]++;
      return {
        ...g,
        length_m: round(g.length_m),
        original_eta_min: r.eta_min,
        alternative_eta_min: alt.eta_min ?? null,
        additional_delay_min: delay,
        delay_percentage: pct,
        backup_available: alt.reachable,
        backup_overlap_pct: round(100 * overlap(first.route, path.route)),
        criticality,
        backup_geometry: alt.geometry || [],
        dijkstra_ms: path.metrics.execution_time_ms,
      };
    })
    .sort((a, b) => (b.delay_percentage ?? Infinity) - (a.delay_percentage ?? Infinity));
  return {
    reachable: true,
    hospital,
    mode: p.mode,
    original_eta_min: r.eta_min,
    original_distance_m: r.distance_m,
    total_route_edges: first.route.length,
    total_road_groups: groups.length,
    analysed_count: segments.length,
    exhaustive: segments.length === groups.length,
    summary,
    segments,
  };
}
