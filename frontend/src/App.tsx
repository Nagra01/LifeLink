import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isPages } from './deployment';
import { Startup } from './components/Startup';
import { useGPS, metres, projectGPS, isApproximate, type Fix } from './services/gps';
import { api, type TrafficSnapshot } from './services/api';
import type {
  ActiveDeliveryState,
  BlockedRoad,
  BloodBank,
  BloodGroup,
  Hospital,
  InventorySnapshot,
  MajorRoad,
  MapLayerMode,
  NavTab,
  Priority,
  RouteData,
  RouteResponse,
  RoutingMode,
  TrafficStatus,
} from './types';
import { sampleVehicleByTime } from './utils/geo';
import { TopBar } from './components/TopBar';
import { Sidebar } from './components/Sidebar';
import { DispatchPage } from './pages/DispatchPage';
import { AlgorithmLabPage } from './pages/AlgorithmLabPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { InventoryPage } from './pages/InventoryPage';
import { ResiliencePage } from './pages/ResiliencePage';
import { HistoryPage } from './pages/HistoryPage';
import { AboutPage } from './pages/AboutPage';
import { SettingsPage } from './pages/SettingsPage';

// Privacy settings can deny access to localStorage, even when reading the property.
function preference(key: string) {
  try { return window.localStorage.getItem(key); } catch { return null; }
}

export function App() {
  const [glass, setGlass] = useState(() => preference('lifelink-glass') !== 'off');
  const [dark, setDark] = useState(() => preference('lifelink-theme') === 'dark');
  const [startupError, setStartupError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [activeTab, setActiveTab] = useState<NavTab>('dispatch');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Core geographical & backend state
  const [nodeCount, setNodeCount] = useState(0);
  const [edgeCount, setEdgeCount] = useState(0);
  const [bloodBank, setBloodBank] = useState<BloodBank | null>(null);
  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [inventory, setInventory] = useState<InventorySnapshot | null>(null);
  const [scenarios, setScenarios] = useState<{ id: string; label: string; description: string }[]>([]);
  const [trafficStatus, setTrafficStatus] = useState<TrafficStatus | null>(null);
  const [majorRoads, setMajorRoads] = useState<MajorRoad[]>([]);
  const [blockedRoads, setBlockedRoads] = useState<BlockedRoad[]>([]);

  // Dispatch configuration state
  const [supplierId, setSupplierId] = useState('B01');
  const [selectedHospitalId, setSelectedHospitalId] = useState('H12');
  const [bloodGroup, setBloodGroup] = useState<BloodGroup>('O+');
  const [units, setUnits] = useState(2);
  const [priority, setPriority] = useState<Priority>('emergency');
  const [deadlineMin, setDeadlineMin] = useState(22);
  const [routingMode, setRoutingMode] = useState<RoutingMode>('fastest_delivery');
  const [alpha, setAlpha] = useState(1.5);
  const [beta, setBeta] = useState(0.3);

  // Map UI state (preserved across layer switches)
  const [mapLayer, setMapLayer] = useState<MapLayerMode>('standard');
  const [showTrafficOverlay, setShowTrafficOverlay] = useState(false);
  const [roadClosureMode, setRoadClosureMode] = useState(false);
  const [fitTrigger, setFitTrigger] = useState(0);

  // Routing results
  const [routeResp, setRouteResp] = useState<RouteResponse | null>(null);
  const [selectedRouteIndex, setSelectedRouteIndex] = useState(0);
  const [compareResult, setCompareResult] = useState<{
    modes: Record<RoutingMode, RouteData>;
    identical_notes: string[];
  } | null>(null);
  const [loadingRoute, setLoadingRoute] = useState(false);

  // Active vehicle simulation state (unified simulation clock!)
  const [activeDelivery, setActiveDelivery] = useState<ActiveDeliveryState | null>(null);
  const [elapsedSimMin, setElapsedSimMin] = useState(0);
  const [gpsEnabled, setGpsEnabled] = useState(false);
  const [trackingStopped, setTrackingStopped] = useState(false);
  const gps = useGPS(gpsEnabled && !trackingStopped);
  const [originError, setOriginError] = useState('');
  const [trafficConfigured, setTrafficConfigured] = useState(false);
  const [liveTraffic, setLiveTraffic] = useState(false);
  const [flow, setFlow] = useState<(TrafficSnapshot & { updated: number }) | null>(null);
  const [flowError, setFlowError] = useState('');
  const [flowBusy, setFlowBusy] = useState(false);
  const nextTrafficRequest = useRef(0);
  const [starting, setStarting] = useState(false);
  const routeRequest = useRef(0);
  const elapsedBeforeLeg = useRef(0);
  const lastOrigin = useRef<Fix | null>(null);
  const [simSpeed, setSimSpeed] = useState(10);
  const [cameraFollow, setCameraFollow] = useState(false);
  const lastFrameRef = useRef<number | null>(null);
  const completedGuardRef = useRef<string | null>(null);

  const [toast, setToast] = useState<{
    type: 'info' | 'warning' | 'error' | 'success';
    title: string;
    detail?: string;
  } | null>(null);

  const showToast = useCallback(
    (type: 'info' | 'warning' | 'error' | 'success', title: string, detail?: string) => {
      setToast({ type, title, detail });
    },
    [],
  );

  // Apply light/dark class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    try {
      localStorage.setItem('lifelink-theme', dark ? 'dark' : 'light');
      localStorage.setItem('lifelink-glass', glass ? 'on' : 'off');
    } catch {
      // Keep both appearance settings in React state for this tab.
    }
  }, [dark, glass]);

  // Initial data load
  const refreshNetwork = useCallback(async () => {
    const [mr, h] = await Promise.all([api.getMajorRoads(), api.health()]);
    setMajorRoads(mr.roads);
    setBlockedRoads(mr.blocked);
    setTrafficStatus(h.traffic);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 30000);
    (async () => {
      try {
        const [health, hosp, inv, sc, mr] = await Promise.all([
          api.health(controller.signal),
          api.getHospitals(controller.signal),
          api.getInventory(controller.signal),
          api.getTrafficScenarios(controller.signal),
          api.getMajorRoads(controller.signal),
        ]);
        if (cancelled) return;
        const facilities = [hosp.blood_bank, ...hosp.hospitals];
        if (!hosp.hospitals.length || facilities.some(facility => {
          const stock = inv.locations?.[facility.id];
          return !stock?.groups || !Array.isArray(stock.links) || !Array.isArray(stock.items);
        })) {
          setStartupError(isPages
            ? 'Hospital stock data is incomplete. Reload to fetch the latest map data.'
            : 'The local server returned outdated hospital stock data. Restart LifeLink with start.bat, then retry.');
          return;
        }
        setTrafficConfigured(Boolean(health.traffic.live_configured));
        setNodeCount(health.nodes);
        setEdgeCount(health.edges);
        setTrafficStatus(health.traffic);
        setBloodBank(hosp.blood_bank);
        setHospitals(hosp.hospitals);
        setInventory(inv);
        setScenarios(sc.scenarios);
        setMajorRoads(mr.roads);
        setBlockedRoads(mr.blocked);
      } catch {
        if (!cancelled) setStartupError(isPages
          ? 'Unable to load the Jammu road network. Check your connection and reload.'
          : 'Cannot reach the LifeLink backend. Start it with start.bat or npm run dev, then retry.');
      } finally {
        window.clearTimeout(timeout);
      }
    })();
    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [attempt]);

  useEffect(() => {
    if (!toast || toast.type === 'error') return;
    const timer = window.setTimeout(() => setToast(null), 4800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const origin = gpsEnabled && gps.fix ? { lat: gps.fix.lat, lon: gps.fix.lon } : undefined;
  const trafficId = flow?.traffic_id;

  const calculateRoutes = useCallback(
    async (opts?: {
      hid?: string;
      mode?: RoutingMode;
      dl?: number;
      a?: number;
      b?: number;
      fit?: boolean;
      snapshot?: string | null;
      supplier?: string;
    }) => {
      if (gpsEnabled && !origin) return;
      const request = ++routeRequest.current;
      const hid = opts?.hid ?? selectedHospitalId;
      const mode = opts?.mode ?? routingMode;
      const dl = opts?.dl ?? deadlineMin;
      const a = opts?.a ?? alpha;
      const b = opts?.b ?? beta;
      setLoadingRoute(true);
      try {
        const res = await api.calculateRoutes({
          hospital_id: hid,
          supplier_id: opts?.supplier ?? supplierId,
          origin,
          traffic_id: opts?.snapshot === undefined ? trafficId : opts.snapshot ?? undefined,
          mode,
          alpha_roughness: a,
          beta_speed_breaker: b,
          deadline_min: dl,
          k_alternatives: 3,
        });
        if (request !== routeRequest.current) return;
        setOriginError('');
        setRouteResp(res);
        setSelectedRouteIndex(0);
        if (opts?.fit !== false) setFitTrigger((n) => n + 1);
      } catch (e: any) {
        if (request !== routeRequest.current) return;
        setRouteResp(null);
        if (gpsEnabled) setOriginError(e.message);
        else showToast('error', 'Route calculation failed', e.message);
      } finally {
        if (request === routeRequest.current) setLoadingRoute(false);
      }
    },
    [supplierId, selectedHospitalId, routingMode, deadlineMin, alpha, beta, showToast, gpsEnabled, gps.fix, trafficId],
  );

  // Keep the preview aligned with the device without computing alternatives on every fix.
  useEffect(() => {
    if (!hospitals.length || activeDelivery) return;
    if (gpsEnabled && !gps.fix) {
      routeRequest.current++;
      setRouteResp(null);
      setLoadingRoute(false);
      lastOrigin.current = null;
      return;
    }
    const previous = lastOrigin.current;
    const improved = isApproximate(previous) && !isApproximate(gps.fix);
    const moved = previous && gps.fix && metres(previous, gps.fix) >
      (originError ? 10 : Math.max(100, Math.min(300, gps.fix.accuracy)));
    if (!gpsEnabled || !previous || improved || moved) {
      lastOrigin.current = gps.fix;
      setCompareResult(null);
      calculateRoutes({ fit: true });
    }
  }, [hospitals.length, gpsEnabled, gps.fix, activeDelivery?.delivery_id]);

  const runCompareModes = useCallback(
    async (hid = selectedHospitalId) => {
      setLoadingRoute(true);
      try {
        const cmp = await api.compareModes({
          hospital_id: hid,
          supplier_id: supplierId,
          origin,
          traffic_id: trafficId,
          alpha_roughness: alpha,
          beta_speed_breaker: beta,
          deadline_min: deadlineMin,
        });
        setCompareResult({ modes: cmp.modes, identical_notes: cmp.identical_notes });
      } catch (e: any) {
        showToast('error', 'Comparison failed', e.message);
      } finally {
        setLoadingRoute(false);
      }
    },
    [supplierId, selectedHospitalId, alpha, beta, deadlineMin, showToast, trafficId, gps.fix, gpsEnabled],
  );

  const projected = useMemo(() => gpsEnabled && gps.fix && activeDelivery
    ? projectGPS(activeDelivery.route.segments, gps.fix) : null, [gpsEnabled, gps.fix, activeDelivery]);
  const vehicleSample = useMemo(() => {
    if (gpsEnabled) return projected;
    if (!activeDelivery) return null;
    return sampleVehicleByTime(activeDelivery.route.segments, elapsedSimMin - elapsedBeforeLeg.current);
  }, [activeDelivery, elapsedSimMin, projected, gpsEnabled]);

  // Unified clamped requestAnimationFrame simulation clock
  useEffect(() => {
    if (!activeDelivery || activeDelivery.status !== 'in_transit') {
      lastFrameRef.current = null;
      return;
    }

    if (gpsEnabled) {
      const start = Date.now();
      const initial = elapsedSimMin;
      const timer = window.setInterval(() => setElapsedSimMin(initial + (Date.now() - start) / 60000), 1000);
      return () => window.clearInterval(timer);
    }
    let rafId = 0;
    const totalTime = elapsedBeforeLeg.current +
      (activeDelivery.route.segments[activeDelivery.route.segments.length - 1]?.cum_time_min || 0.01);

    const tick = (now: number) => {
      if (lastFrameRef.current === null) lastFrameRef.current = now;
      const rawDtSec = (now - lastFrameRef.current) / 1000;
      const dtSec = Math.min(rawDtSec, 0.05); // clamp dt
      lastFrameRef.current = now;

      setElapsedSimMin((prev) => {
        const next = prev + (dtSec * simSpeed) / 60;
        if (next >= totalTime) {
          return totalTime;
        }
        return next;
      });
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [activeDelivery?.delivery_id, activeDelivery?.status, activeDelivery?.route, simSpeed, gpsEnabled]);

  const finishDelivery = async () => {
    if (!activeDelivery || completedGuardRef.current === activeDelivery.delivery_id) return;
    completedGuardRef.current = activeDelivery.delivery_id;
    try {
      const res = await api.completeDelivery(activeDelivery.delivery_id, elapsedSimMin, activeDelivery.reroute_count);
      setInventory(res.inventory);
      setTrackingStopped(false);
      setRouteResp(null);
      setActiveDelivery(null);
      setCameraFollow(false);
      setGpsEnabled(false);
      stopTraffic();
      showToast('success', 'Delivery completed', activeDelivery.hospital.name);
    } catch (e: any) {
      completedGuardRef.current = null;
      setActiveDelivery(prev => prev ? { ...prev, status: 'paused' } : null);
      showToast('error', 'Could not complete delivery', e.message);
    }
  };

  useEffect(() => {
    if (!gpsEnabled && activeDelivery?.status === 'in_transit' && vehicleSample && vehicleSample.progressPct >= 99.9) {
      void finishDelivery();
    }
  }, [vehicleSample?.progressPct, activeDelivery?.status, gpsEnabled]);

  // Dynamic rerouting from current vehicle coordinates
  const rerouteActiveVehicle = useCallback(
    async (reason: string, snapshot = trafficId) => {
      if (!activeDelivery || !vehicleSample) return;
      const request = ++routeRequest.current;
      const prevEta = vehicleSample.remainingEtaMin;
      const res = await api.reroute({
        gps: gpsEnabled,
        traffic_id: snapshot,
        hospital_id: activeDelivery.hospital.id,
        current_lat: vehicleSample.lat,
        current_lon: vehicleSample.lon,
        current_edge_id: vehicleSample.edgeId,
        mode: activeDelivery.mode,
        alpha_roughness: alpha,
        beta_speed_breaker: beta,
        deadline_remaining_min: Math.max(0, activeDelivery.deadline_min - elapsedSimMin),
      });

      if (request !== routeRequest.current) return;
      if (!res.reachable || !res.route) {
        setActiveDelivery((prev) => (prev ? { ...prev, status: 'blocked_halt' } : null));
        showToast('error', 'Route blocked — vehicle halted', res.message);
        return;
      }

      const newEta = res.route.eta_min;
      const delta = newEta - prevEta;
      setActiveDelivery((prev) =>
        prev
          ? {
              ...prev,
              status: prev.status === 'paused' ? 'paused' : 'in_transit',
              route: res.route!,
              reroute_count: prev.reroute_count + 1,
            }
          : null,
      );
      elapsedBeforeLeg.current = elapsedSimMin;
      if (reason === 'traffic refresh') return;
      showToast(
        'warning',
        `Route recalculated — ${reason}`,
        `Previous ETA: ${prevEta.toFixed(1)} min → New ETA: ${newEta.toFixed(1)} min (${
          delta >= 0 ? '+' : ''
        }${delta.toFixed(1)} min).`,
      );
    },
    [activeDelivery, vehicleSample, alpha, beta, elapsedSimMin, showToast, gpsEnabled, trafficId],
  );

  const lastDeviation = useRef(0);
  useEffect(() => {
    if (!projected || !gps.fix || isApproximate(gps.fix) || activeDelivery?.status !== 'in_transit') return;
    const target = activeDelivery.hospital;
    if (!activeDelivery.route.segments.length && metres(gps.fix, { lat: target.snap_lat, lon: target.snap_lon }) < 75) return;
    if (projected.offset > Math.max(80, gps.fix.accuracy * 1.5) && Date.now() - lastDeviation.current > 20000) {
      lastDeviation.current = Date.now();
      rerouteActiveVehicle('off route').catch(e => showToast('error', 'GPS reroute unavailable', e.message));
    }
  }, [gps.fix, activeDelivery?.status]);

  // Use the latest vehicle and route when a slow provider response arrives.
  const currentRoute = activeDelivery?.route ?? routeResp?.routes[selectedRouteIndex];
  const trafficReady = Boolean(currentRoute?.segments.length &&
    (!gpsEnabled || gps.fix) && (activeDelivery || routeResp?.hospital.id === selectedHospitalId));
  const refreshOptions = useRef({ currentRoute, vehicleSample, activeDelivery, calculateRoutes, rerouteActiveVehicle, trafficId });
  refreshOptions.current = { currentRoute, vehicleSample, activeDelivery, calculateRoutes, rerouteActiveVehicle, trafficId };
  const applyTraffic = async (snapshot: TrafficSnapshot | null) => {
    setFlow(snapshot ? { ...snapshot, updated: Date.now() } : null);
    setCompareResult(null);
    const current = refreshOptions.current;
    if (current.activeDelivery) {
      await current.rerouteActiveVehicle('traffic refresh', snapshot?.traffic_id ?? '');
    } else {
      await current.calculateRoutes({ fit: false, snapshot: snapshot?.traffic_id ?? null });
    }
  };

  useEffect(() => {
    if (!liveTraffic || !trafficConfigured || !trafficReady) return;
    let stopped = false;
    let timer: number;
    const poll = async () => {
      const { currentRoute, vehicleSample, activeDelivery } = refreshOptions.current;
      const distance = vehicleSample?.distanceTraveledM ?? 0;
      const ids = currentRoute?.segments.filter(s => s.cum_dist_m > distance).map(s => s.edge_id);
      if (!ids?.length || (activeDelivery && !vehicleSample)) {
        timer = window.setTimeout(poll, 5000);
        return;
      }
      const wait = nextTrafficRequest.current - Date.now();
      if (wait > 0) {
        timer = window.setTimeout(poll, wait);
        return;
      }
      // Respect the server's 30-second interval when switching sources or destinations.
      nextTrafficRequest.current = Date.now() + 31000;
      setFlowBusy(true);
      let refreshDelay = 90000;
      let received = false;
      try {
        const data = await api.liveTraffic(ids);
        if (stopped) return;
        received = true;
        setFlowError('');
        await applyTraffic(data);
      } catch (err: any) {
        if (stopped) return;
        setFlowError(err instanceof TypeError ? 'Could not reach the local traffic service.' : err.message);
        // Preserve the selected source during outages and across the server cooldown.
        if (err.message.includes('once every 30 seconds')) refreshDelay = 31000;
        if (/rejected the key|TOMTOM_API_KEY|request limit reached/i.test(err.message)) {
          setLiveTraffic(false);
        }
        try {
          if (received || refreshOptions.current.trafficId) await applyTraffic(null);
        } catch (e: any) {
          showToast('error', 'Route refresh failed', e.message);
        }
      } finally {
        if (!stopped) {
          setFlowBusy(false);
          timer = window.setTimeout(poll, refreshDelay);
        }
      }
    };
    void poll();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      setFlowBusy(false);
    };
  }, [liveTraffic, trafficConfigured, trafficReady, selectedHospitalId, supplierId, gpsEnabled]);

  // Browsers can suspend polling on a background tab. Never display an expired feed as live.
  useEffect(() => {
    if (!flow) return;
    const timer = window.setTimeout(() => {
      setFlowError('Traffic readings expired.');
      void applyTraffic(null).catch(e => showToast('error', 'Route refresh failed', e.message));
    }, Math.max(0, flow.updated + flow.expires_in * 1000 - Date.now()));
    return () => window.clearTimeout(timer);
  }, [flow]);

  const clearTrafficSnapshot = () => {
    setFlow(null);
    setFlowError('');
    setCompareResult(null);
  };
  const changeSupplier = (id: string) => {
    if (activeDelivery || starting || id === supplierId || id === selectedHospitalId) return;
    clearTrafficSnapshot();
    setRouteResp(null);
    setSupplierId(id);
    calculateRoutes({ supplier: id, fit: true, snapshot: null });
  };
  const changeHospital = (id: string) => {
    if (activeDelivery || starting || id === selectedHospitalId) return;
    const supplier = supplierId === id ? 'B01' : supplierId;
    clearTrafficSnapshot();
    setRouteResp(null);
    setSelectedHospitalId(id);
    setSupplierId(supplier);
    calculateRoutes({ hid: id, supplier, fit: true, snapshot: null });
  };
  const stopTraffic = () => {
    clearTrafficSnapshot();
    setLiveTraffic(false);
  };
  const changeGPS = (enabled: boolean) => {
    if (enabled === gpsEnabled) return;
    routeRequest.current++;
    setOriginError('');
    setRouteResp(null);
    setCameraFollow(false);
    setGpsEnabled(enabled);
    clearTrafficSnapshot();
  };
  const changeTraffic = (enabled: boolean) => {
    setFlowError('');
    if (enabled && !trafficConfigured) {
      setFlowError('Add TOMTOM_API_KEY to .env in the project folder, restart the backend and reload.');
      return;
    }
    setLiveTraffic(enabled);
    if (enabled) setShowTrafficOverlay(true);
    else if (flow) void applyTraffic(null).catch(e => showToast('error', 'Route refresh failed', e.message));
  };

  useEffect(() => {
    if (activeTab !== 'dispatch' && !activeDelivery && !starting) {
      if (gpsEnabled) {
        changeGPS(false);
        setLiveTraffic(false);
      }
      else if (liveTraffic) changeTraffic(false);
    }
  }, [activeTab, starting, activeDelivery?.delivery_id]);

  const dispatchRoads = useMemo(() => !flow ? majorRoads : majorRoads.map(r =>
    !r.manual_override && flow.weights[r.edge_id] !== undefined
      ? { ...r, traffic_multiplier: flow.weights[r.edge_id] } : r), [majorRoads, flow]);

  const handleEdgeAction = async (edgeId: string, action: any) => {
    try {
      if (action.blocked === true) {
        await api.blockRoad(edgeId, action.bidirectional ?? true, action.reason || 'Manual road closure');
      } else if (action.blocked === false && action.traffic_multiplier === undefined) {
        await api.unblockRoad(edgeId, action.bidirectional ?? true);
      } else {
        await api.updateEdge({ edge_id: edgeId, ...action });
      }
      await refreshNetwork();

      // If vehicle is actively moving and change affects its route, reroute live!
      if (activeDelivery && (activeDelivery.status === 'in_transit' || activeDelivery.status === 'blocked_halt')) {
        const affectsActive =
          activeDelivery.status === 'blocked_halt' ||
          activeDelivery.route.edge_ids.includes(edgeId);
        if (affectsActive) {
          await rerouteActiveVehicle(action.blocked ? 'road closure' : 'traffic/road update');
          return;
        }
      }
      await calculateRoutes({ fit: false });
      showToast(
        'info',
        action.blocked ? 'Road blocked (simulated)' : 'Road condition updated',
        'Active routes recalculated with custom Dijkstra.',
      );
    } catch (e: any) {
      showToast('error', 'Failed to update road', e.message);
    }
  };

  const handleScenarioChange = async (scenarioId: string) => {
    try {
      const res = await api.setTrafficScenario(scenarioId, 42);
      setTrafficStatus(res.status);
      setMajorRoads(res.roads);
      setBlockedRoads(res.blocked);
      if (activeDelivery && activeDelivery.status === 'in_transit') {
        await rerouteActiveVehicle(`scenario: ${res.status.scenario_label}`);
      } else {
        await calculateRoutes({ fit: false });
      }
      showToast('info', `Traffic scenario: ${res.status.scenario_label}`, 'Simulated road weights updated.');
    } catch (e: any) {
      showToast('error', 'Scenario update failed', e.message);
    }
  };

  const handleResetAllTraffic = async () => {
    const res = await api.resetTraffic();
    setTrafficStatus(res.status);
    setMajorRoads(res.roads);
    setBlockedRoads(res.blocked);
    setRoadClosureMode(false);
    stopTraffic();
    if (activeDelivery) await rerouteActiveVehicle('traffic reset', '');
    else await calculateRoutes({ fit: true, snapshot: null });
    showToast('success', 'Traffic & closures reset', 'Restored default simulated road conditions.');
  };

  const handleStartDelivery = async () => {
    try {
      if (starting || (gpsEnabled && !origin)) return;
      lastDeviation.current = 0;
      setStarting(true);
      const res = await api.startDelivery({
        origin,
        supplier_id: supplierId,
        traffic_id: trafficId,
        hospital_id: selectedHospitalId,
        blood_group: bloodGroup,
        units,
        priority,
        deadline_min: deadlineMin,
        mode: routingMode,
        alpha_roughness: alpha,
        beta_speed_breaker: beta,
        route_index: selectedRouteIndex,
      });
      setInventory(res.inventory);
      elapsedBeforeLeg.current = 0;
      completedGuardRef.current = null;
      setElapsedSimMin(0);
      setActiveDelivery({
        delivery_id: res.delivery_id,
        hospital: res.hospital,
        blood_group: res.blood_group,
        units: res.units,
        priority: res.priority,
        deadline_min: res.deadline_min,
        mode: res.mode,
        status: 'in_transit',
        route: res.route,
        reroute_count: 0,
      });
      setCameraFollow(true);
      showToast(
        'success',
        `Dispatched ${res.delivery_id}`,
        `Reserved ${res.units}u ${res.blood_group}. En route to ${res.hospital.name}.`,
      );
    } catch (e: any) {
      showToast('error', 'Cannot start delivery', e.message);
    } finally {
      setStarting(false);
    }
  };

  const handlePauseDelivery = async () => {
    if (!activeDelivery) return;
    await api.pauseDelivery(activeDelivery.delivery_id);
    setActiveDelivery(prev => prev && { ...prev, status: 'paused' });
  };

  const handleResumeDelivery = async () => {
    if (!activeDelivery) return;
    await api.resumeDelivery(activeDelivery.delivery_id);
    setActiveDelivery(prev => prev && { ...prev, status: 'in_transit' });
  };

  const handleCancelDelivery = async () => {
    if (!activeDelivery) return;
    routeRequest.current++;
    // Stop collecting fixes immediately, even when the server is offline.
    if (gpsEnabled) setTrackingStopped(true);
    stopTraffic();
    try {
      const res = await api.cancelDelivery(activeDelivery.delivery_id);
      setInventory(res.inventory);
    } catch (e: any) {
      showToast('error', 'Cancellation not confirmed', 'Retry to release simulated stock.');
      return;
    }
    setTrackingStopped(false);
    setRouteResp(null);
    setActiveDelivery(null);
    setElapsedSimMin(0);
    setCameraFollow(false);
    setGpsEnabled(false);
    showToast('info', 'Delivery cancelled', 'Reserved simulated blood units restored to inventory.');
  };

  // Presentation Demo Mode Scenarios (1–8)
  // Guided demos assume the original GMC pickup. Start after the state change.
  const [pendingDemo, setPendingDemo] = useState<number | null>(null);
  useEffect(() => {
    if (pendingDemo !== null && supplierId === 'B01') {
      setPendingDemo(null);
      void runDemoScenario(pendingDemo);
    }
  }, [pendingDemo, supplierId]);
  const runDemoScenario = async (id: number) => {
    if (activeDelivery || gpsEnabled || liveTraffic || starting) {
      setActiveTab('dispatch');
      showToast('warning', 'Switch to simulation first', 'Finish or cancel the current trip and select simulated location and traffic to run demos.');
      return;
    }
    if (supplierId !== 'B01') {
      changeSupplier('B01');
      setPendingDemo(id);
      return;
    }
    setActiveDelivery(null);
    setElapsedSimMin(0);
    setCameraFollow(false);
    setCompareResult(null);

    if (id === 1) {
      setActiveTab('dispatch');
      await handleResetAllTraffic();
      setSelectedHospitalId('H12');
      setRoutingMode('fastest_delivery');
      setDeadlineMin(24);
      await calculateRoutes({ hid: 'H12', mode: 'fastest_delivery', dl: 24, fit: true });
      showToast('info', 'Demo 1: Normal Delivery', '3 distinct routes computed via Yen’s algorithm to SDDM Hospital.');
    } else if (id === 2) {
      setActiveTab('dispatch');
      await handleScenarioChange('evening_rush');
      setSelectedHospitalId('H05');
      setRoutingMode('fastest_delivery');
      setDeadlineMin(26);
      await calculateRoutes({ hid: 'H05', mode: 'fastest_delivery', dl: 26, fit: true });
      await runCompareModes('H05');
      showToast('warning', 'Demo 2: Rush Hour Trade-off', 'Compare Shortest Distance vs Fastest Delivery to ASCOMS Sidhra.');
    } else if (id === 3) {
      setActiveTab('dispatch');
      await handleResetAllTraffic();
      setSelectedHospitalId('H12');
      setRoutingMode('fastest_delivery');
      setDeadlineMin(25);
      const res = await api.startDelivery({
        hospital_id: 'H12',
        blood_group: 'O+',
        units: 2,
        priority: 'emergency',
        deadline_min: 25,
        mode: 'fastest_delivery',
        alpha_roughness: alpha,
        beta_speed_breaker: beta,
        route_index: 0,
      });
      setInventory(res.inventory);
      elapsedBeforeLeg.current = 0;
      completedGuardRef.current = null;
      const segToBlock = res.route.segments[Math.min(18, Math.floor(res.route.segments.length / 3))];
      setActiveDelivery({
        delivery_id: res.delivery_id,
        hospital: res.hospital,
        blood_group: res.blood_group,
        units: res.units,
        priority: res.priority,
        deadline_min: res.deadline_min,
        mode: res.mode,
        status: 'in_transit',
        route: res.route,
        reroute_count: 0,
      });
      setSimSpeed(10);
      setCameraFollow(false);
      setTimeout(async () => {
        if (segToBlock) {
          await api.blockRoad(segToBlock.edge_id, true, 'Demo 3 simulated accident');
          await refreshNetwork();
          const rr = await api.reroute({
            hospital_id: 'H12',
            current_lat: res.route.segments[0].geometry[0][0],
            current_lon: res.route.segments[0].geometry[0][1],
            current_edge_id: res.route.segments[0].edge_id,
            mode: 'fastest_delivery',
            alpha_roughness: alpha,
            beta_speed_breaker: beta,
            deadline_remaining_min: 24,
          });
          if (rr.reachable && rr.route) {
            setActiveDelivery((p) => (p ? { ...p, route: rr.route!, reroute_count: 1 } : null));
            showToast('warning', 'Demo 3: Live Road Blocked & Rerouted!', `Detour avoided ${segToBlock.name}. New ETA: ${rr.route.eta_min} min.`);
          }
        }
      }, 900);
    } else if (id === 4) {
      setActiveTab('dispatch');
      setSelectedHospitalId('H05');
      setRoutingMode('blood_sensitive');
      setAlpha(3.5);
      setBeta(0.8);
      await calculateRoutes({ hid: 'H05', mode: 'blood_sensitive', a: 3.5, b: 0.8, fit: true });
      await runCompareModes('H05');
      showToast('info', 'Demo 4: Blood-Sensitive Optimisation', 'Increased α=3.5, β=0.8 to weigh road smoothness vs travel time.');
    } else if (id === 5) {
      setActiveTab('dispatch');
      setSelectedHospitalId('H15');
      setRoutingMode('blood_sensitive');
      setDeadlineMin(14);
      await calculateRoutes({ hid: 'H15', mode: 'blood_sensitive', dl: 14, fit: true });
      showToast('warning', 'Demo 5: Tight Emergency Deadline', 'Inspect the deadline feasibility warning & fastest alternative.');
    } else if (id === 6) {
      setSelectedHospitalId('H05');
      setActiveTab('resilience');
      showToast('info', 'Demo 6: Critical Road Resilience', 'Inspect segment-failure delays along the ASCOMS corridor.');
    } else if (id === 7) {
      setActiveTab('dispatch');
      setSelectedHospitalId('H15');
      const r = await api.calculateRoutes({
        hospital_id: 'H15',
        mode: 'fastest_delivery',
        alpha_roughness: alpha,
        beta_speed_breaker: beta,
      });
      if (r.reachable && r.routes[0]) {
        const lastSegs = r.routes[0].segments.slice(-4);
        for (const s of lastSegs) {
          await api.blockRoad(s.edge_id, true, 'Demo 7 access closure');
        }
        await refreshNetwork();
        await calculateRoutes({ hid: 'H15', fit: true });
      }
      showToast('error', 'Demo 7: Destination Unreachable', 'Blocked final access edges to demonstrate safe failure handling.');
    } else if (id === 8) {
      setActiveTab('dispatch');
      setBloodGroup('AB-');
      setUnits(12);
      showToast('warning', 'Demo 8: Insufficient Blood Stock', 'AB- has only 5 simulated units — dispatch button is safely blocked.');
    }
  };

  if (!inventory) {
    return <Startup error={startupError} retry={() => {
      if (isPages) window.location.reload();
      else {
        setStartupError('');
        setAttempt(n => n + 1);
      }
    }} />;
  }

  return (
    <div data-glass={glass} className="glass-app h-[100dvh] w-screen flex flex-col overflow-hidden bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <TopBar
        dataMode={[gpsEnabled && (!gps.fix ? 'GPS pending' : isApproximate(gps.fix) ? 'Approximate GPS' : 'Live GPS'), flow && 'TomTom + simulated'].filter(Boolean).join(' · ') || 'Simulation'}
        dark={dark}
        onToggleTheme={() => setDark((d) => !d)}
        onOpenSettings={() => setActiveTab('settings')}
        onOpenMobileMenu={() => setMobileMenuOpen(true)}
        onRunDemoScenario={runDemoScenario}
        nodeCount={nodeCount}
        edgeCount={edgeCount}
        blockedCount={blockedRoads.length}
        onNavigate={setActiveTab}
      />

      <div className="flex-1 flex min-h-0 overflow-hidden">
        <Sidebar
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          collapsed={sidebarCollapsed}
          onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
        />

        <div className="flex-1 min-w-0 min-h-0 overflow-hidden">
          {activeTab === 'dispatch' && (
            <DispatchPage
              sources={{
                gpsEnabled, fix: gps.fix, gpsError: trackingStopped ? 'GPS stopped. Retry cancellation to release stock.' : gps.error || originError,
                retryGPS: () => { setTrackingStopped(false); gps.retry(); },
                changeGPS, changeTraffic, flow, liveTraffic, trafficReady, flowBusy, flowError, starting,
              }}
              onFinishDelivery={finishDelivery}
              bloodBank={bloodBank}
              hospitals={hospitals}
              selectedHospitalId={selectedHospitalId}
              supplierId={supplierId}
              onSelectSupplier={changeSupplier}
              onSelectHospital={changeHospital}
              bloodGroup={bloodGroup}
              onChangeBloodGroup={setBloodGroup}
              units={units}
              onChangeUnits={setUnits}
              priority={priority}
              onChangePriority={setPriority}
              deadlineMin={deadlineMin}
              onChangeDeadline={setDeadlineMin}
              routingMode={routingMode}
              onChangeRoutingMode={(m) => {
                setRoutingMode(m);
                calculateRoutes({ mode: m, fit: false });
              }}
              alpha={alpha}
              onChangeAlpha={setAlpha}
              beta={beta}
              onChangeBeta={setBeta}
              scenarios={scenarios}
              trafficStatus={trafficStatus}
              onChangeScenario={handleScenarioChange}
              onResetAllTraffic={handleResetAllTraffic}
              mapLayer={mapLayer}
              onChangeMapLayer={setMapLayer}
              routeResp={routeResp}
              selectedRouteIndex={selectedRouteIndex}
              onSelectRouteIndex={setSelectedRouteIndex}
              compareResult={compareResult}
              onCalculate={() => calculateRoutes({ fit: true })}
              onCompare={() => runCompareModes()}
              loadingRoute={loadingRoute}
              inventory={inventory}
              majorRoads={dispatchRoads}
              showTrafficOverlay={showTrafficOverlay}
              onToggleTrafficOverlay={() => setShowTrafficOverlay((v) => !v)}
              blockedRoads={blockedRoads}
              roadClosureMode={roadClosureMode}
              onToggleRoadClosureMode={() => setRoadClosureMode((v) => !v)}
              onEdgeClickAction={handleEdgeAction}
              activeDelivery={activeDelivery}
              vehicleSample={vehicleSample}
              elapsedSimMin={elapsedSimMin}
              simSpeed={simSpeed}
              onChangeSimSpeed={setSimSpeed}
              cameraFollow={cameraFollow}
              onCameraFollowChange={setCameraFollow}
              onStartDelivery={handleStartDelivery}
              onPauseDelivery={handlePauseDelivery}
              onResumeDelivery={handleResumeDelivery}
              onCancelDelivery={handleCancelDelivery}
              onRestartDelivery={() => {
                setElapsedSimMin(0);
                elapsedBeforeLeg.current = 0;
                completedGuardRef.current = null;
                setActiveDelivery((p) => (p ? { ...p, status: 'in_transit' } : null));
              }}
              onRetryReroute={() => rerouteActiveVehicle('manual retry').catch(e => showToast('error', 'Reroute failed', e.message))}
              fitTrigger={fitTrigger}
              toast={toast}
              onDismissToast={() => setToast(null)}
            />
          )}

          {activeTab === 'algorithm' && (
            <AlgorithmLabPage
              bloodBank={bloodBank}
              hospitals={hospitals}
              mapLayer={mapLayer}
              onChangeMapLayer={setMapLayer}
            />
          )}

          {activeTab === 'analytics' && (
            <AnalyticsPage
              hospitals={hospitals}
              selectedHospitalId={selectedHospitalId}
              alpha={alpha}
              beta={beta}
              deadlineMin={deadlineMin}
            />
          )}

          {activeTab === 'inventory' && (
            <InventoryPage hospitals={hospitals} initialId={supplierId} inventory={inventory} onInventoryChange={setInventory} />
          )}

          {activeTab === 'resilience' && (
            <ResiliencePage
              bloodBank={bloodBank}
              hospitals={hospitals}
              selectedHospitalId={selectedHospitalId}
              onSelectHospital={changeHospital}
              mapLayer={mapLayer}
              onChangeMapLayer={setMapLayer}
              blockedRoads={blockedRoads}
              onRefreshNetwork={refreshNetwork}
              alpha={alpha}
              beta={beta}
            />
          )}

          {activeTab === 'history' && <HistoryPage />}

          {activeTab === 'about' && (
            <AboutPage
              bloodBank={bloodBank}
              hospitals={hospitals}
              nodeCount={nodeCount}
              edgeCount={edgeCount}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsPage
              glass={glass}
              onToggleGlass={() => setGlass(g => !g)}
              trafficConfigured={trafficConfigured}
              dark={dark}
              onToggleTheme={() => setDark((d) => !d)}
              alpha={alpha}
              onChangeAlpha={setAlpha}
              beta={beta}
              onChangeBeta={setBeta}
              defaultDeadline={deadlineMin}
              onChangeDeadline={setDeadlineMin}
              onResetAllTraffic={handleResetAllTraffic}
            />
          )}
        </div>
      </div>
    </div>
  );
}

export default App;
