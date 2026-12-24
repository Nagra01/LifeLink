import { useEffect, useState } from 'react';
import type { RouteSegment } from '../types';
import { bearingDeg, type VehicleSample } from '../utils/geo';

export interface Fix {
  lat: number;
  lon: number;
  heading: number | null;
  accuracy: number;
  timestamp: number;
}

export const isApproximate = (fix: Fix | null) => !!fix && fix.accuracy > 100;
const FIX_LIFETIME = 30000;

export function useGPS(enabled: boolean) {
  const [fix, setFix] = useState<Fix | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setFix(null);
    setError('');
    if (!enabled) return;
    if (!window.isSecureContext || !navigator.geolocation) {
      setError('Location requires HTTPS or localhost and a supported browser.');
      return;
    }
    let stopped = false;
    let expiry: number;
    let current: Fix | null = null;
    let denied = false;
    function fail(message: string) {
      if (stopped) return;
      window.clearTimeout(expiry);
      current = null;
      setFix(null);
      setError(message);
    }
    const accept = ({ coords, timestamp }: GeolocationPosition) => {
      if (stopped || denied) return;
      const now = Date.now();
      const ttl = FIX_LIFETIME - (now - timestamp);
      const { latitude: lat, longitude: lon, heading, accuracy } = coords;
      if (!(ttl > 0) || ![lat, lon, accuracy].every(Number.isFinite) || accuracy < 0 ||
          Math.abs(lat) > 90 || Math.abs(lon) > 180) {
        if (!current) fail('Waiting for a valid location update.');
        return;
      }
      // A delayed network estimate should not replace a recent precise GPS reading.
      if (current && (timestamp < current.timestamp ||
          (now - current.timestamp < 15000 && !isApproximate(current) && accuracy > 100))) return;
      current = { lat, lon, heading, accuracy, timestamp };
      setFix(current);
      setError('');
      window.clearTimeout(expiry);
      expiry = window.setTimeout(() => fail('Location expired. Checking again…'), ttl);
    };
    const onError = (e: GeolocationPositionError) => {
      if (stopped || denied) return;
      if (e.code === 1) {
        denied = true;
        fail('Location denied. Allow location in browser settings or select simulation.');
      } else if (!current) {
        fail('Location unavailable. Check device GPS or switch to simulation.');
      }
    };
    const watch = navigator.geolocation.watchPosition(accept, onError,
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 });
    // Stationary devices may only emit one watch event, even for a coarse fix.
    const refresh = window.setInterval(() => {
      if (!denied && (!current || isApproximate(current) || Date.now() - current.timestamp > 15000)) {
        navigator.geolocation.getCurrentPosition(accept, onError, {
          enableHighAccuracy: true, maximumAge: 0, timeout: 8000,
        });
      }
    }, 10000);
    return () => {
      stopped = true;
      window.clearInterval(refresh);
      window.clearTimeout(expiry);
      navigator.geolocation.clearWatch(watch);
    };
  }, [enabled, attempt]);
  return { fix, error, retry: () => setAttempt(n => n + 1) };
}

export function metres(a: {lat: number; lon: number}, b: {lat: number; lon: number}) {
  return Math.hypot((a.lat - b.lat) * 111200, (a.lon - b.lon) * 93600);
}

// Project onto each polyline leg for progress only. The marker stays at the raw fix.
export function projectGPS(segments: RouteSegment[], fix: Fix): VehicleSample & { offset: number } {
  let nearest = Infinity, distance = 0, minutes = 0, direction = 0;
  let segment: RouteSegment | null = null;
  const end = segments[segments.length - 1];
  for (const s of segments) {
    const points = s.geometry;
    const legs = points.slice(1).map(([lat, lon], i) =>
      Math.hypot((lat - points[i][0]) * 111200, (lon - points[i][1]) * 93600));
    const total = legs.reduce((a, b) => a + b, 0);
    let before = 0;
    legs.forEach((length, i) => {
      if (!length) return;
      const p = points[i], q = points[i + 1];
      const x = (p[1] - fix.lon) * 93600, y = (p[0] - fix.lat) * 111200;
      const u = (q[1] - p[1]) * 93600, v = (q[0] - p[0]) * 111200;
      const t = Math.max(0, Math.min(1, -(x * u + y * v) / (length * length)));
      const offset = Math.hypot(x + u * t, y + v * t);
      if (offset < nearest) {
        nearest = offset;
        segment = s;
        const fraction = (before + length * t) / total;
        distance = s.cum_dist_m - s.length_m * (1 - fraction);
        minutes = s.cum_time_min - s.travel_time_min * (1 - fraction);
        direction = bearingDeg(p, q);
      }
      before += length;
    });
  }
  return {
    lat: fix.lat, lon: fix.lon, bearing: fix.heading ?? direction, segment, edgeId: null,
    distanceTraveledM: distance, remainingDistM: end ? Math.max(0, end.cum_dist_m - distance) : 0,
    remainingEtaMin: end ? Math.max(0, end.cum_time_min - minutes) : 0,
    progressPct: end?.cum_dist_m ? Math.min(100, 100 * distance / end.cum_dist_m) : 100,
    offset: nearest,
  };
}
