import { useState } from 'react';
import { Check, Copy, Download, Share2 } from 'lucide-react';
import type { DiligenceMemo, PersonaSummary } from '../types';

interface Props {
  memo: DiligenceMemo;
  persona: PersonaSummary | undefined;
  sessionCode: string;
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

export function ShareableScorecard({ memo, persona, sessionCode }: Props) {
  const [copied, setCopied] = useState(false);

  const verdictStyle =
    memo.verdict === 'Term Sheet / Accept'
      ? {
          badge: 'border-[#27a644]/45 bg-[#27a644]/15 text-[#5cd879]',
          accentHex: '#27a644',
          scoreHex: '#5cd879',
        }
      : memo.verdict === 'Follow-Up Interview'
        ? {
            badge: 'border-[#6366f1]/45 bg-[#6366f1]/15 text-[#a5b4fc]',
            accentHex: '#6366f1',
            scoreHex: '#a5b4fc',
          }
        : {
            badge: 'border-[#eb5757]/45 bg-[#eb5757]/15 text-[#f69393]',
            accentHex: '#eb5757',
            scoreHex: '#f69393',
          };

  const handleCopyShareText = async () => {
    const topAcc =
      memo.recommendedFundingPath.accelerators[0]?.name ?? 'Bootstrap / Angels';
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

    // Linear Midnight Precision Instrument Canvas
    ctx.fillStyle = '#08090a';
    ctx.fillRect(0, 0, 1200, 630);

    // Carbon inner frame with 1px graphite hairline
    ctx.fillStyle = '#0f1011';
    ctx.fillRect(36, 36, 1128, 558);
    ctx.strokeStyle = '#23252a';
    ctx.lineWidth = 2;
    ctx.strokeRect(36, 36, 1128, 558);

    // Subtle top verdict hairline
    ctx.fillStyle = verdictStyle.accentHex;
    ctx.fillRect(36, 36, 1128, 4);

    // Session code & header
    ctx.fillStyle = '#8a8f98';
    ctx.font = '400 18px "JetBrains Mono", monospace';
    ctx.fillText(`PITCHIT INVESTMENT COMMITTEE  ·  #${sessionCode}`, 76, 92);

    // Verdict pill label
    ctx.fillStyle = verdictStyle.scoreHex;
    ctx.font = '500 20px "Inter", system-ui, sans-serif';
    ctx.fillText(memo.verdict.toUpperCase(), 76, 146);

    // Startup name (capped weight <= 590)
    ctx.fillStyle = '#ffffff';
    ctx.font = '500 48px "Inter", system-ui, sans-serif';
    ctx.fillText(memo.startupName.slice(0, 28), 76, 212);

    // Wrapped one-liner
    ctx.fillStyle = '#d0d6e0';
    ctx.font = '400 22px "Inter", system-ui, sans-serif';
    const oneLinerLines = wrapCanvasText(ctx, memo.oneLiner, 740, 2);
    oneLinerLines.forEach((line, idx) => {
      ctx.fillText(line, 76, 258 + idx * 32);
    });

    // Obsidian conviction readout box
    ctx.fillStyle = '#161718';
    ctx.fillRect(880, 128, 240, 190);
    ctx.strokeStyle = '#23252a';
    ctx.lineWidth = 2;
    ctx.strokeRect(880, 128, 240, 190);

    ctx.fillStyle = '#e4f222';
    ctx.font = '400 92px "JetBrains Mono", monospace';
    const scoreText = `${memo.convictionScore}`;
    const scoreWidth = ctx.measureText(scoreText).width;
    ctx.fillText(scoreText, 880 + (240 - scoreWidth) / 2, 242);

    ctx.fillStyle = '#8a8f98';
    ctx.font = '400 15px "JetBrains Mono", monospace';
    const labelText = 'CONVICTION / 100';
    const labelWidth = ctx.measureText(labelText).width;
    ctx.fillText(labelText, 880 + (240 - labelWidth) / 2, 288);

    // Tagline quote
    ctx.fillStyle = '#d0d6e0';
    ctx.font = '400 20px "Inter", system-ui, sans-serif';
    const tagLines = wrapCanvasText(ctx, `"${memo.shareableTagline}"`, 1040, 2);
    tagLines.forEach((line, idx) => {
      ctx.fillText(line, 76, 400 + idx * 30);
    });

    // Hairline divider
    ctx.strokeStyle = '#23252a';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(76, 504);
    ctx.lineTo(1124, 504);
    ctx.stroke();

    ctx.fillStyle = '#8a8f98';
    ctx.font = '400 16px "JetBrains Mono", monospace';
    ctx.fillText(
      `Evaluator: ${persona?.name ?? 'Seed VC'}   ·   Path: ${memo.recommendedFundingPath.primaryPath}   ·   Match: ${memo.recommendedFundingPath.accelerators[0]?.name ?? 'Operator Angels'}`,
      76,
      548,
    );

    const link = document.createElement('a');
    link.download = `pitchit-scorecard-${sessionCode.toLowerCase()}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  };

  return (
    <article
      aria-label="Shareable Verdict Scorecard"
      className="rounded-[12px] bg-[#0f1011] p-6 shadow-[inset_0_0_0_1px_#23252a]"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#23252a] pb-4">
        <div className="flex items-center gap-2 text-[12px] font-[510] text-[#8a8f98]">
          <Share2 className="h-3.5 w-3.5 text-[#d0d6e0]" />
          <span>PitchIt Investment Committee Verdict</span>
          <span className="font-mono text-[#d0d6e0]">#{sessionCode}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleCopyShareText}
            className="inline-flex h-9 items-center gap-1.5 rounded-[6px] border border-[#23252a] bg-[#161718] px-3 text-[13px] font-[510] text-[#d0d6e0] transition-colors hover:border-[#383b3f] hover:text-white"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-[#27a644]" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            {copied ? 'Copied' : 'Copy Post'}
          </button>
          <button
            type="button"
            onClick={handleDownloadCard}
            className="inline-flex h-9 items-center gap-1.5 rounded-[6px] bg-[#e4f222] px-4 text-[13px] font-[510] text-[#08090a] shadow-[inset_0_1px_0_rgba(255,255,255,0.4)] transition-colors hover:bg-[#ecf74f]"
          >
            <Download className="h-3.5 w-3.5" />
            Download PNG
          </button>
        </div>
      </div>

      <div className="mt-6 flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
        <div className="max-w-2xl">
          <span
            className={`inline-block rounded-[4px] border px-2.5 py-0.5 text-[12px] font-[510] ${verdictStyle.badge}`}
          >
            {memo.verdict}
          </span>
          <h2 className="mt-3 text-[28px] font-[510] leading-tight tracking-[-0.012em] text-white sm:text-[32px]">
            {memo.startupName}
          </h2>
          <p className="mt-1.5 text-[15px] leading-relaxed tracking-[-0.011em] text-[#d0d6e0]">
            {memo.oneLiner}
          </p>
          <blockquote className="mt-4 border-l border-[#383b3f] pl-3.5 text-[13px] leading-relaxed text-[#8a8f98]">
            &ldquo;{memo.shareableTagline}&rdquo;
          </blockquote>
        </div>

        <div className="shrink-0 rounded-[6px] bg-[#161718] px-6 py-5 text-center shadow-[inset_0_0_0_1px_#23252a] sm:min-w-[176px]">
          <div
            className="font-mono text-[44px] leading-none tabular-nums"
            style={{ color: verdictStyle.scoreHex }}
          >
            {memo.convictionScore}
          </div>
          <div className="mt-2 font-mono text-[11px] uppercase tracking-wider text-[#8a8f98]">
            Conviction / 100
          </div>
        </div>
      </div>

      <dl className="mt-6 grid grid-cols-1 gap-4 border-t border-[#23252a] pt-4 text-[13px] sm:grid-cols-3">
        <div>
          <dt className="text-[12px] text-[#8a8f98]">Evaluator</dt>
          <dd className="mt-0.5 font-[510] text-white">
            {persona?.name ?? 'Seed VC'}
          </dd>
        </div>
        <div>
          <dt className="text-[12px] text-[#8a8f98]">Capital Path</dt>
          <dd className="mt-0.5 font-[510] text-white">
            {memo.recommendedFundingPath.primaryPath}
          </dd>
        </div>
        <div>
          <dt className="text-[12px] text-[#8a8f98]">Top Program Match</dt>
          <dd className="mt-0.5 font-[510] text-white">
            {memo.recommendedFundingPath.accelerators[0]?.name ??
              'Operator Angels'}
          </dd>
        </div>
      </dl>
    </article>
  );
}
