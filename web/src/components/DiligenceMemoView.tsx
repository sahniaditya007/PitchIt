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
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-8 text-center text-sm text-zinc-400">
        Memo is still generating or unavailable for this session.
      </div>
    );
  }

  const toggleDay = (day: string) => {
    setCheckedDays((prev) => ({ ...prev, [day]: !prev[day] }));
  };

  return (
    <div className="space-y-6">
      {/* Shareable Social Verdict Card */}
      <ShareableScorecard
        memo={memo}
        persona={persona}
        sessionCode={session.sessionCode}
      />

      {/* Rationale + Recording */}
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-wider text-zinc-400">
            <FileText className="h-4 w-4 text-amber-400" />
            Investment Committee Rationale
          </div>
          <div className="flex items-center gap-3 font-mono text-[11px] text-zinc-400">
            <span>Channel: {session.channel}</span>
            {session.durationSeconds !== null && (
              <span>Duration: {session.durationSeconds}s</span>
            )}
          </div>
        </div>
        <p className="mt-3 text-sm leading-relaxed text-zinc-200">
          {memo.verdictRationale}
        </p>

        {session.recordingUrl && (
          <div className="mt-4 flex items-center gap-3 rounded-xl border border-zinc-800 bg-zinc-950 p-3">
            <Volume2 className="h-4 w-4 shrink-0 text-amber-400" />
            <audio controls src={session.recordingUrl} className="h-8 w-full" />
          </div>
        )}
      </div>

      {/* Real-World Alternatives + Target Customer & Wedge */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-6">
          <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-wider text-zinc-400">
            <Search className="h-4 w-4 text-cyan-400" />
            Real-World Alternatives Found
          </div>
          <p className="mt-2 text-xs text-zinc-400 leading-relaxed">
            {memo.differentiationAssessment}
          </p>
          <div className="mt-4 space-y-3">
            {memo.competitorsFound.map((comp) => (
              <div
                key={comp.name}
                className="rounded-xl border border-zinc-800 bg-zinc-950/80 p-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-zinc-100">
                    {comp.name}
                  </span>
                  {comp.url && (
                    <a
                      href={comp.url}
                      target="_blank"
                      rel="noreferrer"
                      className="font-mono text-[11px] text-cyan-400 hover:underline"
                    >
                      Source ↗
                    </a>
                  )}
                </div>
                <p className="mt-1 text-xs text-zinc-400">{comp.summary}</p>
                <p className="mt-2 rounded bg-zinc-900 px-2.5 py-1.5 text-[11px] text-amber-200/90 border border-zinc-800">
                  <span className="font-semibold text-amber-400">Gap: </span>
                  {comp.differentiationGap}
                </p>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-6">
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-6">
            <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-wider text-zinc-400">
              <Crosshair className="h-4 w-4 text-emerald-400" />
              Target Customer Base &amp; Wedge
            </div>
            <dl className="mt-4 space-y-3 text-xs">
              <div className="rounded-xl border border-zinc-800 bg-zinc-950/80 p-3">
                <dt className="font-mono text-[10px] uppercase text-zinc-500">
                  Ideal First Customer
                </dt>
                <dd className="mt-1 text-zinc-200 leading-relaxed">
                  {memo.targetCustomerAndWedge.idealFirstCustomer}
                </dd>
              </div>
              <div className="rounded-xl border border-zinc-800 bg-zinc-950/80 p-3">
                <dt className="font-mono text-[10px] uppercase text-zinc-500">
                  Distribution Wedge
                </dt>
                <dd className="mt-1 text-zinc-200 leading-relaxed">
                  {memo.targetCustomerAndWedge.distributionWedge}
                </dd>
              </div>
              <div className="rounded-xl border border-zinc-800 bg-zinc-950/80 p-3">
                <dt className="font-mono text-[10px] uppercase text-zinc-500">
                  Why They Pay Now
                </dt>
                <dd className="mt-1 text-zinc-200 leading-relaxed">
                  {memo.targetCustomerAndWedge.whyTheyPayNow}
                </dd>
              </div>
            </dl>
          </div>

          <div className="rounded-2xl border border-rose-500/20 bg-rose-950/10 p-6">
            <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-wider text-rose-300">
              <AlertTriangle className="h-4 w-4 text-rose-400" />
              Biggest Risks &amp; Blind Spots Exposed
            </div>
            <ul className="mt-3 space-y-2">
              {memo.risksAndBlindSpots.map((risk, idx) => (
                <li
                  key={idx}
                  className="flex items-start gap-2.5 text-xs leading-relaxed text-zinc-200"
                >
                  <span className="mt-0.5 font-mono text-[11px] font-bold text-rose-400">
                    0{idx + 1}
                  </span>
                  <span>{risk}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      {/* Recommended Funding & Accelerator Path */}
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-wider text-zinc-400">
            <Landmark className="h-4 w-4 text-amber-400" />
            Recommended Funding &amp; Accelerator Path
          </div>
          <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-3 py-0.5 font-mono text-xs font-semibold text-amber-300">
            {memo.recommendedFundingPath.primaryPath}
          </span>
        </div>
        <p className="mt-2.5 text-sm text-zinc-300 leading-relaxed">
          {memo.recommendedFundingPath.summary}
        </p>

        <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Accelerators */}
          <div className="space-y-3">
            <h4 className="flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-zinc-400">
              <Award className="h-3.5 w-3.5 text-amber-400" />
              Best-Fit Startup Accelerators
            </h4>
            {memo.recommendedFundingPath.accelerators.map((acc) => (
              <div
                key={acc.name}
                className="rounded-xl border border-zinc-800 bg-zinc-950/90 p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-white">
                    {acc.name}
                  </span>
                  <span className="rounded bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-300 border border-emerald-500/30">
                    {acc.fitScore}% Fit
                  </span>
                </div>
                <p className="mt-1 font-mono text-[11px] text-amber-300">
                  {acc.checkSizeOrTerms}
                </p>
                <p className="mt-2 text-xs text-zinc-300">
                  <span className="font-semibold text-zinc-100">Angle: </span>
                  {acc.applicationAngle}
                </p>
                <p className="mt-1.5 text-xs text-rose-200/90">
                  <span className="font-semibold text-rose-400">Readiness Gap: </span>
                  {acc.readinessGap}
                </p>
              </div>
            ))}
          </div>

          {/* Angel Profiles */}
          <div className="space-y-3">
            <h4 className="flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-zinc-400">
              <Compass className="h-3.5 w-3.5 text-cyan-400" />
              Ideal Angel Investor Profiles
            </h4>
            {memo.recommendedFundingPath.angelProfiles.map((angel) => (
              <div
                key={angel.archetype}
                className="rounded-xl border border-zinc-800 bg-zinc-950/90 p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-white">
                    {angel.archetype}
                  </span>
                  <span className="font-mono text-[11px] text-cyan-300">
                    {angel.typicalCheck}
                  </span>
                </div>
                <p className="mt-2 text-xs text-zinc-300">
                  <span className="font-semibold text-zinc-100">Looks for: </span>
                  {angel.whatTheyLookFor}
                </p>
                <p className="mt-1.5 text-xs text-zinc-400">
                  <span className="font-semibold text-zinc-200">How to reach: </span>
                  {angel.recommendedPath}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 7-Day Validation Roadmap */}
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-6">
        <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-wider text-zinc-400">
          <CheckCircle2 className="h-4 w-4 text-emerald-400" />
          Actionable 7-Day Validation Roadmap
        </div>
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
          {memo.sevenDayRoadmap.map((step) => {
            const done = Boolean(checkedDays[step.day]);
            return (
              <button
                key={step.day}
                type="button"
                onClick={() => toggleDay(step.day)}
                className={`rounded-xl border p-4 text-left transition ${
                  done
                    ? 'border-emerald-500/50 bg-emerald-500/10'
                    : 'border-zinc-800 bg-zinc-950/80 hover:border-zinc-700'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-bold text-amber-300">
                    {step.day}
                  </span>
                  <span
                    className={`h-4 w-4 rounded border flex items-center justify-center text-[10px] ${
                      done
                        ? 'border-emerald-400 bg-emerald-500 text-zinc-950 font-bold'
                        : 'border-zinc-700'
                    }`}
                  >
                    {done ? '✓' : ''}
                  </span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-zinc-200">
                  {step.action}
                </p>
                <p className="mt-2 font-mono text-[11px] text-emerald-300/90">
                  Goal: {step.successMetric}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Call Transcript */}
      {session.transcript.length > 0 && (
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-6">
          <div className="mb-3 font-mono text-xs uppercase tracking-wider text-zinc-400">
            Call Transcript ({session.transcript.length} turns)
          </div>
          <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
            {session.transcript.map((entry, idx) => (
              <div
                key={`${entry.id}-${idx}`}
                className={`rounded-xl border p-3 text-xs leading-relaxed ${
                  entry.source === 'user'
                    ? 'border-zinc-800 bg-zinc-950 text-zinc-100'
                    : 'border-amber-500/20 bg-amber-500/5 text-amber-100'
                }`}
              >
                <span className="mr-2 font-mono text-[10px] font-semibold uppercase text-zinc-400">
                  {entry.source === 'user' ? 'Founder' : persona?.name ?? 'Investor'}
                </span>
                {entry.text}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Speko Router Request/Attempt Invoice Audit Trail */}
      {session.routerTraces && session.routerTraces.length > 0 && (
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-6">
          <div className="mb-3 font-mono text-xs uppercase tracking-wider text-zinc-400">
            Speko Router Audit &amp; Invoice Trace ({session.routerTraces.length} calls)
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left font-mono text-[11px]">
              <thead className="border-b border-zinc-800 text-zinc-500">
                <tr>
                  <th className="py-2 pr-3">Op</th>
                  <th className="py-2 pr-3">Provider / Model</th>
                  <th className="py-2 pr-3">Speko-Request-ID</th>
                  <th className="py-2">Speko-Attempt-ID</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60 text-zinc-300">
                {session.routerTraces.map((tr) => (
                  <tr key={tr.id}>
                    <td className="py-2 pr-3 uppercase text-cyan-400">{tr.operation}</td>
                    <td className="py-2 pr-3">
                      {tr.provider ?? 'auto'} {tr.model ? `· ${tr.model}` : ''}
                    </td>
                    <td className="py-2 pr-3 text-zinc-400">{tr.requestId ?? '—'}</td>
                    <td className="py-2 text-zinc-400">{tr.attemptId ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
