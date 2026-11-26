import type { Request, Response, NextFunction } from 'express';
import { Webhook } from 'standardwebhooks';
import { config } from '../config.js';

export interface RequestWithRawBody extends Request {
  rawBody?: string;
}

/**
 * Verifies Standard Webhooks headers (`webhook-id`, `webhook-timestamp`, `webhook-signature`)
 * using the configured Speko signing secret.
 * Note per Speko docs: secrets with '-' or '_' (base64url/raw) require `{ format: 'raw' }`.
 */
export function verifyStandardWebhookSignature(
  rawBody: string,
  headers: Record<string, string | string[] | undefined>,
  secret: string,
): boolean {
  const normalizedHeaders: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    if (typeof v === 'string') {
      normalizedHeaders[k.toLowerCase()] = v;
    } else if (Array.isArray(v) && v.length > 0) {
      normalizedHeaders[k.toLowerCase()] = v[0] ?? '';
    }
  }

  // Try standard whsec_ / base64 first; fallback to { format: 'raw' } for hex/base64url secrets per Speko docs
  const tryFormats: Array<{ format?: 'raw' }> =
    secret.includes('-') || secret.includes('_') || !secret.startsWith('whsec_')
      ? [{ format: 'raw' }, {}]
      : [{}, { format: 'raw' }];

  for (const opts of tryFormats) {
    try {
      const wh = opts.format ? new Webhook(secret, { format: 'raw' }) : new Webhook(secret);
      wh.verify(rawBody, normalizedHeaders);
      return true;
    } catch {
      // try next format
    }
  }
  return false;
}

export function requireSpekoSignature(secretKind: 'webhook' | 'tool') {
  return (req: RequestWithRawBody, res: Response, next: NextFunction): void => {
    const secret =
      secretKind === 'tool'
        ? config.spekoToolSecret || config.spekoWebhookSecret
        : config.spekoWebhookSecret || config.spekoToolSecret;

    if (!secret) {
      if (config.allowUnsignedWebhooks || config.nodeEnv !== 'production') {
        next();
        return;
      }
      res.status(500).json({ error: 'Webhook signing secret not configured on server' });
      return;
    }

    const rawBody = req.rawBody ?? JSON.stringify(req.body ?? {});
    const hasHeaders = Boolean(
      req.headers['webhook-id'] &&
        req.headers['webhook-timestamp'] &&
        req.headers['webhook-signature'],
    );

    if (!hasHeaders) {
      if (config.allowUnsignedWebhooks) {
        next();
        return;
      }
      res.status(401).json({ error: 'Missing Standard Webhooks signature headers' });
      return;
    }

    const ok = verifyStandardWebhookSignature(rawBody, req.headers, secret);
    if (!ok) {
      res.status(401).json({ error: 'Invalid webhook signature' });
      return;
    }
    next();
  };
}
