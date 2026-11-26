import crypto from 'node:crypto';
import { config, isSpekoConfigured } from './config.js';
import { getPersona } from './personas.js';
import { getSpekoClient } from './spekoClient.js';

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

  const hasHttpsPublicUrl = config.publicBaseUrl.startsWith('https://');
  if (!hasHttpsPublicUrl) {
    console.warn(
      'NOTE: PUBLIC_BASE_URL is not an https:// URL. Skipping webhook tool & workspace webhook registration.\n' +
        'Expose port 3001 with ngrok/cloudflared, set PUBLIC_BASE_URL=https://..., and re-run `npm run setup:agent`.',
    );
    return;
  }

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

  // Register or update workspace lifecycle webhook
  const webhookUrl = `${config.publicBaseUrl}/api/webhooks/speko`;
  const existingWebhooks = await speko.webhooks.list();
  const matchedWebhook = existingWebhooks.find((w) => w.url === webhookUrl);
  const webhookSecret = config.spekoWebhookSecret || toolSecret;

  if (matchedWebhook) {
    await speko.webhooks.update(matchedWebhook.id, {
      events: ['call.pre_call', 'call.status', 'call.report', 'call.analysis', 'call.recording'],
      allAgents: false,
      agentIds: [agentId],
      signingSecretSource: 'custom',
      signingSecret: webhookSecret,
    });
    console.log(`Updated workspace webhook: ${webhookUrl}`);
  } else {
    await speko.webhooks.create({
      name: 'PitchIt Diligence Lifecycle',
      url: webhookUrl,
      events: ['call.pre_call', 'call.status', 'call.report', 'call.analysis', 'call.recording'],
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
