import React from 'react';
import {
  Map,
  Cpu,
  BarChart3,
  Droplets,
  ShieldAlert,
  History,
  Info,
  Settings,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import type { NavTab } from '../types';

const NAV_ITEMS: { id: NavTab; label: string; icon: React.FC<{ className?: string }> }[] = [
  { id: 'dispatch', label: 'Dispatch Dashboard', icon: Map },
  { id: 'algorithm', label: 'Algorithm Lab', icon: Cpu },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'inventory', label: 'Blood Inventory', icon: Droplets },
  { id: 'resilience', label: 'Route Resilience', icon: ShieldAlert },
  { id: 'history', label: 'Delivery History', icon: History },
  { id: 'about', label: 'About Project', icon: Info },
  { id: 'settings', label: 'Settings', icon: Settings },
];

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  onSelectTab,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
}) => {
  const handleSelect = (id: NavTab) => {
    onSelectTab(id);
    onCloseMobile();
  };

  const navContent = (isCollapsed: boolean) => (
    <div className="nav-rail flex flex-col h-full bg-[#111c30] text-slate-300">
      {/* Navigation Links */}
      <nav className="flex-1 p-2 pt-4 space-y-1 overflow-y-auto thin-scroll">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => handleSelect(item.id)}
              title={isCollapsed ? item.label : undefined}
              aria-label={item.label}
              aria-current={active ? 'page' : undefined}
              className={`w-full flex items-center rounded-xl font-medium transition-colors btn-press ${isCollapsed
                ? 'flex-col py-2.5 gap-1 text-[10px]' : 'gap-3 p-3 text-[13px]'} ${active
                ? 'bg-red-600 text-white shadow-md shadow-red-950/30'
                : 'text-slate-300 hover:bg-white/10 hover:text-white'}`}
            >
              <Icon className="w-[18px] h-[18px] shrink-0" />
              <span>{isCollapsed ? ({
                dispatch: 'Dispatch', algorithm: 'Lab', analytics: 'Analytics', inventory: 'Stock',
                resilience: 'Resilience', history: 'History', about: 'About', settings: 'Settings',
              })[item.id] : item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Disclaimer & Collapse Footer */}
      <div className="p-2 border-t border-white/10 space-y-2">
        {!isCollapsed && (
          <div className="px-2 py-1.5 rounded-md bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 text-[10px] leading-relaxed text-slate-500 dark:text-slate-400">
            Academic simulation using real Jammu road data and simulated operational conditions. Not for clinical dispatch.
          </div>
        )}
        <button
          aria-label="Toggle sidebar"
          onClick={onToggleCollapse}
          className="hidden lg:flex w-full items-center justify-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-slate-300 hover:bg-white/10 transition-colors"
        >
          {isCollapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          {!isCollapsed && <span>Collapse</span>}
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Sidebar */}
      <aside className={`hidden lg:block shrink-0 transition-all duration-200 ${collapsed ? 'w-[86px]' : 'w-[218px]'}`}>
        {navContent(collapsed)}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-[1200] lg:hidden flex">
          <div className="w-[240px] h-full shadow-2xl">{navContent(false)}</div>
          <div className="flex-1 bg-slate-950/40" onClick={onCloseMobile} />
        </div>
      )}
    </>
  );
};
