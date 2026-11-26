import { Router } from 'express';
import crypto from 'node:crypto';
import { appendToolEventToSession } from '../db.js';
import {
  researchCompetitorsAndMarket,
  type CompetitorResearchArgs,
} from '../services/competitorResearch.js';
import {
  evaluateFundingAndAccelerators,
  type FundingMatchArgs,
} from '../services/fundingMatcher.js';
import { requireSpekoSignature } from '../utils/webhookAuth.js';

export const toolsRouter = Router();

interface SpekoToolEnvelope<T> {
  tool?: string;
  args?: T;
  idempotency_key?: string;
  session_id?: string;
  tool_call_id?: string;
}

/**
 * Speko live-call tool #1: research_competitors_and_market
 * Enforces fast response (<3.2s) to stay safely inside Speko's 4000ms tool read cap.
 */
toolsRouter.post(
  '/research-competitors',
  requireSpekoSignature('tool'),
  async (req, res) => {
    const body = (req.body ?? {}) as SpekoToolEnvelope<CompetitorResearchArgs>;
    const args = body.args ?? (req.body as CompetitorResearchArgs) ?? {};

    try {
      const result = await researchCompetitorsAndMarket(args);

      appendToolEventToSession(body.session_id, {
        id: body.tool_call_id ?? crypto.randomUUID(),
        tool: 'research_competitors_and_market',
        timestamp: new Date().toISOString(),
        args: args as Record<string, unknown>,
        resultSummary: result.spokenSummary,
        rawResult: result,
      });

      res.json({
        competitors: result.competitors,
        market_reality_check: result.marketRealityCheck,
        sharper_wedge_suggestion: result.sharperWedgeSuggestion,
        spoken_summary: result.spokenSummary,
        source: result.source,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Competitor lookup failed';
      res.status(500).json({ error: msg });
    }
  },
);

/**
 * Speko live-call tool #2: match_accelerators_and_angels
 * Evaluates stage, domain, geography, and traction to recommend concrete programs & angels.
 */
toolsRouter.post(
  '/match-funding',
  requireSpekoSignature('tool'),
  (req, res) => {
    const body = (req.body ?? {}) as SpekoToolEnvelope<FundingMatchArgs>;
    const args = body.args ?? (req.body as FundingMatchArgs) ?? {};

    const result = evaluateFundingAndAccelerators(args);

    appendToolEventToSession(body.session_id, {
      id: body.tool_call_id ?? crypto.randomUUID(),
      tool: 'match_accelerators_and_angels',
      timestamp: new Date().toISOString(),
      args: args as Record<string, unknown>,
      resultSummary: result.spokenCoachingSnippet,
      rawResult: result,
    });

    res.json({
      recommended_funding_strategy: result.recommendedFundingStrategy,
      readiness_summary: result.readinessSummary,
      accelerators: result.accelerators,
      angel_profiles: result.angelProfiles,
      spoken_coaching_snippet: result.spokenCoachingSnippet,
    });
  },
);
