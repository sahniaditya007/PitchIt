import type { DiligenceSession } from '../types';

/** Formats an E.164 phone number (e.g. +19454227875) for display as +1 (945) 422-7875. */
export function formatHotlineNumber(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('1')) {
    return `+1 (${digits.slice(1, 4)}) ${digits.slice(4, 7)}-${digits.slice(7, 11)}`;
  }
  if (digits.length === 10) {
    return `+1 (${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6, 10)}`;
  }
  return raw;
}

/** Strips formatting characters so a phone string is safe for a tel: URI. */
export function toTelHref(raw: string): string {
  const normalized = raw.replace(/[^\d+]/g, '');
  return `tel:${normalized}`;
}

const CHANNEL_LABELS: Record<DiligenceSession['channel'], string> = {
  phone_inbound: 'Inbound Hotline',
  phone_outbound: 'Outbound Call',
  browser: 'Live Browser Call',
  router_voice: 'Instant Voice',
  demo: 'Sample Session',
};

/** Maps internal session channel keys to founder-facing labels. */
export function formatChannelLabel(channel: DiligenceSession['channel']): string {
  return CHANNEL_LABELS[channel] ?? 'Voice Session';
}
