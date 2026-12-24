import { isPages } from '../deployment';
import React, { useEffect, useState } from 'react';
import { History, Clock, Lock } from 'lucide-react';
import { api } from '../services/api';
import type { HistoryRecord } from '../types';

export const HistoryPage: React.FC = () => {
  const [session, setSession] = useState<HistoryRecord[]>([]);
  const [samples, setSamples] = useState<HistoryRecord[]>([]);

  useEffect(() => {
    api.getHistoryPreview().then((res) => {
      setSession(res.session_records || []);
      setSamples(res.sample_records || []);
    });
  }, []);

  const rows = [...session, ...samples];

  return (
    <div className="h-full overflow-y-auto thin-scroll p-4 lg:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[10px] font-semibold border border-amber-200 dark:border-amber-900 mb-1">
            <Clock className="w-3 h-3" /> Future Product Feature – Demonstration Preview
          </div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-white tracking-tight">
            Delivery History (Preview)
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {isPages ? 'Completed deliveries appear here until you reload or close this tab.' : 'Completed runs from your current session appear alongside labelled sample records.'}
          </p>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500">
              <tr>
                <th className="text-left px-3 py-2">Delivery ID</th>
                <th className="text-left px-3 py-2">Supplier → Hospital</th>
                <th className="text-center px-2 py-2">Blood</th>
                <th className="text-center px-2 py-2">Priority</th>
                <th className="text-left px-2 py-2">Route Mode</th>
                <th className="text-right px-2 py-2">Dist</th>
                <th className="text-right px-2 py-2">ETA / Sim Time</th>
                <th className="text-center px-2 py-2">Reroutes</th>
                <th className="text-center px-2 py-2">Deadline</th>
                <th className="text-center px-3 py-2">Record Type</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
              {rows.map((r) => (
                <tr key={r.delivery_id}>
                  <td className="px-3 py-2 font-semibold">{r.delivery_id}</td>
                  <td className="px-3 py-2 font-sans font-medium">{r.supplier_id && <strong>{r.supplier_id} → </strong>}{r.hospital_name}</td>
                  <td className="px-2 py-2 text-center text-red-600 font-semibold">{r.blood_group} ({r.units}u)</td>
                  <td className="px-2 py-2 text-center font-sans capitalize">{r.priority}</td>
                  <td className="px-2 py-2 font-sans">{r.mode.replace('_', ' ')}</td>
                  <td className="px-2 py-2 text-right">{r.distance_km} km</td>
                  <td className="px-2 py-2 text-right">{r.eta_min}m / {r.completion_min}m</td>
                  <td className="px-2 py-2 text-center">{r.reroutes}</td>
                  <td className="px-2 py-2 text-center font-sans">
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                        r.deadline_status === 'ON TRACK'
                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                          : r.deadline_status === 'AT RISK'
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                            : 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300'
                      }`}
                    >
                      {r.deadline_status}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-center font-sans text-[10px]">
                    <span className={`px-1.5 py-0.5 rounded ${r.status.includes('Sample') ? 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400' : 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300'}`}>
                      {r.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2 text-xs text-slate-600 dark:text-slate-300">
        <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white text-sm">
          <Lock className="w-4 h-4 text-slate-500" /> Planned Production Capabilities (Not Yet Operational)
        </div>
        <ul className="grid sm:grid-cols-2 gap-1.5 list-disc list-inside">
          <li>Permanent encrypted delivery records</li>
          <li>Hospital-level monthly fulfillment reporting</li>
          <li>Tamper-evident delivery audit trails</li>
          <li>Historical congestion &amp; ETA accuracy analytics</li>
          <li>Downloadable PDF/CSV dispatch certificates</li>
          <li>Role-based authorised hospital access</li>
        </ul>
      </div>
    </div>
  );
};
