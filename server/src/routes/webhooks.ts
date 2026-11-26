import { Router } from 'express';
import crypto from 'node:crypto';
import { config } from '../config.js';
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
import { validatePublicBaseUrlFormat } from '../utils/tunnelHealth.js';
import { normalizePhoneToE164 } from '../utils/phone.js';
import { requireSpekoSignature } from '../utils/webhookAuth.js';

export const webhooksRouter = Router();

function generateCode(): string {
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

function asRecord(val: unknown): Record<string, unknown> {
  return val && typeof val === 'object' && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : {};
}

function asTrimmedString(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function mapTranscriptEntries(raw: unknown): TranscriptEntry[] {
  const entries =
    (asRecord(raw).entries as Array<Record<string, unknown>> | undefined) ??
    (Array.isArray(raw) ? (raw as Array<Record<string, unknown>>) : []);

  if (!Array.isArray(entries)) return [];

  return entries
    .filter((e) => e && typeof e === 'object' && typeof e.text === 'string' && e.text.trim().length > 0)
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
  const spekoSessionId =
    asTrimmedString(payload.session_id) ?? asTrimmedString(payload.call_id) ?? '';
  const metadata = asRecord(payload.metadata);
  const localSessionId = asTrimmedString(metadata.pitchitSessionId);

  if (localSessionId) {
    const byLocal = getSessionById(localSessionId);
    if (byLocal) {
      if (spekoSessionId && !byLocal.spekoSessionId) {
        return updateSessionRecord(byLocal.id, { spekoSessionId }) ?? byLocal;
      }
      return byLocal;
    }
  }

  if (spekoSessionId) {
    const bySpeko = getSessionBySpekoId(spekoSessionId);
    if (bySpeko) return bySpeko;
  }

  const sessionCode =
    asTrimmedString(metadata.sessionCode) ?? asTrimmedString(payload.session_code);
  if (sessionCode) {
    const byCode = getSessionByCode(sessionCode);
    if (byCode) {
      return (
        updateSessionRecord(byCode.id, {
          spekoSessionId: spekoSessionId || byCode.spekoSessionId,
        }) ?? byCode
      );
    }
  }

  // Fallback for inbound PSTN calls matched by registered normalized E.164 caller number
  const rawCallerPhone =
    asTrimmedString(payload.from) ?? asTrimmedString(payload.caller_number);
  const callerPhone = rawCallerPhone
    ? (normalizePhoneToE164(rawCallerPhone) ?? rawCallerPhone)
    : null;
  if (rawCallerPhone) {
    const prepared = findLatestPreparedSessionForPhone(rawCallerPhone);
    if (prepared) {
      return (
        updateSessionRecord(prepared.id, {
          spekoSessionId: spekoSessionId || prepared.spekoSessionId,
          channel: 'phone_inbound',
        }) ?? prepared
      );
    }
  }

  const personaId = getPersona(asTrimmedString(metadata.personaId)).id;

  return createSessionRecord({
    id: crypto.randomUUID(),
    sessionCode: generateCode(),
    spekoSessionId: spekoSessionId || null,
    // Bind unprepared cold inbound calls to an unguessable claim token until claimed via sessionCode
    ownerId: `unclaimed_inbound:${crypto.randomUUID()}`,
    channel: payload.direction === 'outbound' ? 'phone_outbound' : 'phone_inbound',
    personaId,
    ideaBrief: typeof metadata.ideaBrief === 'string' ? metadata.ideaBrief : '',
    callerPhone,
    status: 'ringing',
  });
}

function buildSafePreCallFallback(metadata: Record<string, unknown>) {
  const persona = getPersona(asTrimmedString(metadata.personaId));
  const ideaBrief = typeof metadata.ideaBrief === 'string' ? metadata.ideaBrief : '';
  return {
    firstMessage: persona.openingLine,
    systemPrompt: buildSessionSystemPrompt(persona, ideaBrief),
    voice: persona.voice,
    metadata: {
      ...metadata,
      personaId: persona.id,
      sessionCode: asTrimmedString(metadata.sessionCode) ?? generateCode(),
    },
  };
}

webhooksRouter.post('/speko', requireSpekoSignature('webhook'), async (req, res) => {
  const payload = asRecord(req.body);
  const eventType = typeof payload.type === 'string' ? payload.type.trim() : '';

  const tunnelCheck = validatePublicBaseUrlFormat(config.publicBaseUrl);
  if (!tunnelCheck.valid) {
    console.warn(`[webhooks/speko] ${tunnelCheck.detail}`);
  }

  try {
    if (eventType === 'call.pre_call') {
      const metadata = asRecord(payload.metadata);
      const callerPhone =
        asTrimmedString(payload.from) ?? asTrimmedString(payload.caller_number);
      const sessionCode =
        asTrimmedString(metadata.sessionCode) ?? asTrimmedString(payload.session_code);
      const spekoSessionId =
        asTrimmedString(payload.session_id) ?? asTrimmedString(payload.call_id);

      try {
        let matched = sessionCode ? getSessionByCode(sessionCode) : null;
        if (!matched && callerPhone) {
          matched = findLatestPreparedSessionForPhone(callerPhone);
        }

        const session = matched
          ? (updateSessionRecord(matched.id, {
              spekoSessionId: spekoSessionId ?? matched.spekoSessionId,
              status: 'ringing',
            }) ?? matched)
          : findOrCreateSessionFromWebhook(payload);

        const persona = getPersona(session.personaId);
        res.status(200).json({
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
      } catch (preCallErr) {
        // Never abort an inbound/outbound call on transient lookup failures
        console.error('[webhooks/speko] call.pre_call fallback triggered:', preCallErr);
        res.status(200).json(buildSafePreCallFallback(metadata));
      }
      return;
    }

    const session = findOrCreateSessionFromWebhook(payload);
    const seq = typeof payload.sequence === 'number' && Number.isFinite(payload.sequence)
      ? payload.sequence
      : 0;
    if (seq > 0 && seq < session.lastSequence) {
      res.status(200).json({ ok: true, ignoredOutOfOrder: true });
      return;
    }

    if (eventType === 'call.status') {
      const rawStatus = typeof payload.status === 'string' ? payload.status.trim().toLowerCase() : '';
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
      res.status(200).json({ ok: true, status: nextStatus });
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
        typeof payload.duration_seconds === 'number' && Number.isFinite(payload.duration_seconds)
          ? payload.duration_seconds
          : session.durationSeconds;
      const summary =
        typeof payload.summary === 'string' ? payload.summary : session.spekoSummary;
      const outcome =
        typeof payload.outcome === 'string' ? payload.outcome : session.spekoOutcome;
      const customData =
        payload.custom_data && typeof payload.custom_data === 'object' && !Array.isArray(payload.custom_data)
          ? (payload.custom_data as Record<string, unknown>)
          : null;

      const updated =
        updateSessionRecord(session.id, {
          status: session.memo ? 'completed' : 'generating_memo',
          lastSequence: Math.max(session.lastSequence, seq),
          transcript: transcript.length > 0 ? transcript : session.transcript,
          recordingUrl,
          durationSeconds,
          spekoSummary: summary,
          spekoOutcome: outcome,
        }) ?? session;

      // Generate or refresh memo if not yet built (or if transcript newly arrived)
      if (!updated.memo || (eventType === 'call.report' && transcript.length > 0)) {
        try {
          const memo = await generateDiligenceMemo(updated, customData);
          updateSessionRecord(updated.id, {
            status: 'completed',
            memo,
          });
        } catch (memoErr) {
          console.error('[webhooks/speko] Memo generation failed:', memoErr);
        }
      } else {
        updateSessionRecord(updated.id, { status: 'completed' });
      }

      res.status(200).json({ ok: true, sessionId: updated.id });
      return;
    }

    if (eventType === 'call.recording') {
      const recordingUrl =
        typeof payload.recording_url === 'string' ? payload.recording_url : null;
      updateSessionRecord(session.id, {
        recordingUrl: recordingUrl ?? session.recordingUrl,
        lastSequence: Math.max(session.lastSequence, seq),
      });
      res.status(200).json({ ok: true });
      return;
    }

    res.status(200).json({ ok: true, unhandledEventType: eventType || 'unknown' });
  } catch (err) {
    console.error('[webhooks/speko] Error processing webhook:', err);
    if (eventType === 'call.pre_call') {
      res.status(200).json(buildSafePreCallFallback(asRecord(payload.metadata)));
      return;
    }
    res.status(200).json({ ok: false, recovered: true });
  }
});
