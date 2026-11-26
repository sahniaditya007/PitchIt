import { useState } from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Compass,
  Crosshair,
  FileText,
  Landmark,
  Search,
  Volume2,
} from 'lucide-react';
import type { DiligenceSession, PersonaSummary } from '../types';
import { ShareableScorecard } from './ShareableScorecard';

interface Props {
  session: DiligenceSession;
  persona: PersonaSummary | undefined;
}

export function DiligenceMemoView({ session, persona }: Props) {
  const [checkedDays, setCheckedDays] = useState<Record<string, boolean>>({});
  const memo = session.memo;

  if (!memo) {
    return (
      <div className="rounded-[12px] bg-[#0f1011] p-8 text-center text-[14px] text-[#8a8f98] shadow-[inset_0_0_0_1px_#23252a]">
        Memo is still generating or unavailable for this session.
      </div>
    );
  }

  const toggleDay = (day: string) => {
    setCheckedDays((prev) => ({ ...prev, [day]: !prev[day] }));
  };

  const completedRoadmapCount = memo.sevenDayRoadmap.filter(
    (s) => checkedDays[s.day],
  ).length;

  return (
    <div className="animate-enter space-y-6">
      <ShareableScorecard
        memo={memo}
        persona={persona}
        sessionCode={session.sessionCode}
      />

      {/* 01 · Investment Committee Rationale + Recording */}
      <section className="rounded-[12px] bg-[#0f1011] p-6 shadow-[inset_0_0_0_1px_#23252a]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#23252a] pb-3">
          <h3 className="flex items-center gap-2 text-[14px] font-[510] text-white">
            <FileText className="h-4 w-4 text-[#8a8f98]" />
            <span>Investment Committee Rationale</span>
          </h3>
          <div className="flex flex-wrap items-center gap-3 font-mono text-[12px] text-[#8a8f98]">
            <span>Channel: {session.channel}</span>
            {session.durationSeconds !== null && (
              <span className="tabular-nums">
                Duration: {session.durationSeconds}s
              </span>
            )}
          </div>
        </div>
        <p className="mt-4 max-w-4xl text-[15px] leading-relaxed tracking-[-0.011em] text-[#d0d6e0]">
          {memo.verdictRationale}
        </p>

        {session.recordingUrl && (
          <div className="mt-5 flex items-center gap-3 rounded-[6px] bg-[#161718] p-3 shadow-[inset_0_0_0_1px_#23252a]">
            <Volume2 className="h-4 w-4 shrink-0 text-[#02b8cc]" />
            <audio controls src={session.recordingUrl} className="h-8 w-full" />
          </div>
        )}
      </section>

      {/* 02 · Real-World Alternatives + Target Customer & Risks */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-[12px] bg-[#0f1011] p-6 shadow-[inset_0_0_0_1px_#23252a] lg:col-span-6">
          <div className="border-b border-[#23252a] pb-3">
            <h3 className="flex items-center gap-2 text-[14px] font-[510] text-white">
              <Search className="h-4 w-4 text-[#02b8cc]" />
              <span>Real-World Alternatives Found</span>
            </h3>
          </div>
          <p className="mt-3 text-[13px] leading-relaxed text-[#d0d6e0]">
            {memo.differentiationAssessment}
          </p>

          <div className="mt-5 divide-y divide-[#23252a] border-t border-[#23252a]">
            {memo.competitorsFound.map((comp) => (
              <div key={comp.name} className="py-4 first:pt-4 last:pb-0">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-[14px] font-[510] text-white">
                    {comp.name}
                  </h4>
                  {comp.url && (
                    <a
                      href={comp.url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[12px] text-[#5ce1f0] underline decoration-[#02b8cc]/40 underline-offset-4 hover:text-white"
                    >
                      Source ↗
                    </a>
                  )}
                </div>
                <p className="mt-1.5 text-[13px] leading-relaxed text-[#8a8f98]">
                  {comp.summary}
                </p>
                <p className="mt-2.5 border-l border-[#383b3f] pl-3 text-[12px] leading-relaxed text-[#d0d6e0]">
                  <span className="font-[510] text-white">Gap: </span>
                  {comp.differentiationGap}
                </p>
              </div>
            ))}
          </div>
        </section>

        <div className="space-y-6 lg:col-span-6">
          <section className="rounded-[12px] bg-[#0f1011] p-6 shadow-[inset_0_0_0_1px_#23252a]">
            <div className="border-b border-[#23252a] pb-3">
              <h3 className="flex items-center gap-2 text-[14px] font-[510] text-white">
                <Crosshair className="h-4 w-4 text-[#27a644]" />
                <span>Target Customer Base &amp; Wedge</span>
              </h3>
            </div>
            <dl className="mt-4 divide-y divide-[#23252a] text-[13px]">
              <div className="pb-3.5">
                <dt className="text-[12px] text-[#8a8f98]">
                  Ideal First Customer
                </dt>
                <dd className="mt-1 leading-relaxed text-[#d0d6e0]">
                  {memo.targetCustomerAndWedge.idealFirstCustomer}
                </dd>
              </div>
              <div className="py-3.5">
                <dt className="text-[12px] text-[#8a8f98]">
                  Distribution Wedge
                </dt>
                <dd className="mt-1 leading-relaxed text-[#d0d6e0]">
                  {memo.targetCustomerAndWedge.distributionWedge}
                </dd>
              </div>
              <div className="pt-3.5">
                <dt className="text-[12px] text-[#8a8f98]">Why They Pay Now</dt>
                <dd className="mt-1 leading-relaxed text-[#d0d6e0]">
                  {memo.targetCustomerAndWedge.whyTheyPayNow}
                </dd>
              </div>
            </dl>
          </section>

          <section className="rounded-[12px] bg-[#0f1011] p-6 shadow-[inset_0_0_0_1px_#23252a]">
            <div className="border-b border-[#23252a] pb-3">
              <h3 className="flex items-center gap-2 text-[14px] font-[510] text-white">
                <AlertTriangle className="h-4 w-4 text-[#eb5757]" />
                <span>Risks &amp; Blind Spots Exposed</span>
              </h3>
            </div>
            <ul className="mt-4 space-y-3">
              {memo.risksAndBlindSpots.map((risk, idx) => (
                <li
                  key={idx}
                  className="flex items-start gap-3 text-[13px] leading-relaxed text-[#d0d6e0]"
                >
                  <span className="mt-0.5 shrink-0 font-mono text-[12px] tabular-nums text-[#eb5757]">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <span>{risk}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>

      {/* 03 · Recommended Funding & Accelerator Path */}
      <section className="rounded-[12px] bg-[#0f1011] p-6 shadow-[inset_0_0_0_1px_#23252a]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#23252a] pb-3">
          <h3 className="flex items-center gap-2 text-[14px] font-[510] text-white">
            <Landmark className="h-4 w-4 text-[#6366f1]" />
            <span>Recommended Funding &amp; Accelerator Path</span>
          </h3>
          <span className="rounded-[4px] border border-[#6366f1]/40 bg-[#6366f1]/15 px-2.5 py-0.5 text-[12px] font-[510] text-[#a5b4fc]">
            {memo.recommendedFundingPath.primaryPath}
          </span>
        </div>
        <p className="mt-4 max-w-4xl text-[14px] leading-relaxed text-[#d0d6e0]">
          {memo.recommendedFundingPath.summary}
        </p>

        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div>
            <h4 className="mb-3 flex items-center gap-1.5 text-[12px] font-[510] text-[#8a8f98]">
              <Award className="h-3.5 w-3.5 text-[#8b5cf6]" />
              Best-Fit Startup Accelerators
            </h4>
            <div className="divide-y divide-[#23252a] border-t border-[#23252a]">
              {memo.recommendedFundingPath.accelerators.map((acc) => (
                <div key={acc.name} className="py-4 first:pt-4 last:pb-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[14px] font-[510] text-white">
                      {acc.name}
                    </span>
                    <span className="rounded-[4px] border border-[#27a644]/40 bg-[#27a644]/10 px-2 py-0.5 font-mono text-[11px] tabular-nums text-[#5cd879]">
                      {acc.fitScore}% Fit
                    </span>
                  </div>
                  <div
                    aria-hidden="true"
                    className="mt-2 h-1 w-full overflow-hidden rounded-full bg-[#161718]"
                  >
                    <div
                      className="h-full bg-[#27a644]"
                      style={{
                        width: `${Math.min(100, Math.max(0, acc.fitScore))}%`,
                      }}
                    />
                  </div>
                  <p className="mt-2 font-mono text-[12px] text-[#d0d6e0]">
                    {acc.checkSizeOrTerms}
                  </p>
                  <p className="mt-2 text-[13px] leading-relaxed text-[#d0d6e0]">
                    <span className="font-[510] text-white">Angle: </span>
                    {acc.applicationAngle}
                  </p>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-[#f69393]">
                    <span className="font-[510] text-[#eb5757]">
                      Readiness gap:{' '}
                    </span>
                    {acc.readinessGap}
                  </p>
                </div>
              ))}
            </div>
          </div>

          <div>
            <h4 className="mb-3 flex items-center gap-1.5 text-[12px] font-[510] text-[#8a8f98]">
              <Compass className="h-3.5 w-3.5 text-[#02b8cc]" />
              Ideal Angel Investor Profiles
            </h4>
            <div className="divide-y divide-[#23252a] border-t border-[#23252a]">
              {memo.recommendedFundingPath.angelProfiles.map((angel) => (
                <div
                  key={angel.archetype}
                  className="py-4 first:pt-4 last:pb-0"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[14px] font-[510] text-white">
                      {angel.archetype}
                    </span>
                    <span className="font-mono text-[12px] text-[#5ce1f0]">
                      {angel.typicalCheck}
                    </span>
                  </div>
                  <p className="mt-2 text-[13px] leading-relaxed text-[#d0d6e0]">
                    <span className="font-[510] text-white">Looks for: </span>
                    {angel.whatTheyLookFor}
                  </p>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-[#8a8f98]">
                    <span className="font-[510] text-[#d0d6e0]">
                      How to reach:{' '}
                    </span>
                    {angel.recommendedPath}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 04 · Actionable 7-Day Validation Roadmap */}
      <section className="rounded-[12px] bg-[#0f1011] p-6 shadow-[inset_0_0_0_1px_#23252a]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#23252a] pb-3">
          <h3 className="flex items-center gap-2 text-[14px] font-[510] text-white">
            <CheckCircle2 className="h-4 w-4 text-[#27a644]" />
            <span>Actionable 7-Day Validation Roadmap</span>
          </h3>
          <span className="font-mono text-[12px] tabular-nums text-[#8a8f98]">
            {completedRoadmapCount}/{memo.sevenDayRoadmap.length} completed
          </span>
        </div>
        <div className="mt-4 grid grid-cols-1 gap-2 md:grid-cols-3">
          {memo.sevenDayRoadmap.map((step) => {
            const done = Boolean(checkedDays[step.day]);
            return (
              <button
                key={step.day}
                type="button"
                aria-pressed={done}
                onClick={() => toggleDay(step.day)}
                className={`flex flex-col justify-between rounded-[6px] p-4 text-left transition-colors ${
                  done
                    ? 'bg-[#27a644]/10 shadow-[inset_0_0_0_1px_rgba(39,166,68,0.5)]'
                    : 'bg-[#161718] shadow-[inset_0_0_0_1px_#23252a] hover:shadow-[inset_0_0_0_1px_#383b3f]'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[12px] text-[#d0d6e0]">
                      {step.day}
                    </span>
                    <span
                      aria-hidden="true"
                      className={`flex h-4 w-4 items-center justify-center rounded-[4px] border text-[10px] ${
                        done
                          ? 'border-[#27a644] bg-[#27a644] text-[#08090a]'
                          : 'border-[#383b3f]'
                      }`}
                    >
                      {done ? '✓' : ''}
                    </span>
                  </div>
                  <p className="mt-2.5 text-[13px] leading-relaxed text-[#d0d6e0]">
                    {step.action}
                  </p>
                </div>
                <p className="mt-3 border-t border-[#23252a] pt-2.5 text-[12px] text-[#5cd879]">
                  Goal: {step.successMetric}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {/* 05 · Call Transcript */}
      {session.transcript.length > 0 && (
        <section className="rounded-[12px] bg-[#0f1011] p-6 shadow-[inset_0_0_0_1px_#23252a]">
          <div className="mb-4 flex items-center justify-between border-b border-[#23252a] pb-3">
            <h3 className="text-[14px] font-[510] text-white">
              Call Transcript
            </h3>
            <span className="font-mono text-[12px] tabular-nums text-[#8a8f98]">
              {session.transcript.length}{' '}
              {session.transcript.length === 1 ? 'turn' : 'turns'}
            </span>
          </div>
          <div className="max-h-96 space-y-3 overflow-y-auto pr-2">
            {session.transcript.map((entry, idx) => {
              const isUser = entry.source === 'user';
              const isSystem = entry.source === 'system';

              return (
                <div
                  key={`${entry.id}-${idx}`}
                  className="border-l border-[#23252a] pl-3.5 py-1"
                >
                  <span
                    className={`inline-block rounded-[4px] px-1.5 py-0.5 text-[11px] font-[510] ${
                      isUser
                        ? 'bg-[#161718] text-[#d0d6e0]'
                        : isSystem
                          ? 'border border-[#02b8cc]/40 bg-[#02b8cc]/10 text-[#5ce1f0]'
                          : 'border border-[#6366f1]/40 bg-[#6366f1]/10 text-[#a5b4fc]'
                    }`}
                  >
                    {isUser
                      ? 'Founder'
                      : isSystem
                        ? 'System'
                        : persona?.name ?? 'Investor'}
                  </span>
                  <p
                    className={`mt-1.5 text-[13px] leading-relaxed ${
                      isUser
                        ? 'text-[#d0d6e0]'
                        : isSystem
                          ? 'text-[#8a8f98]'
                          : 'text-white'
                    }`}
                  >
                    {entry.text}
                  </p>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 06 · Speko Router Request/Attempt Invoice Audit Trail */}
      {session.routerTraces && session.routerTraces.length > 0 && (
        <section className="rounded-[12px] bg-[#0f1011] p-6 shadow-[inset_0_0_0_1px_#23252a]">
          <div className="mb-4 flex items-center justify-between border-b border-[#23252a] pb-3">
            <h3 className="text-[14px] font-[510] text-white">
              Speko Router Audit &amp; Invoice Trace
            </h3>
            <span className="font-mono text-[12px] tabular-nums text-[#8a8f98]">
              {session.routerTraces.length} calls
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left font-mono text-[12px]">
              <thead className="border-b border-[#23252a] text-[#8a8f98]">
                <tr>
                  <th className="py-2 pr-4 font-normal">Op</th>
                  <th className="py-2 pr-4 font-normal">Provider / Model</th>
                  <th className="py-2 pr-4 font-normal">Speko-Request-ID</th>
                  <th className="py-2 font-normal">Speko-Attempt-ID</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#23252a] text-[#d0d6e0]">
                {session.routerTraces.map((tr) => (
                  <tr key={tr.id}>
                    <td className="py-2.5 pr-4 uppercase text-[#5ce1f0]">
                      {tr.operation}
                    </td>
                    <td className="py-2.5 pr-4">
                      {tr.provider ?? 'auto'}{' '}
                      {tr.model ? `· ${tr.model}` : ''}
                    </td>
                    <td className="py-2.5 pr-4 text-[#8a8f98]">
                      {tr.requestId ?? '—'}
                    </td>
                    <td className="py-2.5 text-[#8a8f98]">
                      {tr.attemptId ?? '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
