import { Speko } from '@spekoai/sdk';
import { config, isSpekoConfigured } from './config.js';

let client: Speko | null = null;

export function getSpekoClient(): Speko {
  if (!isSpekoConfigured()) {
    throw new Error(
      'SPEKO_API_KEY is not configured. Set a valid sk_live_... key in .env.',
    );
  }
  if (!client) {
    client = new Speko({
      apiKey: config.spekoApiKey,
      baseUrl: config.spekoBaseUrl,
    });
  }
  return client;
}

export interface BrowserSessionCreateInput {
  agentId?: string;
  systemPrompt: string;
  firstMessage: string;
  voice?: string;
  webhookTags?: Record<string, string>;
  metadata?: Record<string, unknown>;
}

export interface BrowserSessionCredentials {
  sessionId: string;
  transport: 'livekit' | 'daily';
  transportToken: string;
  transportUrl: string;
  expiresAt?: string;
}

/**
 * Calls POST /v1/sessions on Speko with mode="cascade" so the browser receives
 * ONLY short-lived transport credentials (never SPEKO_API_KEY).
 */
export async function createBrowserCascadeSession(
  input: BrowserSessionCreateInput,
): Promise<BrowserSessionCredentials> {
  if (!isSpekoConfigured()) {
    throw new Error('SPEKO_API_KEY is not configured on the server.');
  }

  const body: Record<string, unknown> = {
    mode: 'cascade',
    systemPrompt: input.systemPrompt,
    firstMessage: input.firstMessage,
    intent: {
      language: 'en-US',
      region: 'global',
      optimizeFor: 'latency',
    },
    turnHandling: {
      profile: 'conversational',
      interruption: { mode: 'adaptive' },
    },
    webhookTags: input.webhookTags ?? {},
    metadata: input.metadata ?? {},
  };

  if (input.agentId) body.agentId = input.agentId;
  if (input.voice) body.voice = input.voice;

  const resp = await fetch(`${config.spekoBaseUrl}/v1/sessions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.spekoApiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  const data = (await resp.json()) as Record<string, unknown>;
  if (!resp.ok) {
    const msg =
      typeof data.error === 'string'
        ? data.error
        : `Speko /v1/sessions failed with HTTP ${resp.status}`;
    throw new Error(msg);
  }

  const transportToken = String(
    data.transportToken ?? data.conversationToken ?? '',
  );
  const transportUrl = String(data.transportUrl ?? data.livekitUrl ?? '');

  if (!data.sessionId || !transportToken || !transportUrl) {
    throw new Error('Speko /v1/sessions response missing transport credentials');
  }

  return {
    sessionId: String(data.sessionId),
    transport: data.transport === 'daily' ? 'daily' : 'livekit',
    transportToken,
    transportUrl,
    expiresAt: typeof data.expiresAt === 'string' ? data.expiresAt : undefined,
  };
}
