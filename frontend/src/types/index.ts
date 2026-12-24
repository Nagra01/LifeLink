export type RoutingMode = 'shortest_distance' | 'fastest_delivery' | 'blood_sensitive';
export type BloodGroup = 'A+' | 'A-' | 'B+' | 'B-' | 'AB+' | 'AB-' | 'O+' | 'O-';
export type Priority = 'routine' | 'emergency';
export type MapLayerMode = 'standard' | 'satellite' | 'hybrid';

export type NavTab =
  | 'dispatch'
  | 'algorithm'
  | 'analytics'
  | 'inventory'
  | 'resilience'
  | 'history'
  | 'about'
  | 'settings';

export interface BloodBank {
  id: string;
  code: string;
  name: string;
  short_name: string;
  area: string;
  address: string;
  lat: number;
  lon: number;
  road_node_id: string;
  snap_distance_m: number;
  snap_lat: number;
  snap_lon: number;
  osm_ref: string;
  verification_source: string;
  confidence: string;
}

export interface Hospital {
  id: string;
  code: string;
  name: string;
  area: string;
  address: string;
  lat: number;
  lon: number;
  category: string;
  osm_ref: string;
  verification_source: string;
  confidence: string;
  substituted: boolean;
  substitution_reason?: string;
  road_node_id: string;
  snap_distance_m: number;
  snap_lat: number;
  snap_lon: number;
}

export interface RouteSegment {
  live?: boolean;
  edge_id: string;
  name: string;
  highway: string;
  length_m: number;
  speed_kmph: number;
  traffic_multiplier: number;
  traffic_label: string;
  travel_time_min: number;
  roughness_score: number;
  speed_breakers: number;
  blocked: boolean;
  oneway: boolean;
  geometry: [number, number][];
  cum_dist_m: number;
  cum_time_min: number;
}

export interface TurnInstruction {
  index: number;
  at_distance_m: number;
  distance_m: number;
  road_name: string;
  action: string;
  highway: string;
}

export interface DeadlineInfo {
  deadline_min: number | null;
  buffer_min: number | null;
  status: 'ON TRACK' | 'AT RISK' | 'DELAYED' | 'UNSPECIFIED';
}

export interface RouteMetrics {
  settled_nodes: number;
  explored_edges: number;
  relaxations: number;
  pq_inserts: number;
  pq_pops: number;
  pq_stale_skips: number;
  execution_time_ms: number;
}

export interface RouteData {
  route_index: number;
  mode: RoutingMode;
  reachable: boolean;
  source_node: string;
  target_node: string;
  nodes: string[];
  edge_ids: string[];
  major_roads: string[];
  geometry: [number, number][];
  segments: RouteSegment[];
  instructions: TurnInstruction[];
  distance_m: number;
  distance_km: number;
  eta_min: number;
  avg_traffic_multiplier: number;
  traffic_label: string;
  roughness_exposure_km: number;
  avg_roughness: number;
  road_condition: string;
  speed_breakers: number;
  objective_cost: number;
  combined_cost: number;
  alpha_roughness: number;
  beta_speed_breaker: number;
  deadline: DeadlineInfo;
  extra_time_vs_fastest_min: number;
  overlap_pct: number | null;
  metrics: RouteMetrics;
}

export interface RouteResponse {
  hospital: Hospital;
  blood_bank: BloodBank;
  mode: RoutingMode;
  reachable: boolean;
  routes: RouteData[];
  diversity_filtered: boolean;
  deadline_advisory?: {
    type: 'switch_to_fastest' | 'deadline_impossible';
    message: string;
    fastest_eta_min: number;
    time_saved_min?: number;
    delay_min?: number;
  } | null;
  message?: string;
}

export interface MajorRoad {
  edge_id: string;
  u: string;
  v: string;
  name: string;
  highway: string;
  length_m: number;
  speed_kmph: number;
  traffic_multiplier: number;
  roughness_score: number;
  speed_breakers: number;
  blocked: boolean;
  oneway: boolean;
  manual_override: boolean;
  coords: [number, number][];
}

export interface BlockedRoad {
  edge_id: string;
  u: string;
  v: string;
  name: string;
  highway: string;
  length_m: number;
  reason: string;
  geometry: [number, number][];
}

export interface TrafficStatus {
  live_configured?: boolean;
  scenario: string;
  scenario_label: string;
  seed: number;
  simulated: boolean;
  manual_override_count: number;
  blocked_count: number;
  auto_paused: boolean;
}

export interface InventoryItem {
  blood_group: BloodGroup;
  available_units: number;
  reserved_units: number;
  status: 'available' | 'low_stock' | 'out_of_stock';
}

export interface InventorySnapshot extends FacilityStock {
  locations: Record<string, FacilityStock>;
  simulated: boolean;
  disclaimer: string;
  low_stock_threshold: number;
}

export interface FacilityStock {
  role: string;
  links: string[];
  blood_bank_id: string;
  total_available_units: number;
  total_reserved_units: number;
  groups: Record<BloodGroup, number>;
  items: InventoryItem[];
}

export interface ResilienceSegment {
  segment_id: string;
  edge_ids: string[];
  road_name: string;
  highway: string;
  length_m: number;
  original_eta_min: number;
  alternative_eta_min: number | null;
  additional_delay_min: number | null;
  delay_percentage: number | null;
  backup_available: boolean;
  backup_overlap_pct: number;
  criticality: 'Low' | 'Moderate' | 'High' | 'Critical';
  geometry: [number, number][];
  backup_geometry: [number, number][];
  dijkstra_ms: number;
}

export interface ResilienceResult {
  reachable: boolean;
  original_eta_min: number | null;
  original_distance_m: number | null;
  total_route_edges: number;
  total_road_groups?: number;
  analysed_count: number;
  exhaustive: boolean;
  summary?: Record<string, number>;
  segments: ResilienceSegment[];
  hospital?: Hospital;
  mode?: RoutingMode;
  note?: string;
}

export interface ActiveDeliveryState {
  delivery_id: string;
  hospital: Hospital;
  blood_group: BloodGroup;
  units: number;
  priority: Priority;
  deadline_min: number;
  mode: RoutingMode;
  status: 'in_transit' | 'paused' | 'blocked_halt' | 'completed' | 'cancelled';
  route: RouteData;
  reroute_count: number;
}

export interface HistoryRecord {
  supplier_id?: string;
  delivery_id: string;
  hospital_name: string;
  blood_group: string;
  units: number;
  priority: string;
  mode: string;
  eta_min: number;
  completion_min: number;
  distance_km: number;
  reroutes: number;
  deadline_status: string;
  status: string;
}

export interface CompareAllHospitalRow {
  hospital_id: string;
  hospital_name: string;
  area: string;
  modes: Record<
    RoutingMode,
    {
      reachable: boolean;
      distance_km?: number;
      eta_min?: number;
      roughness_exposure_km?: number;
      speed_breakers?: number;
      combined_cost?: number;
      settled_nodes?: number;
      explored_edges?: number;
      median_runtime_ms: number;
      deadline_status?: string;
      buffer_min?: number;
    }
  >;
  time_saved_fastest_vs_shortest_min: number | null;
  pct_time_saved_fastest_vs_shortest: number | null;
}

export interface CompareAllResult {
  hospital_count: number;
  runs_per_metric: number;
  deadline_min: number;
  alpha_roughness: number;
  beta_speed_breaker: number;
  summary: Record<
    RoutingMode,
    {
      reachable_count: number;
      avg_distance_km: number;
      avg_eta_min: number;
      avg_roughness_exposure_km: number;
      avg_speed_breakers: number;
      avg_combined_cost: number;
      avg_settled_nodes: number;
      avg_explored_edges: number;
      median_runtime_ms: number;
      on_track: number;
      at_risk: number;
      delayed: number;
    }
  >;
  hospitals: CompareAllHospitalRow[];
}
