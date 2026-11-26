import { useState } from 'react';
import { Check, Copy, Download, Share2 } from 'lucide-react';
import type { DiligenceMemo, PersonaSummary } from '../types';

interface Props {
  memo: DiligenceMemo;
  persona: PersonaSummary | undefined;
  sessionCode: string;
}

export function ShareableScorecard({ memo, persona, sessionCode }: Props) {
  const [copied, setCopied] = useState(false);

  const verdictStyle =
    memo.verdict === 'Term Sheet / Accept'
      ? {
          badge: 'bg-emerald-500 text-zinc-950',
          border: 'border-emerald-500/50',
          glow: 'from-emerald-500/20 via-zinc-950 to-zinc-950',
          scoreColor: '#10b981',
        }
      : memo.verdict === 'Follow-Up Interview'
        ? {
            badge: 'bg-amber-400 text-zinc-950',
            border: 'border-amber-500/50',
            glow: 'from-amber-500/20 via-zinc-950 to-zinc-950',
            scoreColor: '#f59e0b',
          }
        : {
            badge: 'bg-rose-500 text-white',
            border: 'border-rose-500/50',
            glow: 'from-rose-500/20 via-zinc-950 to-zinc-950',
            scoreColor: '#f43f5e',
          };

  const handleCopyShareText = async () => {
    const topAcc = memo.recommendedFundingPath.accelerators[0]?.name ?? 'Bootstrap / Angels';
    const text = [
      `PITCHIT DILIGENCE VERDICT: ${memo.startupName}`,
      `Verdict: ${memo.verdict} (${memo.convictionScore}/100 Conviction)`,
      `Evaluated by: ${persona?.name ?? 'Investor AI'}`,
      `Funding Path: ${memo.recommendedFundingPath.primaryPath} (Top fit: ${topAcc})`,
      `"${memo.shareableTagline}"`,
    ].join('\n');

    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadCard = () => {
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 630;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#090B10';
    ctx.fillRect(0, 0, 1200, 630);

    ctx.strokeStyle = verdictStyle.scoreColor;
    ctx.lineWidth = 4;
    ctx.strokeRect(24, 24, 1152, 582);

    ctx.fillStyle = '#a1a1aa';
    ctx.font = 'bold 20px monospace';
    ctx.fillText(`PITCHIT DILIGENCE SCORECARD · #${sessionCode}`, 64, 80);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 52px sans-serif';
    ctx.fillText(memo.startupName.slice(0, 32), 64, 155);

    ctx.fillStyle = '#d4d4d8';
    ctx.font = '26px sans-serif';
    ctx.fillText(memo.oneLiner.slice(0, 74), 64, 205);

    ctx.fillStyle = verdictStyle.scoreColor;
    ctx.font = 'bold 116px monospace';
    ctx.fillText(`${memo.convictionScore}`, 64, 370);
    ctx.fillStyle = '#71717a';
    ctx.font = 'bold 34px monospace';
    ctx.fillText('/100 CONVICTION', 240, 355);

    ctx.fillStyle = verdictStyle.scoreColor;
    ctx.font = 'bold 32px monospace';
    ctx.fillText(`VERDICT: ${memo.verdict.toUpperCase()}`, 64, 440);

    ctx.fillStyle = '#e4e4e7';
    ctx.font = '24px sans-serif';
    ctx.fillText(memo.shareableTagline.slice(0, 82), 64, 505);

    ctx.fillStyle = '#71717a';
    ctx.font = '20px monospace';
    ctx.fillText(
      `Persona: ${persona?.name ?? 'Seed VC'} · Path: ${memo.recommendedFundingPath.primaryPath}`,
      64,
      565,
    );

    const link = document.createElement('a');
    link.download = `pitchit-scorecard-${sessionCode.toLowerCase()}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  };

  return (
    <div
      className={`rounded-2xl border ${verdictStyle.border} bg-gradient-to-br ${verdictStyle.glow} p-6 shadow-2xl`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-widest text-zinc-400">
          <Share2 className="h-3.5 w-3.5" />
          Shareable Verdict Card · #{sessionCode}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleCopyShareText}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900/90 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Copied!' : 'Copy Post'}
          </button>
          <button
            type="button"
            onClick={handleDownloadCard}
            className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-white"
          >
            <Download className="h-3.5 w-3.5" />
            Download PNG
          </button>
        </div>
      </div>

      <div className="mt-5 flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <span
            className={`inline-block rounded-full px-3 py-1 font-mono text-xs font-bold uppercase tracking-wider ${verdictStyle.badge}`}
          >
            {memo.verdict}
          </span>
          <h3 className="mt-3 text-2xl font-bold tracking-tight text-white">
            {memo.startupName}
          </h3>
          <p className="mt-1 text-sm text-zinc-300">{memo.oneLiner}</p>
          <p className="mt-3 font-mono text-xs text-zinc-400">
            &ldquo;{memo.shareableTagline}&rdquo;
          </p>
        </div>

        <div className="shrink-0 rounded-2xl border border-zinc-800 bg-zinc-950/90 px-6 py-4 text-center">
          <div
            className="font-mono text-5xl font-bold tabular-nums"
            style={{ color: verdictStyle.scoreColor }}
          >
            {memo.convictionScore}
          </div>
          <div className="mt-1 font-mono text-[10px] uppercase tracking-widest text-zinc-400">
            Conviction / 100
          </div>
        </div>
      </div>

      <div className="mt-5 grid grid-cols-1 gap-2 border-t border-zinc-800/80 pt-4 text-xs sm:grid-cols-3">
        <div>
          <span className="font-mono text-[10px] uppercase text-zinc-500">Evaluator</span>
          <p className="font-medium text-zinc-200">{persona?.name ?? 'Seed VC'}</p>
        </div>
        <div>
          <span className="font-mono text-[10px] uppercase text-zinc-500">Capital Path</span>
          <p className="font-medium text-zinc-200">{memo.recommendedFundingPath.primaryPath}</p>
        </div>
        <div>
          <span className="font-mono text-[10px] uppercase text-zinc-500">Top Program Match</span>
          <p className="font-medium text-zinc-200">
            {memo.recommendedFundingPath.accelerators[0]?.name ?? 'Operator Angels'}
          </p>
        </div>
      </div>
    </div>
  );
}
