import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Load root .env when running inside server/ workspace or repo root
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config();

export const config = {
  port: Number(process.env.PORT ?? 3001),
  nodeEnv:
    process.env.NODE_ENV ??
    (process.env.RENDER === 'true' ? 'production' : 'development'),
  publicBaseUrl: (process.env.PUBLIC_BASE_URL ?? '').replace(/\/+$/, ''),
  spekoApiKey: process.env.SPEKO_API_KEY ?? '',
  spekoBaseUrl: (process.env.SPEKO_BASE_URL ?? 'https://api.speko.dev').replace(/\/+$/, ''),
  spekoRouterUrl: (process.env.SPEKO_ROUTER_URL ?? 'https://router.speko.dev').replace(/\/+$/, ''),
  spekoAgentId: process.env.SPEKO_AGENT_ID ?? '',
  spekoPhoneNumber: process.env.SPEKO_PHONE_NUMBER ?? '',
  spekoPhoneNumberId: process.env.SPEKO_PHONE_NUMBER_ID ?? '',
  spekoWebhookSecret: process.env.SPEKO_WEBHOOK_SECRET ?? '',
  spekoToolSecret: process.env.SPEKO_TOOL_SECRET ?? '',
  allowUnsignedWebhooks: process.env.ALLOW_UNSIGNED_WEBHOOKS === 'true',
  tavilyApiKey: process.env.TAVILY_API_KEY ?? '',
  serperApiKey: process.env.SERPER_API_KEY ?? '',
  databasePath:
    process.env.SQLITE_DB_PATH ||
    process.env.DATABASE_PATH ||
    path.resolve(__dirname, '../../data/pitchit.db'),
};

export function isSpekoConfigured(): boolean {
  return Boolean(
    config.spekoApiKey &&
      !config.spekoApiKey.includes('replace_me') &&
      config.spekoApiKey.startsWith('sk_'),
  );
}
