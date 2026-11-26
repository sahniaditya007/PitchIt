import { Router } from 'express';
import crypto from 'node:crypto';
import { SpekoApiError } from '@spekoai/sdk';
import { z } from 'zod';
import { config, isSpekoConfigured } from '../config.js';
import {
  createSessionRecord,
  getSessionByCode,
  getSessionById,
  listRecentSessions,
  updateSessionRecord,
  type TranscriptEntry,
} from '../db.js';
import { buildSessionSystemPrompt, getPersona, listPersonas } from '../personas.js';
import { generateDiligenceMemo } from '../services/memoGenerator.js';
import { createBrowserCascadeSession, getSpekoClient } from '../spekoClient.js';
import {
  checkPublicTunnelReachability,
  validatePublicBaseUrlFormat,
} from '../utils/tunnelHealth.js';

export const sessionsRouter = Router();

function generateSessionCode(): string {
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

const prepareSchema = z.object({
  personaId: z.string().optional(),
  ideaBrief: z.string().max(2000).optional().default(''),
  callerPhone: z.string().max(32).optional(),
});

const outboundSchema = z.object({
  to: z
    .string()
    .trim()
    .regex(
      /^\+[1-9]\d{6,14}$/,
      'Phone number must be in E.164 format, e.g. +919876543210 or +14155551234',
    ),
  personaId: z.string().optional(),
  ideaBrief: z.string().max(2000).optional().default(''),
});

const browserSchema = z.object({
  personaId: z.string().optional(),
  ideaBrief: z.string().max(2000).optional().default(''),
});

const clientTranscriptSchema = z.object({
  transcript: z.array(
    z.object({
      id: z.string().optional(),
      source: z.enum(['user', 'agent', 'system']),
      text: z.string(),
    }),
  ),
  finalize: z.boolean().optional().default(false),
  durationSeconds: z.number().int().nonnegative().optional(),
});

sessionsRouter.get('/config', (_req, res) => {
  res.json({
    hotlinePhoneNumber: config.spekoPhoneNumber || null,
    spekoConfigured: isSpekoConfigured(),
    agentConfigured: Boolean(config.spekoAgentId),
    personas: listPersonas().map((p) => ({
      id: p.id,
      name: p.name,
      firmRole: p.firmRole,
      tagline: p.tagline,
      focusAreas: p.focusAreas,
      accentColor: p.accentColor,
      openingLine: p.openingLine,
    })),
  });
});

sessionsRouter.get('/sessions', (_req, res) => {
  res.json({ sessions: listRecentSessions(25) });
});

sessionsRouter.get('/sessions/:id', (req, res) => {
  const session =
    getSessionById(req.params.id) ?? getSessionByCode(req.params.id);
  if (!session) {
    res.status(404).json({ error: 'Diligence session not found' });
    return;
  }
  res.json({ session });
});

/**
 * Prepare a session code & optional caller phone binding before dialing the inbound Speko number.
 */
sessionsRouter.post('/sessions/prepare', (req, res) => {
  const parsed = prepareSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' });
    return;
  }

  const persona = getPersona(parsed.data.personaId);
  const callerPhone = parsed.data.callerPhone?.trim() || null;

  const session = createSessionRecord({
    id: crypto.randomUUID(),
    sessionCode: generateSessionCode(),
    channel: 'phone_inbound',
    personaId: persona.id,
    ideaBrief: parsed.data.ideaBrief.trim(),
    callerPhone,
    status: 'prepared',
  });

  res.status(201).json({
    session,
    hotlinePhoneNumber: config.spekoPhoneNumber || null,
  });
});

/**
 * Mint a live browser voice session via POST /v1/sessions (mode='cascade').
 * Only short-lived transport credentials are returned to the browser.
 */
sessionsRouter.post('/sessions/browser', async (req, res) => {
  const parsed = browserSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' });
    return;
  }

  if (!isSpekoConfigured()) {
    res.status(503).json({
      error:
        'SPEKO_API_KEY is not configured on the backend. Add your key to .env to launch live voice sessions, or explore the seeded memos below.',
    });
    return;
  }

  const persona = getPersona(parsed.data.personaId);
  const localId = crypto.randomUUID();
  const sessionCode = generateSessionCode();
  const ideaBrief = parsed.data.ideaBrief.trim();

  const record = createSessionRecord({
    id: localId,
    sessionCode,
    channel: 'browser',
    personaId: persona.id,
    ideaBrief,
    status: 'ringing',
  });

  try {
    const creds = await createBrowserCascadeSession({
      agentId: config.spekoAgentId || undefined,
      systemPrompt: buildSessionSystemPrompt(persona, ideaBrief),
      firstMessage: persona.openingLine,
      voice: persona.voice,
      webhookTags: { app: 'pitchit', persona: persona.id },
      metadata: {
        pitchitSessionId: localId,
        personaId: persona.id,
        sessionCode,
        ideaBrief,
      },
    });

    const updated = updateSessionRecord(localId, {
      spekoSessionId: creds.sessionId,
      status: 'in_diligence',
    })!;

    res.status(201).json({
      session: updated,
      credentials: {
        sessionId: creds.sessionId,
        transport: creds.transport,
        transportToken: creds.transportToken,
        transportUrl: creds.transportUrl,
      },
    });
  } catch (err) {
    updateSessionRecord(localId, { status: 'failed' });
    const msg = err instanceof Error ? err.message : 'Failed to start browser session';
    res.status(502).json({ error: msg });
  }
});

/**
 * Trigger an outbound PSTN call to the founder's phone via speko.voice.dial().
 */
sessionsRouter.post('/sessions/outbound', async (req, res) => {
  const parsed = outboundSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' });
    return;
  }

  if (!isSpekoConfigured()) {
    res.status(503).json({
      error: 'SPEKO_API_KEY is not configured on the backend.',
    });
    return;
  }

  const persona = getPersona(parsed.data.personaId);
  const localId = crypto.randomUUID();
  const sessionCode = generateSessionCode();
  const ideaBrief = parsed.data.ideaBrief.trim();

  const tunnelFmt = validatePublicBaseUrlFormat(config.publicBaseUrl);
  if (!tunnelFmt.valid) {
    console.warn(`[sessions/outbound] ${tunnelFmt.detail}`);
  }

  createSessionRecord({
    id: localId,
    sessionCode,
    channel: 'phone_outbound',
    personaId: persona.id,
    ideaBrief,
    callerPhone: parsed.data.to,
    status: 'ringing',
  });

  try {
    const speko = getSpekoClient();
    const dialResult = await speko.voice.dial({
      to: parsed.data.to,
      ...(config.spekoPhoneNumber ? { from: config.spekoPhoneNumber } : {}),
      ...(config.spekoAgentId
        ? { agentId: config.spekoAgentId }
        : { intent: { language: 'en-US', optimizeFor: 'latency' } }),
      systemPrompt: buildSessionSystemPrompt(persona, ideaBrief),
      firstMessage: persona.openingLine,
      voice: persona.voice,
      webhookTags: { app: 'pitchit', persona: persona.id },
      metadata: {
        pitchitSessionId: localId,
        personaId: persona.id,
        sessionCode,
        ideaBrief,
      },
    });

    const updated = updateSessionRecord(localId, {
      spekoSessionId: dialResult.sessionId,
      status: 'ringing',
    })!;

    res.status(201).json({
      session: updated,
      dial: {
        sessionId: dialResult.sessionId,
        status: dialResult.status,
      },
    });
  } catch (err) {
    updateSessionRecord(localId, { status: 'failed' });

    if (err instanceof SpekoApiError) {
      const details = `${err.code} ${err.message}`.toLowerCase();
      let guidance = '';
      if (/pre_call|webhook|enotfound|econnrefused|unreachable|timed out/.test(details)) {
        const probe = await checkPublicTunnelReachability(config.publicBaseUrl, 1500);
        guidance = probe.ok
          ? ` Confirm your Speko agent webhook points to ${config.publicBaseUrl}/api/webhooks/speko by running \`npm run setup:agent\`.`
          : ` ${probe.detail}`;
      } else if (/country|international|geo|destination|region|permission|allowed/.test(details)) {
        guidance =
          ' Check that international/outbound dialing to this country is enabled on your Speko workspace.';
      } else if (/verified|trial|credit|balance|insufficient|fund/.test(details)) {
        guidance =
          ' Trial accounts may restrict outbound calls to verified numbers or require topped-up credits.';
      } else if (/from|caller.?id|phone.?number/.test(details)) {
        guidance =
          ' Verify SPEKO_PHONE_NUMBER / SPEKO_PHONE_NUMBER_ID in .env matches an active Speko caller ID.';
      }

      const httpStatus = err.status >= 400 && err.status < 500 ? err.status : 502;
      res.status(httpStatus).json({
        error: `${err.message}${err.code ? ` (${err.code})` : ''}.${guidance}`.replace(/\.\./g, '.'),
        code: err.code,
      });
      return;
    }

    const msg = err instanceof Error ? err.message : 'Outbound call failed';
    res.status(502).json({ error: msg });
  }
});

/**
 * Accepts live/final transcript turns from the browser client and optionally triggers memo generation
 * when the user ends a browser session (instant UX even before webhook delivery arrives).
 */
sessionsRouter.post('/sessions/:id/client-transcript', async (req, res) => {
  const session = getSessionById(req.params.id);
  if (!session) {
    res.status(404).json({ error: 'Session not found' });
    return;
  }

  const parsed = clientTranscriptSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid transcript payload' });
    return;
  }

  const mapped: TranscriptEntry[] = parsed.data.transcript
    .filter((t) => t.text.trim().length > 0)
    .map((t, idx) => ({
      id: t.id ?? `client-${idx}`,
      source: t.source,
      text: t.text,
    }));

  const updated = updateSessionRecord(session.id, {
    transcript: mapped.length > 0 ? mapped : session.transcript,
    durationSeconds: parsed.data.durationSeconds ?? session.durationSeconds,
    status: parsed.data.finalize ? 'generating_memo' : session.status,
  })!;

  if (parsed.data.finalize) {
    const memo = await generateDiligenceMemo(updated);
    const completed = updateSessionRecord(updated.id, {
      status: 'completed',
      memo,
    })!;
    res.json({ session: completed });
    return;
  }

  res.json({ session: updated });
});

/**
 * Polling fallback: fetches call status, transcript, and report from Speko API
 * (`speko.calls.get`) and generates the Diligence Memo if the call has ended.
 */
sessionsRouter.post('/sessions/:id/sync', async (req, res) => {
  const session = getSessionById(req.params.id);
  if (!session) {
    res.status(404).json({ error: 'Session not found' });
    return;
  }
  if (!session.spekoSessionId || !isSpekoConfigured()) {
    res.json({ session });
    return;
  }

  try {
    const speko = getSpekoClient();
    const detail = (await speko.calls.get(session.spekoSessionId)) as unknown as Record<
      string,
      unknown
    >;

    const rawStatus = String(detail.status ?? '').toLowerCase();
    const report = (detail.report ?? null) as Record<string, unknown> | null;
    const rawEntries =
      (
        (detail.transcript as { entries?: Array<Record<string, unknown>> })?.entries ??
        (report?.transcript as { entries?: Array<Record<string, unknown>> })?.entries ??
        []
      );

    const transcript: TranscriptEntry[] = rawEntries
      .filter((e) => typeof e.text === 'string' && e.text.trim().length > 0)
      .map((e, i) => ({
        id: String(e.id ?? `sync-${i}`),
        source:
          e.source === 'user' || e.source === 'agent' || e.source === 'system'
            ? e.source
            : 'agent',
        text: String(e.text),
      }));

    let nextStatus = session.status;
    if (rawStatus === 'active' || rawStatus === 'in_progress') {
      nextStatus = 'in_diligence';
    } else if (rawStatus === 'ended') {
      nextStatus = session.memo ? 'completed' : 'generating_memo';
    } else if (rawStatus === 'failed') {
      nextStatus = 'failed';
    }

    const updated = updateSessionRecord(session.id, {
      status: nextStatus,
      durationSeconds:
        typeof detail.duration_seconds === 'number'
          ? detail.duration_seconds
          : session.durationSeconds,
      spekoSummary:
        typeof report?.summary === 'string' ? report.summary : session.spekoSummary,
      spekoOutcome:
        typeof report?.outcome === 'string' ? report.outcome : session.spekoOutcome,
      transcript: transcript.length > 0 ? transcript : session.transcript,
    })!;

    if ((rawStatus === 'ended' || report) && !updated.memo) {
      const customData =
        (report?.custom_data as Record<string, unknown> | undefined) ?? null;
      const memo = await generateDiligenceMemo(updated, customData);
      const completed = updateSessionRecord(updated.id, {
        status: 'completed',
        memo,
      })!;
      res.json({ session: completed });
      return;
    }

    res.json({ session: updated });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Sync failed';
    res.status(502).json({ error: msg, session });
  }
});
