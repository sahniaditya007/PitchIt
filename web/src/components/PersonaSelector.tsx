import { Flame, LineChart, Rocket, ShieldAlert, Wrench } from 'lucide-react';
import type { PersonaId, PersonaSummary } from '../types';

interface Props {
  personas: PersonaSummary[];
  selectedId: PersonaId;
  onSelect: (id: PersonaId) => void;
}

const ICON_MAP: Record<PersonaId, typeof ShieldAlert> = {
  skeptical_seed_vc: ShieldAlert,
  unit_economics_hawk: LineChart,
  hype_contrarian: Flame,
  accelerator_partner: Rocket,
  operator_angel: Wrench,
};

const ACCENT_RING: Record<string, string> = {
  amber: 'border-amber-500/70 bg-amber-500/10 shadow-amber-500/10',
  emerald: 'border-emerald-500/70 bg-emerald-500/10 shadow-emerald-500/10',
  rose: 'border-rose-500/70 bg-rose-500/10 shadow-rose-500/10',
  orange: 'border-orange-500/70 bg-orange-500/10 shadow-orange-500/10',
  cyan: 'border-cyan-500/70 bg-cyan-500/10 shadow-cyan-500/10',
};

const ACCENT_BADGE: Record<string, string> = {
  amber: 'text-amber-300 bg-amber-500/15 border-amber-500/30',
  emerald: 'text-emerald-300 bg-emerald-500/15 border-emerald-500/30',
  rose: 'text-rose-300 bg-rose-500/15 border-rose-500/30',
  orange: 'text-orange-300 bg-orange-500/15 border-orange-500/30',
  cyan: 'text-cyan-300 bg-cyan-500/15 border-cyan-500/30',
};

export function PersonaSelector({ personas, selectedId, onSelect }: Props) {
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-5">
      {personas.map((persona) => {
        const Icon = ICON_MAP[persona.id] ?? ShieldAlert;
        const active = persona.id === selectedId;
        const activeClasses =
          ACCENT_RING[persona.accentColor] ?? ACCENT_RING.amber;
        const badgeClasses =
          ACCENT_BADGE[persona.accentColor] ?? ACCENT_BADGE.amber;

        return (
          <button
            key={persona.id}
            type="button"
            onClick={() => onSelect(persona.id)}
            className={`group flex flex-col justify-between rounded-xl border p-4 text-left transition-all ${
              active
                ? `${activeClasses} shadow-lg`
                : 'border-zinc-800/80 bg-zinc-900/50 hover:border-zinc-700 hover:bg-zinc-900'
            }`}
          >
            <div>
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <span
                  className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border ${
                    active
                      ? badgeClasses
                      : 'border-zinc-800 bg-zinc-800/70 text-zinc-400 group-hover:text-zinc-200'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                </span>
                {active && (
                  <span className="rounded-full bg-zinc-100 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-zinc-950">
                    Active
                  </span>
                )}
              </div>
              <h3 className="text-sm font-semibold text-zinc-100">
                {persona.name}
              </h3>
              <p className="mt-0.5 font-mono text-[11px] text-zinc-400">
                {persona.firmRole}
              </p>
              <p className="mt-2 text-xs leading-relaxed text-zinc-300/90">
                {persona.tagline}
              </p>
            </div>
            <div className="mt-3 flex flex-wrap gap-1">
              {persona.focusAreas.slice(0, 3).map((tag) => (
                <span
                  key={tag}
                  className="rounded bg-zinc-950/70 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400 border border-zinc-800"
                >
                  {tag}
                </span>
              ))}
            </div>
          </button>
        );
      })}
    </div>
  );
}
