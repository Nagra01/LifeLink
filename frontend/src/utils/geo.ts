import type { RoutingMode, RouteSegment } from '../types';

export const MODE_META: Record<
  RoutingMode,
  { label: string; short: string; color: string; desc: string }
> = {
  shortest_distance: {
    label: 'Shortest Distance',
    short: 'Distance',
    color: '#2563EB',
    desc: 'Minimizes road length (W = D), ignoring traffic penalties.',
  },
  fastest_delivery: {
    label: 'Fastest Delivery',
    short: 'Fastest',
    color: '#DC2626',
    desc: 'Minimizes traffic-adjusted travel time (W = T_base × F).',
  },
  blood_sensitive: {
    label: 'Blood-Sensitive Route',
    short: 'Quality',
    color: '#16A34A',
    desc: 'Balances time, road roughness & speed breakers (W = T + αR + βS).',
  },
};

export function trafficColor(mult: number, blocked = false): string {
  if (blocked) return '#111827';
  if (mult <= 1.05) return '#16A34A';
  if (mult <= 1.35) return '#65A30D';
  if (mult <= 1.9) return '#F59E0B';
  if (mult <= 3.2) return '#DC2626';
  return '#7F1D1D';
}

export function trafficLabel(mult: number, blocked = false): string {
  if (blocked) return 'Blocked';
  if (mult <= 1.05) return 'Free Flow';
  if (mult <= 1.35) return 'Light';
  if (mult <= 1.9) return 'Moderate';
  if (mult <= 3.2) return 'Heavy';
  return 'Severe';
}

export function formatMinutes(min: number): string {
  const clamped = Math.max(0, min);
  const whole = Math.floor(clamped);
  const secs = Math.round((clamped - whole) * 60);
  if (secs === 60) return `${whole + 1}:00`;
  return `${whole}:${String(secs).padStart(2, '0')}`;
}

export function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(2)} km`;
}

export function bearingDeg(a: [number, number], b: [number, number]): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const lat1 = toRad(a[0]);
  const lon1 = toRad(a[1]);
  const lat2 = toRad(b[0]);
  const lon2 = toRad(b[1]);
  const dLon = lon2 - lon1;
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

export interface VehicleSample {
  lat: number;
  lon: number;
  bearing: number;
  segment: RouteSegment | null;
  edgeId: string | null;
  distanceTraveledM: number;
  remainingDistM: number;
  remainingEtaMin: number;
  progressPct: number;
}

/**
 * Sample vehicle position along a route using cumulative simulated travel time
 * (so the vehicle accurately slows down on congested edges and follows real geometry).
 */
export function sampleVehicleByTime(segments: RouteSegment[], elapsedMin: number): VehicleSample {
  if (!segments.length) {
    return {
      lat: 32.735997,
      lon: 74.853975,
      bearing: 0,
      segment: null,
      edgeId: null,
      distanceTraveledM: 0,
      remainingDistM: 0,
      remainingEtaMin: 0,
      progressPct: 0,
    };
  }

  const totalDist = segments[segments.length - 1].cum_dist_m;
  const totalTime = Math.max(0.0001, segments[segments.length - 1].cum_time_min);
  const clampedT = Math.max(0, Math.min(elapsedMin, totalTime));

  // Find active segment
  let segIdx = segments.findIndex((s) => clampedT <= s.cum_time_min);
  if (segIdx === -1) segIdx = segments.length - 1;
  const seg = segments[segIdx];
  const prevT = segIdx === 0 ? 0 : segments[segIdx - 1].cum_time_min;
  const prevD = segIdx === 0 ? 0 : segments[segIdx - 1].cum_dist_m;
  const segDur = Math.max(0.00001, seg.cum_time_min - prevT);
  const frac = Math.max(0, Math.min(1, (clampedT - prevT) / segDur));

  const geom = seg.geometry;
  let lat = geom[0][0];
  let lon = geom[0][1];
  let bearing = 0;

  if (geom.length >= 2) {
    // Distance-proportional interpolation along the polyline vertices of this segment
    const ptsCount = geom.length - 1;
    const subLens: number[] = [];
    let subTotal = 0;
    for (let i = 0; i < ptsCount; i++) {
      const d = Math.hypot(geom[i + 1][0] - geom[i][0], geom[i + 1][1] - geom[i][1]);
      subLens.push(d);
      subTotal += d;
    }
    const targetLen = frac * subTotal;
    let acc = 0;
    let chosen = ptsCount - 1;
    for (let i = 0; i < ptsCount; i++) {
      if (acc + subLens[i] >= targetLen) {
        chosen = i;
        break;
      }
      acc += subLens[i];
    }
    const localLen = subLens[chosen] || 1e-9;
    const localF = Math.max(0, Math.min(1, (targetLen - acc) / localLen));
    const p1 = geom[chosen];
    const p2 = geom[chosen + 1];
    lat = p1[0] + (p2[0] - p1[0]) * localF;
    lon = p1[1] + (p2[1] - p1[1]) * localF;
    bearing = bearingDeg(p1, p2);
  }

  const distTraveled = prevD + seg.length_m * frac;
  const remDist = Math.max(0, totalDist - distTraveled);
  const remEta = Math.max(0, totalTime - clampedT);

  return {
    lat,
    lon,
    bearing,
    segment: seg,
    edgeId: seg.edge_id,
    distanceTraveledM: distTraveled,
    remainingDistM: remDist,
    remainingEtaMin: remEta,
    progressPct: totalDist > 0 ? Math.min(100, (distTraveled / totalDist) * 100) : 100,
  };
}
