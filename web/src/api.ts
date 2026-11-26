import type {
  AppConfigResponse,
  DiligenceSession,
  PersonaId,
  RouterTraceRecord,
} from './types';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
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

  preparePhoneSession: (payload: {
    personaId: PersonaId;
    ideaBrief: string;
    callerPhone?: string;
  }) =>
    requestJson<{ session: DiligenceSession; hotlinePhoneNumber: string | null }>(
      '/api/sessions/prepare',
      { method: 'POST', body: JSON.stringify(payload) },
    ),

  startBrowserSession: (payload: { personaId: PersonaId; ideaBrief: string }) =>
    requestJson<{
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
    }),

  startOutboundCall: (payload: {
    to: string;
    personaId: PersonaId;
    ideaBrief: string;
  }) =>
    requestJson<{
      session: DiligenceSession;
      dial: { sessionId: string; status: string };
    }>('/api/sessions/outbound', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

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

  startRouterVoiceSession: (payload: {
    personaId: PersonaId;
    ideaBrief: string;
    objective?: 'balanced' | 'quality' | 'latency' | 'cost';
  }) =>
    requestJson<{
      session: DiligenceSession;
      openingText: string;
      audioWavBase64: string | null;
      traces: RouterTraceRecord[];
    }>('/api/sessions/router-start', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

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
