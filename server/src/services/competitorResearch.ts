import { config, isSpekoConfigured } from '../config.js';
import type { CompetitorFinding } from '../db.js';
import { buildRoutingObject, routerGenerateResponse } from './spekoRouter.js';

export interface CompetitorResearchArgs {
  idea_summary?: string;
  industry?: string;
  target_customer?: string;
  differentiation_claim?: string;
}

export interface CompetitorResearchOutput {
  competitors: CompetitorFinding[];
  marketRealityCheck: string;
  sharperWedgeSuggestion: string;
  spokenSummary: string;
  source: 'tavily' | 'serper' | 'duckduckgo' | 'speko_llm' | 'heuristic';
}

interface SearchSnippet {
  title: string;
  snippet: string;
  url?: string;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<globalThis.Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function searchWebSnippets(query: string): Promise<{
  snippets: SearchSnippet[];
  provider: 'tavily' | 'serper' | 'duckduckgo' | 'none';
}> {
  if (config.tavilyApiKey) {
    try {
      const resp = await fetchWithTimeout(
        'https://api.tavily.com/search',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            api_key: config.tavilyApiKey,
            query,
            search_depth: 'basic',
            max_results: 4,
          }),
        },
        1600,
      );
      if (resp.ok) {
        const data = (await resp.json()) as {
          results?: Array<{ title?: string; content?: string; url?: string }>;
        };
        const snippets = (data.results ?? [])
          .filter((r) => r.title && r.content)
          .slice(0, 4)
          .map((r) => ({
            title: r.title!,
            snippet: r.content!.slice(0, 220),
            url: r.url,
          }));
        if (snippets.length > 0) return { snippets, provider: 'tavily' };
      }
    } catch {
      // fall through within 3.2s live-call budget
    }
  }

  if (config.serperApiKey) {
    try {
      const resp = await fetchWithTimeout(
        'https://google.serper.dev/search',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-API-KEY': config.serperApiKey,
          },
          body: JSON.stringify({ q: query, num: 4 }),
        },
        1600,
      );
      if (resp.ok) {
        const data = (await resp.json()) as {
          organic?: Array<{ title?: string; snippet?: string; link?: string }>;
        };
        const snippets = (data.organic ?? [])
          .filter((r) => r.title && r.snippet)
          .slice(0, 4)
          .map((r) => ({
            title: r.title!,
            snippet: r.snippet!.slice(0, 220),
            url: r.link,
          }));
        if (snippets.length > 0) return { snippets, provider: 'serper' };
      }
    } catch {
      // fall through
    }
  }

  // Zero-key DuckDuckGo Instant Answer fallback (fast JSON endpoint)
  try {
    const ddgUrl = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`;
    const resp = await fetchWithTimeout(ddgUrl, { method: 'GET' }, 1200);
    if (resp.ok) {
      const data = (await resp.json()) as {
        AbstractText?: string;
        Heading?: string;
        AbstractURL?: string;
        RelatedTopics?: Array<{ Text?: string; FirstURL?: string }>;
      };
      const snippets: SearchSnippet[] = [];
      if (data.Heading && data.AbstractText) {
        snippets.push({
          title: data.Heading,
          snippet: data.AbstractText.slice(0, 220),
          url: data.AbstractURL,
        });
      }
      for (const topic of data.RelatedTopics ?? []) {
        if (topic.Text && snippets.length < 4) {
          const [titlePart] = topic.Text.split(' - ');
          snippets.push({
            title: (titlePart ?? topic.Text).slice(0, 60),
            snippet: topic.Text.slice(0, 220),
            url: topic.FirstURL,
          });
        }
      }
      if (snippets.length > 0) return { snippets, provider: 'duckduckgo' };
    }
  } catch {
    // fall through
  }

  return { snippets: [], provider: 'none' };
}

/**
 * Runs real-time competitor and market diligence strictly within Speko's
 * 4000ms webhook tool execution ceiling (hard internal budget ~3000ms).
 */
export async function researchCompetitorsAndMarket(
  args: CompetitorResearchArgs,
): Promise<CompetitorResearchOutput> {
  const idea = (args.idea_summary ?? '').trim() || 'startup software product';
  const industry = (args.industry ?? '').trim();
  const target = (args.target_customer ?? '').trim();
  const diff = (args.differentiation_claim ?? '').trim();

  const searchQuery = `${idea} ${industry} competitors alternatives software startups`;
  const searchRes = await searchWebSnippets(searchQuery);

  if (isSpekoConfigured()) {
    try {
      const abortCtrl = new AbortController();
      const timeout = setTimeout(() => abortCtrl.abort(), 1800);
      try {
        const prompt = `You are a live VC diligence research engine. Return ONLY valid JSON (no markdown) matching:
{
  "competitors": [{"name": "string", "summary": "1 sentence", "differentiationGap": "1 sentence"}],
  "marketRealityCheck": "1 crisp sentence on saturation/incumbent risk",
  "sharperWedgeSuggestion": "1 crisp sentence on a narrower buyer wedge"
}
Idea: ${idea}
Industry: ${industry || 'General'}
Target customer: ${target || 'Unknown'}
Claimed differentiation: ${diff || 'None stated'}
Live web snippets: ${JSON.stringify(searchRes.snippets)}
Give 2 to 3 real, well-known competitors or closest incumbent alternatives.`;

        const result = await routerGenerateResponse({
          routing: buildRoutingObject({ mode: 'auto', objective: 'latency' }),
          input: [
            {
              type: 'message',
              role: 'user',
              content: [{ type: 'text', text: prompt }],
            },
          ],
          temperature: 0.2,
          maxOutputTokens: 350,
          signal: abortCtrl.signal,
        });

        const cleaned = result.text.replace(/```json|```/g, '').trim();
        const parsed = JSON.parse(cleaned) as Partial<CompetitorResearchOutput>;
        if (Array.isArray(parsed.competitors) && parsed.competitors.length > 0) {
          const competitors = parsed.competitors.slice(0, 3).map((c, idx) => ({
            name: String(c.name ?? 'Incumbent Alternative'),
            summary: String(c.summary ?? ''),
            differentiationGap: String(c.differentiationGap ?? ''),
            url: searchRes.snippets[idx]?.url,
          }));
          const names = competitors.map((c) => c.name).join(' and ');
          return {
            competitors,
            marketRealityCheck:
              parsed.marketRealityCheck ??
              `Crowded space with established players like ${names}.`,
            sharperWedgeSuggestion:
              parsed.sharperWedgeSuggestion ??
              'Narrow down to one urgent vertical workflow where incumbents have high friction.',
            spokenSummary: `Live search surfaced ${names}. ${parsed.marketRealityCheck ?? ''} ${parsed.sharperWedgeSuggestion ?? ''}`.trim(),
            source:
              searchRes.provider !== 'none' ? searchRes.provider : 'speko_llm',
          };
        }
      } finally {
        clearTimeout(timeout);
      }
    } catch {
      // Fallback to deterministic synthesis below if Speko complete exceeds 1.8s
    }
  }

  if (searchRes.snippets.length > 0) {
    const competitors: CompetitorFinding[] = searchRes.snippets.slice(0, 3).map((s) => ({
      name: s.title,
      summary: s.snippet,
      differentiationGap: diff
        ? `Test whether "${diff}" creates real switching value vs ${s.title}.`
        : `Must prove 10x faster ROI or lower friction than ${s.title}.`,
      url: s.url,
    }));
    const names = competitors.map((c) => c.name).join(' and ');
    return {
      competitors,
      marketRealityCheck: `Active alternatives like ${names} already compete for budget here.`,
      sharperWedgeSuggestion: target
        ? `Narrow inside ${target} to the highest-pain urgent workflow.`
        : 'Pick one high-ACV niche segment rather than pitching broadly.',
      spokenSummary: `Live search found ${names} solving adjacent pieces of this. Ask how they beat them on distribution and switching cost.`,
      source: searchRes.provider === 'none' ? 'heuristic' : searchRes.provider,
    };
  }

  return buildDomainHeuristicCompetitors(idea, industry, target, diff);
}

function buildDomainHeuristicCompetitors(
  idea: string,
  industry: string,
  target: string,
  diff: string,
): CompetitorResearchOutput {
  const blob = `${idea} ${industry} ${target}`.toLowerCase();

  let competitors: CompetitorFinding[];
  if (/voice|phone|call|reception|clinic|dental|appointment/.test(blob)) {
    competitors = [
      {
        name: 'Bland AI / Vapi / Retell',
        summary: 'Developer voice-agent APIs and turnkey SMB AI phone receptionists.',
        differentiationGap: 'Generic horizontal voice infra lacks deep vertical EHR/CRM writeback.',
      },
      {
        name: 'Ruby / Smith.ai',
        summary: 'Hybrid human + AI virtual receptionist services with existing SMB trust.',
        differentiationGap: 'Higher per-minute pricing ($250-$900/mo) leaves room for automated vertical ROI.',
      },
    ];
  } else if (/meeting|notes|summary|zoom|slack|notion/.test(blob)) {
    competitors = [
      {
        name: 'Granola & Fathom',
        summary: 'Leading AI meeting notepads with zero-bot capture and CRM sync.',
        differentiationGap: 'Strong horizontal PMF—only vertical compliance or domain-specific execution wins.',
      },
      {
        name: 'Zoom AI Companion / Google Meet Gemini',
        summary: 'Bundled $0 native meeting summaries inside incumbents.',
        differentiationGap: 'Zero additional budget required from buyers.',
      },
    ];
  } else if (/freight|logistics|supply|warehouse|shipping|3pl/.test(blob)) {
    competitors = [
      {
        name: 'Loop Logistics / Project44',
        summary: 'Freight audit, visibility, and payment automation platforms.',
        differentiationGap: 'Built for enterprise shippers; mid-market 3PLs remain stuck in spreadsheets.',
      },
      {
        name: 'Manual BPO & Freight Brokers',
        summary: 'In-house coordinators and outsourced back-office teams handling claims via email.',
        differentiationGap: 'Slow turnaround and unrecovered leakage on small claims.',
      },
    ];
  } else if (/dev|code|api|testing|ci|security|infra/.test(blob)) {
    competitors = [
      {
        name: 'GitHub Copilot / Cursor / Devin',
        summary: 'AI-native developer workflows embedded directly in IDE and PR pipelines.',
        differentiationGap: 'General-purpose coding assistants miss org-specific runtime telemetry.',
      },
      {
        name: 'Snyk / Datadog',
        summary: 'Incumbent observability and security suites bundling AI triage.',
        differentiationGap: 'High seat cost and alert fatigue create room for autonomous remediation.',
      },
    ];
  } else {
    competitors = [
      {
        name: 'Incumbent SaaS Suites & Vertical Agencies',
        summary: 'Existing workflow software plus manual agencies or spreadsheets currently doing the job.',
        differentiationGap: diff || 'Must beat "do nothing / keep using Excel + email" by 10x on speed or cost.',
      },
      {
        name: 'OpenAI / Anthropic Native Workflows',
        summary: 'Teams hacking together ChatGPT Team, Claude Projects, or Zapier automations in-house.',
        differentiationGap: 'Requires proprietary system-of-record integration and domain accountability.',
      },
    ];
  }

  const names = competitors.map((c) => c.name).join(' and ');
  return {
    competitors,
    marketRealityCheck: `Buyers already compare this against ${names} and internal spreadsheets.`,
    sharperWedgeSuggestion: target
      ? `Focus strictly on ${target} with a measurable ROI hook in week one.`
      : 'Pick one narrow ICP with urgent budget pain instead of a horizontal launch.',
    spokenSummary: `Closest alternatives are ${names}. Challenge the founder on why buyers switch from those today.`,
    source: 'heuristic',
  };
}
