import React, { useEffect, useState } from 'react';
import { RotateCcw, Save, Droplets, AlertTriangle } from 'lucide-react';
import type { BloodGroup, InventorySnapshot } from '../types';
import { api } from '../services/api';

interface InventoryPageProps {
  inventory: InventorySnapshot | null;
  onInventoryChange: (inv: InventorySnapshot) => void;
}

export const InventoryPage: React.FC<InventoryPageProps> = ({ inventory, onInventoryChange }) => {
  const [draft, setDraft] = useState<Record<BloodGroup, number> | null>(null);
  const [threshold, setThreshold] = useState(10);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (inventory) {
      setDraft({ ...inventory.groups });
      setThreshold(inventory.low_stock_threshold);
    }
  }, [inventory]);

  const handleSave = async () => {
    if (!draft) return;
    setSaving(true);
    setNotice(null);
    try {
      const updated = await api.updateInventory(draft, threshold);
      onInventoryChange(updated);
      setNotice('Simulated inventory updated and saved to local SQLite.');
    } catch (e: any) {
      setNotice(e.message);
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    setSaving(true);
    setNotice(null);
    try {
      const updated = await api.resetInventory();
      onInventoryChange(updated);
      setNotice('Inventory reset to default academic demonstration counts.');
    } finally {
      setSaving(false);
    }
  };

  if (!inventory || !draft) return <div className="p-6 text-xs text-slate-500">Loading inventory...</div>;

  return (
    <div className="h-full overflow-y-auto thin-scroll p-4 lg:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-white tracking-tight">
            Simulated Blood Inventory — GMC Blood Bank (B01)
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            All quantities are simulated logistics figures for academic demonstration. Reservations deduct automatically on dispatch and release on cancellation.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={handleReset}
            disabled={saving}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 btn-press"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset Defaults
          </button>
          <button
            onClick={handleSave}
            disabled={saving}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-medium btn-press"
          >
            <Save className="w-3.5 h-3.5" /> Save Changes
          </button>
        </div>
      </div>

      {notice && (
        <div className="px-3 py-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-200">
          {notice}
        </div>
      )}

      {/* Totals */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] text-slate-500">Total Available (Simulated)</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
            {inventory.total_available_units} units
          </div>
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] text-slate-500">Currently Reserved In Transit</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-blue-600 mt-0.5">
            {inventory.total_reserved_units} units
          </div>
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <div className="text-[11px] text-slate-500">Low-Stock Threshold</div>
            <div className="text-xs text-slate-400">Triggers warning badge</div>
          </div>
          <input
            type="number"
            min={0}
            max={50}
            value={threshold}
            onChange={(e) => setThreshold(Math.max(0, Number(e.target.value)))}
            className="w-20 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-sm font-bold tabular-nums text-center"
          />
        </div>
      </div>

      {/* Blood Group Grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {inventory.items.map((item) => {
          const val = draft[item.blood_group];
          const isOut = val === 0;
          const isLow = !isOut && val <= threshold;
          return (
            <div
              key={item.blood_group}
              className={`p-4 rounded-xl bg-white dark:bg-slate-900 border ${
                isOut
                  ? 'border-red-300 dark:border-red-800'
                  : isLow
                    ? 'border-amber-300 dark:border-amber-800'
                    : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="flex items-center justify-between mb-2">
                <span className="inline-flex items-center gap-1.5 text-lg font-bold font-mono text-red-600">
                  <Droplets className="w-4 h-4 fill-red-600" />
                  {item.blood_group}
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                    isOut
                      ? 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300'
                      : isLow
                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                        : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                  }`}
                >
                  {isOut ? 'Out of Stock' : isLow ? 'Low Stock' : 'Available'}
                </span>
              </div>

              <div className="flex items-center gap-2 mt-2">
                <button
                  onClick={() => setDraft({ ...draft, [item.blood_group]: Math.max(0, val - 1) })}
                  className="w-8 h-8 rounded-lg border border-slate-300 dark:border-slate-700 font-bold hover:bg-slate-100 dark:hover:bg-slate-800 btn-press"
                >
                  −
                </button>
                <input
                  type="number"
                  min={0}
                  max={500}
                  value={val}
                  onChange={(e) => setDraft({ ...draft, [item.blood_group]: Math.max(0, Number(e.target.value) || 0) })}
                  className="flex-1 text-center py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-base font-bold tabular-nums"
                />
                <button
                  onClick={() => setDraft({ ...draft, [item.blood_group]: val + 1 })}
                  className="w-8 h-8 rounded-lg border border-slate-300 dark:border-slate-700 font-bold hover:bg-slate-100 dark:hover:bg-slate-800 btn-press"
                >
                  +
                </button>
              </div>
              {item.reserved_units > 0 && (
                <div className="mt-2 text-[11px] text-blue-600 font-mono tabular-nums">
                  {item.reserved_units} unit(s) reserved in transit
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex items-start gap-2 p-3 rounded-xl bg-slate-100 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300">
        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
        <span>
          <strong>Scope Note:</strong> This module intentionally excludes donor records, patient records, blood compatibility recommendations, and clinical transfusion management. It is strictly a simulated academic logistics constraint for route dispatch.
        </span>
      </div>
    </div>
  );
};
