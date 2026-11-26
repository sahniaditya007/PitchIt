import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { isSpekoConfigured } from '../config.js';
import {
  appendRouterTracesToSession,
  createSessionRecord,
  getSessionById,
  updateSessionRecord,
  type RouterTraceRecord,
  type ToolEventRecord,
  type TranscriptEntry,
} from '../db.js';
import { buildSessionSystemPrompt, getPersona } from '../personas.js';
import {
  checkSessionAccess,
  extractClientId,
  resolveOrCreateClientId,
} from '../utils/clientIdentity.js';
import { researchCompetitorsAndMarket } from '../services/competitorResearch.js';
import { evaluateFundingAndAccelerators } from '../services/fundingMatcher.js';
import {
  buildRoutingObject,
  routerFetchModels,
  routerGenerateResponse,
  routerSynthesizeSpeech,
  routerTranscribeAudio,
  type RouterFunctionTool,
  type RouterInputItem,
} from '../services/spekoRouter.js';

export const routerApiRouter = Router();

const ROUTER_TOOLS: RouterFunctionTool[] = [
  {
    name: 'research_competitors_and_market',
    description:
      'Look up real-world competitors, market reality, and sharper customer wedges for the startup pitch.',
    parameters: {
      type: 'object',
      required: ['idea_summary'],
      properties: {
        idea_summary: { type: 'string' },
        industry: { type: 'string' },
        target_customer: { type: 'string' },
        differentiation_claim: { type: 'string' },
      },
    },
  },
  {
    name: 'match_accelerators_and_angels',
    description:
      'Match founder stage, domain, geography, and traction to top startup accelerators and angel investor profiles.',
    parameters: {
      type: 'object',
      required: ['idea_summary'],
      properties: {
        idea_summary: { type: 'string' },
        stage: { type: 'string' },
        domain: { type: 'string' },
        geography: { type: 'string' },
        traction: { type: 'string' },
      },
    },
  },
];

const startSchema = z.object({
  personaId: z.string().optional(),
  ideaBrief: z.string().max(2000).optional().default(''),
  objective: z.enum(['balanced', 'quality', 'latency', 'cost']).optional().default('latency'),
});

const voiceTurnSchema = z.object({
  audioWavBase64: z.string().optional(),
  text: z.string().max(4000).optional(),
  objective: z.enum(['balanced', 'quality', 'latency', 'cost']).optional().default('latency'),
});

const speakSchema = z.object({
  text: z.string().min(1).max(2000),
  objective: z.enum(['balanced', 'quality', 'latency', 'cost']).optional().default('latency'),
});

/**
 * GET /api/router/models
 * Lists currently routable models from Speko Router (`GET /v1/models`).
 */
routerApiRouter.get('/router/models', async (_req, res) => {
  if (!isSpekoConfigured()) {
    res.status(503).json({ error: 'SPEKO_API_KEY is not configured.' });
    return;
  }
  try {
    const result = await routerFetchModels();
    res.json(result);
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Failed to fetch Router models',
    });
  }
});

/**
 * POST /api/sessions/router-start
 * Creates a Router-backed voice diligence session (`STT -> LLM + Tools -> TTS`)
 * and synthesizes the persona opening line via Speko Router TTS.
 */
routerApiRouter.post('/sessions/router-start', async (req, res) => {
  const parsed = startSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' });
    return;
  }
  if (!isSpekoConfigured()) {
    res.status(503).json({
      error: 'SPEKO_API_KEY is not configured. Add your key to .env to use Speko Router.',
    });
    return;
  }

  const persona = getPersona(parsed.data.personaId);
  const id = crypto.randomUUID();
  const sessionCode = crypto.randomBytes(3).toString('hex').toUpperCase();
  const ownerId = resolveOrCreateClientId(req, res);

  const openingEntry: TranscriptEntry = {
    id: crypto.randomUUID(),
    source: 'agent',
    text: persona.openingLine,
    timestamp: new Date().toISOString(),
  };

  createSessionRecord({
    id,
    sessionCode,
    ownerId,
    channel: 'router_voice',
    personaId: persona.id,
    ideaBrief: parsed.data.ideaBrief.trim(),
    status: 'in_diligence',
  });

  const traces: RouterTraceRecord[] = [];
  let audioWavBase64: string | null = null;

  try {
    const tts = await routerSynthesizeSpeech({
      text: persona.openingLine,
      language: 'en',
      routing: buildRoutingObject({
        mode: 'auto',
        objective: parsed.data.objective,
      }),
      sessionId: id,
    });
    traces.push(tts.trace);
    audioWavBase64 = Buffer.from(tts.wavBytes).toString('base64');
  } catch (err) {
    console.warn('[router-start] TTS synthesis warning:', err);
  }

  const updated = updateSessionRecord(id, {
    transcript: [openingEntry],
    routerTraces: traces,
  })!;

  res.status(201).json({
    session: updated,
    openingText: persona.openingLine,
    audioWavBase64,
    traces,
  });
});

/**
 * POST /api/sessions/:id/speak
 * Synthesizes any line via Speko Router POST /v1/tts/speech with Idempotency-Key
 * and logs Speko-Request-ID & Speko-Attempt-ID.
 */
routerApiRouter.post('/sessions/:id/speak', async (req, res) => {
  const access = checkSessionAccess(
    getSessionById(req.params.id),
    extractClientId(req),
  );
  if (!access.ok) {
    res.status(access.status).json({ error: access.error });
    return;
  }
  const session = access.session;
  if (!isSpekoConfigured()) {
    res.status(503).json({ error: 'SPEKO_API_KEY is not configured.' });
    return;
  }

  const parsed = speakSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid speak payload' });
    return;
  }

  try {
    const tts = await routerSynthesizeSpeech({
      text: parsed.data.text,
      language: 'en',
      routing: buildRoutingObject({
        mode: 'auto',
        objective: parsed.data.objective,
      }),
      sessionId: session.id,
    });
    const updated = appendRouterTracesToSession(session.id, [tts.trace]);
    res.json({
      audioWavBase64: Buffer.from(tts.wavBytes).toString('base64'),
      trace: tts.trace,
      session: updated,
    });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Router TTS synthesis failed',
    });
  }
});

/**
 * POST /api/sessions/:id/voice-turn
 * Full Router Audio Pipeline turn:
 * 1. (If audioWavBase64 provided) POST /v1/stt/transcriptions (multipart request+audio, Idempotency-Key)
 * 2. POST /v1/llm/responses with tools (executes research_competitors_and_market / match_accelerators_and_angels)
 * 3. POST /v1/tts/speech returning WAV audio
 * Persists transcript, tool events, and Speko-Request-ID / Speko-Attempt-ID trace headers.
 */
routerApiRouter.post('/sessions/:id/voice-turn', async (req, res) => {
  const access = checkSessionAccess(
    getSessionById(req.params.id),
    extractClientId(req),
  );
  if (!access.ok) {
    res.status(access.status).json({ error: access.error });
    return;
  }
  const session = access.session;
  if (!isSpekoConfigured()) {
    res.status(503).json({ error: 'SPEKO_API_KEY is not configured.' });
    return;
  }

  const parsed = voiceTurnSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid voice turn payload' });
    return;
  }

  const traces: RouterTraceRecord[] = [];
  const newToolEvents: ToolEventRecord[] = [];
  let userText = parsed.data.text?.trim() ?? '';

  try {
    if (parsed.data.audioWavBase64) {
      const wavBuffer = Buffer.from(parsed.data.audioWavBase64, 'base64');
      const stt = await routerTranscribeAudio({
        audioBytes: new Uint8Array(wavBuffer),
        language: 'en',
        keywords: ['YC', 'Techstars', 'SaaS', 'CAC', 'LTV', 'ARR', 'MRR'],
        routing: buildRoutingObject({
          mode: 'auto',
          objective: parsed.data.objective,
        }),
        sessionId: session.id,
      });
      traces.push(stt.trace);
      if (stt.text.trim()) {
        userText = stt.text.trim();
      }
    }

    if (!userText) {
      res.status(400).json({ error: 'No speech or text detected in turn.' });
      return;
    }

    const userEntry: TranscriptEntry = {
      id: crypto.randomUUID(),
      source: 'user',
      text: userText,
      timestamp: new Date().toISOString(),
    };

    const persona = getPersona(session.personaId);
    const history: RouterInputItem[] = [
      {
        type: 'message',
        role: 'system',
        content: [
          {
            type: 'text',
            text: buildSessionSystemPrompt(persona, session.ideaBrief),
          },
        ],
      },
      ...[...session.transcript, userEntry].map((t) => ({
        type: 'message' as const,
        role: (t.source === 'user' ? 'user' : 'assistant') as 'user' | 'assistant',
        content: [{ type: 'text' as const, text: t.text }],
      })),
    ];

    let llmRes = await routerGenerateResponse({
      input: history,
      tools: ROUTER_TOOLS,
      routing: buildRoutingObject({
        mode: 'auto',
        objective: parsed.data.objective,
      }),
      maxOutputTokens: 320,
      temperature: 0.4,
      sessionId: session.id,
    });
    traces.push(llmRes.trace);

    // Handle up to 2 tool-call hops on the Router responses loop
    let hops = 0;
    while (llmRes.stopReason === 'tool_call' && llmRes.toolCalls.length > 0 && hops < 2) {
      hops += 1;
      for (const tc of llmRes.toolCalls) {
        let parsedArgs: Record<string, unknown> = {};
        try {
          parsedArgs = JSON.parse(tc.arguments) as Record<string, unknown>;
        } catch {
          parsedArgs = {};
        }

        let toolResultObj: unknown;
        let resultSummary = '';

        if (tc.name === 'research_competitors_and_market') {
          const out = await researchCompetitorsAndMarket(parsedArgs);
          toolResultObj = out;
          resultSummary = out.spokenSummary;
        } else {
          const out = evaluateFundingAndAccelerators(parsedArgs);
          toolResultObj = out;
          resultSummary = out.spokenCoachingSnippet;
        }

        newToolEvents.push({
          id: tc.call_id || crypto.randomUUID(),
          tool: tc.name,
          timestamp: new Date().toISOString(),
          args: parsedArgs,
          resultSummary,
          rawResult: toolResultObj,
        });

        history.push({
          type: 'function_call',
          call_id: tc.call_id,
          name: tc.name,
          arguments: tc.arguments,
        });
        history.push({
          type: 'function_result',
          call_id: tc.call_id,
          result: JSON.stringify(toolResultObj),
        });
      }

      llmRes = await routerGenerateResponse({
        input: history,
        tools: ROUTER_TOOLS,
        routing: buildRoutingObject({
          mode: 'auto',
          objective: parsed.data.objective,
        }),
        maxOutputTokens: 320,
        temperature: 0.4,
        sessionId: session.id,
      });
      traces.push(llmRes.trace);
    }

    const agentText =
      llmRes.text ||
      'Give me concrete numbers—who is paying you today, and why won’t an incumbent copy this next quarter?';

    const agentEntry: TranscriptEntry = {
      id: crypto.randomUUID(),
      source: 'agent',
      text: agentText,
      timestamp: new Date().toISOString(),
    };

    let audioWavBase64: string | null = null;
    try {
      const tts = await routerSynthesizeSpeech({
        text: agentText,
        language: 'en',
        routing: buildRoutingObject({
          mode: 'auto',
          objective: parsed.data.objective,
        }),
        sessionId: session.id,
      });
      traces.push(tts.trace);
      audioWavBase64 = Buffer.from(tts.wavBytes).toString('base64');
    } catch (err) {
      console.warn('[voice-turn] TTS synthesis warning:', err);
    }

    const updated = updateSessionRecord(session.id, {
      status: 'in_diligence',
      transcript: [...session.transcript, userEntry, agentEntry],
      toolEvents: [...session.toolEvents, ...newToolEvents],
      routerTraces: [...session.routerTraces, ...traces],
    })!;

    res.json({
      session: updated,
      userText,
      agentText,
      audioWavBase64,
      traces,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Router voice turn failed';
    res.status(502).json({ error: msg, traces });
  }
});
