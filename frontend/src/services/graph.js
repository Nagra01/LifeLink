// LifeLink browser routing engine. See LICENSE, including section 6 for prior versions.
// Each tab owns its own mutable road graph and priority queues.
import { bearingDeg, trafficLabel } from '../utils/geo';
export const modes = ['shortest_distance', 'fastest_delivery', 'blood_sensitive'];
export const round = (n, d = 2) => +n.toFixed(d);
export const sum = (edges, fn) => edges.reduce((a, e) => a + fn(e), 0);
export const adj = new Map(),
  edges = new Map(),
  nodes = new Map();
export const opposite = (e) => (adj.get(e.v) || []).filter((r) => r.v === e.u);
export function load(rows) {
  for (const [
    edge_id,
    u,
    v,
    name,
    highway,
    length_m,
    speed_kmph,
    roughness_score,
    speed_breakers,
    oneway,
    roundabout,
    geometry,
  ] of rows) {
    const e = {
      edge_id,
      u,
      v,
      name,
      highway,
      length_m,
      speed_kmph,
      roughness_score,
      speed_breakers,
      oneway,
      roundabout,
      geometry,
      baseR: roughness_score,
      baseS: speed_breakers,
      blocked: false,
      traffic_multiplier: 1,
      manual_override: false,
    };
    nodes.set(u, geometry[0]);
    if (!adj.has(u)) adj.set(u, []);
    adj.get(u).push(e);
    edges.set(edge_id, e);
  }
}
export function nearest(lat, lon) {
  let best = 350,
    id;
  for (const [key, p] of nodes) {
    const d = Math.hypot((p[0] - lat) * 111200, (p[1] - lon) * 93600);
    if (d < best) {
      best = d;
      id = key;
    }
  }
  if (!id) throw Error('No Jammu road junction within 350 m. Move closer or use simulation.');
  return id;
}

class Heap {
  a = [];
  push(node, cost) {
    const a = this.a,
      entry = { node, cost };
    let i = a.length;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (a[parent].cost <= cost) break;
      a[i] = a[parent];
      i = parent;
    }
    a[i] = entry;
  }
  pop() {
    const a = this.a,
      first = a[0],
      last = a.pop();
    if (a.length) {
      let i = 0;
      while (i * 2 + 1 < a.length) {
        let k = i * 2 + 1;
        if (k + 1 < a.length && a[k + 1].cost < a[k].cost) k++;
        if (a[k].cost >= last.cost) break;
        a[i] = a[k];
        i = k;
      }
      a[i] = last;
    }
    return first;
  }
}

const rough = (e) => (e.length_m * e.roughness_score) / 10000;
const mult = (e, p) => e.traffic_multiplier;
const minutes = (e, p) => ((e.length_m * 0.06) / Math.max(e.speed_kmph, 5)) * mult(e, p);
const quality = (e, p) =>
  minutes(e, p) + p.alpha_roughness * rough(e) + p.beta_speed_breaker * e.speed_breakers;
const weight = (e, p) =>
  e.weight ?? (p.mode === modes[0] ? e.length_m : p.mode === modes[1] ? minutes(e, p) : quality(e, p));

export function shortest(
  s,
  t,
  p,
  skip = new Set(),
  blockedNodes = new Set(),
  graph = adj,
  trace = false,
) {
  const start = performance.now(),
    q = new Heap(),
    dist = new Map([[s, 0]]),
    pred = new Map(),
    done = new Set();
  let explored = 0,
    relax = 0,
    pops = 0,
    stale = 0;
  const steps = [],
    examined = [],
    relaxed = [],
    small = graph !== adj;
  function record(type, line, message, current, other = {}) {
    if (steps.length >= 2500 && type !== 'done') return;
    const step = {
      type,
      line,
      message,
      current,
      ...other,
      lat: nodes.get(current)?.[0],
      lon: nodes.get(current)?.[1],
      pq: q.a
        .slice(0, 20)
        .sort((a, b) => a.cost - b.cost)
        .map((x) => ({ node: x.node, cost: round(x.cost, 3), stale: x.cost > dist.get(x.node) })),
    };
    if (small)
      Object.assign(step, {
        distances: Object.fromEntries(dist),
        predecessors: Object.fromEntries([...pred].map(([k, e]) => [k, e.u])),
        settled: [...done],
        discovered: [...dist.keys()],
        examined_edges: [...examined],
        relaxed_edges: [...relaxed],
      });
    steps.push(step);
  }
  q.push(s, 0);
  if (trace) record('init', 2, 'Initialize the source at zero cost.', s);
  while (q.a.length) {
    const { node: u, cost } = q.pop();
    pops++;
    if (done.has(u)) {
      stale++;
      if (trace) record('stale', 6, 'Skip stale heap entry for ' + u, u);
      continue;
    }
    done.add(u);
    if (trace) record('settle', 5, 'Settle ' + u + ' at cost ' + round(cost, 3), u);
    if (u === t) break;
    for (const e of graph.get(u) || []) {
      const { v, edge_id } = e;
      if (e.blocked || skip.has(edge_id) || blockedNodes.has(v)) continue;
      explored++;
      const next = cost + weight(e, p),
        old = dist.get(v) ?? Infinity;
      if (trace) examined.push(edge_id);
      if (next < old) {
        dist.set(v, next);
        pred.set(v, e);
        q.push(v, next);
        relax++;
        if (trace) {
          relaxed.push(edge_id);
          record('relax', 9, 'Improve the path to ' + v, u, {
            neighbor: v,
            edge_id,
            new_dist: round(next, 3),
            old_dist: old === Infinity ? null : round(old, 3),
            predecessor: u,
          });
        }
      } else if (trace && small)
        record('examine', 8, 'No shorter path to ' + v, u, { edge_id, neighbor: v });
    }
  }
  const route = [];
  if (done.has(t))
    for (let v = t; v !== s; ) {
      const e = pred.get(v);
      route.push(e);
      v = e.u;
    }
  route.reverse();
  if (trace)
    record(
      'done',
      12,
      done.has(t)
        ? 'Path reconstructed. Total cost ' + round(dist.get(t), 3)
        : 'Destination unreachable.',
      t,
    );
  return {
    route,
    reachable: done.has(t),
    cost: dist.get(t),
    steps,
    metrics: {
      total_nodes: graph.size,
      total_edges: small ? 21 : edges.size,
      settled_nodes: done.size,
      explored_edges: explored,
      relaxations: relax,
      pq_inserts: relax + 1,
      pq_pops: pops,
      pq_stale_skips: stale,
      execution_time_ms: round(performance.now() - start, 3),
    },
  };
}

const length = (es) => sum(es, (e) => e.length_m);
export function overlap(a, b) {
  const ids = new Set(a);
  return sum(b, (e) => (ids.has(e) ? e.length_m : 0)) / (length(b) || 1);
}
// Bounded Yen search, sampling spur points along long roads.
function alternatives(s, t, p, first, count) {
  const selected = [first],
    candidates = new Map();
  while (selected.length < count) {
    const last = selected.at(-1).route,
      limit = Math.min(32, last.length);
    for (let j = 0; j < limit; j++) {
      const i = Math.floor((j * last.length) / limit),
        root = last.slice(0, i);
      const skip = new Set(
        selected
          .filter((r) => r.route[i] && root.every((e, k) => r.route[k] === e))
          .map((r) => r.route[i].edge_id),
      );
      const path = shortest(last[i].u, t, p, skip, new Set(root.map((e) => e.u)));
      if (!path.reachable) continue;
      path.route = root.concat(path.route);
      path.cost = sum(path.route, (e) => weight(e, p));
      candidates.set(path.route.map((e) => e.edge_id).join(','), path);
    }
    const next = [...candidates.values()]
      .filter((r) => selected.every((x) => overlap(x.route, r.route) < 0.88))
      .sort((a, b) => a.cost - b.cost)[0];
    if (!next) break;
    selected.push(next);
  }
  return selected;
}
export const status = (eta, dl) =>
  dl == null ? 'UNSPECIFIED' : dl - eta > 5 ? 'ON TRACK' : dl >= eta ? 'AT RISK' : 'DELAYED';
export function describe(path, p, source, target, index = 0) {
  if (!path.reachable) return { reachable: false, metrics: path.metrics, mode: p.mode };
  const es = path.route,
    instructions = [],
    geometry = [],
    names = new Map();
  let d = 0,
    time = 0,
    heading = 0;
  const segments = es.map((e) => {
    const road = e.name || 'Unnamed ' + e.highway,
      g = e.geometry,
      last = instructions.at(-1);
    const angle = ((bearingDeg(g[0], g[1] || g[0]) - heading + 540) % 360) - 180;
    heading = bearingDeg(g.at(-2) || g[0], g.at(-1));
    if (e.name) names.set(road, (names.get(road) || 0) + e.length_m);
    if (last?.road_name === road && !e.roundabout) last.distance_m += e.length_m;
    else {
      const turn = !last
        ? 'Head'
        : e.roundabout
          ? 'Enter roundabout'
          : Math.abs(angle) < 25
            ? 'Continue'
            : angle > 0
              ? 'Turn right'
              : 'Turn left';
      instructions.push({
        index: instructions.length,
        at_distance_m: d,
        distance_m: e.length_m,
        road_name: road,
        highway: e.highway,
        action: turn + ' onto ' + road,
      });
    }
    geometry.push(...(geometry.length ? g.slice(1) : g));
    d += e.length_m;
    time += minutes(e, p);
    return {
      ...e,
      name: road,
      traffic_multiplier: mult(e, p),
      live: !!p.weights?.[e.edge_id] && !e.manual_override,
      traffic_label: trafficLabel(mult(e, p)),
      travel_time_min: minutes(e, p),
      cum_dist_m: d,
      cum_time_min: time,
    };
  });
  instructions.push({
    index: instructions.length,
    at_distance_m: d,
    distance_m: 0,
    road_name: 'Destination',
    action: 'Arrive at destination hospital',
  });
  const dl = p.deadline_min,
    exposure = sum(es, rough),
    avg = (exposure * 10000) / (d || 1);
  const avgMult = sum(es, (e) => e.length_m * mult(e, p)) / (d || 1) || 1;
  return {
    reachable: true,
    route_index: index,
    source_node: source,
    target_node: target,
    mode: p.mode,
    nodes: [source, ...es.map((e) => e.v)],
    edge_ids: es.map((e) => e.edge_id),
    segments,
    geometry,
    instructions,
    distance_m: round(d),
    distance_km: round(d / 1000),
    eta_min: round(time),
    major_roads: [...names]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map((x) => x[0]),
    avg_traffic_multiplier: round(avgMult),
    traffic_label: trafficLabel(avgMult),
    roughness_exposure_km: round(exposure, 3),
    avg_roughness: round(avg),
    speed_breakers: sum(es, (e) => e.speed_breakers),
    road_condition:
      avg < 1.8
        ? 'Excellent'
        : avg < 3.7
          ? 'Good'
          : avg < 6.2
            ? 'Average'
            : avg < 8.4
              ? 'Poor'
              : 'Very Poor',
    combined_cost: round(
      sum(es, (e) => quality(e, p)),
      3,
    ),
    objective_cost: round(path.cost, 3),
    metrics: path.metrics,
    alpha_roughness: p.alpha_roughness,
    beta_speed_breaker: p.beta_speed_breaker,
    deadline: {
      deadline_min: dl,
      buffer_min: dl == null ? null : round(dl - time),
      status: status(time, dl),
    },
  };
}
export function routes(s, t, p) {
  const primary = shortest(s, t, p);
  if (!primary.reachable)
    return { routes: [], reachable: false, message: 'No open route to the selected hospital.' };
  const paths = alternatives(s, t, p, primary, p.k_alternatives || 1);
  const list = paths.map((path, i) => ({
    ...describe(path, p, s, t, i),
    overlap_pct: i ? round(100 * overlap(primary.route, path.route)) : null,
  }));
  const fastest = p.mode === modes[1] ? list[0].eta_min : shortest(s, t, { ...p, mode: modes[1] }).cost;
  list.forEach((r) => (r.extra_time_vs_fastest_min = round(r.eta_min - fastest)));
  const dl = p.deadline_min,
    canSwitch = fastest <= dl;
  const advisory =
    list[0].eta_min > dl
      ? {
          type: canSwitch ? 'switch_to_fastest' : 'deadline_impossible',
          message: canSwitch
            ? 'The fastest route meets this deadline.'
            : 'Even the fastest route exceeds the deadline by ' + round(fastest - dl) + ' min.',
        }
      : null;
  return {
    routes: list,
    reachable: true,
    deadline_advisory: advisory,
    diversity_filtered: list.length < p.k_alternatives,
  };
}
