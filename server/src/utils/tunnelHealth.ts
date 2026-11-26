export interface TunnelHealthResult {
  ok: boolean;
  issue?: 'missing' | 'invalid_url' | 'not_https' | 'unreachable' | 'bad_status';
  detail: string;
  isEphemeralQuickTunnel: boolean;
}

export function isEphemeralQuickTunnelUrl(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr);
    return parsed.hostname.endsWith('.trycloudflare.com');
  } catch {
    return urlStr.includes('trycloudflare.com');
  }
}

export function validatePublicBaseUrlFormat(publicBaseUrl: string): {
  valid: boolean;
  issue?: 'missing' | 'invalid_url' | 'not_https';
  detail: string;
  isEphemeralQuickTunnel: boolean;
} {
  const trimmed = publicBaseUrl.trim();
  if (!trimmed || trimmed.includes('your-ngrok-or-domain.example.com')) {
    return {
      valid: false,
      issue: 'missing',
      detail: 'PUBLIC_BASE_URL is not configured in .env.',
      isEphemeralQuickTunnel: false,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      issue: 'invalid_url',
      detail: `PUBLIC_BASE_URL ("${trimmed}") is not a valid URL.`,
      isEphemeralQuickTunnel: isEphemeralQuickTunnelUrl(trimmed),
    };
  }

  const isEphemeral = parsed.hostname.endsWith('.trycloudflare.com');
  if (parsed.protocol !== 'https:') {
    return {
      valid: false,
      issue: 'not_https',
      detail: `PUBLIC_BASE_URL ("${trimmed}") must use https:// for Speko webhooks and tools.`,
      isEphemeralQuickTunnel: isEphemeral,
    };
  }

  return {
    valid: true,
    detail: `PUBLIC_BASE_URL (${trimmed}) is a valid https:// URL.`,
    isEphemeralQuickTunnel: isEphemeral,
  };
}

export async function checkPublicTunnelReachability(
  publicBaseUrl: string,
  timeoutMs = 3500,
): Promise<TunnelHealthResult> {
  const format = validatePublicBaseUrlFormat(publicBaseUrl);
  if (!format.valid) {
    return {
      ok: false,
      issue: format.issue,
      detail: format.detail,
      isEphemeralQuickTunnel: format.isEphemeralQuickTunnel,
    };
  }

  const normalized = publicBaseUrl.trim().replace(/\/+$/, '');
  const healthUrl = `${normalized}/api/health`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const resp = await fetch(healthUrl, {
      method: 'GET',
      signal: controller.signal,
    });
    if (!resp.ok) {
      return {
        ok: false,
        issue: 'bad_status',
        detail: `${healthUrl} returned HTTP ${resp.status}. Ensure the PitchIt backend is running on port 3001 and cloudflared targets http://127.0.0.1:3001.`,
        isEphemeralQuickTunnel: format.isEphemeralQuickTunnel,
      };
    }
    return {
      ok: true,
      detail: `${healthUrl} is reachable (HTTP ${resp.status}).`,
      isEphemeralQuickTunnel: format.isEphemeralQuickTunnel,
    };
  } catch (err) {
    const causeMsg =
      err instanceof Error
        ? (err as Error & { cause?: { code?: string; message?: string } }).cause?.code ??
          err.message
        : String(err);
    return {
      ok: false,
      issue: 'unreachable',
      detail: `Could not reach ${healthUrl} (${causeMsg}). If your cloudflared quick tunnel restarted, copy the new https://*.trycloudflare.com URL into .env and re-run \`npm run setup:agent\`.`,
      isEphemeralQuickTunnel: format.isEphemeralQuickTunnel,
    };
  } finally {
    clearTimeout(timer);
  }
}

export function logTunnelStartupDiagnostics(publicBaseUrl: string): void {
  const format = validatePublicBaseUrlFormat(publicBaseUrl);
  if (!format.valid) {
    console.warn(`[tunnel-check] ${format.detail} Live Speko phone webhooks require an https:// tunnel.`);
    return;
  }

  if (format.isEphemeralQuickTunnel) {
    console.info(
      `[tunnel-check] PUBLIC_BASE_URL uses ephemeral Cloudflare Quick Tunnel (${publicBaseUrl}). Keep cloudflared open; if it restarts, update PUBLIC_BASE_URL and re-run \`npm run setup:agent\`.`,
    );
  }

  // Non-blocking background DNS/reachability probe so server startup stays instant
  void checkPublicTunnelReachability(publicBaseUrl, 3000).then((res) => {
    if (!res.ok) {
      console.warn(`[tunnel-check] WARNING: ${res.detail}`);
    }
  });
}
