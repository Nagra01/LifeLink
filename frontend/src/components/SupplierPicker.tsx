import { Droplets, LocateFixed } from 'lucide-react';
import { metres } from '../services/gps';
import type { BloodBank, BloodGroup, Hospital, InventorySnapshot } from '../types';

interface Props {
  bank: BloodBank;
  hospitals: Hospital[];
  recipient: Hospital;
  inventory: InventorySnapshot;
  supplierId: string;
  onChoose: (id: string) => void;
  group: BloodGroup;
  units: number;
  gps: boolean;
  disabled: boolean;
}

export function SupplierPicker({
  bank,
  hospitals,
  recipient,
  inventory,
  supplierId,
  onChoose,
  group,
  units,
  gps,
  disabled,
}: Props) {
  const locations = inventory.locations;
  const receiver = locations[recipient.id];
  const candidates = [bank, ...hospitals]
    .filter((h) => h.id !== recipient.id)
    .map((h) => ({
      id: h.id,
      name: 'short_name' in h ? h.short_name : h.name,
      available: locations[h.id].groups[group],
      distance: metres(h, recipient),
      linked: receiver.links.includes(h.id),
    }))
    .sort((a, b) => a.distance - b.distance);
  const eligible = candidates.filter((c) => c.available >= units);
  const closest = eligible[0];
  const current = locations[supplierId];
  return (
    <section className="supply-card space-y-2">
      <div className="flex items-center justify-between gap-1">
        <label className="inline-flex items-center gap-1.5 text-xs font-semibold" htmlFor="supplier">
          <Droplets size={15} className="text-red-500" /> Supply from
        </label>
        <span className="text-[11px] font-semibold tabular-nums">
          {eligible.length} with enough {group}
        </span>
      </div>
      <select
        id="supplier"
        value={supplierId}
        disabled={disabled}
        onChange={(e) => onChoose(e.target.value)}
        className="w-full px-2 py-1.5 border rounded-lg font-medium bg-white dark:bg-slate-800"
      >
        {candidates.map((c) => (
          <option key={c.id} value={c.id} disabled={c.available < units}>
            {c.id} · {c.available}u — {c.name}
            {c.linked ? ' (linked)' : ''}
          </option>
        ))}
      </select>
      <div className="flex items-center justify-between gap-1 text-[11px]">
        <span aria-live="polite">
          {current.role} · {current.groups[group]}u available
        </span>
        {closest && (
          <button
            type="button"
            className="nearest-action"
            disabled={disabled || closest.id === supplierId}
            onClick={() => onChoose(closest.id)}
            title="Closest stocked supplier by straight-line distance to the hospital"
          >
            <LocateFixed size={12} /> Nearest · {closest.id}
          </button>
        )}
      </div>
      <p className="text-[11px] leading-snug text-slate-600 dark:text-slate-300">
        {receiver.role} ·{' '}
        {receiver.links.length ? 'Suggested links ' + receiver.links.join(', ') : 'Any stocked supplier'}
        . {gps ? 'GPS starts after pickup.' : 'Nearest uses straight-line distance.'}
      </p>
    </section>
  );
}
