import React, { useEffect, useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  LineChart,
  Line,
} from 'recharts';
import { Download, Play, Loader2 } from 'lucide-react';
import { api } from '../services/api';
import type { CompareAllResult, Hospital } from '../types';

interface AnalyticsPageProps {
  hospitals: Hospital[];
  selectedHospitalId: string;
  alpha: number;
  beta: number;
  deadlineMin: number;
}

export const AnalyticsPage: React.FC<AnalyticsPageProps> = ({
  hospitals,
  selectedHospitalId,
  alpha,
  beta,
  deadlineMin,
}) => {
  const [data, setData] = useState<CompareAllResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [scope, setScope] = useState<'all' | 'single'>('all');
  const [singleId, setSingleId] = useState(selectedHospitalId);
  const [localDeadline, setLocalDeadline] = useState(deadlineMin);

  const runAnalysis = async () => {
    setLoading(true);
    try {
      const res = await api.compareAllHospitals({
        alpha_roughness: alpha,
        beta_speed_breaker: beta,
        deadline_min: localDeadline,
        runs_per_metric: 1,
      });
      setData(res);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    runAnalysis();
  }, []);

  const visibleRows = useMemo(() => {
    if (!data) return [];
    if (scope === 'single') return data.hospitals.filter((r) => r.hospital_id === singleId);
    return data.hospitals;
  }, [data, scope, singleId]);

  const chartRows = useMemo(() => {
    return visibleRows.map((r) => ({
      code: r.hospital_id,
      name: r.hospital_name,
      dist_km_sd: r.modes.shortest_distance.distance_km ?? 0,
      dist_km_fd: r.modes.fastest_delivery.distance_km ?? 0,
      dist_km_bs: r.modes.blood_sensitive.distance_km ?? 0,
      eta_sd: r.modes.shortest_distance.eta_min ?? 0,
      eta_fd: r.modes.fastest_delivery.eta_min ?? 0,
      eta_bs: r.modes.blood_sensitive.eta_min ?? 0,
      rough_sd: r.modes.shortest_distance.roughness_exposure_km ?? 0,
      rough_fd: r.modes.fastest_delivery.roughness_exposure_km ?? 0,
      rough_bs: r.modes.blood_sensitive.roughness_exposure_km ?? 0,
      sb_sd: r.modes.shortest_distance.speed_breakers ?? 0,
      sb_fd: r.modes.fastest_delivery.speed_breakers ?? 0,
      sb_bs: r.modes.blood_sensitive.speed_breakers ?? 0,
      nodes_sd: r.modes.shortest_distance.settled_nodes ?? 0,
      nodes_fd: r.modes.fastest_delivery.settled_nodes ?? 0,
      nodes_bs: r.modes.blood_sensitive.settled_nodes ?? 0,
      ms_sd: r.modes.shortest_distance.median_runtime_ms ?? 0,
      ms_fd: r.modes.fastest_delivery.median_runtime_ms ?? 0,
      ms_bs: r.modes.blood_sensitive.median_runtime_ms ?? 0,
      saved: r.time_saved_fastest_vs_shortest_min ?? 0,
    }));
  }, [visibleRows]);

  const deadlineSummary = useMemo(() => {
    if (!data) return [];
    return [
      { mode: 'Shortest Distance', ...data.summary.shortest_distance },
      { mode: 'Fastest Delivery', ...data.summary.fastest_delivery },
      { mode: 'Blood-Sensitive', ...data.summary.blood_sensitive },
    ];
  }, [data]);

  const exportCsv = () => {
    if (!data) return;
    const header = [
      'Hospital ID', 'Hospital', 'Mode', 'Distance (km)', 'ETA (min)',
      'Roughness Exp (km)', 'Speed Breakers', 'Combined Cost',
      'Settled Nodes', 'Explored Edges', 'Median Runtime (ms)', 'Deadline Status',
    ];
    const lines = [header.join(',')];
    for (const r of visibleRows) {
      for (const m of ['shortest_distance', 'fastest_delivery', 'blood_sensitive'] as const) {
        const d = r.modes[m];
        lines.push([
          r.hospital_id,
          `"${r.hospital_name}"`,
          m,
          d.distance_km ?? '',
          d.eta_min ?? '',
          d.roughness_exposure_km ?? '',
          d.speed_breakers ?? '',
          d.combined_cost ?? '',
          d.settled_nodes ?? '',
          d.explored_edges ?? '',
          d.median_runtime_ms,
          d.deadline_status ?? '',
        ].join(','));
      }
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lifelink_dijkstra_analytics_${scope}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="h-full overflow-y-auto thin-scroll p-4 lg:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-white tracking-tight">
            Performance Comparison Analytics
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Live benchmarks from custom Dijkstra on the same traffic snapshot (α={alpha}, β={beta}). Zero hardcoded values.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={scope}
            onChange={(e) => setScope(e.target.value as 'all' | 'single')}
            className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
          >
            <option value="all">All 15 Hospitals</option>
            <option value="single">Single Hospital</option>
          </select>
          {scope === 'single' && (
            <select
              value={singleId}
              onChange={(e) => setSingleId(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
            >
              {hospitals.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.code} — {h.name}
                </option>
              ))}
            </select>
          )}
          <label className="flex items-center gap-1.5 text-xs text-slate-500">
            Deadline (m):
            <input
              type="number"
              min={5}
              max={120}
              value={localDeadline}
              onChange={(e) => setLocalDeadline(Number(e.target.value))}
              className="w-16 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-xs tabular-nums"
            />
          </label>
          <button
            onClick={runAnalysis}
            disabled={loading}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-red-600 text-white text-xs font-medium btn-press"
          >
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
            Re-Run Benchmark
          </button>
          <button
            onClick={exportCsv}
            disabled={!data}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 btn-press"
          >
            <Download className="w-3.5 h-3.5" /> Export CSV
          </button>
        </div>
      </div>

      {/* Loading state */}
      {loading && !data && (
        <div className="p-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-center gap-3 text-xs text-slate-600 dark:text-slate-300">
          <Loader2 className="w-4 h-4 animate-spin text-red-600" />
          Running live custom Dijkstra benchmarks across all 15 verified Jammu hospitals...
        </div>
      )}

      {/* Aggregated Summary Cards */}
      {data && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {(
            [
              { key: 'shortest_distance', title: 'Distance-Based Dijkstra', color: 'border-l-blue-600' },
              { key: 'fastest_delivery', title: 'Time-Based Dijkstra', color: 'border-l-red-600' },
              { key: 'blood_sensitive', title: 'Blood-Sensitive Dijkstra', color: 'border-l-emerald-600' },
            ] as const
          ).map((card) => {
            const s = data.summary[card.key];
            return (
              <div
                key={card.key}
                className={`p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 border-l-4 ${card.color}`}
              >
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">{card.title}</div>
                <div className="grid grid-cols-3 gap-2 mt-2.5 text-xs font-mono tabular-nums">
                  <div>
                    <div className="text-[10px] font-sans text-slate-500">Avg ETA</div>
                    <div className="font-bold text-sm">{s.avg_eta_min} min</div>
                  </div>
                  <div>
                    <div className="text-[10px] font-sans text-slate-500">Avg Dist</div>
                    <div className="font-bold text-sm">{s.avg_distance_km} km</div>
                  </div>
                  <div>
                    <div className="text-[10px] font-sans text-slate-500">Med Time</div>
                    <div className="font-bold text-sm">{s.median_runtime_ms} ms</div>
                  </div>
                </div>
                <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-500">
                  <span>Roughness: {s.avg_roughness_exposure_km}</span>
                  <span>Breakers: {s.avg_speed_breakers}</span>
                  <span className="text-emerald-600 font-medium">{s.on_track} on track</span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Charts Grid */}
      {data && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <h3 className="text-xs font-semibold mb-2">1. Travel Time Comparison (min)</h3>
            <div className="h-[220px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartRows}>
                  <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} />
                  <XAxis dataKey="code" fontSize={10} />
                  <YAxis fontSize={10} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="eta_sd" name="Shortest Dist" fill="#2563EB" radius={[2, 2, 0, 0]} />
                  <Bar dataKey="eta_fd" name="Fastest" fill="#DC2626" radius={[2, 2, 0, 0]} />
                  <Bar dataKey="eta_bs" name="Blood-Sens" fill="#16A34A" radius={[2, 2, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <h3 className="text-xs font-semibold mb-2">2. Distance Comparison (km)</h3>
            <div className="h-[220px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartRows}>
                  <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} />
                  <XAxis dataKey="code" fontSize={10} />
                  <YAxis fontSize={10} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="dist_km_sd" name="Shortest Dist" fill="#2563EB" radius={[2, 2, 0, 0]} />
                  <Bar dataKey="dist_km_fd" name="Fastest" fill="#DC2626" radius={[2, 2, 0, 0]} />
                  <Bar dataKey="dist_km_bs" name="Blood-Sens" fill="#16A34A" radius={[2, 2, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <h3 className="text-xs font-semibold mb-2">3. Road Roughness Exposure (km-eq)</h3>
            <div className="h-[220px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartRows}>
                  <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} />
                  <XAxis dataKey="code" fontSize={10} />
                  <YAxis fontSize={10} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="rough_sd" name="Shortest Dist" fill="#2563EB" />
                  <Bar dataKey="rough_fd" name="Fastest" fill="#DC2626" />
                  <Bar dataKey="rough_bs" name="Blood-Sens" fill="#16A34A" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <h3 className="text-xs font-semibold mb-2">4. Simulated Speed Breakers Encountered</h3>
            <div className="h-[220px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartRows}>
                  <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} />
                  <XAxis dataKey="code" fontSize={10} />
                  <YAxis fontSize={10} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="sb_sd" name="Shortest Dist" fill="#2563EB" />
                  <Bar dataKey="sb_fd" name="Fastest" fill="#DC2626" />
                  <Bar dataKey="sb_bs" name="Blood-Sens" fill="#16A34A" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <h3 className="text-xs font-semibold mb-2">5. Nodes Settled (Search Space)</h3>
            <div className="h-[220px]">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartRows}>
                  <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} />
                  <XAxis dataKey="code" fontSize={10} />
                  <YAxis fontSize={10} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Line type="monotone" dataKey="nodes_sd" name="Shortest Dist" stroke="#2563EB" strokeWidth={2} dot={{ r: 2.5 }} />
                  <Line type="monotone" dataKey="nodes_fd" name="Fastest" stroke="#DC2626" strokeWidth={2} dot={{ r: 2.5 }} />
                  <Line type="monotone" dataKey="nodes_bs" name="Blood-Sens" stroke="#16A34A" strokeWidth={2} dot={{ r: 2.5 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <h3 className="text-xs font-semibold mb-2">6. Median Dijkstra Runtime (ms)</h3>
            <div className="h-[220px]">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartRows}>
                  <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} />
                  <XAxis dataKey="code" fontSize={10} />
                  <YAxis fontSize={10} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Line type="monotone" dataKey="ms_sd" name="Shortest Dist" stroke="#2563EB" strokeWidth={2} />
                  <Line type="monotone" dataKey="ms_fd" name="Fastest" stroke="#DC2626" strokeWidth={2} />
                  <Line type="monotone" dataKey="ms_bs" name="Blood-Sens" stroke="#16A34A" strokeWidth={2} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <h3 className="text-xs font-semibold mb-2">7. Time Saved: Fastest vs Shortest Distance (min)</h3>
            <div className="h-[220px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartRows}>
                  <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} />
                  <XAxis dataKey="code" fontSize={10} />
                  <YAxis fontSize={10} />
                  <Tooltip />
                  <Bar dataKey="saved" name="Minutes Saved" fill="#16A34A" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <h3 className="text-xs font-semibold mb-2">8. Deadline Feasibility ({localDeadline} min target)</h3>
            <div className="h-[220px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={deadlineSummary}>
                  <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} />
                  <XAxis dataKey="mode" fontSize={10} />
                  <YAxis allowDecimals={false} fontSize={10} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="on_track" stackId="a" name="On Track (>5m buffer)" fill="#16A34A" />
                  <Bar dataKey="at_risk" stackId="a" name="At Risk (0–5m)" fill="#F59E0B" />
                  <Bar dataKey="delayed" stackId="a" name="Delayed (<0m)" fill="#DC2626" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* Detailed Comparison Table */}
      {data && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold">
            Detailed Hospital Comparison Table
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500">
                <tr>
                  <th className="text-left px-3 py-2">Hospital</th>
                  <th className="text-right px-2 py-2">Dist (SD / FD / BS km)</th>
                  <th className="text-right px-2 py-2">ETA (SD / FD / BS min)</th>
                  <th className="text-right px-2 py-2">Time Saved</th>
                  <th className="text-right px-2 py-2">Roughness (FD vs BS)</th>
                  <th className="text-right px-2 py-2">Breakers (FD vs BS)</th>
                  <th className="text-right px-2 py-2">Runtime (FD ms)</th>
                  <th className="text-center px-3 py-2">FD Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                {visibleRows.map((r) => {
                  const sd = r.modes.shortest_distance;
                  const fd = r.modes.fastest_delivery;
                  const bs = r.modes.blood_sensitive;
                  return (
                    <tr key={r.hospital_id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="px-3 py-1.5 font-sans">
                        <span className="font-mono text-[11px] font-semibold text-blue-600 mr-1.5">{r.hospital_id}</span>
                        <span className="font-medium">{r.hospital_name}</span>
                      </td>
                      <td className="px-2 py-1.5 text-right">{sd.distance_km} / {fd.distance_km} / {bs.distance_km}</td>
                      <td className="px-2 py-1.5 text-right">{sd.eta_min} / <strong>{fd.eta_min}</strong> / {bs.eta_min}</td>
                      <td className={`px-2 py-1.5 text-right font-semibold ${(r.time_saved_fastest_vs_shortest_min || 0) > 0 ? 'text-emerald-600' : 'text-slate-500'}`}>
                        {r.time_saved_fastest_vs_shortest_min != null ? `${r.time_saved_fastest_vs_shortest_min}m` : '—'}
                      </td>
                      <td className="px-2 py-1.5 text-right">{fd.roughness_exposure_km} vs {bs.roughness_exposure_km}</td>
                      <td className="px-2 py-1.5 text-right">{fd.speed_breakers} vs {bs.speed_breakers}</td>
                      <td className="px-2 py-1.5 text-right">{fd.median_runtime_ms}</td>
                      <td className="px-3 py-1.5 text-center font-sans">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                            fd.deadline_status === 'ON TRACK'
                              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                              : fd.deadline_status === 'AT RISK'
                                ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                                : 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300'
                          }`}
                        >
                          {fd.deadline_status}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
