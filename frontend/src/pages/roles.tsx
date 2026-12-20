import type { ReactNode } from 'react';
import { Gift, Heart, Truck, Users } from '../icons';
import type { Role } from '../types';

export const ROLE_OPTIONS: { id: Role; title: string; body: string; verify: string; icon: ReactNode }[] = [
  { id: 'DONOR', title: 'Donor', body: 'Give winter clothing you no longer need.', verify: 'Donors can start right after confirming their email.', icon: <Gift /> },
  { id: 'NGO', title: 'NGO', body: 'Request essentials for the communities you serve.', verify: 'NGOs submit registration details for AI-assisted checks and admin review.', icon: <Users /> },
  { id: 'INDIVIDUAL', title: 'Individual in need', body: 'Ask for warm clothing for yourself or your family. Always free.', verify: 'A WarmHug admin reviews every individual application privately.', icon: <Heart /> },
  { id: 'VOLUNTEER', title: 'Volunteer', body: 'Deliver donations from donors to recipients near you.', verify: 'Volunteers submit ID details and accept our delivery safety rules.', icon: <Truck /> },
];

export function RoleCards({ value, onChange, compact = false, disabled = false }: { value: Role; onChange: (r: Role) => void; compact?: boolean; disabled?: boolean }) {
  return (
    <div role="radiogroup" className={`grid gap-2.5 ${compact ? 'grid-cols-2' : 'sm:grid-cols-2'}`}>
      {ROLE_OPTIONS.map(r => {
        const active = value === r.id;
        return (
          <button key={r.id} type="button" role="radio" aria-checked={active} disabled={disabled} onClick={() => onChange(r.id)}
            className={`flex cursor-pointer items-start gap-3 rounded-2xl border p-3.5 text-left transition disabled:cursor-not-allowed disabled:opacity-60 ${active ? 'border-evergreen bg-evergreen text-snow shadow-lg' : 'border-white/90 bg-white/60 text-evergreen hover:bg-white/90'}`}>
            <span className={`mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl ${active ? 'bg-white/15 text-gold' : 'bg-ice text-pine'}`}>{r.icon}</span>
            <span>
              <span className="block text-sm font-semibold">{r.title}</span>
              {!compact && <span className={`mt-0.5 block text-xs ${active ? 'text-snow/80' : 'text-mist'}`}>{r.body}</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}
