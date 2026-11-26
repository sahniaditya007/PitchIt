const E164_REGEX = /^\+[1-9]\d{6,14}$/;

/**
 * Normalizes a phone string (e.g. "+1 (415) 555-0111" or "14155550111")
 * into canonical E.164 format, or returns null if invalid.
 */
export function normalizePhoneToE164(
  raw: string | null | undefined,
): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/[\s\-().]/g, '');
  if (!cleaned) return null;

  let candidate = cleaned;
  if (candidate.startsWith('00')) {
    candidate = `+${candidate.slice(2)}`;
  } else if (!candidate.startsWith('+')) {
    candidate = `+${candidate}`;
  }

  return E164_REGEX.test(candidate) ? candidate : null;
}
