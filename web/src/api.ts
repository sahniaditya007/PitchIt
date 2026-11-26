import { getClientId, recordLocalSessionId } from './clientIdentity';
import type {
  AppConfigResponse,
  DiligenceSession,
  PersonaId,
  RouterTraceRecord,
} from './types';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const clientId = getClientId();
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      'X-Client-Id': clientId,
      ...(init?.headers ?? {}),
    },
  });
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error ?? `Request failed (${res.status})`);
  }
  return data;
}

export const api = {
  getConfig: () => requestJson<AppConfigResponse>('/api/config'),

  listSessions: () =>
    requestJson<{ sessions: DiligenceSession[] }>('/api/sessions'),

  getSession: (id: string) =>
    requestJson<{ session: DiligenceSession }>(`/api/sessions/${encodeURIComponent(id)}`),

  preparePhoneSession: async (payload: {
    personaId: PersonaId;
    ideaBrief: string;
    callerPhone?: string;
  }) => {
    const res = await requestJson<{
      session: DiligenceSession;
      hotlinePhoneNumber: string | null;
    }>('/api/sessions/prepare', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    recordLocalSessionId(res.session.id);
    return res;
  },

  claimInboundSession: async (payload: {
    sessionCode: string;
    callerLast4?: string;
  }) => {
    const res = await requestJson<{ session: DiligenceSession }>(
      '/api/sessions/claim',
      { method: 'POST', body: JSON.stringify(payload) },
    );
    recordLocalSessionId(res.session.id);
    return res;
  },

  startBrowserSession: async (payload: {
    personaId: PersonaId;
    ideaBrief: string;
  }) => {
    const res = await requestJson<{
      session: DiligenceSession;
      credentials: {
        sessionId: string;
        transport: 'livekit' | 'daily';
        transportToken: string;
        transportUrl: string;
      };
    }>('/api/sessions/browser', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    recordLocalSessionId(res.session.id);
    return res;
  },

  startOutboundCall: async (payload: {
    to: string;
    personaId: PersonaId;
    ideaBrief: string;
  }) => {
    const res = await requestJson<{
      session: DiligenceSession;
      dial: { sessionId: string; status: string };
    }>('/api/sessions/outbound', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    recordLocalSessionId(res.session.id);
    return res;
  },

  saveClientTranscript: (
    id: string,
    payload: {
      transcript: Array<{ id?: string; source: 'user' | 'agent' | 'system'; text: string }>;
      finalize: boolean;
      durationSeconds?: number;
    },
  ) =>
    requestJson<{ session: DiligenceSession }>(
      `/api/sessions/${encodeURIComponent(id)}/client-transcript`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),

  syncSession: (id: string) =>
    requestJson<{ session: DiligenceSession }>(
      `/api/sessions/${encodeURIComponent(id)}/sync`,
      { method: 'POST' },
    ),

  startRouterVoiceSession: async (payload: {
    personaId: PersonaId;
    ideaBrief: string;
    objective?: 'balanced' | 'quality' | 'latency' | 'cost';
  }) => {
    const res = await requestJson<{
      session: DiligenceSession;
      openingText: string;
      audioWavBase64: string | null;
      traces: RouterTraceRecord[];
    }>('/api/sessions/router-start', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    recordLocalSessionId(res.session.id);
    return res;
  },

  sendRouterVoiceTurn: (
    id: string,
    payload: {
      audioWavBase64?: string;
      text?: string;
      objective?: 'balanced' | 'quality' | 'latency' | 'cost';
    },
  ) =>
    requestJson<{
      session: DiligenceSession;
      userText: string;
      agentText: string;
      audioWavBase64: string | null;
      traces: RouterTraceRecord[];
    }>(`/api/sessions/${encodeURIComponent(id)}/voice-turn`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};
