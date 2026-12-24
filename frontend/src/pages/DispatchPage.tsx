import React, { useMemo, useState } from 'react';
import {
  Play,
  Timer,
  HeartPulse,
  MoveRight,
  Pause,
  RotateCcw,
  XCircle,
  Navigation,
  ChevronLeft,
  ChevronRight,
  AlertTriangle,
  SlidersHorizontal,
  GitCompare,
  CheckCircle2,
  Clock,
  Route as RouteIcon,
  Crosshair,
  Loader2,
} from 'lucide-react';
import type {
  ActiveDeliveryState,
  BlockedRoad,
  BloodBank,
  BloodGroup,
  Hospital,
  InventorySnapshot,
  MajorRoad,
  MapLayerMode,
  Priority,
  RouteData,
  RouteResponse,
  RoutingMode,
  TrafficStatus,
} from '../types';
import { SupplierPicker } from '../components/SupplierPicker';
import { DispatchSources, type DispatchSourcesProps } from '../components/DispatchSources';
import { isApproximate, metres } from '../services/gps';
import { JammuMap } from '../components/JammuMap';
import {
  MODE_META,
  formatDistance,
  formatMinutes,
  trafficLabel,
  type VehicleSample,
} from '../utils/geo';

const BLOOD_GROUPS: BloodGroup[] = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const SPEED_OPTIONS = [1, 2, 5, 10, 20, 50];

interface DispatchPageProps {
  sources: DispatchSourcesProps;
  onFinishDelivery: () => Promise<void>;
  bloodBank: BloodBank | null;
  hospitals: Hospital[];
  selectedHospitalId: string;
  onSelectHospital: (id: string) => void;
  bloodGroup: BloodGroup;
  onChangeBloodGroup: (bg: BloodGroup) => void;
  units: number;
  onChangeUnits: (u: number) => void;
  priority: Priority;
  onChangePriority: (p: Priority) => void;
  deadlineMin: number;
  onChangeDeadline: (d: number) => void;
  routingMode: RoutingMode;
  onChangeRoutingMode: (m: RoutingMode) => void;
  alpha: number;
  onChangeAlpha: (a: number) => void;
  beta: number;
  onChangeBeta: (b: number) => void;
  scenarios: { id: string; label: string; description: string }[];
  trafficStatus: TrafficStatus | null;
  onChangeScenario: (id: string) => Promise<void>;
  onResetAllTraffic: () => Promise<void>;
  mapLayer: MapLayerMode;
  onChangeMapLayer: (m: MapLayerMode) => void;
  routeResp: RouteResponse | null;
  selectedRouteIndex: number;
  onSelectRouteIndex: (i: number) => void;
  compareResult: {
    modes: Record<RoutingMode, RouteData>;
    identical_notes: string[];
  } | null;
  onCalculate: () => Promise<void>;
  onCompare: () => Promise<void>;
  loadingRoute: boolean;
  supplierId: string;
  onSelectSupplier: (id: string) => void;
  inventory: InventorySnapshot | null;
  majorRoads: MajorRoad[];
  showTrafficOverlay: boolean;
  onToggleTrafficOverlay: () => void;
  blockedRoads: BlockedRoad[];
  roadClosureMode: boolean;
  onToggleRoadClosureMode: () => void;
  onEdgeClickAction: (edgeId: string, action: any) => Promise<void>;
  activeDelivery: ActiveDeliveryState | null;
  vehicleSample: VehicleSample | null;
  elapsedSimMin: number;
  simSpeed: number;
  onChangeSimSpeed: (s: number) => void;
  cameraFollow: boolean;
  onCameraFollowChange: (v: boolean) => void;
  onStartDelivery: () => Promise<void>;
  onPauseDelivery: () => Promise<void>;
  onResumeDelivery: () => Promise<void>;
  onCancelDelivery: () => Promise<void>;
  onRestartDelivery: () => void;
  onRetryReroute: () => Promise<void>;
  fitTrigger: number;
  toast: { type: 'info' | 'warning' | 'error' | 'success'; title: string; detail?: string } | null;
  onDismissToast: () => void;
}

export const DispatchPage: React.FC<DispatchPageProps> = ({
  sources,
  onFinishDelivery,
  bloodBank,
  hospitals,
  selectedHospitalId,
  onSelectHospital,
  bloodGroup,
  onChangeBloodGroup,
  units,
  onChangeUnits,
  priority,
  onChangePriority,
  deadlineMin,
  onChangeDeadline,
  routingMode,
  onChangeRoutingMode,
  alpha,
  onChangeAlpha,
  beta,
  onChangeBeta,
  scenarios,
  trafficStatus,
  onChangeScenario,
  onResetAllTraffic,
  mapLayer,
  onChangeMapLayer,
  routeResp,
  selectedRouteIndex,
  onSelectRouteIndex,
  compareResult,
  onCalculate,
  onCompare,
  loadingRoute,
  inventory,
  supplierId,
  onSelectSupplier,
  majorRoads,
  showTrafficOverlay,
  onToggleTrafficOverlay,
  blockedRoads,
  roadClosureMode,
  onToggleRoadClosureMode,
  onEdgeClickAction,
  activeDelivery,
  vehicleSample,
  elapsedSimMin,
  simSpeed,
  onChangeSimSpeed,
  cameraFollow,
  onCameraFollowChange,
  onStartDelivery,
  onPauseDelivery,
  onResumeDelivery,
  onCancelDelivery,
  onRestartDelivery,
  onRetryReroute,
  fitTrigger,
  toast,
  onDismissToast,
}) => {
  const { gpsEnabled, fix, flowBusy, starting } = sources;
  const approximate = gpsEnabled && isApproximate(fix);
  const [panelOpen, setPanelOpen] = useState(true);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [searchHosp, setSearchHosp] = useState('');

  const filteredHospitals = useMemo(() => {
    const q = searchHosp.trim().toLowerCase();
    if (!q) return hospitals;
    return hospitals.filter(
      (h) =>
        h.name.toLowerCase().includes(q) ||
        h.code.toLowerCase().includes(q) ||
        h.area.toLowerCase().includes(q),
    );
  }, [hospitals, searchHosp]);

  const pickup = inventory?.locations?.[supplierId];
  const availUnits = pickup?.groups[bloodGroup] ?? 0;
  const stockError = !Number.isInteger(units) || units < 1 || units > 50
    ? 'Choose between 1 and 50 whole units.'
    : !inventory ? null
    : availUnits === 0
      ? `${bloodGroup} is out of stock (0 simulated units).`
      : units > availUnits
        ? `Requested ${units} units exceeds available simulated stock (${availUnits}).`
        : null;

  const selectedRoute = activeDelivery?.route || routeResp?.routes?.[selectedRouteIndex] || null;
  const canRoute = !starting && !loadingRoute && !flowBusy && (!gpsEnabled || Boolean(fix));
  const canStart = canRoute && !!pickup && supplierId !== selectedHospitalId && filteredHospitals.some(h => h.id === selectedHospitalId) && !stockError && !!selectedRoute?.segments.length &&
    selectedHospitalId === routeResp?.hospital.id && routeResp.mode === routingMode;
  const destination = activeDelivery?.hospital || hospitals.find(h => h.id === selectedHospitalId);
  const nearTarget = fix && destination && fix.accuracy <= 60 && (
    metres(fix, destination) <= 75 || metres(fix, {lat: destination.snap_lat, lon: destination.snap_lon}) <= 50
  );
  const hasEstimate = !!selectedRoute && (!activeDelivery || !!vehicleSample);
  const remainingDeadline = activeDelivery ? activeDelivery.deadline_min - elapsedSimMin : deadlineMin;
  const remainingEta = activeDelivery && vehicleSample ? vehicleSample.remainingEtaMin : selectedRoute?.eta_min ?? 0;
  const liveBuffer = remainingDeadline - remainingEta;
  const liveDeadlineStatus =
    liveBuffer > 5 ? 'ON TRACK' : liveBuffer >= 0 ? 'AT RISK' : 'DELAYED';

  const upcomingStep = useMemo(() => {
    if (!activeDelivery || !vehicleSample) return null;
    const steps = activeDelivery.route.instructions;
    if (!steps.length) return null;
    const d = vehicleSample.distanceTraveledM;
    const next = steps.find((s) => s.at_distance_m > d + 8);
    return next || steps[steps.length - 1];
  }, [activeDelivery, vehicleSample]);

  const curStep = useMemo(() => {
    if (!activeDelivery || !vehicleSample) return null;
    const steps = activeDelivery.route.instructions;
    if (!steps.length) return null;
    const d = vehicleSample.distanceTraveledM;
    let found = steps[0];
    for (const s of steps) {
      if (s.at_distance_m <= d + 8) found = s;
      else break;
    }
    return found;
  }, [activeDelivery, vehicleSample]);

  return (
    <div className="dispatch-workspace relative h-full w-full flex flex-col lg:flex-row overflow-hidden">
      {/* Left Dispatch Configuration Panel */}
      <aside
        className={`${
          panelOpen ? 'w-full lg:w-[374px] xl:w-[402px] max-h-[49dvh] lg:max-h-full' : 'hidden'
        } dispatch-panel shrink-0 bg-white dark:bg-slate-900 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 flex flex-col z-[450] overflow-hidden`}
      >
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-lg tracking-tight font-bold text-slate-900 dark:text-white">
              {activeDelivery ? 'Active delivery' : 'New dispatch'}
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">{activeDelivery ? activeDelivery.hospital.name : 'Jammu · Simulated stock and supply links'}</p>
          </div>
          <button
            onClick={() => setPanelOpen(false)}
            className="flex p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
            title="Collapse panel"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
        </div>

        <div key={activeDelivery?.delivery_id || 'plan'} className="flex-1 overflow-y-auto thin-scroll px-5 py-4 space-y-4 text-xs">
          <DispatchSources sources={sources} active={!!activeDelivery}
            segments={selectedRoute?.segments ?? []} />
          {activeDelivery && !vehicleSample && (
            <button onClick={onCancelDelivery} className="w-full rounded-lg bg-red-600 text-white font-semibold p-3">
              Cancel delivery and stop GPS
            </button>
          )}
          {!activeDelivery && gpsEnabled && selectedRoute && !selectedRoute.segments.length && (
            <p className="source-info">Already at the destination junction. Choose another hospital.</p>
          )}
          {/* ACTIVE DELIVERY NAVIGATION MODE */}
          {activeDelivery && vehicleSample && (
            <div className="space-y-3">
              {/* Turn-by-turn dark header banner */}
              <div className="p-3 rounded-xl bg-slate-900 text-white space-y-1.5 border border-slate-800">
                <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                  <span>{supplierId} → {activeDelivery.hospital.id} · {activeDelivery.delivery_id} · {activeDelivery.blood_group} ({activeDelivery.units}u)</span>
                  <span className="uppercase text-emerald-400 font-semibold">{activeDelivery.status.replace('_', ' ')}</span>
                </div>
                <div className="flex items-start gap-2">
                  <Navigation className="w-5 h-5 text-blue-400 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold leading-snug">
                      {approximate ? 'Approximate GPS · turn guidance paused' : upcomingStep?.action || curStep?.action || 'Proceed along route'}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      {approximate ? 'Estimated road' : 'Current'}: {vehicleSample.segment?.name || 'Local road'}
                      {!approximate && upcomingStep && upcomingStep.at_distance_m > vehicleSample.distanceTraveledM && (
                        <> · in {formatDistance(upcomingStep.at_distance_m - vehicleSample.distanceTraveledM)}</>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Progress Bar */}
              <div>
                <div className="flex items-center justify-between text-[11px] mb-1 font-mono tabular-nums">
                  <span className="text-slate-500">Progress</span>
                  <span className="font-semibold">{vehicleSample.progressPct.toFixed(0)}%</span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-red-600 transition-all duration-150"
                    style={{ width: `${vehicleSample.progressPct}%` }}
                  />
                </div>
              </div>

              {/* Live Telemetry Readouts */}
              <div className="grid grid-cols-3 gap-2 font-mono tabular-nums">
                <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-center">
                  <div className="text-[9px] font-sans text-slate-500 uppercase">Rem. Dist</div>
                  <div className="text-xs font-bold mt-0.5">{formatDistance(vehicleSample.remainingDistM)}</div>
                </div>
                <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-center">
                  <div className="text-[9px] font-sans text-slate-500 uppercase">Rem. ETA</div>
                  <div className="text-xs font-bold mt-0.5">{formatMinutes(vehicleSample.remainingEtaMin)}</div>
                </div>
                <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-center">
                  <div className="text-[9px] font-sans text-slate-500 uppercase">Deadline</div>
                  <div className={`text-xs font-bold mt-0.5 ${remainingDeadline < 0 ? 'text-red-600' : ''}`}>
                    {formatMinutes(remainingDeadline)}
                  </div>
                </div>
              </div>

              {/* Deadline Status Pill */}
              <div
                className={`px-3 py-2 rounded-lg border flex items-center justify-between text-[11px] font-semibold ${
                  liveDeadlineStatus === 'ON TRACK'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-900 dark:text-emerald-300'
                    : liveDeadlineStatus === 'AT RISK'
                      ? 'bg-amber-50 border-amber-200 text-amber-800 dark:bg-amber-950/40 dark:border-amber-900 dark:text-amber-300'
                      : 'bg-red-50 border-red-200 text-red-800 dark:bg-red-950/40 dark:border-red-900 dark:text-red-300'
                }`}
              >
                <span className="flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5" /> {liveDeadlineStatus}
                </span>
                <span className="font-mono tabular-nums">
                  Buffer: {liveBuffer >= 0 ? '+' : ''}{liveBuffer.toFixed(1)} min
                </span>
              </div>

              {/* Blocked Halt Retry */}
              {activeDelivery.status === 'blocked_halt' && (
                <div className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-300 dark:border-red-800 text-[11px] space-y-2">
                  <div className="font-semibold text-red-700 dark:text-red-300">
                    Vehicle paused — all open routes to {activeDelivery.hospital.name} are blocked!
                  </div>
                  <button
                    onClick={onRetryReroute}
                    className="w-full py-1.5 rounded bg-red-600 text-white font-medium btn-press"
                  >
                    Retry Reroute
                  </button>
                </div>
              )}

              {gpsEnabled ? (
                <div className="space-y-2">
                  <button onClick={onFinishDelivery} disabled={!nearTarget}
                    className="w-full p-3 rounded-lg bg-teal-700 text-white disabled:bg-slate-200 disabled:text-slate-600 font-semibold">
                    Confirm arrival
                  </button>
                  {!nearTarget && <p className="text-slate-500">Confirm near the hospital or its access junction with accuracy within 60 m.</p>}
                  <div className="flex gap-2">
                    <button onClick={onRetryReroute} className="flex-1 border border-slate-400 rounded-lg py-2">Reroute from GPS</button>
                    <button onClick={onCancelDelivery} className="flex-1 rounded-lg border border-red-400 text-red-600 dark:text-red-300 py-2">Cancel delivery</button>
                  </div>
                </div>
              ) : <>
              <div>
                <div className="text-[10px] text-slate-500 mb-1">Simulation Speed Multiplier</div>
                <div className="grid grid-cols-6 gap-1">
                  {SPEED_OPTIONS.map((sp) => (
                    <button
                      key={sp}
                      onClick={() => onChangeSimSpeed(sp)}
                      className={`py-1 rounded font-mono text-[11px] font-semibold border btn-press ${
                        simSpeed === sp
                          ? 'bg-slate-900 text-white border-slate-900 dark:bg-red-600 dark:border-red-600'
                          : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {sp}x
                    </button>
                  ))}
                </div>
              </div>

              {/* Playback Controls */}
              <div className="grid grid-cols-2 gap-2">
                {activeDelivery.status === 'in_transit' ? (
                  <button
                    onClick={onPauseDelivery}
                    className="flex items-center justify-center gap-1.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-600 text-white font-semibold btn-press"
                  >
                    <Pause className="w-3.5 h-3.5" /> Pause
                  </button>
                ) : activeDelivery.status === 'paused' ? (
                  <button
                    onClick={onResumeDelivery}
                    className="flex items-center justify-center gap-1.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold btn-press"
                  >
                    <Play className="w-3.5 h-3.5" /> Resume
                  </button>
                ) : (
                  <button
                    onClick={onRestartDelivery}
                    className="flex items-center justify-center gap-1.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold btn-press"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Restart
                  </button>
                )}

                <button
                  onClick={onCancelDelivery}
                  className="flex items-center justify-center gap-1.5 py-2 rounded-lg border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 font-semibold btn-press"
                >
                  <XCircle className="w-3.5 h-3.5" /> Cancel
                </button>
              </div>

              </>}
              <div className="flex gap-2">
                {!gpsEnabled && <button
                  onClick={onRestartDelivery}
                  className="flex-1 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-medium hover:bg-slate-50 dark:hover:bg-slate-800 btn-press"
                >
                  Restart Route
                </button>}
                <button
                  onClick={() => onCameraFollowChange(!cameraFollow)}
                  className={`flex-1 flex items-center justify-center gap-1 py-1.5 rounded-lg border text-[11px] font-medium btn-press ${
                    cameraFollow
                      ? 'border-blue-300 bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:border-blue-800 dark:text-blue-300'
                      : 'border-slate-300 dark:border-slate-700'
                  }`}
                >
                  <Crosshair className="w-3 h-3" /> {cameraFollow ? 'Following' : 'Follow Off'}
                </button>
              </div>

              <div className="text-[11px] text-slate-500 pt-1 border-t border-slate-100 dark:border-slate-800">
                Tip: Turn on <strong>Block Road</strong> on the map to close a road ahead and watch dynamic rerouting recalculate from the vehicle’s current position!
                {activeDelivery.reroute_count > 0 && (
                  <span className="ml-1 font-mono font-semibold text-amber-600">
                    ({activeDelivery.reroute_count} reroute{activeDelivery.reroute_count > 1 ? 's' : ''})
                  </span>
                )}
              </div>
            </div>
          )}

          {/* DISPATCH REQUEST FORM */}
          {!activeDelivery && (
            <>
              {/* Searchable Destination Hospital */}
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Receiving hospital · {hospitals.length} locations
                </label>
                <input
                  type="text"
                  placeholder="Search by hospital or area"
                  value={searchHosp}
                  onChange={(e) => setSearchHosp(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                />
                <select
                  aria-label="Destination hospital"
                  value={filteredHospitals.some(h => h.id === selectedHospitalId) ? selectedHospitalId : ''}
                  onChange={(e) => { onSelectHospital(e.target.value); setSearchHosp(''); }}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium"
                >
                  {!filteredHospitals.some(h => h.id === selectedHospitalId) && <option value="" disabled>{filteredHospitals.length ? 'Choose a hospital' : 'No matching hospitals'}</option>}
                  {filteredHospitals.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.code} — {h.name} ({h.area.split(',')[0]})
                    </option>
                  ))}
                </select>
              </div>

              {/* Blood group & Units */}
              <div className="grid grid-cols-2 gap-2.5">
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">Blood group</span>
                  <select
                    value={bloodGroup}
                    onChange={(e) => onChangeBloodGroup(e.target.value as BloodGroup)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono font-semibold text-xs"
                  >
                    {BLOOD_GROUPS.map((bg) => (
                      <option key={bg} value={bg}>
                        {bg} ({pickup?.groups[bg] ?? 0} avail)
                      </option>
                    ))}
                  </select>
                </label>

                <div className="space-y-1">
                  <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">Units (simulated)</span>
                  <div className="flex items-center border border-slate-300 dark:border-slate-700 rounded-lg overflow-hidden">
                    <button
                      onClick={() => onChangeUnits(Math.max(1, units - 1))}
                      className="px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 font-bold"
                    >
                      −
                    </button>
                    <input
                      type="number"
                      min={1}
                      max={50}
                      value={units}
                      onChange={(e) => onChangeUnits(Math.max(1, Number(e.target.value) || 1))}
                      className="w-full text-center py-1 bg-white dark:bg-slate-900 font-mono font-semibold tabular-nums"
                    />
                    <button
                      onClick={() => onChangeUnits(Math.min(50, units + 1))}
                      className="px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 font-bold"
                    >
                      +
                    </button>
                  </div>
                </div>
              </div>

              {bloodBank && destination && inventory && pickup && (
                <SupplierPicker bank={bloodBank} hospitals={hospitals} recipient={destination}
                  inventory={inventory} supplierId={supplierId} onChoose={onSelectSupplier}
                  group={bloodGroup} units={units} gps={gpsEnabled} disabled={starting} />
              )}

              {stockError && (
                <div className="px-2.5 py-1.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-[11px] text-red-700 dark:text-red-300 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> {stockError}
                </div>
              )}

              {/* Priority & Deadline */}
              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">Priority</span>
                  <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                    {(['routine', 'emergency'] as Priority[]).map((p) => (
                      <button
                        key={p}
                        onClick={() => {
                          onChangePriority(p);
                          onChangeRoutingMode(p === 'emergency' ? 'fastest_delivery' : 'blood_sensitive');
                        }}
                        className={`py-1 rounded text-[11px] font-medium capitalize btn-press ${
                          priority === p
                            ? p === 'emergency'
                              ? 'bg-red-600 text-white'
                              : 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                            : 'text-slate-500'
                        }`}
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">Deadline (min)</span>
                  <input
                    type="number"
                    min={1}
                    max={240}
                    value={deadlineMin}
                    onChange={(e) => onChangeDeadline(Math.max(1, Number(e.target.value) || 15))}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono font-semibold tabular-nums"
                  />
                </label>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-semibold">Route preference</div>
                <div className="grid grid-cols-3 gap-2">
                  {(['fastest_delivery', 'shortest_distance', 'blood_sensitive'] as RoutingMode[]).map(m => {
                    const Icon = m === 'fastest_delivery' ? Timer : m === 'shortest_distance' ? RouteIcon : HeartPulse;
                    return (
                      <button key={m} onClick={() => onChangeRoutingMode(m)}
                        aria-pressed={routingMode === m} title={MODE_META[m].desc}
                        className="objective flex flex-col gap-1 items-center py-2 rounded-xl border font-semibold text-[11px]">
                        <Icon size={17} />{m === 'blood_sensitive' ? 'Blood-sensitive' : m === 'shortest_distance' ? 'Shortest' : 'Fastest'}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">{MODE_META[routingMode].desc}</p>
              </div>

              {/* Simulated Traffic Scenario */}
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">{sources.liveTraffic ? 'Unmatched roads (simulated)' : 'Traffic scenario (simulated)'}</span>
                  <button
                    onClick={onResetAllTraffic}
                    className="text-[10px] text-blue-600 hover:underline font-medium"
                  >
                    Reset all
                  </button>
                </div>
                <select
                  value={trafficStatus?.scenario || 'normal'}
                  onChange={(e) => onChangeScenario(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                >
                  {scenarios.map((sc) => (
                    <option key={sc.id} value={sc.id}>
                      {sc.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Advanced Blood-Sensitive Weights */}
              <div>
                <button
                  onClick={() => setShowAdvanced((s) => !s)}
                  className="flex items-center gap-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  {showAdvanced ? 'Hide' : 'Show'} Advanced Penalties (α={alpha}, β={beta})
                </button>
                {showAdvanced && (
                  <div className="mt-2 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2">
                    <label className="block">
                      <div className="flex justify-between text-[10px]">
                        <span>Roughness Penalty α</span>
                        <span className="font-mono tabular-nums">{alpha.toFixed(1)}</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={6}
                        step={0.1}
                        value={alpha}
                        onChange={(e) => onChangeAlpha(Number(e.target.value))}
                        className="w-full accent-red-600"
                      />
                    </label>
                    <label className="block">
                      <div className="flex justify-between text-[10px]">
                        <span>Speed Breaker Penalty β</span>
                        <span className="font-mono tabular-nums">{beta.toFixed(1)}</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={2}
                        step={0.1}
                        value={beta}
                        onChange={(e) => onChangeBeta(Number(e.target.value))}
                        className="w-full accent-red-600"
                      />
                    </label>
                  </div>
                )}
              </div>

              {/* Primary Action Buttons */}
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  onClick={onCalculate}
                  disabled={!canRoute}
                  className="flex items-center justify-center gap-1.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 text-white font-semibold btn-press"
                >
                  {loadingRoute ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RouteIcon className="w-3.5 h-3.5" />}
                  Calculate
                </button>
                <button
                  onClick={onCompare}
                  disabled={!canRoute}
                  className="flex items-center justify-center gap-1.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold btn-press"
                >
                  <GitCompare className="w-3.5 h-3.5" /> Compare
                </button>
              </div>
              {/* Deadline Advisory Banner */}
              {routeResp?.deadline_advisory && (
                <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-[11px] text-amber-900 dark:text-amber-200 space-y-1.5">
                  <div className="font-semibold flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5" /> Deadline Advisory
                  </div>
                  <p>{routeResp.deadline_advisory.message}</p>
                  {routeResp.deadline_advisory.type === 'switch_to_fastest' && (
                    <button
                      onClick={() => onChangeRoutingMode('fastest_delivery')}
                      className="px-2 py-1 rounded bg-amber-600 text-white font-medium text-[10px]"
                    >
                      Switch to Fastest Delivery
                    </button>
                  )}
                </div>
              )}

              {/* Unreachable Error */}
              {routeResp && !routeResp.reachable && (
                <div className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-300 dark:border-red-800 text-[11px] text-red-700 dark:text-red-300 space-y-1.5">
                  <div className="font-semibold">Destination Unreachable</div>
                  <p>{routeResp.message}</p>
                  <button
                    onClick={onResetAllTraffic}
                    className="px-2 py-1 rounded bg-red-600 text-white font-medium text-[10px]"
                  >
                    Clear All Road Closures
                  </button>
                </div>
              )}

              {/* Alternative Route Selection Cards */}
              {routeResp?.reachable && routeResp.routes.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-slate-800 dark:text-slate-100">
                      Available Routes ({routeResp.routes.length} via Yen’s)
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">
                      {routeResp.routes[selectedRouteIndex]?.metrics.execution_time_ms} ms
                    </span>
                  </div>

                  {routeResp.routes.map((rt, idx) => {
                    const sel = idx === selectedRouteIndex;
                    return (
                      <button
                        key={`rc_${idx}`}
                        onClick={() => onSelectRouteIndex(idx)}
                        className={`w-full text-left p-2.5 rounded-xl border transition-colors btn-press space-y-1 ${
                          sel
                            ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/35'
                            : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-xs text-slate-900 dark:text-white flex items-center gap-1.5">
                            Route {idx + 1}
                            {idx === 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300 text-[9px] font-semibold">
                                Recommended
                              </span>
                            )}
                          </span>
                          <span className="font-mono font-bold text-sm tabular-nums text-slate-900 dark:text-white">
                            {rt.eta_min} min
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          <span>{rt.distance_km} km</span>
                          <span>·</span>
                          <span>{trafficLabel(rt.avg_traffic_multiplier)}</span>
                          <span>·</span>
                          <span>{rt.road_condition}</span>
                        </div>

                        <div className="text-[10px] text-slate-500 truncate">
                          {rt.major_roads.length ? rt.major_roads.join(' → ') : 'Local connecting roads'}
                        </div>

                        <div className="flex items-center justify-between text-[10px] pt-0.5">
                          <span className="font-mono text-slate-500 tabular-nums">
                            {rt.speed_breakers} bumps · Cost {rt.combined_cost.toFixed(1)}
                          </span>
                          <span
                            className={`font-semibold ${
                              rt.deadline.status === 'ON TRACK'
                                ? 'text-emerald-600'
                                : rt.deadline.status === 'AT RISK'
                                  ? 'text-amber-600'
                                  : 'text-red-600'
                            }`}
                          >
                            {rt.deadline.status}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* 3-Mode Quick Comparison Matrix */}
              {compareResult && (
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1.5">
                  <div className="text-[11px] font-semibold text-slate-900 dark:text-white">
                    3-Mode Objective Comparison
                  </div>
                  <div className="space-y-1 text-[10px] font-mono tabular-nums">
                    {(['shortest_distance', 'fastest_delivery', 'blood_sensitive'] as RoutingMode[]).map((m) => {
                      const d = compareResult.modes[m];
                      if (!d?.reachable) return null;
                      return (
                        <div key={m} className="flex items-center justify-between py-0.5 border-b border-slate-200/70 dark:border-slate-700/70 last:border-0">
                          <span className="font-sans font-semibold flex items-center gap-1">
                            <i className="w-2 h-2 rounded-full" style={{ background: MODE_META[m].color }} />
                            {MODE_META[m].short}
                          </span>
                          <span>
                            {d.distance_km}km · <strong>{d.eta_min}m</strong> · R:{d.roughness_exposure_km} · S:{d.speed_breakers}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                  {compareResult.identical_notes.map((n, i) => (
                    <div key={i} className="text-[10px] italic text-slate-500">
                      Note: {n}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
        {!activeDelivery && (
          <div className="shrink-0 border-t border-slate-200 dark:border-slate-700 px-5 py-3">
            <button onClick={onStartDelivery} disabled={!canStart}
              className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-red-600 hover:bg-red-700 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-500 text-white font-semibold text-[13px] shadow-sm btn-press">
              {starting || loadingRoute || flowBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4 fill-current" />}
              {starting ? 'Starting…' : approximate ? 'Start with approximate GPS' : gpsEnabled ? 'Start GPS delivery' : 'Start Simulated Delivery'}
            </button>
          </div>
        )}
      </aside>

      {/* Re-open Panel Pill */}
      {!panelOpen && (
        <button
          onClick={() => setPanelOpen(true)}
          className="flex absolute top-[70px] lg:top-[94px] left-3 z-[460] items-center gap-1.5 px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-md text-xs font-semibold btn-press"
        >
          <ChevronRight className="w-4 h-4" /> Dispatch Panel
        </button>
      )}

      {/* Primary Interactive Jammu Map */}
      <main className="relative flex-1 min-h-0 min-w-0 flex flex-col">
        <section aria-label="Route overview" className="route-overview">
          <div className="hidden xl:block min-w-0 flex-1">
            <div className="summary-label flex gap-2 items-center">{gpsEnabled ? 'GPS' : supplierId} <MoveRight size={14} /> {destination?.code}</div>
            <div className="truncate font-semibold text-sm mt-1" title={destination?.name}>{destination?.name || 'Loading network…'}</div>
          </div>
          <div><div className="summary-label">Travel time</div>
            <strong>{hasEstimate ? formatMinutes(remainingEta) : '—'}</strong> <small>min</small>
          </div>
          <div><div className="summary-label">Distance</div>
            <strong>{hasEstimate ? ((vehicleSample?.remainingDistM ?? selectedRoute.distance_m) / 1000).toFixed(2) : '—'}</strong> <small>km</small>
          </div>
          <div><div className="summary-label">Time buffer</div>
            <strong className={!selectedRoute ? '' : liveBuffer < 0 ? 'text-red-500' : liveBuffer <= 5 ? 'text-amber-600 dark:text-amber-400' : 'text-teal-700 dark:text-teal-400'}>
              {hasEstimate ? (liveBuffer > 0 ? '+' : '') + liveBuffer.toFixed(1) : '—'}</strong> <small>min</small>
          </div>
        </section>
        <div className="relative flex-1 min-h-0">
        <JammuMap
          bloodBank={bloodBank}
          supplierId={supplierId}
          hospitals={hospitals}
          selectedHospitalId={selectedHospitalId}
          onSelectHospital={onSelectHospital}
          gpsAccuracy={gpsEnabled ? fix?.accuracy : undefined}
          mixedTraffic={!!sources.flow}
          liveSpeeds={sources.flow?.speeds}
          mapLayer={mapLayer}
          onChangeMapLayer={onChangeMapLayer}
          routes={routeResp?.routes || []}
          selectedRouteIndex={selectedRouteIndex}
          onSelectRouteIndex={onSelectRouteIndex}
          activeRouteOverride={activeDelivery?.route || null}
          majorRoads={majorRoads}
          showTrafficOverlay={showTrafficOverlay}
          onToggleTrafficOverlay={onToggleTrafficOverlay}
          blockedRoads={blockedRoads}
          showCriticalOverlay={false}
          onToggleCriticalOverlay={() => {}}
          roadClosureMode={roadClosureMode}
          onToggleRoadClosureMode={onToggleRoadClosureMode}
          onEdgeClickAction={onEdgeClickAction}
          vehicle={
            activeDelivery && vehicleSample
              ? { lat: vehicleSample.lat, lon: vehicleSample.lon, bearing: vehicleSample.bearing }
              : gpsEnabled && fix ? { lat: fix.lat, lon: fix.lon, bearing: fix.heading ?? 0 } : null
          }
          cameraFollow={cameraFollow}
          onCameraFollowChange={onCameraFollowChange}
          fitTrigger={fitTrigger}
        />

        {/* Toast Notification for Dynamic Rerouting / Demo Events */}
        {toast && (
          <div
            className={`absolute bottom-5 sm:bottom-auto sm:top-3 left-1/2 -translate-x-1/2 z-[490] w-[85%] sm:w-auto max-w-[92%] sm:max-w-[440px] px-3.5 py-2.5 rounded-xl border shadow-lg text-xs flex items-start gap-2.5 ${
              toast.type === 'error'
                ? 'bg-red-600 text-white border-red-700'
                : toast.type === 'warning'
                  ? 'bg-amber-500 text-white border-amber-600'
                  : toast.type === 'success'
                    ? 'bg-emerald-600 text-white border-emerald-700'
                    : 'bg-slate-900 text-white border-slate-700'
            }`}
          >
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="flex-1">
              <div className="font-semibold">{toast.title}</div>
              {toast.detail && <div className="text-[11px] opacity-90 mt-0.5">{toast.detail}</div>}
            </div>
            <button onClick={onDismissToast} className="opacity-80 hover:opacity-100 text-sm leading-none px-1">
              ×
            </button>
          </div>
        )}
        </div>
      </main>
    </div>
  );
};
