import crypto from 'node:crypto';
import { config, isSpekoConfigured } from './config.js';
import { getPersona } from './personas.js';
import { getSpekoClient } from './spekoClient.js';
import {
  checkPublicTunnelReachability,
  validatePublicBaseUrlFormat,
} from './utils/tunnelHealth.js';

const WEBHOOK_NAME = 'PitchIt Diligence Lifecycle';
const WEBHOOK_EVENTS = [
  'call.pre_call',
  'call.status',
  'call.report',
  'call.analysis',
  'call.recording',
] as const;

async function main() {
  if (!isSpekoConfigured()) {
    console.error('ERROR: Set a valid SPEKO_API_KEY in .env before running setup:agent.');
    process.exit(1);
  }

  const speko = getSpekoClient();
  const defaultPersona = getPersona('skeptical_seed_vc');

  const agentPayload = {
    name: 'PitchIt Diligence Hotline',
    systemPrompt: defaultPersona.systemPrompt,
    voice: defaultPersona.voice,
    firstMessage: defaultPersona.openingLine,
    inboundFirstMessage: defaultPersona.openingLine,
    intent: {
      language: 'en-US',
      optimizeFor: 'latency' as const,
    },
    turnHandling: {
      profile: 'conversational' as const,
      interruption: { mode: 'adaptive' as const },
    },
    extractionFields: [
      {
        name: 'startup_name',
        type: 'string' as const,
        description: 'Name of the startup or product pitched by the caller.',
        maxLength: 120,
      },
      {
        name: 'verdict',
        type: 'enum' as const,
        description: 'Final investor diligence verdict delivered on the call.',
        options: ['Term Sheet / Accept', 'Follow-Up Interview', 'Hard Pass'],
      },
      {
        name: 'target_customer',
        type: 'string' as const,
        description: 'Initial customer segment and wedge identified on the call.',
        maxLength: 300,
      },
      {
        name: 'recommended_funding_path',
        type: 'enum' as const,
        description: 'Primary funding/program path recommended.',
        options: ['Bootstrap First', 'Target Angels', 'Apply to Accelerator', 'Pre-Seed VC'],
      },
    ],
  };

  let agentId = config.spekoAgentId;
  if (agentId) {
    const updated = await speko.agents.update(agentId, agentPayload);
    console.log(`Updated existing Speko Agent: ${updated.id} (${updated.name})`);
  } else {
    const existing = await speko.agents.list();
    const match = existing.find((a) => a.name === agentPayload.name);
    if (match) {
      const updated = await speko.agents.update(match.id, agentPayload);
      agentId = updated.id;
      console.log(`Updated matched Speko Agent: ${updated.id} (${updated.name})`);
    } else {
      const created = await speko.agents.create(agentPayload);
      agentId = created.id;
      console.log(`Created new Speko Agent: ${created.id} (${created.name})`);
    }
  }

  console.log(`\n-> Add to .env:\nSPEKO_AGENT_ID=${agentId}\n`);

  const formatCheck = validatePublicBaseUrlFormat(config.publicBaseUrl);
  if (!formatCheck.valid) {
    console.warn(
      `NOTE: ${formatCheck.detail} Skipping webhook tool & workspace webhook registration.\n` +
        'Start the backend on port 3001, run `cloudflared tunnel --url http://127.0.0.1:3001`, ' +
        'set PUBLIC_BASE_URL=https://..., and re-run `npm run setup:agent`.',
    );
    return;
  }

  if (formatCheck.isEphemeralQuickTunnel) {
    console.warn(
      '\nWARNING: PUBLIC_BASE_URL uses an ephemeral Cloudflare Quick Tunnel (*.trycloudflare.com).\n' +
        'These hostnames rotate every time `cloudflared` restarts (causing ENOTFOUND / PRE_CALL_WEBHOOK_FAILED).\n' +
        'Keep that `cloudflared` terminal open for your entire demo, or update PUBLIC_BASE_URL and re-run `npm run setup:agent` after any restart.\n',
    );
  }

  const reachability = await checkPublicTunnelReachability(config.publicBaseUrl, 4000);
  if (!reachability.ok) {
    console.error(
      `ERROR: ${reachability.detail}\n` +
        'Refusing to register an unreachable tunnel URL on Speko.\n' +
        'Fix order:\n' +
        '  1. Start the PitchIt backend on port 3001 (`npm run dev` or `npm start`).\n' +
        '  2. Run `cloudflared tunnel --url http://127.0.0.1:3001` and copy the fresh `https://...trycloudflare.com` URL.\n' +
        '  3. Update PUBLIC_BASE_URL in `.env`.\n' +
        '  4. Re-run `npm run setup:agent`.',
    );
    process.exit(1);
  }
  console.log(`Verified live tunnel reachability: ${reachability.detail}`);

  const toolSecret =
    config.spekoToolSecret || crypto.randomBytes(24).toString('hex');
  if (!config.spekoToolSecret) {
    console.log(`Generated tool signing secret -> Add to .env:\nSPEKO_TOOL_SECRET=${toolSecret}\n`);
  }

  const toolDefinitions = [
    {
      name: 'research_competitors_and_market',
      description:
        'Search for real-world competitors, incumbent alternatives, and market saturation for the caller idea. ALWAYS call this once the founder explains what they are building and who it is for.',
      parameters: {
        type: 'object',
        required: ['idea_summary'],
        properties: {
          idea_summary: {
            type: 'string',
            description: 'Concise summary of the startup or product being pitched.',
          },
          industry: {
            type: 'string',
            description: 'Market category or vertical (e.g. logistics, dental SaaS, devtools).',
          },
          target_customer: {
            type: 'string',
            description: 'Who the founder claims will buy or use this.',
          },
          differentiation_claim: {
            type: 'string',
            description: 'How the founder claims they beat existing alternatives.',
          },
        },
      },
      url: `${config.publicBaseUrl}/api/tools/research-competitors`,
    },
    {
      name: 'match_accelerators_and_angels',
      description:
        'Evaluate the founder stage, domain, geography, and traction to match top-fit startup accelerators (YC, Techstars, Antler, EF, Seedcamp, etc.) and angel investor archetypes. ALWAYS call this before delivering your final verdict.',
      parameters: {
        type: 'object',
        required: ['idea_summary'],
        properties: {
          idea_summary: { type: 'string', description: 'What the startup does.' },
          stage: {
            type: 'string',
            description: 'Current stage (idea, mvp, pre-seed, early_revenue).',
          },
          domain: { type: 'string', description: 'Industry or tech domain.' },
          geography: { type: 'string', description: 'Founder location / target market.' },
          traction: { type: 'string', description: 'Users, pilots, MRR, or growth rate.' },
          funding_need: { type: 'string', description: 'Capital or program goal.' },
        },
      },
      url: `${config.publicBaseUrl}/api/tools/match-funding`,
    },
  ];

  const existingTools = await speko.agents.tools.list(agentId);
  for (const def of toolDefinitions) {
    const existingTool = existingTools.find((t) => t.name === def.name);
    if (existingTool) {
      await speko.agents.tools.update(agentId, existingTool.id, {
        description: def.description,
        parameters: def.parameters,
        source: {
          kind: 'webhook',
          url: def.url,
          secret: toolSecret,
          timeoutMs: 4000,
        },
      });
      console.log(`Updated tool: ${def.name} -> ${def.url}`);
    } else {
      await speko.agents.tools.create(agentId, {
        name: def.name,
        description: def.description,
        parameters: def.parameters,
        source: {
          kind: 'webhook',
          url: def.url,
          secret: toolSecret,
          timeoutMs: 4000,
        },
      });
      console.log(`Registered tool: ${def.name} -> ${def.url}`);
    }
  }

  // Register or update workspace lifecycle webhook, replacing stale tunnel URLs in-place
  const webhookUrl = `${config.publicBaseUrl}/api/webhooks/speko`;
  const existingWebhooks = await speko.webhooks.list();
  const pitchitWebhooks = existingWebhooks.filter(
    (w) =>
      w.url === webhookUrl ||
      w.name === WEBHOOK_NAME ||
      (w.url.endsWith('/api/webhooks/speko') && w.agentIds.includes(agentId)),
  );
  const primaryWebhook =
    pitchitWebhooks.find((w) => w.url === webhookUrl) ?? pitchitWebhooks[0];
  const webhookSecret = config.spekoWebhookSecret || toolSecret;

  if (primaryWebhook) {
    await speko.webhooks.update(primaryWebhook.id, {
      name: WEBHOOK_NAME,
      url: webhookUrl,
      events: [...WEBHOOK_EVENTS],
      allAgents: false,
      agentIds: [agentId],
      signingSecretSource: 'custom',
      signingSecret: webhookSecret,
      timeoutMs: 4000,
    });
    console.log(`Updated workspace webhook: ${webhookUrl}`);

    // Remove any stale duplicate PitchIt webhooks pointing to dead quick-tunnel hostnames
    for (const stale of pitchitWebhooks) {
      if (stale.id !== primaryWebhook.id) {
        await speko.webhooks.delete(stale.id);
        console.log(`Removed stale duplicate webhook: ${stale.url} (${stale.id})`);
      }
    }
  } else {
    await speko.webhooks.create({
      name: WEBHOOK_NAME,
      url: webhookUrl,
      events: [...WEBHOOK_EVENTS],
      allAgents: false,
      agentIds: [agentId],
      signingSecretSource: 'custom',
      signingSecret: webhookSecret,
      timeoutMs: 4000,
    });
    console.log(`Registered workspace webhook: ${webhookUrl}`);
  }

  if (!config.spekoWebhookSecret) {
    console.log(`SPEKO_WEBHOOK_SECRET=${webhookSecret}`);
  }

  if (config.spekoPhoneNumberId) {
    const bound = await speko.agents.attachPhoneNumber(agentId, config.spekoPhoneNumberId);
    console.log(`Linked phone number ${bound.e164} to agent ${agentId}`);
  } else {
    const numbers = await speko.phoneNumbers.list();
    if (numbers.length > 0) {
      console.log('\nAvailable Speko phone numbers in your workspace:');
      for (const n of numbers) {
        console.log(`  - ${n.e164} (id=${n.id}, agentId=${n.agentId ?? 'unassigned'})`);
      }
      console.log('Set SPEKO_PHONE_NUMBER and SPEKO_PHONE_NUMBER_ID in .env to bind automatically.');
    }
  }
}

main().catch((err) => {
  console.error('Setup failed:', err);
  process.exit(1);
});
