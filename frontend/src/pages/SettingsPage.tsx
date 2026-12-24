import { isPages } from '../deployment';
import React from 'react';
import { Sun, Moon, RotateCcw } from 'lucide-react';

interface SettingsPageProps {
  trafficConfigured: boolean;
  dark: boolean;
  glass: boolean;
  onToggleGlass: () => void;
  onToggleTheme: () => void;
  alpha: number;
  onChangeAlpha: (a: number) => void;
  beta: number;
  onChangeBeta: (b: number) => void;
  defaultDeadline: number;
  onChangeDeadline: (d: number) => void;
  onResetAllTraffic: () => Promise<void>;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  dark, glass, onToggleGlass,
  trafficConfigured,
  onToggleTheme,
  alpha,
  onChangeAlpha,
  beta,
  onChangeBeta,
  defaultDeadline,
  onChangeDeadline,
  onResetAllTraffic,
}) => {
  return (
    <div className="h-full overflow-y-auto thin-scroll p-4 lg:p-5 space-y-4 max-w-3xl">
      <div>
        <h1 className="text-lg font-bold text-slate-900 dark:text-white tracking-tight">Settings</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Configure appearance, academic routing parameters, and simulation resets.
        </p>
      </div>

      <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
        <div>
          <div className="text-sm font-semibold">Appearance Theme</div>
          <div className="text-xs text-slate-500">Persisted automatically in browser localStorage.</div>
        </div>
        <button
          onClick={onToggleTheme}
          className="flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 btn-press"
        >
          {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          {dark ? 'Switch to Light' : 'Switch to Dark'}
        </button>
      </div>

      <section className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold">Liquid Glass</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">Frosted panels and soft highlights in light and dark mode.</p>
        </div>
        <button className="glass-switch" role="switch" aria-checked={glass} aria-label="Liquid Glass" onClick={onToggleGlass}><span /></button>
      </section>

      <section className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2 text-xs leading-relaxed">
        <div className="flex justify-between items-center gap-2">
          <h2 className="font-semibold text-sm">Dispatch data sources</h2>
          <span className="source-info">{isPages ? 'GitHub Pages' : trafficConfigured ? 'TomTom key configured' : 'TomTom key missing'}</span>
        </div>
        <p>Live GPS tracks this browser while the page stays open. Use localhost or HTTPS and allow location. The route starts at a nearby Jammu junction.</p>
        {isPages ? (
          <p>Routing runs in this tab. Traffic is simulated. Reloading resets inventory, road changes and delivery history. Map providers receive tile requests for the area in view.</p>
        ) : <p>Live traffic sends up to six road locations to TomTom every 90 seconds. Roads without matches use the simulation. Provider charges may apply.</p>}
        {!isPages && !trafficConfigured && <p>Add <code>TOMTOM_API_KEY</code> to the project <code>.env</code> file, restart the backend and reload the page.</p>}
      </section>

      <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3 text-xs">
        <div className="text-sm font-semibold">Blood-Sensitive Cost Formula Parameters</div>
        <div className="font-mono text-[11px] px-3 py-2 rounded bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
          W = T + α × R + β × S &nbsp;&nbsp;(where R = km × roughness / 10)
        </div>
        <label className="block space-y-1">
          <div className="flex justify-between">
            <span>Roughness penalty α (cost-min per roughness-exposure km)</span>
            <span className="font-mono font-bold">{alpha.toFixed(1)}</span>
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
        <label className="block space-y-1">
          <div className="flex justify-between">
            <span>Speed breaker penalty β (cost-min per simulated speed breaker)</span>
            <span className="font-mono font-bold">{beta.toFixed(1)}</span>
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
        <label className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
          <span>Default delivery deadline (minutes)</span>
          <input
            type="number"
            min={5}
            max={120}
            value={defaultDeadline}
            onChange={(e) => onChangeDeadline(Math.max(5, Number(e.target.value) || 20))}
            className="w-20 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono font-semibold text-center"
          />
        </label>
      </div>

      <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
        <div>
          <div className="text-sm font-semibold">Reset Simulation State</div>
          <div className="text-xs text-slate-500">Restore default traffic scenario and remove all manual road closures.</div>
        </div>
        <button
          onClick={onResetAllTraffic}
          className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 dark:bg-red-600 text-white text-xs font-medium btn-press"
        >
          <RotateCcw className="w-3.5 h-3.5" /> Reset Traffic &amp; Roads
        </button>
      </div>

      <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 space-y-1">
        <div className="text-sm font-semibold text-slate-900 dark:text-white">Map Tile Providers &amp; Attribution</div>
        <p><strong>Standard Road Map:</strong> OpenStreetMap standard tiles (ODbL 1.0, free, no API key required).</p>
        <p><strong>Satellite Imagery:</strong> Esri World Imagery tiles (publicly accessible for academic viewing with attribution).</p>
        <p><strong>Hybrid Overlay:</strong> Esri World Transportation &amp; Boundaries reference labels over World Imagery.</p>
      </div>
    </div>
  );
};
