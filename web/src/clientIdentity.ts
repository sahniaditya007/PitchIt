const CLIENT_ID_STORAGE_KEY = 'pitchit_client_id';
const SESSION_IDS_STORAGE_KEY = 'pitchit_session_ids';

function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `cid-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export function getClientId(): string {
  try {
    const existing = window.localStorage.getItem(CLIENT_ID_STORAGE_KEY);
    if (existing && /^[A-Za-z0-9_-]{8,128}$/.test(existing)) {
      return existing;
    }
    const created = generateUuid();
    window.localStorage.setItem(CLIENT_ID_STORAGE_KEY, created);
    return created;
  } catch {
    return generateUuid();
  }
}

export function resetClientWorkspaceIdentity(): string {
  const nextId = generateUuid();
  try {
    window.localStorage.setItem(CLIENT_ID_STORAGE_KEY, nextId);
    window.localStorage.removeItem(SESSION_IDS_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
  return nextId;
}

export function getLocalSessionIds(): string[] {
  try {
    const raw = window.localStorage.getItem(SESSION_IDS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function recordLocalSessionId(sessionId: string): void {
  try {
    const current = getLocalSessionIds();
    if (current.includes(sessionId)) return;
    const next = [sessionId, ...current].slice(0, 100);
    window.localStorage.setItem(SESSION_IDS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}
