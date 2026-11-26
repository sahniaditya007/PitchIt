import { Flame, LineChart, Rocket, ShieldAlert, Wrench } from 'lucide-react';
import type { PersonaId, PersonaSummary } from '../types';

interface Props {
  personas: PersonaSummary[];
  selectedId: PersonaId;
  onSelect: (id: PersonaId) => void;
  loading?: boolean;
}

const PERSONA_META: Record<
  PersonaId,
  {
    code: string;
    category: string;
    icon: typeof ShieldAlert;
    tagColor: string;
    tagStyle: string;
  }
> = {
  skeptical_seed_vc: {
    code: '01',
    category: 'Seed VC',
    icon: ShieldAlert,
    tagColor: '#6366f1',
    tagStyle: 'border-[#6366f1]/40 bg-[#6366f1]/10 text-[#a5b4fc]',
  },
  unit_economics_hawk: {
    code: '02',
    category: 'Margin VC',
    icon: LineChart,
    tagColor: '#27a644',
    tagStyle: 'border-[#27a644]/40 bg-[#27a644]/10 text-[#5cd879]',
  },
  hype_contrarian: {
    code: '03',
    category: 'Contrarian',
    icon: Flame,
    tagColor: '#eb5757',
    tagStyle: 'border-[#eb5757]/40 bg-[#eb5757]/10 text-[#f69393]',
  },
  accelerator_partner: {
    code: '04',
    category: 'Accelerator',
    icon: Rocket,
    tagColor: '#8b5cf6',
    tagStyle: 'border-[#8b5cf6]/40 bg-[#8b5cf6]/10 text-[#c4b5fd]',
  },
  operator_angel: {
    code: '05',
    category: 'Angel',
    icon: Wrench,
    tagColor: '#02b8cc',
    tagStyle: 'border-[#02b8cc]/40 bg-[#02b8cc]/10 text-[#5ce1f0]',
  },
};

export function PersonaSelector({
  personas,
  selectedId,
  onSelect,
  loading = false,
}: Props) {
  if (loading && personas.length === 0) {
    return (
      <div className="grid grid-cols-1 gap-2 md:grid-cols-2 lg:grid-cols-5">
        {Array.from({ length: 5 }).map((_, idx) => (
          <div
            key={idx}
            className="h-56 rounded-[12px] bg-[#0f1011] p-6 shadow-[inset_0_0_0_1px_#23252a] animate-pulse"
          >
            <div className="h-3 w-16 rounded-[4px] bg-[#161718]" />
            <div className="mt-4 h-4 w-32 rounded-[4px] bg-[#161718]" />
            <div className="mt-2 h-3 w-full rounded-[4px] bg-[#161718]" />
          </div>
        ))}
      </div>
    );
  }

  const activePersona = personas.find((p) => p.id === selectedId) ?? personas[0];

  return (
    <div className="space-y-2">
      <div
        role="radiogroup"
        aria-label="Evaluator persona"
        className="grid grid-cols-1 gap-2 md:grid-cols-2 lg:grid-cols-5"
      >
        {personas.map((persona) => {
          const meta = PERSONA_META[persona.id] ?? PERSONA_META.skeptical_seed_vc;
          const Icon = meta.icon;
          const active = persona.id === selectedId;

          return (
            <button
              key={persona.id}
              type="button"
              role="radio"
              aria-checked={active}
              data-persona-id={persona.id}
              onClick={() => onSelect(persona.id)}
              className={`group flex flex-col justify-between rounded-[12px] p-5 text-left transition-colors duration-150 ${
                active
                  ? 'bg-[#161718] shadow-[inset_0_0_0_1px_#d0d6e0]'
                  : 'bg-[#0f1011] shadow-[inset_0_0_0_1px_#23252a] hover:bg-[#141517] hover:shadow-[inset_0_0_0_1px_#383b3f]'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11px] tabular-nums text-[#8a8f98]">
                      {meta.code}
                    </span>
                    <span
                      className={`rounded-[4px] border px-1.5 py-0.5 text-[11px] font-[510] ${meta.tagStyle}`}
                    >
                      {meta.category}
                    </span>
                  </div>
                  <Icon
                    className="h-3.5 w-3.5 shrink-0 transition-colors"
                    style={{ color: active ? '#ffffff' : '#8a8f98' }}
                  />
                </div>

                <h3 className="mt-3 text-[15px] font-[510] tracking-[-0.011em] text-white">
                  {persona.name}
                </h3>
                <p className="mt-0.5 text-[12px] leading-snug text-[#8a8f98]">
                  {persona.firmRole}
                </p>

                <p className="mt-3 text-[13px] leading-relaxed text-[#d0d6e0]">
                  {persona.tagline}
                </p>
              </div>

              <div className="mt-4 space-y-3 border-t border-[#23252a] pt-3">
                <div className="flex flex-wrap gap-1.5">
                  {persona.focusAreas.slice(0, 3).map((tag) => (
                    <span
                      key={tag}
                      className="rounded-[4px] bg-[#08090a] px-1.5 py-0.5 text-[11px] text-[#8a8f98] shadow-[inset_0_0_0_1px_#23252a]"
                    >
                      {tag}
                    </span>
                  ))}
                </div>

                <div className="flex items-center justify-between">
                  {active ? (
                    <span className="inline-flex items-center gap-1.5 rounded-[4px] bg-[#23252a] px-2 py-0.5 text-[11px] font-[510] text-white">
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: meta.tagColor }}
                      />
                      Active desk
                    </span>
                  ) : (
                    <span className="text-[11px] font-[510] text-[#8a8f98] transition-colors group-hover:text-[#d0d6e0]">
                      Select desk →
                    </span>
                  )}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {activePersona && (
        <div className="flex flex-col gap-2 rounded-[12px] bg-[#0f1011] px-6 py-3.5 shadow-[inset_0_0_0_1px_#23252a] sm:flex-row sm:items-baseline sm:justify-between">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:gap-3">
            <span className="shrink-0 text-[12px] font-[510] text-[#8a8f98]">
              Opening prompt
            </span>
            <p className="text-[13px] leading-relaxed text-[#d0d6e0]">
              &ldquo;{activePersona.openingLine}&rdquo;
            </p>
          </div>
          <span className="shrink-0 text-[12px] font-[510] text-[#8a8f98]">
            {activePersona.name}
          </span>
        </div>
      )}
    </div>
  );
}
