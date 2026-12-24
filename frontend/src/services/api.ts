import type {
  BlockedRoad,
  BloodBank,
  BloodGroup,
  CompareAllResult,
  HistoryRecord,
  Hospital,
  InventorySnapshot,
  MajorRoad,
  Priority,
  ResilienceResult,
  RouteResponse,
  RoutingMode,
  TrafficStatus,
} from '../types';

export interface TrafficSnapshot {
  traffic_id: string;
  weights: Record<string, number>;
  speeds?: Record<string, { current_kmph: number; free_flow_kmph: number }>;
  samples: number;
  requested: number;
  expires_in: number;
}

interface DispatchOptions {
  supplier_id?: string;
  origin?: { lat: number; lon: number };
  traffic_id?: string;
}

const BASE = '/api';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  if (import.meta.env.MODE === 'pages') {
    const { pagesRequest } = await import('./pages');
    return pagesRequest<T>(path, init);
  }
  const res = await fetch(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      msg = body.detail || body.message || msg;
    } catch {
      // keep fallback msg
    }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

export const api = {
  health: (signal?: AbortSignal) =>
    request<{ status: string; nodes: number; edges: number; traffic: TrafficStatus; blocked_edges: number }>(
      '/health', { signal },
    ),

  getHospitals: (signal?: AbortSignal) =>
    request<{
      metadata: Record<string, string>;
      blood_bank: BloodBank;
      hospitals: Hospital[];
    }>('/hospitals', { signal }),

  getNetworkMetadata: () => request<Record<string, unknown>>('/network/metadata'),

  getMajorRoads: (signal?: AbortSignal) =>
    request<{ count: number; roads: MajorRoad[]; blocked: BlockedRoad[] }>('/network/major-roads', { signal }),

  liveTraffic: (edge_ids: string[]) =>
    request<TrafficSnapshot>('/traffic/live', {
      method: 'POST',
      body: JSON.stringify({ edge_ids }),
    }),

  getTrafficScenarios: (signal?: AbortSignal) =>
    request<{
      status: TrafficStatus;
      scenarios: { id: string; label: string; description: string }[];
    }>('/traffic/scenarios', { signal }),

  setTrafficScenario: (scenario: string, seed = 42) =>
    request<{ status: TrafficStatus; roads: MajorRoad[]; blocked: BlockedRoad[] }>('/traffic/scenario', {
      method: 'POST',
      body: JSON.stringify({ scenario, seed }),
    }),

  updateEdge: (payload: {
    edge_id: string;
    traffic_multiplier?: number;
    roughness_score?: number;
    speed_breakers?: number;
    blocked?: boolean;
    bidirectional?: boolean;
  }) =>
    request<{ updated_edge_ids: string[]; blocked_count: number; traffic_status: TrafficStatus }>(
      '/traffic/edge',
      { method: 'PUT', body: JSON.stringify(payload) },
    ),

  blockRoad: (edge_id: string, bidirectional = true, reason = 'Manual road blockage') =>
    request<{ blocked_edge_ids: string[]; blocked_count: number; blocked: BlockedRoad[] }>('/roads/block', {
      method: 'POST',
      body: JSON.stringify({ edge_id, bidirectional, reason }),
    }),

  unblockRoad: (edge_id: string, bidirectional = true) =>
    request<{ unblocked_edge_ids: string[]; blocked_count: number; blocked: BlockedRoad[] }>('/roads/unblock', {
      method: 'POST',
      body: JSON.stringify({ edge_id, bidirectional }),
    }),

  resetTraffic: () =>
    request<{ status: TrafficStatus; roads: MajorRoad[]; blocked: BlockedRoad[] }>('/traffic/reset', {
      method: 'POST',
    }),

  calculateRoutes: (payload: DispatchOptions & {
    hospital_id: string;
    mode: RoutingMode;
    alpha_roughness: number;
    beta_speed_breaker: number;
    deadline_min?: number;
    k_alternatives?: number;
  }) =>
    request<RouteResponse>('/routes/calculate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  compareModes: (payload: DispatchOptions & {
    hospital_id: string;
    alpha_roughness: number;
    beta_speed_breaker: number;
    deadline_min?: number;
  }) =>
    request<{
      hospital: Hospital;
      modes: Record<RoutingMode, RouteResponse['routes'][number]>;
      identical_notes: string[];
    }>('/routes/compare', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  reroute: (payload: {
    hospital_id: string;
    gps?: boolean;
    traffic_id?: string;
    current_lat: number;
    current_lon: number;
    current_edge_id?: string | null;
    mode: RoutingMode;
    alpha_roughness: number;
    beta_speed_breaker: number;
    deadline_remaining_min?: number;
  }) =>
    request<{
      reachable: boolean;
      anchor_node: string;
      current_edge_blocked: boolean;
      route: RouteResponse['routes'][number] | null;
      message?: string;
    }>('/routes/reroute', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  analyseResilience: (payload: {
    hospital_id: string;
    mode: RoutingMode;
    alpha_roughness: number;
    beta_speed_breaker: number;
    max_segments?: number;
    bidirectional?: boolean;
  }) =>
    request<ResilienceResult>('/resilience/analyse', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getAlgorithmTrace: (payload: {
    mode: 'educational' | 'jammu';
    hospital_id?: string;
    routing_mode?: RoutingMode;
    source?: string;
    target?: string;
    blocked_edge_ids?: string[];
    alpha_roughness?: number;
    beta_speed_breaker?: number;
    max_steps?: number;
  }) =>
    request<any>('/algorithm/trace', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getInventory: (signal?: AbortSignal) => request<InventorySnapshot>('/inventory', { signal }),

  updateInventory: (groups: Record<BloodGroup, number>, low_stock_threshold?: number, facility_id = "B01") =>
    request<InventorySnapshot>('/inventory', {
      method: 'PUT',
      body: JSON.stringify({ groups, low_stock_threshold, facility_id }),
    }),

  resetInventory: (id = "B01") => request<InventorySnapshot>("/inventory/reset?facility_id=" + encodeURIComponent(id), { method: 'POST' }),

  startDelivery: (payload: DispatchOptions & {
    hospital_id: string;
    blood_group: BloodGroup;
    units: number;
    priority: Priority;
    deadline_min: number;
    mode: RoutingMode;
    alpha_roughness: number;
    beta_speed_breaker: number;
    route_index: number;
  }) =>
    request<any>('/delivery/start', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  pauseDelivery: (delivery_id: string) =>
    request<any>('/delivery/pause', { method: 'POST', body: JSON.stringify({ delivery_id }) }),

  resumeDelivery: (delivery_id: string) =>
    request<any>('/delivery/resume', { method: 'POST', body: JSON.stringify({ delivery_id }) }),

  cancelDelivery: (delivery_id: string) =>
    request<any>('/delivery/cancel', { method: 'POST', body: JSON.stringify({ delivery_id }) }),

  completeDelivery: (delivery_id: string, elapsed_sim_min: number, reroute_count: number) =>
    request<any>('/delivery/complete', {
      method: 'POST',
      body: JSON.stringify({ delivery_id, elapsed_sim_min, reroute_count }),
    }),

  getHistoryPreview: () =>
    request<{
      label: string;
      session_records: HistoryRecord[];
      sample_records: HistoryRecord[];
    }>('/delivery/history-preview'),

  compareAllHospitals: (payload: {
    alpha_roughness: number;
    beta_speed_breaker: number;
    deadline_min: number;
    runs_per_metric: number;
  }) =>
    request<CompareAllResult>('/analytics/compare-all', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};
