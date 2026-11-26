import { Router } from 'express';
import crypto from 'node:crypto';
import {
  createSessionRecord,
  findLatestPreparedSessionForPhone,
  getSessionByCode,
  getSessionById,
  getSessionBySpekoId,
  updateSessionRecord,
  type CallStatus,
  type DiligenceSession,
  type TranscriptEntry,
} from '../db.js';
import { buildSessionSystemPrompt, getPersona } from '../personas.js';
import { generateDiligenceMemo } from '../services/memoGenerator.js';
import { requireSpekoSignature } from '../utils/webhookAuth.js';

export const webhooksRouter = Router();

function generateCode(): string {
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

function mapTranscriptEntries(raw: unknown): TranscriptEntry[] {
  const entries =
    (raw as { entries?: Array<Record<string, unknown>> })?.entries ??
    (Array.isArray(raw) ? (raw as Array<Record<string, unknown>>) : []);

  return entries
    .filter((e) => typeof e.text === 'string' && e.text.trim().length > 0)
    .map((e, idx) => ({
      id: String(e.id ?? `entry-${idx}`),
      source:
        e.source === 'user' || e.source === 'agent' || e.source === 'system'
          ? e.source
          : 'agent',
      text: String(e.text),
      timestamp:
        typeof e.startedAt === 'string'
          ? e.startedAt
          : typeof e.started_at === 'string'
            ? e.started_at
            : undefined,
    }));
}

function findOrCreateSessionFromWebhook(
  payload: Record<string, unknown>,
): DiligenceSession {
  const spekoSessionId = String(
    payload.session_id ?? payload.call_id ?? '',
  ).trim();
  const metadata = (payload.metadata ?? {}) as Record<string, unknown>;
  const localSessionId =
    typeof metadata.pitchitSessionId === 'string'
      ? metadata.pitchitSessionId
      : null;

  if (localSessionId) {
    const byLocal = getSessionById(localSessionId);
    if (byLocal) {
      if (spekoSessionId && !byLocal.spekoSessionId) {
        return updateSessionRecord(byLocal.id, { spekoSessionId })!;
      }
      return byLocal;
    }
  }

  if (spekoSessionId) {
    const bySpeko = getSessionBySpekoId(spekoSessionId);
    if (bySpeko) return bySpeko;
  }

  // Fallback for cold inbound PSTN calls not initiated from web UI
  const callerPhone = typeof payload.from === 'string' ? payload.from : null;
  if (callerPhone) {
    const prepared = findLatestPreparedSessionForPhone(callerPhone);
    if (prepared) {
      return updateSessionRecord(prepared.id, {
        spekoSessionId: spekoSessionId || null,
        channel: 'phone_inbound',
      })!;
    }
  }

  const personaId = getPersona(
    typeof metadata.personaId === 'string' ? metadata.personaId : undefined,
  ).id;

  return createSessionRecord({
    id: crypto.randomUUID(),
    sessionCode: generateCode(),
    spekoSessionId: spekoSessionId || null,
    channel: payload.direction === 'outbound' ? 'phone_outbound' : 'phone_inbound',
    personaId,
    ideaBrief: typeof metadata.ideaBrief === 'string' ? metadata.ideaBrief : '',
    callerPhone,
    status: 'ringing',
  });
}

webhooksRouter.post('/speko', requireSpekoSignature('webhook'), async (req, res) => {
  const payload = (req.body ?? {}) as Record<string, unknown>;
  const eventType = String(payload.type ?? '');

  try {
    if (eventType === 'call.pre_call') {
      const metadata = (payload.metadata ?? {}) as Record<string, unknown>;
      const callerPhone = typeof payload.from === 'string' ? payload.from : null;
      const sessionCode =
        typeof metadata.sessionCode === 'string' ? metadata.sessionCode : null;

      let matched = sessionCode ? getSessionByCode(sessionCode) : null;
      if (!matched && callerPhone) {
        matched = findLatestPreparedSessionForPhone(callerPhone);
      }

      const session = matched
        ? updateSessionRecord(matched.id, {
            spekoSessionId: String(payload.session_id ?? payload.call_id ?? '') || null,
            status: 'ringing',
          })!
        : findOrCreateSessionFromWebhook(payload);

      const persona = getPersona(session.personaId);
      res.json({
        firstMessage: persona.openingLine,
        systemPrompt: buildSessionSystemPrompt(persona, session.ideaBrief),
        voice: persona.voice,
        metadata: {
          ...metadata,
          pitchitSessionId: session.id,
          personaId: persona.id,
          sessionCode: session.sessionCode,
        },
      });
      return;
    }

    const session = findOrCreateSessionFromWebhook(payload);
    const seq = typeof payload.sequence === 'number' ? payload.sequence : 0;
    if (seq > 0 && seq < session.lastSequence) {
      res.json({ ok: true, ignoredOutOfOrder: true });
      return;
    }

    if (eventType === 'call.status') {
      const rawStatus = String(payload.status ?? '').toLowerCase();
      let nextStatus: CallStatus = session.status;
      if (rawStatus === 'ringing' || rawStatus === 'initiating') {
        nextStatus = 'ringing';
      } else if (rawStatus === 'active' || rawStatus === 'in_progress') {
        nextStatus = 'in_diligence';
      } else if (rawStatus === 'ended') {
        nextStatus = session.memo ? 'completed' : 'generating_memo';
      } else if (rawStatus === 'failed') {
        nextStatus = 'failed';
      }

      updateSessionRecord(session.id, {
        status: nextStatus,
        lastSequence: Math.max(session.lastSequence, seq),
      });
      res.json({ ok: true, status: nextStatus });
      return;
    }

    if (eventType === 'call.report' || eventType === 'call.analysis') {
      const transcript = payload.transcript
        ? mapTranscriptEntries(payload.transcript)
        : session.transcript;
      const recordingUrl =
        typeof payload.recording_url === 'string'
          ? payload.recording_url
          : session.recordingUrl;
      const durationSeconds =
        typeof payload.duration_seconds === 'number'
          ? payload.duration_seconds
          : session.durationSeconds;
      const summary =
        typeof payload.summary === 'string' ? payload.summary : session.spekoSummary;
      const outcome =
        typeof payload.outcome === 'string' ? payload.outcome : session.spekoOutcome;
      const customData =
        (payload.custom_data as Record<string, unknown> | undefined) ?? null;

      const updated = updateSessionRecord(session.id, {
        status: session.memo ? 'completed' : 'generating_memo',
        lastSequence: Math.max(session.lastSequence, seq),
        transcript: transcript.length > 0 ? transcript : session.transcript,
        recordingUrl,
        durationSeconds,
        spekoSummary: summary,
        spekoOutcome: outcome,
      })!;

      // Generate or refresh memo if not yet built (or if transcript newly arrived)
      if (!updated.memo || (eventType === 'call.report' && transcript.length > 0)) {
        const memo = await generateDiligenceMemo(updated, customData);
        updateSessionRecord(updated.id, {
          status: 'completed',
          memo,
        });
      } else {
        updateSessionRecord(updated.id, { status: 'completed' });
      }

      res.json({ ok: true, sessionId: updated.id });
      return;
    }

    if (eventType === 'call.recording') {
      const recordingUrl =
        typeof payload.recording_url === 'string' ? payload.recording_url : null;
      updateSessionRecord(session.id, {
        recordingUrl: recordingUrl ?? session.recordingUrl,
        lastSequence: Math.max(session.lastSequence, seq),
      });
      res.json({ ok: true });
      return;
    }

    res.json({ ok: true, unhandledEventType: eventType });
  } catch (err) {
    console.error('[webhooks/speko] Error processing webhook:', err);
    res.status(500).json({ error: 'Webhook processing failed' });
  }
});
