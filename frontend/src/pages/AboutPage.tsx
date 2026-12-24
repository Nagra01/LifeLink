import { isPages } from '../deployment';
import React from 'react';
import { CheckCircle2, Info, Database, Cpu } from 'lucide-react';
import type { BloodBank, Hospital } from '../types';

interface AboutPageProps {
  bloodBank: BloodBank | null;
  hospitals: Hospital[];
  nodeCount: number;
  edgeCount: number;
}

export const AboutPage: React.FC<AboutPageProps> = ({ bloodBank, hospitals, nodeCount, edgeCount }) => {
  return (
    <div className="h-full overflow-y-auto thin-scroll p-4 lg:p-5 space-y-4">
      <div>
        <h1 className="text-lg font-bold text-slate-900 dark:text-white tracking-tight">
          LifeLink — Project Overview &amp; Data Integrity
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Every Drop Matters. Every Minute Counts. · Undergraduate B.Tech DSA Prototype · Jammu City, J&amp;K
        </p>
      </div>

      <section className="text-sm leading-relaxed space-y-1">
        <p>Academic simulation only. Do not use LifeLink for emergency dispatch or medical transport.</p>
        {isPages && <p>Routes run in this tab. Reloading clears your simulation. Map providers receive tile requests for the area in view.</p>}
        <div className="flex flex-wrap gap-x-4 text-blue-600 dark:text-blue-300 underline">
          <a href="https://github.com/Nagra01/LifeLink">Project and documentation</a>
          <a href="https://github.com/Nagra01/LifeLink/blob/main/LICENSE">LifeLink proprietary licence</a>
          <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors (ODbL)</a>
        </div>
      </section>

      {/* Transparency Matrix */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1.5">
          <div className="font-semibold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
            <Database className="w-4 h-4" /> Real Geographical Data
          </div>
          <ul className="list-disc list-inside text-slate-600 dark:text-slate-300 space-y-0.5">
            <li>Jammu City OpenStreetMap roads ({nodeCount.toLocaleString()} nodes, {edgeCount.toLocaleString()} directed edges)</li>
            <li>Verified B01 + 15 distinct hospital coordinates</li>
            <li>Actual road curves, intersections &amp; one-way tags</li>
            <li>Optional device location{!isPages && ' and sampled TomTom flow'} in Dispatch</li>
            <li>Haversine road segment lengths &amp; OSM names</li>
          </ul>
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1.5">
          <div className="font-semibold text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
            <Info className="w-4 h-4" /> Simulated Operational Data
          </div>
          <ul className="list-disc list-inside text-slate-600 dark:text-slate-300 space-y-0.5">
            <li>Ten traffic scenarios with simulated congestion</li>
            <li>Road roughness &amp; speed breaker counts (seeded)</li>
            <li>Manual accidents &amp; road closures</li>
            <li>Blood inventory, deadlines and default vehicle motion</li>
          </ul>
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1.5">
          <div className="font-semibold text-blue-700 dark:text-blue-400 flex items-center gap-1.5">
            <Cpu className="w-4 h-4" /> Calculated Algorithmic Results
          </div>
          <ul className="list-disc list-inside text-slate-600 dark:text-slate-300 space-y-0.5">
            <li>Custom Dijkstra shortest/fastest/quality routes</li>
            <li>Yen-style search for distinct backup paths</li>
            <li>Critical road failure delay percentages</li>
            <li>Live node/edge metrics &amp; execution runtime</li>
          </ul>
        </div>
      </div>

      {/* Verified Hospital Audit Table */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold flex items-center justify-between">
          <span>Verified Facilities &amp; Road-Node Snap Audit (OpenStreetMap)</span>
          <span className="text-[11px] font-normal text-slate-500">4 same-campus duplicates substituted honestly</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500">
              <tr>
                <th className="text-left px-3 py-2">ID</th>
                <th className="text-left px-3 py-2">Official Name &amp; Area</th>
                <th className="text-left px-2 py-2">OSM Ref</th>
                <th className="text-right px-2 py-2">Coordinates</th>
                <th className="text-right px-2 py-2">Road Snap</th>
                <th className="text-left px-3 py-2">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {bloodBank && (
                <tr className="bg-red-50/40 dark:bg-red-950/20">
                  <td className="px-3 py-1.5 font-mono font-bold text-red-600">B01</td>
                  <td className="px-3 py-1.5 font-semibold">{bloodBank.name} (Simulation source)</td>
                  <td className="px-2 py-1.5 font-mono text-[11px]">{bloodBank.osm_ref}</td>
                  <td className="px-2 py-1.5 text-right font-mono text-[11px] tabular-nums">
                    {bloodBank.lat.toFixed(5)}, {bloodBank.lon.toFixed(5)}
                  </td>
                  <td className="px-2 py-1.5 text-right font-mono text-[11px] tabular-nums">
                    {bloodBank.snap_distance_m} m
                  </td>
                  <td className="px-3 py-1.5 text-[11px] text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="w-3 h-3 inline mr-1" /> Fixed depot
                  </td>
                </tr>
              )}
              {hospitals.map((h) => (
                <tr key={h.id}>
                  <td className="px-3 py-1.5 font-mono font-semibold text-blue-600">{h.code}</td>
                  <td className="px-3 py-1.5">
                    <div className="font-medium">{h.name}</div>
                    <div className="text-[10px] text-slate-500">{h.area}</div>
                  </td>
                  <td className="px-2 py-1.5 font-mono text-[11px]">{h.osm_ref}</td>
                  <td className="px-2 py-1.5 text-right font-mono text-[11px] tabular-nums">
                    {h.lat.toFixed(5)}, {h.lon.toFixed(5)}
                  </td>
                  <td className="px-2 py-1.5 text-right font-mono text-[11px] tabular-nums">{h.snap_distance_m} m</td>
                  <td className="px-3 py-1.5 text-[11px] text-slate-500 max-w-[260px]">
                    {h.substituted ? (
                      <span className="text-amber-700 dark:text-amber-400">
                        Substituted: {h.substitution_reason}
                      </span>
                    ) : (
                      <span className="text-emerald-700 dark:text-emerald-400">Verified original target</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300">
        <strong>Academic Disclaimer:</strong> Hospital selection represents an academic routing scenario. No claim is made of actual blood delivery agreements with GMC Blood Bank, and blood-sensitive weights do not measure clinical safety or blood damage.
      </div>
    </div>
  );
};
