import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  MapContainer,
  Circle,
  Pane,
  TileLayer,
  Polyline,
  Marker,
  Popup,
  useMap,
  useMapEvents,
  ZoomControl,
} from 'react-leaflet';
import {
  Crosshair,
  Maximize2,
  Minimize2,
  Layers,
  Route as RouteIcon,
  ShieldAlert,
  Ban,
  Activity,
} from 'lucide-react';
import type {
  BlockedRoad,
  BloodBank,
  Hospital,
  MajorRoad,
  MapLayerMode,
  ResilienceSegment,
  RouteData,
} from '../types';
import type { TrafficSnapshot } from '../services/api';
import { MODE_META, trafficColor, trafficLabel, formatDistance } from '../utils/geo';

interface JammuMapProps {
  gpsAccuracy?: number;
  mixedTraffic?: boolean;
  liveSpeeds?: TrafficSnapshot['speeds'];
  supplierId?: string;
  bloodBank: BloodBank | null;
  hospitals: Hospital[];
  selectedHospitalId: string;
  onSelectHospital: (id: string) => void;
  mapLayer: MapLayerMode;
  onChangeMapLayer: (m: MapLayerMode) => void;
  routes: RouteData[];
  selectedRouteIndex: number;
  onSelectRouteIndex: (idx: number) => void;
  activeRouteOverride?: RouteData | null;
  majorRoads: MajorRoad[];
  showTrafficOverlay: boolean;
  onToggleTrafficOverlay: () => void;
  blockedRoads: BlockedRoad[];
  criticalSegments?: ResilienceSegment[];
  selectedCriticalId?: string | null;
  showCriticalOverlay: boolean;
  onToggleCriticalOverlay: () => void;
  roadClosureMode: boolean;
  onToggleRoadClosureMode: () => void;
  onEdgeClickAction: (
    edgeId: string,
    action: {
      traffic_multiplier?: number;
      roughness_score?: number;
      speed_breakers?: number;
      blocked?: boolean;
      bidirectional?: boolean;
      reason?: string;
    },
  ) => Promise<void>;
  vehicle?: { lat: number; lon: number; bearing: number } | null;
  cameraFollow: boolean;
  onCameraFollowChange: (v: boolean) => void;
  fitTrigger?: number;
  jammuTraceCoords?: [number, number][];
  jammuSettledPoints?: [number, number][];
  showControls?: boolean;
}

const JAMMU_CENTER: [number, number] = [32.716, 74.868];

function makeBloodBankIcon(): L.DivIcon {
  return L.divIcon({
    className: 'll-marker-bb',
    iconSize: [34, 42],
    iconAnchor: [17, 40],
    popupAnchor: [0, -36],
    html: `<div style="position:relative;width:34px;height:42px;display:flex;align-items:center;justify-content:center;">
      <svg width="34" height="42" viewBox="0 0 34 42" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M17 1C8.716 1 2 7.716 2 16C2 26.8 17 41 17 41C17 41 32 26.8 32 16C32 7.716 25.284 1 17 1Z" fill="#DC2626" stroke="#FFFFFF" stroke-width="2.5"/>
        <path d="M17 9C17 9 11.5 15.2 11.5 18.8C11.5 21.9 13.96 24.4 17 24.4C20.04 24.4 22.5 21.9 22.5 18.8C22.5 15.2 17 9 17 9Z" fill="#FFFFFF"/>
      </svg>
    </div>`,
  });
}

function makeHospitalIcon(code: string, selected: boolean): L.DivIcon {
  const bg = selected ? '#2563EB' : '#0F172A';
  const size = selected ? 30 : 24;
  return L.divIcon({
    className: 'll-marker-hosp',
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -size / 2],
    html: `<div style="position:relative;width:${size}px;height:${size}px;display:flex;align-items:center;justify-content:center;">
      ${selected ? `<div class="hospital-pulse-ring" style="position:absolute;inset:-4px;border-radius:9999px;border:2px solid #2563EB;"></div>` : ''}
      <div style="width:${size}px;height:${size}px;border-radius:9999px;background:${bg};border:2px solid #FFFFFF;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 6px rgba(15,23,42,0.35);">
        <svg width="${selected ? 14 : 11}" height="${selected ? 14 : 11}" viewBox="0 0 14 14" fill="none">
          <path d="M5.5 1.5H8.5V5.5H12.5V8.5H8.5V12.5H5.5V8.5H1.5V5.5H5.5V1.5Z" fill="#FFFFFF"/>
        </svg>
      </div>
      <span style="position:absolute;top:${size + 1}px;left:50%;transform:translateX(-50%);background:${selected ? '#2563EB' : 'rgba(15,23,42,0.88)'};color:#fff;font-size:9px;font-weight:600;padding:1px 4px;border-radius:3px;white-space:nowrap;font-family:'JetBrains Mono',monospace;">${code}</span>
    </div>`,
  });
}

function makeVehicleIcon(bearing: number): L.DivIcon {
  return L.divIcon({
    className: 'll-marker-vehicle',
    iconSize: [38, 38],
    iconAnchor: [19, 19],
    html: `<div style="width:38px;height:38px;display:flex;align-items:center;justify-content:center;transform:rotate(${bearing}deg);transition:transform 120ms linear;">
      <svg width="26" height="36" viewBox="0 0 26 36" fill="none" xmlns="http://www.w3.org/2000/svg" style="filter:drop-shadow(0 3px 6px rgba(15,23,42,0.45));">
        <rect x="3" y="2" width="20" height="32" rx="6" fill="#FFFFFF" stroke="#DC2626" stroke-width="2"/>
        <rect x="5" y="6" width="16" height="6" rx="2" fill="#0F172A"/>
        <rect x="5" y="13" width="16" height="17" rx="2" fill="#F8FAFC" stroke="#E2E8F0" stroke-width="0.7"/>
        <path d="M11.6 17.5H14.4V20.3H17.2V23.1H14.4V25.9H11.6V23.1H8.8V20.3H11.6V17.5Z" fill="#DC2626"/>
        <rect x="6" y="1.5" width="4" height="2" rx="1" fill="#F59E0B"/>
        <rect x="16" y="1.5" width="4" height="2" rx="1" fill="#F59E0B"/>
      </svg>
    </div>`,
  });
}

function makeBlockIcon(): L.DivIcon {
  return L.divIcon({
    className: 'll-marker-block',
    iconSize: [22, 22],
    iconAnchor: [11, 11],
    html: `<div style="width:22px;height:22px;border-radius:9999px;background:#0F172A;border:2px solid #DC2626;display:flex;align-items:center;justify-content:center;color:#FFFFFF;font-size:12px;font-weight:700;box-shadow:0 2px 5px rgba(0,0,0,0.4);">✕</div>`,
  });
}

function MapController({
  vehicle,
  cameraFollow,
  onUserPan,
  fitCoords,
  fitTrigger,
}: {
  vehicle?: { lat: number; lon: number; bearing: number } | null;
  cameraFollow: boolean;
  onUserPan: () => void;
  fitCoords: [number, number][];
  fitTrigger?: number;
}) {
  const map = useMap();

  const view = useRef({ cameraFollow, fitCoords });
  view.current = { cameraFollow, fitCoords };
  useEffect(() => {
    const observer = new ResizeObserver(() => {
      map.invalidateSize();
      const { cameraFollow, fitCoords } = view.current;
      if (!cameraFollow && fitCoords.length >= 2) {
        map.fitBounds(L.latLngBounds(fitCoords), { padding: [48, 48], maxZoom: 15, animate: false });
      }
    });
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map]);

  useMapEvents({
    dragstart: () => onUserPan(),
    zoomstart: (e) => {
      if ((e.target as any)._animatingZoom === undefined) return;
    },
  });

  useEffect(() => {
    if (cameraFollow && vehicle) {
      map.panTo([vehicle.lat, vehicle.lon], { animate: true, duration: 0.25 });
    }
  }, [vehicle?.lat, vehicle?.lon, cameraFollow, map]);

  useEffect(() => {
    if (fitTrigger && fitCoords.length >= 2) {
      const bounds = L.latLngBounds(fitCoords);
      map.fitBounds(bounds, { padding: [48, 48], maxZoom: 15, animate: false });
    }
  }, [fitTrigger]);

  return null;
}

const CRIT_COLOR: Record<string, string> = {
  Critical: '#DC2626',
  High: '#EA580C',
  Moderate: '#F59E0B',
  Low: '#16A34A',
};

export const JammuMap: React.FC<JammuMapProps> = ({
  supplierId = 'B01',
  bloodBank,
  hospitals,
  selectedHospitalId,
  onSelectHospital,
  mapLayer,
  onChangeMapLayer,
  routes,
  selectedRouteIndex,
  onSelectRouteIndex,
  activeRouteOverride,
  majorRoads,
  showTrafficOverlay,
  onToggleTrafficOverlay,
  blockedRoads,
  criticalSegments = [],
  selectedCriticalId,
  showCriticalOverlay,
  onToggleCriticalOverlay,
  roadClosureMode,
  onToggleRoadClosureMode,
  onEdgeClickAction,
  vehicle,
  cameraFollow,
  onCameraFollowChange,
  fitTrigger,
  jammuTraceCoords,
  jammuSettledPoints,
  showControls = true,
  gpsAccuracy, mixedTraffic, liveSpeeds,
}) => {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [localFitTrigger, setLocalFitTrigger] = useState(0);
  const [selectedRoad, setSelectedRoad] = useState<MajorRoad | null>(null);
  const [bidir, setBidir] = useState(true);
  const [busyEdge, setBusyEdge] = useState(false);

  const primaryRoute = activeRouteOverride || routes[selectedRouteIndex] || null;
  const roadReading = selectedRoad && !selectedRoad.blocked && !selectedRoad.manual_override
    ? liveSpeeds?.[selectedRoad.edge_id] : undefined;
  const fitCoords = useMemo<[number, number][]>(() => {
    if (primaryRoute?.geometry?.length) return primaryRoute.geometry;
    if (jammuTraceCoords?.length) return jammuTraceCoords;
    const pts: [number, number][] = [];
    if (bloodBank) pts.push([bloodBank.lat, bloodBank.lon]);
    const h = hospitals.find((x) => x.id === selectedHospitalId);
    if (h) pts.push([h.lat, h.lon]);
    return pts;
  }, [primaryRoute, jammuTraceCoords, bloodBank, hospitals, selectedHospitalId]);

  const bbIcon = useMemo(() => makeBloodBankIcon(), []);
  const blockIcon = useMemo(() => makeBlockIcon(), []);
  const vehIcon = useMemo(() => (vehicle ? makeVehicleIcon(vehicle.bearing) : null), [vehicle?.bearing]);

  const toggleFullscreen = async () => {
    if (!wrapRef.current) return;
    if (!document.fullscreenElement) {
      await wrapRef.current.requestFullscreen?.();
      setIsFullscreen(true);
    } else {
      await document.exitFullscreen?.();
      setIsFullscreen(false);
    }
  };

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const handleRoadAction = async (
    edgeId: string,
    action: {
      traffic_multiplier?: number;
      roughness_score?: number;
      speed_breakers?: number;
      blocked?: boolean;
      bidirectional?: boolean;
      reason?: string;
    },
  ) => {
    setBusyEdge(true);
    try {
      await onEdgeClickAction(edgeId, { ...action, bidirectional: bidir });
    } finally {
      setBusyEdge(false);
    }
  };

  // Keep thousands of Leaflet elements stable while the vehicle moves.
  const latestRoadAction = useRef(handleRoadAction);
  latestRoadAction.current = handleRoadAction;
  const roadOverlay = useMemo(() => (
    (showTrafficOverlay || roadClosureMode) &&
      majorRoads.map((rd) => {
        const color = rd.blocked
          ? '#0F172A'
          : showTrafficOverlay
            ? trafficColor(rd.traffic_multiplier, rd.blocked)
            : '#64748B';
        const weight = rd.highway.includes('primary') || rd.highway.includes('trunk') ? 4.5 : 3;
        return (
          <Polyline
            key={rd.edge_id}
            positions={rd.coords}
            pathOptions={{
              color,
              weight: rd.blocked ? 5 : weight,
              opacity: rd.blocked ? 0.92 : showTrafficOverlay ? 0.62 : 0.35,
              dashArray: rd.blocked ? '6 6' : undefined,
            }}
            eventHandlers={{
              click: () => {
                if (roadClosureMode) {
                  latestRoadAction.current(rd.edge_id, {
                    blocked: !rd.blocked,
                    reason: rd.blocked ? 'Reopened road' : 'Closure mode click',
                  });
                } else {
                  setSelectedRoad(rd);
                }
              },
            }}
          />
        );
      })
  ), [majorRoads, showTrafficOverlay, roadClosureMode]);

  const baseRoads = useMemo(() => majorRoads.map(road => road.coords), [majorRoads]);
  const selectedCrit = criticalSegments.find((s) => s.segment_id === selectedCriticalId);

  return (
    <div
      ref={wrapRef}
      className={`relative h-full w-full overflow-hidden bg-slate-200 dark:bg-slate-900 ${
        mapLayer === 'standard' ? 'll-map-standard' : 'll-map-imagery'
      }`}
    >
      <MapContainer
        center={JAMMU_CENTER}
        zoom={13}
        zoomControl={false}
        className="h-full w-full z-0"
      >
        <ZoomControl position="bottomright" />
        {/* Below the tile pane, so missing tiles reveal the cached OSM network. */}
        {baseRoads.length > 0 && (
          <Pane name="cached-roads" style={{ zIndex: 150, pointerEvents: 'none' }}>
            <Polyline positions={baseRoads} interactive={false}
              pathOptions={{ color: '#94a3b8', weight: 4, opacity: 0.55 }} />
            <Polyline positions={baseRoads} interactive={false}
              pathOptions={{ color: '#f8fafc', weight: 2, opacity: 0.9 }} />
          </Pane>
        )}

        {/* Map Layer Providers (OSM Standard, Esri World Imagery Satellite, Hybrid with Reference Labels) */}
        {mapLayer === 'standard' && (
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
            maxZoom={19}
          />
        )}
        {(mapLayer === 'satellite' || mapLayer === 'hybrid') && (
          <TileLayer
            attribution='Roads &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> | Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics'
            url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
            maxZoom={19}
          />
        )}
        {mapLayer === 'hybrid' && (
          <TileLayer
            attribution="Labels &copy; Esri"
            url="https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}"
            maxZoom={19}
            opacity={0.9}
          />
        )}
        {mapLayer === 'hybrid' && (
          <TileLayer
            url="https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}"
            maxZoom={19}
            opacity={0.85}
          />
        )}

        <MapController
          vehicle={vehicle}
          cameraFollow={cameraFollow}
          onUserPan={() => {
            if (cameraFollow) onCameraFollowChange(false);
          }}
          fitCoords={fitCoords}
          fitTrigger={(fitTrigger || 0) + localFitTrigger}
        />

        {/* Major Jammu Road Network Traffic Overlay */}
        {roadOverlay}

        {/* Algorithm Lab Mode A: Jammu Settled Node trace */}
        {jammuSettledPoints &&
          jammuSettledPoints.map((pt, i) => (
            <Polyline
              key={`js_${i}`}
              positions={[pt, [pt[0] + 0.00018, pt[1] + 0.00018]]}
              pathOptions={{ color: '#2563EB', weight: 5, opacity: 0.6 }}
            />
          ))}
        {jammuTraceCoords && jammuTraceCoords.length >= 2 && (
          <Polyline
            positions={jammuTraceCoords}
            pathOptions={{ color: '#DC2626', weight: 5, opacity: 0.95 }}
          />
        )}

        {/* Alternative Routes (unselected, muted dashed/solid lines) */}
        {!activeRouteOverride &&
          routes.map((rt, idx) => {
            if (idx === selectedRouteIndex) return null;
            return (
              <Polyline
                key={`alt_${idx}_${rt.edge_ids[0] || ''}`}
                positions={rt.geometry}
                pathOptions={{
                  color: '#475569',
                  weight: 5,
                  opacity: 0.55,
                  dashArray: '8 8',
                }}
                eventHandlers={{
                  click: () => onSelectRouteIndex(idx),
                }}
              />
            );
          })}

        {/* Active Primary Route (segmented by actual traffic level for Google Maps clarity) */}
        {primaryRoute && (
          <>
            {/* Crisp white casing so route pops on both OSM and Satellite imagery */}
            <Polyline
              positions={primaryRoute.geometry}
              pathOptions={{
                color: '#FFFFFF',
                weight: 9,
                opacity: 0.85,
              }}
            />
            {showTrafficOverlay || roadClosureMode
              ? primaryRoute.segments.map((seg, i) => (
                  <Polyline
                    key={`pseg_${seg.edge_id}_${i}`}
                    positions={seg.geometry}
                    pathOptions={{
                      color: seg.blocked ? '#0F172A' : trafficColor(seg.traffic_multiplier),
                      weight: 5.5,
                      opacity: 0.96,
                    }}
                    eventHandlers={{
                      click: () => {
                        if (roadClosureMode) {
                          handleRoadAction(seg.edge_id, { blocked: !seg.blocked });
                          return;
                        }
                        setSelectedRoad({
                          edge_id: seg.edge_id,
                          u: '',
                          v: '',
                          name: seg.name,
                          highway: seg.highway,
                          length_m: seg.length_m,
                          speed_kmph: seg.speed_kmph,
                          traffic_multiplier: seg.traffic_multiplier,
                          roughness_score: seg.roughness_score,
                          speed_breakers: seg.speed_breakers,
                          blocked: seg.blocked,
                          oneway: seg.oneway,
                          manual_override: false,
                          coords: seg.geometry,
                        });
                      },
                    }}
                  />
                ))
              : (
                  <Polyline
                    positions={primaryRoute.geometry}
                    pathOptions={{
                      color: '#265be3',
                      weight: 5.5,
                      opacity: 0.96,
                    }}
                  />
                )}
          </>
        )}

        {/* Resilience Critical Road Overlay */}
        {showCriticalOverlay &&
          criticalSegments.map((seg) => {
            const isSel = seg.segment_id === selectedCriticalId;
            return (
              <Polyline
                key={`crit_${seg.segment_id}`}
                positions={seg.geometry}
                pathOptions={{
                  color: CRIT_COLOR[seg.criticality] || '#F59E0B',
                  weight: isSel ? 9 : 6,
                  opacity: isSel ? 1 : 0.85,
                }}
              />
            );
          })}
        {showCriticalOverlay && selectedCrit && selectedCrit.backup_geometry.length >= 2 && (
          <Polyline
            positions={selectedCrit.backup_geometry}
            pathOptions={{
              color: '#16A34A',
              weight: 5,
              opacity: 0.92,
              dashArray: '10 6',
            }}
          />
        )}

        {/* Blocked Road Markers */}
        {blockedRoads.map((br) => {
          const mid = br.geometry[Math.floor(br.geometry.length / 2)];
          if (!mid) return null;
          return (
            <Marker key={`blk_${br.edge_id}`} position={mid} icon={blockIcon}>
              <Popup>
                <div className="min-w-[180px] text-xs space-y-1.5">
                  <div className="font-semibold text-red-600">Road Closed (Simulated)</div>
                  <div className="font-medium text-slate-900 dark:text-slate-100">{br.name}</div>
                  <div className="text-slate-500">{br.reason}</div>
                  <button
                    onClick={() => handleRoadAction(br.edge_id, { blocked: false })}
                    className="w-full mt-1 px-2.5 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-medium btn-press"
                  >
                    Reopen Road
                  </button>
                </div>
              </Popup>
            </Marker>
          );
        })}

        {/* Fixed Central Blood Bank Marker (B01) */}
        {bloodBank && (
          <Marker position={[bloodBank.lat, bloodBank.lon]} icon={supplierId === 'B01' ? bbIcon : makeHospitalIcon('B01', false)}>
            <Popup>
              <div className="min-w-[200px] text-xs space-y-1">
                <div className="inline-block px-1.5 py-0.5 rounded bg-red-100 text-red-700 font-semibold font-mono text-[10px]">
                  B01 · {supplierId === 'B01' ? 'SUPPLIER' : 'GMC BLOOD BANK'}
                </div>
                <div className="font-semibold text-slate-900 dark:text-slate-100 text-sm">
                  {bloodBank.name}
                </div>
                <div className="text-slate-600 dark:text-slate-300">{bloodBank.address}</div>
                <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                  {bloodBank.lat.toFixed(6)}, {bloodBank.lon.toFixed(6)}
                </div>
                <div className="text-[11px] text-slate-500">
                  Road node snap: {bloodBank.snap_distance_m} m ({bloodBank.osm_ref})
                </div>
              </div>
            </Popup>
          </Marker>
        )}

        {/* 15 Verified Destination Hospitals */}
        {hospitals.map((h) => (
          <Marker
            key={h.id}
            position={[h.lat, h.lon]}
            icon={h.id === supplierId ? bbIcon : makeHospitalIcon(h.code, h.id === selectedHospitalId)}
            eventHandlers={{
              click: () => onSelectHospital(h.id),
            }}
          >
            <Popup>
              <div className="min-w-[210px] text-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-semibold text-blue-600">{h.code}</span>
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                    {h.id === supplierId ? 'Simulated supplier' : h.category}
                  </span>
                </div>
                <div className="font-semibold text-slate-900 dark:text-slate-100 text-sm">{h.name}</div>
                <div className="text-slate-600 dark:text-slate-300">{h.address}</div>
                <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                  {h.lat.toFixed(6)}, {h.lon.toFixed(6)}
                </div>
                <div className="text-[11px] text-slate-500">
                  Access snap: {h.snap_distance_m} m · {h.osm_ref}
                </div>
              </div>
            </Popup>
          </Marker>
        ))}

        {vehicle && gpsAccuracy != null && (
          <Circle center={[vehicle.lat, vehicle.lon]} radius={gpsAccuracy}
            interactive={false} pathOptions={{ color: '#2563eb', weight: 1, fillOpacity: 0.14 }} />
        )}
        {/* Animated Delivery Vehicle */}
        {vehicle && vehIcon && (
          <Marker position={[vehicle.lat, vehicle.lon]} icon={vehIcon} zIndexOffset={1000} />
        )}
      </MapContainer>

      {/* Top-Right Floating Map Mode & Layer Controls */}
      {showControls && (
        <div className="absolute top-3 right-3 z-[400] flex flex-col items-end gap-2">
          {/* Standard / Satellite / Hybrid Switcher */}
          <div className="flex items-center bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700 rounded-lg p-0.5 shadow-sm">
            {(['standard', 'satellite', 'hybrid'] as MapLayerMode[]).map((lm) => (
              <button
                key={lm}
                onClick={() => onChangeMapLayer(lm)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors btn-press capitalize ${
                  mapLayer === lm
                    ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {lm}
              </button>
            ))}
          </div>

          {/* Overlay Toggles */}
          <div className="flex flex-wrap justify-end gap-1.5">
            <button
              onClick={onToggleTrafficOverlay}
              title="Toggle traffic overlay"
              className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border shadow-sm transition-colors btn-press ${
                showTrafficOverlay
                  ? 'bg-amber-500 text-white border-amber-600'
                  : 'bg-white/95 dark:bg-slate-900/95 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <Activity className="w-3.5 h-3.5" /> Traffic
            </button>
            <button
              onClick={onToggleRoadClosureMode}
              title="Click any road segment to block or reopen it"
              className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border shadow-sm transition-colors btn-press ${
                roadClosureMode
                  ? 'bg-red-600 text-white border-red-700'
                  : 'bg-white/95 dark:bg-slate-900/95 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <Ban className="w-3.5 h-3.5" /> {roadClosureMode ? 'Closure ON' : 'Block Road'}
            </button>
            {criticalSegments.length > 0 && (
              <button
                onClick={onToggleCriticalOverlay}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border shadow-sm transition-colors btn-press ${
                  showCriticalOverlay
                    ? 'bg-slate-900 text-white border-slate-800 dark:bg-red-600 dark:border-red-700'
                    : 'bg-white/95 dark:bg-slate-900/95 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                }`}
              >
                <ShieldAlert className="w-3.5 h-3.5" /> Critical
              </button>
            )}
          </div>

          {/* Utility Buttons: Fit Route, Recenter Vehicle, Fullscreen */}
          <div className="flex flex-col gap-1.5">
            <button
              onClick={() => setLocalFitTrigger((n) => n + 1)}
              title="Fit complete route"
              className="p-2 bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 shadow-sm btn-press"
            >
              <RouteIcon className="w-4 h-4" />
            </button>
            {vehicle && (
              <button
                onClick={() => onCameraFollowChange(!cameraFollow)}
                title={cameraFollow ? 'Following vehicle (click to free pan)' : 'Recenter on vehicle'}
                className={`p-2 border rounded-lg shadow-sm btn-press ${
                  cameraFollow
                    ? 'bg-blue-600 text-white border-blue-700'
                    : 'bg-white/95 dark:bg-slate-900/95 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                }`}
              >
                <Crosshair className="w-4 h-4" />
              </button>
            )}
            <button
              onClick={toggleFullscreen}
              title="Toggle fullscreen map"
              className="p-2 bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 shadow-sm btn-press"
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
          </div>
        </div>
      )}

      {/* Road Closure Mode Banner */}
      {roadClosureMode && (
        <div className="absolute top-24 left-3 max-w-[65%] z-[400] px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-medium shadow-md flex items-center gap-2">
          <Ban className="w-3.5 h-3.5" /> Click any highlighted road segment to block or reopen it
        </div>
      )}

      {/* Selected Road Inspection / Manual Edit Drawer */}
      {selectedRoad && (
        <div className="absolute bottom-4 left-3 z-[420] w-[300px] max-w-[calc(100%-24px)] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg p-3.5 text-xs">
          <div className="flex items-start justify-between gap-2 mb-2">
            <div>
              <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500">
                Road Segment · {selectedRoad.highway}
              </div>
              <div className="font-semibold text-sm text-slate-900 dark:text-slate-100 leading-tight">
                {selectedRoad.name}
              </div>
            </div>
            <button
              onClick={() => setSelectedRoad(null)}
              className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 px-1 text-base leading-none"
              aria-label="Close road popup"
            >
              ×
            </button>
          </div>

          <div className="grid grid-cols-3 gap-1.5 mb-2.5 text-center">
            <div className="rounded-md bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 p-1.5">
              <div className="text-[10px] text-slate-500">Length</div>
              <div className="font-mono font-semibold tabular-nums">{formatDistance(selectedRoad.length_m)}</div>
            </div>
            <div className="rounded-md bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 p-1.5">
              <div className="text-[10px] text-slate-500">{roadReading ? 'TomTom now' : 'Base speed'}</div>
              <div className="font-mono font-semibold tabular-nums">{roadReading?.current_kmph ?? selectedRoad.speed_kmph} km/h</div>
            </div>
            <div className="rounded-md bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 p-1.5">
              <div className="text-[10px] text-slate-500">Traffic</div>
              <div
                className="font-semibold"
                style={{ color: trafficColor(selectedRoad.traffic_multiplier, selectedRoad.blocked) }}
              >
                {trafficLabel(selectedRoad.traffic_multiplier, selectedRoad.blocked)}
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <div>
              <div className="text-[10px] text-slate-500 mb-1">Set Traffic Level (Simulated)</div>
              <div className="grid grid-cols-5 gap-1">
                {[
                  { label: '1.0×', v: 1.0, c: 'bg-emerald-600' },
                  { label: '1.2×', v: 1.2, c: 'bg-lime-600' },
                  { label: '1.5×', v: 1.5, c: 'bg-amber-500' },
                  { label: '2.5×', v: 2.5, c: 'bg-red-600' },
                  { label: '4.0×', v: 4.0, c: 'bg-red-900' },
                ].map((opt) => (
                  <button
                    key={opt.label}
                    disabled={busyEdge}
                    onClick={async () => {
                      await handleRoadAction(selectedRoad.edge_id, { traffic_multiplier: opt.v });
                      setSelectedRoad({ ...selectedRoad, traffic_multiplier: opt.v, manual_override: true });
                    }}
                    className={`py-1 rounded text-[10px] font-mono font-medium text-white btn-press ${opt.c} ${
                      Math.abs(selectedRoad.traffic_multiplier - opt.v) < 0.08 ? 'ring-2 ring-offset-1 ring-slate-900 dark:ring-white' : 'opacity-80 hover:opacity-100'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-[10px] text-slate-500">Roughness (0–10)</span>
                <input
                  type="number"
                  min={0}
                  max={10}
                  step={0.5}
                  value={selectedRoad.roughness_score}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    setSelectedRoad({ ...selectedRoad, roughness_score: val });
                  }}
                  onBlur={() => handleRoadAction(selectedRoad.edge_id, { roughness_score: selectedRoad.roughness_score })}
                  className="mt-0.5 w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-xs tabular-nums"
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-500">Speed Breakers</span>
                <input
                  type="number"
                  min={0}
                  max={10}
                  step={1}
                  value={selectedRoad.speed_breakers}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    setSelectedRoad({ ...selectedRoad, speed_breakers: val });
                  }}
                  onBlur={() => handleRoadAction(selectedRoad.edge_id, { speed_breakers: selectedRoad.speed_breakers })}
                  className="mt-0.5 w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-xs tabular-nums"
                />
              </label>
            </div>

            <label className="flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={bidir}
                onChange={(e) => setBidir(e.target.checked)}
                className="rounded border-slate-300"
              />
              Apply to both directions (when two-way)
            </label>

            <div className="flex gap-2 pt-1">
              <button
                disabled={busyEdge}
                onClick={async () => {
                  const nextBlocked = !selectedRoad.blocked;
                  await handleRoadAction(selectedRoad.edge_id, {
                    blocked: nextBlocked,
                    reason: nextBlocked ? 'Manual closure via map' : 'Reopened via map',
                  });
                  setSelectedRoad({ ...selectedRoad, blocked: nextBlocked });
                }}
                className={`flex-1 py-1.5 rounded-lg text-white font-medium btn-press ${
                  selectedRoad.blocked
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : 'bg-red-600 hover:bg-red-700'
                }`}
              >
                {selectedRoad.blocked ? 'Reopen Road' : 'Block Road'}
              </button>
              <button
                disabled={busyEdge}
                onClick={async () => {
                  await handleRoadAction(selectedRoad.edge_id, {
                    traffic_multiplier: 1.0,
                    blocked: false,
                  });
                  setSelectedRoad({ ...selectedRoad, traffic_multiplier: 1.0, blocked: false });
                }}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 font-medium btn-press"
              >
                Reset
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Compact Traffic Legend */}
      {showControls && showTrafficOverlay && !selectedRoad && (
        <div className="absolute bottom-5 left-3 z-[400] hidden sm:flex flex-wrap max-w-[calc(100%-72px)] items-center gap-2.5 bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-[10px] font-medium text-slate-700 dark:text-slate-200 shadow-sm">
          <span className="flex items-center gap-1"><i className="w-2.5 h-1.5 rounded-sm bg-[#16A34A]" /> Free</span>
          <span className="flex items-center gap-1"><i className="w-2.5 h-1.5 rounded-sm bg-[#65A30D]" /> Light</span>
          <span className="flex items-center gap-1"><i className="w-2.5 h-1.5 rounded-sm bg-[#F59E0B]" /> Mod</span>
          <span className="flex items-center gap-1"><i className="w-2.5 h-1.5 rounded-sm bg-[#DC2626]" /> Heavy</span>
          <span className="flex items-center gap-1"><i className="w-2.5 h-1.5 rounded-sm bg-[#7F1D1D]" /> Severe</span>
          <span className="flex items-center gap-1"><i className="w-2.5 h-1.5 rounded-sm bg-[#0F172A]" /> Blocked</span>
          <span className="text-slate-400">| {mixedTraffic ? 'TomTom + simulation' : 'Simulated'}</span>
        </div>
      )}
    </div>
  );
};
