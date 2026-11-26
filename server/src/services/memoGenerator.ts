import { isSpekoConfigured } from '../config.js';
import {
  appendRouterTracesToSession,
  type DiligenceMemo,
  type DiligenceSession,
  type TranscriptEntry,
  type VerdictType,
} from '../db.js';
import { getPersona } from '../personas.js';
import { researchCompetitorsAndMarket } from './competitorResearch.js';
import { evaluateFundingAndAccelerators } from './fundingMatcher.js';
import { buildRoutingObject, routerGenerateResponse } from './spekoRouter.js';

function formatTranscriptForPrompt(entries: TranscriptEntry[]): string {
  if (entries.length === 0) return '(No transcript lines captured)';
  return entries
    .map((e) => `${e.source === 'user' ? 'FOUNDER' : 'INVESTOR'}: ${e.text}`)
    .join('\n');
}

export async function generateDiligenceMemo(
  session: DiligenceSession,
  customData?: Record<string, unknown> | null,
): Promise<DiligenceMemo> {
  const persona = getPersona(session.personaId);
  const transcriptText = formatTranscriptForPrompt(session.transcript);
  const toolHistory = session.toolEvents
    .map((ev) => `[${ev.tool}] args=${JSON.stringify(ev.args)} result=${ev.resultSummary}`)
    .join('\n');

  // Ensure we always have competitor & funding baselines even if tools weren't invoked on a short call
  const fallbackCompetitors = await researchCompetitorsAndMarket({
    idea_summary: session.ideaBrief || session.spekoSummary || transcriptText.slice(0, 240),
  });
  const fallbackFunding = evaluateFundingAndAccelerators({
    idea_summary: session.ideaBrief || session.spekoSummary || transcriptText.slice(0, 240),
    traction: transcriptText.slice(0, 400),
  });

  if (isSpekoConfigured() && session.transcript.length > 0) {
    try {
      const prompt = `You are a Principal VC & Accelerator Investment Committee writer.
Analyze this live voice diligence call conducted by persona "${persona.name}" (${persona.firmRole}).

SUBMITTED IDEA BRIEF: ${session.ideaBrief || 'Cold call (extracted live)'}
SPEKO POST-CALL SUMMARY: ${session.spekoSummary || 'N/A'}
SPEKO OUTCOME: ${session.spekoOutcome || 'N/A'}
SPEKO CUSTOM EXTRACTION DATA: ${JSON.stringify(customData ?? {})}
LIVE TOOL CALLS RUN DURING CALL:
${toolHistory || '(None recorded)'}

FULL CALL TRANSCRIPT:
${transcriptText}

Return ONLY valid JSON (no markdown fences) matching this exact schema:
{
  "startupName": "Short inferred product/startup name",
  "oneLiner": "Crisp 1-sentence description",
  "verdict": "Term Sheet / Accept" | "Follow-Up Interview" | "Hard Pass",
  "convictionScore": integer 0-100,
  "verdictRationale": "2 sharp sentences explaining the score and verdict",
  "competitorsFound": [
    { "name": "string", "summary": "string", "differentiationGap": "string" }
  ],
  "differentiationAssessment": "1-2 sentences on moat & differentiation",
  "recommendedFundingPath": {
    "primaryPath": "Bootstrap First" | "Target Angels" | "Apply to Accelerator" | "Pre-Seed VC",
    "summary": "2 sentences on best capital/program path",
    "accelerators": [
      {
        "name": "string",
        "fitScore": integer 0-100,
        "checkSizeOrTerms": "string",
        "applicationAngle": "string",
        "readinessGap": "string"
      }
    ],
    "angelProfiles": [
      {
        "archetype": "string",
        "typicalCheck": "string",
        "whatTheyLookFor": "string",
        "recommendedPath": "string"
      }
    ]
  },
  "targetCustomerAndWedge": {
    "idealFirstCustomer": "Specific ICP",
    "distributionWedge": "Concrete wedge to win first 10-20 users",
    "whyTheyPayNow": "Urgency trigger"
  },
  "risksAndBlindSpots": ["string", "string", "string"],
  "sevenDayRoadmap": [
    { "day": "Day 1-2", "action": "string", "successMetric": "string" },
    { "day": "Day 3-4", "action": "string", "successMetric": "string" },
    { "day": "Day 5-7", "action": "string", "successMetric": "string" }
  ],
  "shareableTagline": "Punchy <120 char social verdict quote"
}`;

      const res = await routerGenerateResponse({
        routing: buildRoutingObject({ mode: 'auto', objective: 'quality' }),
        input: [
          {
            type: 'message',
            role: 'user',
            content: [{ type: 'text', text: prompt }],
          },
        ],
        temperature: 0.25,
        maxOutputTokens: 1400,
        sessionId: session.id,
      });
      appendRouterTracesToSession(session.id, [res.trace]);

      const cleaned = res.text.replace(/```json|```/g, '').trim();
      const parsed = JSON.parse(cleaned) as Partial<DiligenceMemo>;
      if (parsed.verdict && typeof parsed.convictionScore === 'number') {
        return {
          startupName: parsed.startupName || 'Venture Pitch',
          oneLiner: parsed.oneLiner || session.ideaBrief || 'Live Hotline Pitch',
          verdict: normalizeVerdict(parsed.verdict),
          convictionScore: Math.max(0, Math.min(100, Math.round(parsed.convictionScore))),
          verdictRationale:
            parsed.verdictRationale ||
            session.spekoSummary ||
            'Diligence evaluation completed based on call transcript.',
          competitorsFound:
            Array.isArray(parsed.competitorsFound) && parsed.competitorsFound.length > 0
              ? parsed.competitorsFound
              : fallbackCompetitors.competitors,
          differentiationAssessment:
            parsed.differentiationAssessment || fallbackCompetitors.marketRealityCheck,
          recommendedFundingPath: {
            primaryPath: parsed.recommendedFundingPath?.primaryPath ?? 'Apply to Accelerator',
            summary:
              parsed.recommendedFundingPath?.summary ??
              fallbackFunding.recommendedFundingStrategy,
            accelerators:
              parsed.recommendedFundingPath?.accelerators?.length
                ? parsed.recommendedFundingPath.accelerators
                : fallbackFunding.accelerators,
            angelProfiles:
              parsed.recommendedFundingPath?.angelProfiles?.length
                ? parsed.recommendedFundingPath.angelProfiles
                : fallbackFunding.angelProfiles,
          },
          targetCustomerAndWedge: {
            idealFirstCustomer:
              parsed.targetCustomerAndWedge?.idealFirstCustomer ??
              'Narrow high-pain vertical buyer segment',
            distributionWedge:
              parsed.targetCustomerAndWedge?.distributionWedge ??
              fallbackCompetitors.sharperWedgeSuggestion,
            whyTheyPayNow:
              parsed.targetCustomerAndWedge?.whyTheyPayNow ??
              'Immediate labor or revenue leakage recovery',
          },
          risksAndBlindSpots:
            Array.isArray(parsed.risksAndBlindSpots) && parsed.risksAndBlindSpots.length > 0
              ? parsed.risksAndBlindSpots
              : [
                  'Distribution wedge needs sharper validation with 10 paying prospects.',
                  'Incumbent bundling risk if core workflow lacks proprietary data lock-in.',
                ],
          sevenDayRoadmap:
            Array.isArray(parsed.sevenDayRoadmap) && parsed.sevenDayRoadmap.length > 0
              ? parsed.sevenDayRoadmap
              : buildDefaultRoadmap(),
          shareableTagline:
            parsed.shareableTagline ||
            `${Math.round(parsed.convictionScore)}/100 · ${parsed.verdict} — ${persona.name} Review`,
          generatedBy: 'speko_llm',
        };
      }
    } catch (err) {
      console.warn('[memoGenerator] Speko LLM synthesis fell back to deterministic memo:', err);
    }
  }

  return buildHeuristicMemo(session, customData, fallbackCompetitors, fallbackFunding);
}

function normalizeVerdict(raw: unknown): VerdictType {
  const s = String(raw ?? '').toLowerCase();
  if (s.includes('term') || s.includes('accept')) return 'Term Sheet / Accept';
  if (s.includes('hard') || s.includes('pass') || s.includes('reject')) return 'Hard Pass';
  return 'Follow-Up Interview';
}

function buildDefaultRoadmap() {
  return [
    {
      day: 'Day 1-2',
      action: 'Run 10 direct customer discovery calls with target buyers (no pitching, only workflow pain).',
      successMetric: 'At least 4 confirm weekly hair-on-fire pain',
    },
    {
      day: 'Day 3-4',
      action: 'Ship a concierge or clickable MVP focused on the single sharpest wedge.',
      successMetric: 'First external user completes end-to-end task',
    },
    {
      day: 'Day 5-7',
      action: 'Ask 3 qualified prospects for a paid pilot LOI or upfront deposit.',
      successMetric: '1+ paid pilot or pre-order closed',
    },
  ];
}

function buildHeuristicMemo(
  session: DiligenceSession,
  customData: Record<string, unknown> | null | undefined,
  competitorRes: Awaited<ReturnType<typeof researchCompetitorsAndMarket>>,
  fundingRes: ReturnType<typeof evaluateFundingAndAccelerators>,
): DiligenceMemo {
  const persona = getPersona(session.personaId);
  const userText = session.transcript
    .filter((t) => t.source === 'user')
    .map((t) => t.text)
    .join(' ');
  const combined = `${session.ideaBrief} ${userText}`.toLowerCase();

  let score = 56;
  if (/mrr|arr|revenue|paying|pilot|customers|\$\d+/.test(combined)) score += 18;
  if (/weekly|growth|retention|waitlist|loi/.test(combined)) score += 8;
  if (userText.length > 220) score += 6;
  if (/everyone|no competitors|guaranteed/.test(combined)) score -= 12;
  if (session.transcript.length === 0 && !session.ideaBrief) score = 35;
  score = Math.max(20, Math.min(92, score));

  let verdict: VerdictType = 'Follow-Up Interview';
  if (customData?.verdict) {
    verdict = normalizeVerdict(customData.verdict);
  } else if (session.spekoOutcome === 'term_sheet_accept' || score >= 78) {
    verdict = 'Term Sheet / Accept';
  } else if (session.spekoOutcome === 'hard_pass' || score < 45) {
    verdict = 'Hard Pass';
  }

  const extractedComp = session.toolEvents.find(
    (e) => e.tool === 'research_competitors_and_market',
  )?.rawResult as { competitors?: DiligenceMemo['competitorsFound'] } | undefined;

  const extractedFund = session.toolEvents.find(
    (e) => e.tool === 'match_accelerators_and_angels',
  )?.rawResult as
    | {
        accelerators?: DiligenceMemo['recommendedFundingPath']['accelerators'];
        angelProfiles?: DiligenceMemo['recommendedFundingPath']['angelProfiles'];
      }
    | undefined;

  const primaryPath: DiligenceMemo['recommendedFundingPath']['primaryPath'] =
    score >= 76
      ? 'Apply to Accelerator'
      : score >= 58
        ? 'Target Angels'
        : 'Bootstrap First';

  return {
    startupName:
      (typeof customData?.startup_name === 'string' && customData.startup_name) ||
      `Pitch #${session.sessionCode}`,
    oneLiner:
      session.ideaBrief ||
      session.spekoSummary ||
      userText.slice(0, 140) ||
      'Live inbound pitch diligence call.',
    verdict,
    convictionScore: score,
    verdictRationale:
      session.spekoSummary ||
      `${persona.name} stress-tested the pitch (${session.transcript.length} turns recorded). ${fundingRes.readinessSummary}`,
    competitorsFound: extractedComp?.competitors?.length
      ? extractedComp.competitors
      : competitorRes.competitors,
    differentiationAssessment: competitorRes.marketRealityCheck,
    recommendedFundingPath: {
      primaryPath,
      summary: fundingRes.recommendedFundingStrategy,
      accelerators: extractedFund?.accelerators?.length
        ? extractedFund.accelerators
        : fundingRes.accelerators,
      angelProfiles: extractedFund?.angelProfiles?.length
        ? extractedFund.angelProfiles
        : fundingRes.angelProfiles,
    },
    targetCustomerAndWedge: {
      idealFirstCustomer:
        (typeof customData?.target_customer === 'string' && customData.target_customer) ||
        'Narrow vertical early-adopter segment with urgent workflow pain.',
      distributionWedge: competitorRes.sharperWedgeSuggestion,
      whyTheyPayNow: 'Direct cost savings or revenue capture without multi-month IT setup.',
    },
    risksAndBlindSpots: [
      'Quantify unit economics (CAC payback and gross margin after LLM/ops costs).',
      'Prove switching urgency against existing incumbent workarounds.',
      'Validate repeatable acquisition channel before scaling spend.',
    ],
    sevenDayRoadmap: buildDefaultRoadmap(),
    shareableTagline: `${score}/100 Conviction · ${verdict} — Stress-tested by ${persona.name}`,
    generatedBy: 'heuristic_fallback',
  };
}
