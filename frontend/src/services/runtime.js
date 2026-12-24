// The graph, positions, mock inventory and delivery history stay in this tab.
import {
  load,
  edges,
  nodes,
  opposite,
  nearest,
  shortest,
  routes,
  describe,
  modes,
  round,
} from './graph';
import { analytics, trace, resilience } from './reports';

let data,
  scenario = 'normal',
  stock,
  threshold;
const history = [],
  trips = new Map();
async function init() {
  const res = await fetch(import.meta.env.BASE_URL + 'jammu.bin');
  if (!res.ok) throw Error('Unable to download road data. Reload to try again.');
  data = await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).json();
  load(data.edges);
  delete data.edges;
  resetStock();
  simulate('normal');
}
function defaults(id) {
  return id === 'B01'
    ? { role: 'Mother bank', links: [], groups: data.stock.groups }
    : data.stock.facilities[id];
}
function resetStock() {
  stock = {};
  for (const id of ['B01', ...Object.keys(data.stock.facilities)])
    stock[id] = { ...defaults(id).groups };
  threshold = data.stock.low_stock_threshold;
}
function snapshot(id) {
  const groups = stock[id];
  const items = Object.entries(groups).map(([blood_group, available_units]) => {
    let reserved_units = 0;
    for (const trip of trips.values())
      if (trip.supplier_id === id && trip.blood_group === blood_group) reserved_units += trip.units;
    return {
      blood_group,
      available_units,
      reserved_units,
      status: !available_units
        ? 'out_of_stock'
        : available_units <= threshold
          ? 'low_stock'
          : 'available',
    };
  });
  const { role, links } = defaults(id);
  return {
    blood_bank_id: id,
    role,
    links,
    groups,
    items,
    total_available_units: items.reduce((n, x) => n + x.available_units, 0),
    total_reserved_units: items.reduce((n, x) => n + x.reserved_units, 0),
  };
}
function inventory() {
  const locations = Object.fromEntries(Object.keys(stock).map((id) => [id, snapshot(id)]));
  return {
    ...locations.B01,
    locations,
    simulated: true,
    disclaimer: data.stock.disclaimer,
    low_stock_threshold: threshold,
  };
}
function simulate(id, reset = false) {
  scenario = id;
  let seed = 42;
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  if (id === 'custom') return;
  for (const e of edges.values()) {
    if (reset)
      Object.assign(e, {
        blocked: false,
        manual_override: false,
        roughness_score: e.baseR,
        speed_breakers: e.baseS,
      });
    if (e.manual_override) continue;
    const [lat, lon] = e.geometry[Math.floor(e.geometry.length / 2)];
    const major = /primary|secondary|trunk/.test(e.highway),
      x = random();
    let m = major ? 1.2 : 1;
    if (id === 'night') m = x < 0.85 ? 1 : 1.2;
    if (id === 'normal') m = major ? [1, 1.2, 1.2, 1.5][Math.floor(x * 4)] : x < 0.67 ? 1 : 1.2;
    if (id === 'afternoon') m = major ? (x < 0.33 ? 1.2 : 1.5) : x < 0.5 ? 1 : 1.2;
    if (id === 'heavy_rainfall') m = (major ? 1.5 : 1.2) + [0, 0.3, 0.7, 1][Math.floor(x * 4)];
    if (id === 'random') m = [1, 1.2, 1.5, 2.5, 4][Math.floor(x * 5)];
    for (const [y, z, r, b] of data.hotspots[id] || []) {
      const d = Math.hypot(lat - y, lon - z);
      if (d < r) m = Math.max(m, 1 + (b - 1) * (1 - (0.55 * d) / r));
    }
    e.traffic_multiplier = round(m);
  }
}
const blocked = () => [...edges.values()].filter((e) => e.blocked);
function state() {
  let count = 0;
  for (const e of edges.values()) if (e.manual_override) count++;
  return {
    scenario,
    scenario_label: data.scenarios[scenario].label,
    simulated: true,
    manual_override_count: count,
    blocked_count: blocked().length,
    seed: 42,
    auto_paused: false,
  };
}
function roads() {
  const list = data.major.map((key) => {
    const e = edges.get(key);
    return {
      ...e,
      name: e.name || 'Unnamed ' + e.highway,
      coords: e.geometry,
      blocked: e.blocked || opposite(e).some((x) => x.blocked),
    };
  });
  return { count: list.length, roads: list, blocked: blocked(), status: state() };
}
async function respond(path, body, method) {
  const p = {
    mode: modes[1],
    alpha_roughness: 1.5,
    beta_speed_breaker: 0.3,
    runs_per_metric: 1,
    ...body,
  };
  const { blood_bank, hospitals } = data.facilities;
  const hospital = hospitals.find((h) => h.id === p.hospital_id);
  const target = hospital?.road_node_id,
    base = blood_bank.road_node_id;
  const supplier = p.supplier_id || 'B01';
  const pickup = supplier === 'B01' ? blood_bank : hospitals.find((h) => h.id === supplier);
  if (!pickup || supplier === hospital?.id) throw Error('Select another supplier.');
  const source = p.origin ? nearest(p.origin.lat, p.origin.lon) : pickup.road_node_id;
  if (path === '/health')
    return {
      status: 'ok',
      nodes: nodes.size,
      edges: edges.size,
      traffic: { ...state(), live_configured: false },
      blocked_edges: blocked().length,
    };
  if (path === '/hospitals') return data.facilities;
  if (path === '/network/major-roads') return roads();
  if (path === '/traffic/scenarios')
    return {
      status: state(),
      scenarios: Object.entries(data.scenarios).map(([id, v]) => ({ id, ...v })),
    };
  if (path === '/traffic/reset' || path === '/traffic/scenario') {
    simulate(p.scenario || 'normal', path === '/traffic/reset');
    return roads();
  }
  if (path === '/traffic/edge' || path.startsWith('/roads/')) {
    const e = edges.get(p.edge_id);
    if (!e) throw Error('Unknown road.');
    const list = p.bidirectional === false ? [e] : [e, ...opposite(e)];
    for (const road of list) {
      road.manual_override = path !== '/roads/unblock';
      if (path === '/roads/block') road.blocked = true;
      if (path === '/roads/unblock') road.blocked = false;
      for (const k of ['blocked', 'traffic_multiplier', 'roughness_score', 'speed_breakers'])
        if (p[k] != null) road[k] = p[k];
      road.reason = p.reason || 'Simulated road closure';
    }
    const ids = list.map((x) => x.edge_id);
    return {
      blocked: blocked(),
      updated_edge_ids: ids,
      blocked_edge_ids: ids,
      unblocked_edge_ids: ids,
      traffic_status: state(),
      blocked_count: blocked().length,
    };
  }
  if (path === '/inventory' || path.startsWith('/inventory/reset')) {
    if (method === 'PUT' || path.startsWith('/inventory/reset')) {
      const id =
        p.facility_id || new URL(path, self.location.href).searchParams.get('facility_id') || 'B01';
      if (!Object.hasOwn(stock, id)) throw Error('Unknown location.');
      for (const trip of trips.values()) {
        if (trip.supplier_id === id || trip.hospital.id === id)
          throw Error('End the active transfer before editing this facility.');
      }
      const groups = p.groups ?? defaults(id).groups;
      for (const [g, n] of Object.entries(groups)) {
        if (!Object.hasOwn(stock[id], g) || !Number.isInteger(n) || n < 0)
          throw Error('Use whole, non-negative units.');
      }
      Object.assign(stock[id], groups);
      threshold = p.low_stock_threshold ?? data.stock.low_stock_threshold;
    }
    return inventory();
  }
  if (path === '/routes/calculate')
    return { hospital, blood_bank, mode: p.mode, ...routes(source, target, p) };
  if (path === '/routes/compare') {
    const results = {};
    for (const mode of modes) {
      const opts = { ...p, mode };
      results[mode] = describe(shortest(source, target, opts), opts, source, target);
    }
    return { hospital, modes: results, identical_notes: [] };
  }
  if (path === '/routes/reroute') {
    const e = edges.get(p.current_edge_id);
    const anchor = e && !p.gps ? (e.blocked ? e.u : e.v) : nearest(p.current_lat, p.current_lon);
    const path = shortest(anchor, target, p);
    const route = path.reachable
      ? describe(path, { ...p, deadline_min: p.deadline_remaining_min }, anchor, target)
      : null;
    return {
      reachable: path.reachable,
      route,
      anchor_node: anchor,
      current_edge_blocked: !!e?.blocked,
      message: route ? '' : 'No open route remains.',
    };
  }
  if (path === '/delivery/start') {
    const r = routes(source, target, { ...p, k_alternatives: p.route_index + 1 });
    if (!r.reachable) throw Error('No open route.');
    if (!hospital || !r.routes[0].segments.length) throw Error('Choose another destination.');
    if (
      !(
        Number.isInteger(p.units) &&
        p.units > 0 &&
        p.units <= 50 &&
        stock[supplier][p.blood_group] >= p.units
      )
    )
      throw Error('Insufficient units.');
    const delivery_id = 'LL-' + crypto.randomUUID().slice(0, 6).toUpperCase();
    const trip = {
      ...body,
      supplier_id: supplier,
      delivery_id,
      hospital,
      route: r.routes[p.route_index] || r.routes[0],
      status: 'in_transit',
    };
    trips.set(delivery_id, trip);
    stock[supplier][p.blood_group] -= p.units;
    return { ...trip, inventory: inventory() };
  }
  if (path === '/delivery/history-preview')
    return { label: 'This browser session', session_records: history, sample_records: [] };
  if (path.startsWith('/delivery/')) {
    const trip = trips.get(p.delivery_id);
    if (!trip) throw Error('Unknown delivery.');
    if (path.endsWith('cancel') || path.endsWith('complete')) {
      trips.delete(p.delivery_id);
      const cancelled = path.endsWith('cancel');
      const receiver = cancelled ? trip.supplier_id : trip.hospital.id;
      stock[receiver][trip.blood_group] += trip.units;
      trip.status = cancelled ? 'cancelled' : 'completed';
      if (!cancelled)
        history.unshift({
          supplier_id: trip.supplier_id,
          delivery_id: p.delivery_id,
          hospital_name: trip.hospital.name,
          blood_group: trip.blood_group,
          units: trip.units,
          mode: trip.mode,
          priority: trip.priority,
          completion_min: round(p.elapsed_sim_min),
          distance_km: trip.route.distance_km,
          eta_min: trip.route.eta_min,
          deadline_status:
            p.elapsed_sim_min > trip.deadline_min
              ? 'DELAYED'
              : trip.deadline_min - p.elapsed_sim_min > 5
                ? 'ON TRACK'
                : 'AT RISK',
          reroutes: p.reroute_count,
          status: 'Completed (Simulated)',
        });
    } else trip.status = path.endsWith('pause') ? 'paused' : 'in_transit';
    return { inventory: inventory(), delivery_id: p.delivery_id, status: trip.status };
  }
  if (path === '/algorithm/trace') return trace(base, hospital, p, data);
  if (path === '/resilience/analyse') return resilience(base, hospital, p);
  if (path === '/analytics/compare-all') return analytics(base, hospitals, p);
  throw Error('Unsupported operation.');
}
const ready = init();
self.onmessage = async ({ data: { id, path, body, method } }) => {
  try {
    await ready;
    self.postMessage({ id, value: await respond(path, body, method) });
  } catch (e) {
    self.postMessage({ id, error: e.message });
  }
};
