import React, { useState, useRef, useEffect } from 'react';
import {
  MapPin,
  Sun,
  Moon,
  Settings,
  Menu,
  Presentation,
  ChevronDown,
  Droplet,
} from 'lucide-react';
import type { NavTab } from '../types';

export interface DemoScenarioItem {
  id: number;
  title: string;
  subtitle: string;
}

export const DEMO_SCENARIOS: DemoScenarioItem[] = [
  { id: 1, title: 'Normal Delivery (3 Routes)', subtitle: 'GMC → SDDM Channi Himmat' },
  { id: 2, title: 'Rush Hour: Fastest ≠ Shortest', subtitle: 'GMC → ASCOMS Sidhra (Evening Rush)' },
  { id: 3, title: 'Live Road Closure & Reroute', subtitle: 'Starts delivery & blocks upcoming road' },
  { id: 4, title: 'Blood-Sensitive Comparison', subtitle: 'Compares roughness & speed breakers' },
  { id: 5, title: 'Tight Emergency Deadline', subtitle: 'GMC → Sudan Heart Care (14 min)' },
  { id: 6, title: 'Critical Road Resilience', subtitle: 'Runs failure scan on ASCOMS route' },
  { id: 7, title: 'Unreachable Destination', subtitle: 'Blocks access edges around target' },
  { id: 8, title: 'Insufficient Blood Stock', subtitle: 'Attempts 12 units of AB- (5 avail)' },
];

interface TopBarProps {
  dataMode: string;
  dark: boolean;
  onToggleTheme: () => void;
  onOpenSettings: () => void;
  onOpenMobileMenu: () => void;
  onRunDemoScenario: (id: number) => void;
  nodeCount: number;
  edgeCount: number;
  blockedCount: number;
  onNavigate: (tab: NavTab) => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  dataMode,
  dark,
  onToggleTheme,
  onOpenSettings,
  onOpenMobileMenu,
  onRunDemoScenario,
  nodeCount,
  edgeCount,
  blockedCount,
  onNavigate,
}) => {
  const [demoOpen, setDemoOpen] = useState(false);
  const demoRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (demoRef.current && !demoRef.current.contains(e.target as Node)) setDemoOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  return (
    <header className="h-[60px] shrink-0 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-3 flex items-center justify-between gap-3 z-[500]">
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          onClick={onOpenMobileMenu}
          className="lg:hidden p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          aria-label="Open menu"
        >
          <Menu className="w-5 h-5" />
        </button>

        {/* Brand Mark */}
        <button
          onClick={() => onNavigate('dispatch')}
          className="flex items-center gap-2 shrink-0 text-left"
        >
          <span className="w-9 h-9 rounded-xl bg-red-600 shadow-md shadow-red-500/20 flex items-center justify-center text-white">
            <Droplet className="w-4 h-4 fill-white" />
          </span>
          <div className="leading-none">
            <div className="font-bold text-lg tracking-tight text-slate-900 dark:text-white">
              LifeLink
            </div>
            <div className="hidden sm:block text-[10px] text-slate-500 dark:text-slate-400">
              Blood delivery network
            </div>
          </div>
        </button>

        <div className="hidden md:flex items-center gap-1.5 ml-2 px-2 py-1 rounded-md bg-slate-100 dark:bg-slate-800 text-[11px] text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
          <MapPin className="w-3 h-3 text-red-600" />
          <span>Jammu, J&amp;K</span>
        </div>

        <div className="hidden xl:flex items-center gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
          <span>{nodeCount ? nodeCount.toLocaleString() : '—'} nodes</span>
          <span className="text-slate-300 dark:text-slate-700">|</span>
          <span>{edgeCount ? edgeCount.toLocaleString() : '—'} edges</span>
          {blockedCount > 0 && (
            <>
              <span className="text-slate-300 dark:text-slate-700">|</span>
              <span className="text-red-600 dark:text-red-400 font-semibold">{blockedCount} blocked</span>
            </>
          )}
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <span className="hidden md:inline-flex items-center gap-2 px-3 py-1 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
          <i className={dataMode === 'Simulation' ? 'w-2 h-2 rounded-full bg-amber-500' : 'w-2 h-2 rounded-full bg-teal-500'} /> {dataMode}
        </span>

        {/* Presentation Demo Mode Dropdown */}
        <div className="relative" ref={demoRef}>
          <button
            onClick={() => setDemoOpen((o) => !o)}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white dark:bg-red-600 dark:hover:bg-red-700 text-xs font-medium btn-press"
          >
            <Presentation className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Demo Mode</span>
            <ChevronDown className="w-3 h-3 opacity-75" />
          </button>

          {demoOpen && (
            <div className="absolute right-0 mt-1.5 w-[290px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl py-1.5 z-[1100]">
              <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                University Presentation Scenarios
              </div>
              {DEMO_SCENARIOS.map((sc) => (
                <button
                  key={sc.id}
                  onClick={() => {
                    setDemoOpen(false);
                    onRunDemoScenario(sc.id);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  <div className="text-xs font-medium text-slate-900 dark:text-slate-100">
                    {sc.id}. {sc.title}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">{sc.subtitle}</div>
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          onClick={onToggleTheme}
          title={dark ? 'Switch to light mode' : 'Switch to dark mode'}
          className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 btn-press"
          aria-label="Toggle theme"
        >
          {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>

        <button
          onClick={onOpenSettings}
          title="Settings"
          className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 btn-press"
          aria-label="Open settings"
        >
          <Settings className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
};
