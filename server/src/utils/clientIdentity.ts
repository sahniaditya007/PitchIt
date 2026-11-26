import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import type { DiligenceSession } from '../db.js';

const CLIENT_ID_PATTERN = /^[A-Za-z0-9_-]{8,128}$/;

export function extractClientId(req: Request): string | null {
  const raw = req.header('x-client-id');
  if (!raw) return null;
  const trimmed = raw.trim();
  return CLIENT_ID_PATTERN.test(trimmed) ? trimmed : null;
}

export function resolveOrCreateClientId(req: Request, res: Response): string {
  const existing = extractClientId(req);
  if (existing) {
    res.setHeader('X-Client-Id', existing);
    return existing;
  }
  const generated = crypto.randomUUID();
  res.setHeader('X-Client-Id', generated);
  return generated;
}

export function checkSessionAccess(
  session: DiligenceSession | null,
  clientId: string | null,
  options?: { allowDemoRead?: boolean },
):
  | { ok: true; session: DiligenceSession }
  | { ok: false; status: 403 | 404; error: string } {
  if (!session) {
    return { ok: false, status: 404, error: 'Diligence session not found' };
  }

  if (options?.allowDemoRead && (session.isDemo || session.isPublicDemo)) {
    return { ok: true, session };
  }

  if (clientId && session.ownerId && session.ownerId === clientId) {
    return { ok: true, session };
  }

  return {
    ok: false,
    status: 403,
    error: 'Forbidden: this diligence session belongs to another workspace.',
  };
}
