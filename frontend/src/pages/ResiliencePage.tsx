import React, { useEffect, useState } from 'react';
import { ShieldAlert, Loader2, Ban, CheckCircle2 } from 'lucide-react';
import { api } from '../services/api';
import type {
  BlockedRoad,
  BloodBank,
  Hospital,
  MapLayerMode,
  ResilienceResult,
  ResilienceSegment,
  RoutingMode,
} from '../types';
import { JammuMap } from '../components/JammuMap';

interface ResiliencePageProps {
  bloodBank: BloodBank | null;
  hospitals: Hospital[];
  selectedHospitalId: string;
  onSelectHospital: (id: string) => void;
  mapLayer: MapLayerMode;
  onChangeMapLayer: (m: MapLayerMode) => void;
  blockedRoads: BlockedRoad[];
  onRefreshNetwork: () => Promise<void>;
  alpha: number;
  beta: number;
}

const CRIT_BADGE: Record<string, string> = {
  Critical: 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300',
  High: 'bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300',
  Moderate: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300',
  Low: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300',
};

export const ResiliencePage: React.FC<ResiliencePageProps> = ({
  bloodBank,
  hospitals,
  selectedHospitalId,
  onSelectHospital,
  mapLayer,
  onChangeMapLayer,
  blockedRoads,
  onRefreshNetwork,
  alpha,
  beta,
}) => {
  const [mode, setMode] = useState<RoutingMode>('fastest_delivery');
  const [maxSegs, setMaxSegs] = useState(10);
  const [result, setResult] = useState<ResilienceResult | null>(null);
  const [selectedSeg, setSelectedSeg] = useState<ResilienceSegment | null>(null);
  const [loading, setLoading] = useState(false);

  const runScan = async (hid = selectedHospitalId) => {
    setLoading(true);
    setSelectedSeg(null);
    try {
      const res = await api.analyseResilience({
        hospital_id: hid,
        mode,
        alpha_roughness: alpha,
        beta_speed_breaker: beta,
        max_segments: maxSegs,
        bidirectional: true,
      });
      setResult(res);
      if (res.segments.length) setSelectedSeg(res.segments[0]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    runScan(selectedHospitalId);
  }, []);

  const simulateBlockSegment = async (seg: ResilienceSegment) => {
    for (const id of seg.edge_ids) await api.blockRoad(id, true, `Resilience test: ${seg.road_name}`);
    await onRefreshNetwork();
  };

  return (
    <div className="h-full overflow-y-auto thin-scroll p-4 lg:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-white tracking-tight">
            Route Resilience &amp; Critical Road Analysis (USP 3)
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Deterministic hypothetical road-failure sensitivity analysis via repeated custom Dijkstra executions. Not machine-learning prediction.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedHospitalId}
            onChange={(e) => onSelectHospital(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
          >
            {hospitals.map((h) => (
              <option key={h.id} value={h.id}>
                {h.code} — {h.name}
              </option>
            ))}
          </select>
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value as RoutingMode)}
            className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
          >
            <option value="fastest_delivery">Fastest Delivery</option>
            <option value="shortest_distance">Shortest Distance</option>
            <option value="blood_sensitive">Blood-Sensitive</option>
          </select>
          <select
            value={maxSegs}
            onChange={(e) => setMaxSegs(Number(e.target.value))}
            className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
          >
            <option value={6}>Top 6 segments</option>
            <option value={10}>Top 10 segments</option>
            <option value={15}>Top 15 segments</option>
          </select>
          <button
            onClick={() => runScan(selectedHospitalId)}
            disabled={loading}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-medium btn-press"
          >
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldAlert className="w-3.5 h-3.5" />}
            Analyse Resilience
          </button>
        </div>
      </div>

      {/* Summary Bar */}
      {result && result.reachable && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
          <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="text-[10px] text-slate-500">Primary ETA</div>
            <div className="font-mono font-bold text-base tabular-nums">{result.original_eta_min} min</div>
          </div>
          <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="text-[10px] text-slate-500">Critical (&ge;60% / None)</div>
            <div className="font-mono font-bold text-base text-red-600 tabular-nums">{result.summary?.Critical || 0}</div>
          </div>
          <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="text-[10px] text-slate-500">High (30–59%)</div>
            <div className="font-mono font-bold text-base text-orange-600 tabular-nums">{result.summary?.High || 0}</div>
          </div>
          <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="text-[10px] text-slate-500">Moderate (10–29%)</div>
            <div className="font-mono font-bold text-base text-amber-600 tabular-nums">{result.summary?.Moderate || 0}</div>
          </div>
          <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="text-[10px] text-slate-500">Low (&lt;10%)</div>
            <div className="font-mono font-bold text-base text-emerald-600 tabular-nums">{result.summary?.Low || 0}</div>
          </div>
        </div>
      )}

      {/* Map + Table Split */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-6 h-[430px] rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <JammuMap
            bloodBank={bloodBank}
            hospitals={hospitals}
            selectedHospitalId={selectedHospitalId}
            onSelectHospital={(id) => {
              onSelectHospital(id);
              runScan(id);
            }}
            mapLayer={mapLayer}
            onChangeMapLayer={onChangeMapLayer}
            routes={[]}
            selectedRouteIndex={0}
            onSelectRouteIndex={() => {}}
            majorRoads={[]}
            showTrafficOverlay={false}
            onToggleTrafficOverlay={() => {}}
            blockedRoads={blockedRoads}
            criticalSegments={result?.segments || []}
            selectedCriticalId={selectedSeg?.segment_id || null}
            showCriticalOverlay={true}
            onToggleCriticalOverlay={() => {}}
            roadClosureMode={false}
            onToggleRoadClosureMode={() => {}}
            onEdgeClickAction={async () => {}}
            cameraFollow={false}
            onCameraFollowChange={() => {}}
            showControls={false}
          />
        </div>

        <div className="xl:col-span-6 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col">
          <div className="px-3.5 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
            <span className="font-semibold">Tested Road Segments</span>
            {result && (
              <span className="text-[11px] text-slate-500">
                Analysed {result.analysed_count} of {result.total_road_groups || result.analysed_count} segments{' '}
                {result.exhaustive ? '(exhaustive)' : '(longest sample)'}
              </span>
            )}
          </div>
          <div className="overflow-auto thin-scroll max-h-[390px]">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 sticky top-0">
                <tr>
                  <th className="text-left px-3 py-2">Road Segment</th>
                  <th className="text-right px-2 py-2">Alt ETA</th>
                  <th className="text-right px-2 py-2">Delay</th>
                  <th className="text-center px-2 py-2">Impact</th>
                  <th className="text-center px-2 py-2">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(result?.segments || []).map((seg) => {
                  const active = selectedSeg?.segment_id === seg.segment_id;
                  return (
                    <tr
                      key={seg.segment_id}
                      onClick={() => setSelectedSeg(seg)}
                      className={`cursor-pointer ${active ? 'bg-blue-50/70 dark:bg-blue-950/30' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'}`}
                    >
                      <td className="px-3 py-2">
                        <div className="font-medium text-slate-900 dark:text-slate-100">{seg.road_name}</div>
                        <div className="font-mono text-[10px] text-slate-400">
                          {seg.segment_id} · {seg.length_m} m
                        </div>
                      </td>
                      <td className="px-2 py-2 text-right font-mono tabular-nums">
                        {seg.alternative_eta_min != null ? `${seg.alternative_eta_min}m` : 'Unreachable'}
                      </td>
                      <td className="px-2 py-2 text-right font-mono tabular-nums">
                        {seg.additional_delay_min != null ? `+${seg.additional_delay_min}m (${seg.delay_percentage}%)` : '—'}
                      </td>
                      <td className="px-2 py-2 text-center">
                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${CRIT_BADGE[seg.criticality]}`}>
                          {seg.criticality}
                        </span>
                      </td>
                      <td className="px-2 py-2 text-center">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            simulateBlockSegment(seg);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-900 dark:bg-red-600 text-white text-[10px] font-medium hover:opacity-90 btn-press"
                        >
                          <Ban className="w-3 h-3" /> Block
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {selectedSeg && (
        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>
              <strong>{selectedSeg.road_name}</strong>: backup{' '}
              {selectedSeg.backup_available
                ? `exists (+${selectedSeg.additional_delay_min} min, ${selectedSeg.backup_overlap_pct}% overlap with primary).`
                : 'is unavailable — blocking this segment disconnects the hospital!'}
            </span>
          </div>
          <span className="font-mono text-[11px] text-slate-500">Dijkstra rerun: {selectedSeg.dijkstra_ms} ms</span>
        </div>
      )}
    </div>
  );
};
