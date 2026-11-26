import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Webhook } from 'standardwebhooks';

const tmpDb = path.join(
  os.tmpdir(),
  `pitchit-test-${crypto.randomUUID()}.db`,
);
const TEST_SECRET = 'whsec_dGVzdF9zZWNyZXRfZm9yX3BpdGNoaXRfd2ViaG9va3M=';

process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = tmpDb;
process.env.SPEKO_WEBHOOK_SECRET = TEST_SECRET;
process.env.SPEKO_TOOL_SECRET = TEST_SECRET;
process.env.ALLOW_UNSIGNED_WEBHOOKS = 'false';

const { createApp } = await import('../src/index.js');

let server: ReturnType<ReturnType<typeof createApp>['listen']>;
let baseUrl = '';

function signPayload(bodyStr: string) {
  const wh = new Webhook(TEST_SECRET);
  const msgId = `msg_${crypto.randomUUID()}`;
  const timestamp = new Date();
  const sig = wh.sign(msgId, timestamp, bodyStr);
  return {
    'webhook-id': msgId,
    'webhook-timestamp': String(Math.floor(timestamp.getTime() / 1000)),
    'webhook-signature': sig,
  };
}

before(async () => {
  const app = createApp();
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  for (const suffix of ['', '-wal', '-shm']) {
    const p = `${tmpDb}${suffix}`;
    if (fs.existsSync(p)) {
      try {
        fs.unlinkSync(p);
      } catch {
        // ignore Windows file-lock on test exit
      }
    }
  }
});

describe('PitchIt API, Tools & Speko Webhook Suite', () => {
  it('returns 200 on /health and /api/health', async () => {
    for (const healthPath of ['/health', '/api/health']) {
      const res = await fetch(`${baseUrl}${healthPath}`);
      assert.equal(res.status, 200);
      const data = (await res.json()) as { ok: boolean; service: string };
      assert.equal(data.ok, true);
      assert.equal(data.service, 'pitchit-diligence-hotline');
    }
  });

  it('returns config with all 5 personas and seeded demo sessions', async () => {
    const cfgRes = await fetch(`${baseUrl}/api/config`);
    assert.equal(cfgRes.status, 200);
    const cfg = (await cfgRes.json()) as { personas: Array<{ id: string }> };
    assert.equal(cfg.personas.length, 5);

    const listRes = await fetch(`${baseUrl}/api/sessions`);
    assert.equal(listRes.status, 200);
    const list = (await listRes.json()) as { sessions: unknown[] };
    assert.ok(list.sessions.length >= 3);
  });

  it('rejects unsigned requests on Standard Webhooks endpoints', async () => {
    const res = await fetch(`${baseUrl}/api/tools/match-funding`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ args: { idea_summary: 'Test' } }),
    });
    assert.equal(res.status, 401);
  });

  it('executes signed research_competitors_and_market tool within 4000ms budget', async () => {
    const body = JSON.stringify({
      tool: 'research_competitors_and_market',
      session_id: 'speko_sess_test_1',
      tool_call_id: 'tc_1',
      args: {
        idea_summary: 'Bilingual AI receptionist for independent dental clinics',
        industry: 'dental healthcare SaaS',
        target_customer: 'independent dental practices in Texas',
        differentiation_claim: '10-minute OpenDental sync and Spanglish code-switching',
      },
    });

    const start = Date.now();
    const res = await fetch(`${baseUrl}/api/tools/research-competitors`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...signPayload(body),
      },
      body,
    });
    const elapsedMs = Date.now() - start;

    assert.equal(res.status, 200);
    assert.ok(elapsedMs < 3800, `Tool took too long: ${elapsedMs}ms`);
    const data = (await res.json()) as {
      competitors: unknown[];
      spoken_summary: string;
    };
    assert.ok(data.competitors.length >= 2);
    assert.ok(data.spoken_summary.length > 10);
  });

  it('executes signed match_accelerators_and_angels tool with concrete programs & angel archetypes', async () => {
    const body = JSON.stringify({
      tool: 'match_accelerators_and_angels',
      session_id: 'speko_sess_test_1',
      tool_call_id: 'tc_2',
      args: {
        idea_summary: 'Autonomous freight-damage claims recovery for 3PL warehouses',
        stage: 'early_revenue',
        domain: 'logistics supply chain b2b saas',
        geography: 'US',
        traction: '$42k recovered across 3 pilot warehouses',
      },
    });

    const res = await fetch(`${baseUrl}/api/tools/match-funding`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...signPayload(body),
      },
      body,
    });
    assert.equal(res.status, 200);
    const data = (await res.json()) as {
      accelerators: Array<{ name: string; fitScore: number }>;
      angel_profiles: Array<{ archetype: string }>;
      spoken_coaching_snippet: string;
    };
    assert.ok(data.accelerators.length >= 2);
    assert.ok(data.angel_profiles.length >= 1);
    assert.ok(data.spoken_coaching_snippet.length > 20);
  });

  it('handles full inbound call lifecycle: prepare -> call.pre_call -> call.status -> call.report -> memo', async () => {
    // 1. Prepare inbound phone session from web UI
    const prepRes = await fetch(`${baseUrl}/api/sessions/prepare`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Client-Id': 'e2e_client_workspace_1',
      },
      body: JSON.stringify({
        personaId: 'unit_economics_hawk',
        ideaBrief: 'Automated freight damage claims for mid-market 3PLs at 22% contingency.',
        callerPhone: '+14155550111',
      }),
    });
    assert.equal(prepRes.status, 201);
    const prepData = (await prepRes.json()) as {
      session: { id: string; sessionCode: string };
    };

    // 2. Speko fires call.pre_call when caller dials in
    const preCallBody = JSON.stringify({
      type: 'call.pre_call',
      call_id: 'speko_call_e2e_1',
      session_id: 'speko_call_e2e_1',
      direction: 'inbound',
      from: '+14155550111',
      to: '+14155550199',
      metadata: {},
    });
    const preRes = await fetch(`${baseUrl}/api/webhooks/speko`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...signPayload(preCallBody) },
      body: preCallBody,
    });
    assert.equal(preRes.status, 200);
    const preJson = (await preRes.json()) as {
      systemPrompt: string;
      voice: string;
      metadata: { pitchitSessionId: string };
    };
    assert.equal(preJson.metadata.pitchitSessionId, prepData.session.id);
    assert.ok(preJson.systemPrompt.includes('Automated freight damage claims'));

    // 3. Speko fires call.status = active
    const statusBody = JSON.stringify({
      type: 'call.status',
      call_id: 'speko_call_e2e_1',
      session_id: 'speko_call_e2e_1',
      status: 'active',
      sequence: 1,
    });
    const statusRes = await fetch(`${baseUrl}/api/webhooks/speko`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...signPayload(statusBody) },
      body: statusBody,
    });
    assert.equal(statusRes.status, 200);

    // 4. Speko fires call.report after hangup
    const reportBody = JSON.stringify({
      type: 'call.report',
      call_id: 'speko_call_e2e_1',
      session_id: 'speko_call_e2e_1',
      sequence: 2,
      duration_seconds: 185,
      outcome: 'follow_up_interview',
      summary: 'Strong 3PL wedge with $42k pilot recovery; must confirm gross margin.',
      recording_url: 'https://storage.example.com/rec_e2e_1.mp3',
      custom_data: {
        startup_name: 'DockProof AI',
        verdict: 'Term Sheet / Accept',
        target_customer: 'Regional 3PL warehouses',
      },
      transcript: {
        entries: [
          { id: '1', source: 'agent', text: 'What do you charge and what is your COGS?' },
          { id: '2', source: 'user', text: '22% contingency, $42k recovered across 3 paying pilots.' },
        ],
      },
    });
    const reportRes = await fetch(`${baseUrl}/api/webhooks/speko`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...signPayload(reportBody) },
      body: reportBody,
    });
    assert.equal(reportRes.status, 200);

    // 5. Verify memo is generated and persisted (scoped to owner X-Client-Id)
    const getRes = await fetch(`${baseUrl}/api/sessions/${prepData.session.id}`, {
      headers: { 'X-Client-Id': 'e2e_client_workspace_1' },
    });
    assert.equal(getRes.status, 200);
    const { session } = (await getRes.json()) as {
      session: {
        status: string;
        recordingUrl: string;
        memo: { startupName: string; verdict: string; convictionScore: number };
      };
    };
    assert.equal(session.status, 'completed');
    assert.equal(session.recordingUrl, 'https://storage.example.com/rec_e2e_1.mp3');
    assert.equal(session.memo.startupName, 'DockProof AI');
    assert.equal(session.memo.verdict, 'Term Sheet / Accept');
    assert.ok(session.memo.convictionScore >= 50);
  });

  it('validates E.164 phone number format on outbound dial', async () => {
    const res = await fetch(`${baseUrl}/api/sessions/outbound`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        to: '555-1234',
        personaId: 'operator_angel',
      }),
    });
    assert.equal(res.status, 400);
  });

  it('routes STT -> LLM (+tools) -> TTS via Speko Router with Idempotency-Key, all-or-nothing routing, and Request/Attempt ID tracing', async () => {
    const http = await import('node:http');
    const capturedRequests: Array<{
      path: string;
      idempotencyKey: string | undefined;
      auth: string | undefined;
      contentType: string | undefined;
      bodyText: string;
    }> = [];

    const mockRouter = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        const bodyText = Buffer.concat(chunks).toString('utf8');
        capturedRequests.push({
          path: req.url ?? '',
          idempotencyKey: req.headers['idempotency-key'] as string | undefined,
          auth: req.headers['authorization'],
          contentType: req.headers['content-type'],
          bodyText,
        });

        if (req.url === '/v1/models') {
          res.writeHead(200, {
            'Content-Type': 'application/json',
            'Speko-Request-ID': 'req_edge_models_1',
          });
          res.end(JSON.stringify({ models: [{ id: 'deepgram:nova-3' }] }));
          return;
        }

        if (req.url === '/v1/stt/transcriptions') {
          res.writeHead(200, {
            'Content-Type': 'application/json',
            'Speko-Request-ID': 'rreq_stt_101',
            'Speko-Attempt-ID': 'ratt_stt_201',
            'Speko-Provider': 'deepgram',
            'Speko-Model': 'nova-3',
            'Speko-Region': 'us-east-1',
          });
          res.end(
            JSON.stringify({
              text: 'We build autonomous freight claims recovery for 3PLs.',
              route: { provider: 'deepgram', model: 'nova-3', attempt_id: 'ratt_stt_201' },
              usage: { duration_ms: 2500 },
            }),
          );
          return;
        }

        if (req.url === '/v1/llm/responses') {
          res.writeHead(200, {
            'Content-Type': 'application/json',
            'Speko-Request-ID': 'rreq_llm_102',
            'Speko-Attempt-ID': 'ratt_llm_202',
            'Speko-Provider': 'openai',
            'Speko-Model': 'gpt-5.2',
          });
          res.end(
            JSON.stringify({
              id: 'resp_rreq_llm_102',
              route: { provider: 'openai', model: 'gpt-5.2', attempt_id: 'ratt_llm_202' },
              output: [
                {
                  type: 'message',
                  role: 'assistant',
                  content: [{ type: 'text', text: 'What is your gross margin after manual claim QA?' }],
                },
              ],
              stop_reason: 'stop',
            }),
          );
          return;
        }

        if (req.url === '/v1/tts/speech') {
          res.writeHead(200, {
            'Content-Type': 'application/octet-stream',
            'Speko-Request-ID': 'rreq_tts_103',
            'Speko-Attempt-ID': 'ratt_tts_203',
            'Speko-Provider': 'cartesia',
            'Speko-Model': 'sonic-3',
            'Speko-Usage-Characters': '48',
          });
          res.end(Buffer.alloc(160, 1));
          return;
        }

        res.writeHead(404);
        res.end();
      });
    });

    await new Promise<void>((resolve) => mockRouter.listen(0, '127.0.0.1', resolve));
    const addr = mockRouter.address();
    assert.ok(addr && typeof addr === 'object');

    const { config } = await import('../src/config.js');
    const prevKey = config.spekoApiKey;
    const prevRouterUrl = config.spekoRouterUrl;
    config.spekoApiKey = 'sk_live_mock_router_key';
    config.spekoRouterUrl = `http://127.0.0.1:${addr.port}`;

    try {
      // Verify GET /api/router/models
      const modelsRes = await fetch(`${baseUrl}/api/router/models`);
      assert.equal(modelsRes.status, 200);

      // Start Router voice session
      const startRes = await fetch(`${baseUrl}/api/sessions/router-start`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Client-Id': 'router_test_client_1',
        },
        body: JSON.stringify({
          personaId: 'unit_economics_hawk',
          ideaBrief: 'Freight damage claims recovery',
          objective: 'latency',
        }),
      });
      assert.equal(startRes.status, 201);
      const startData = (await startRes.json()) as {
        session: { id: string };
        audioWavBase64: string;
        traces: Array<{ requestId: string; attemptId: string }>;
      };
      assert.ok(startData.audioWavBase64.length > 10);
      assert.equal(startData.traces[0]?.requestId, 'rreq_tts_103');
      assert.equal(startData.traces[0]?.attemptId, 'ratt_tts_203');

      // Send WAV audio turn -> triggers STT -> LLM -> TTS
      const fakeWav = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(44, 0)]);
      const turnRes = await fetch(`${baseUrl}/api/sessions/${startData.session.id}/voice-turn`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Client-Id': 'router_test_client_1',
        },
        body: JSON.stringify({
          audioWavBase64: fakeWav.toString('base64'),
          objective: 'latency',
        }),
      });
      assert.equal(turnRes.status, 200);
      const turnData = (await turnRes.json()) as {
        userText: string;
        agentText: string;
        audioWavBase64: string;
        session: { routerTraces: Array<{ operation: string; requestId: string; attemptId: string }> };
      };

      assert.equal(turnData.userText, 'We build autonomous freight claims recovery for 3PLs.');
      assert.equal(turnData.agentText, 'What is your gross margin after manual claim QA?');
      // Opening TTS + turn STT + turn LLM + turn TTS = 4 traced calls
      assert.equal(turnData.session.routerTraces.length, 4);

      // Verify every POST carried Idempotency-Key & Authorization Bearer, and STT multipart order
      const posts = capturedRequests.filter((r) => r.path !== '/v1/models');
      assert.ok(posts.length >= 4);
      for (const p of posts) {
        assert.ok(p.idempotencyKey && p.idempotencyKey.length > 8, `Missing Idempotency-Key on ${p.path}`);
        assert.equal(p.auth, 'Bearer sk_live_mock_router_key');
      }

      const sttReq = capturedRequests.find((r) => r.path === '/v1/stt/transcriptions')!;
      const reqPartIdx = sttReq.bodyText.indexOf('name="request"');
      const audioPartIdx = sttReq.bodyText.indexOf('name="audio"');
      assert.ok(reqPartIdx !== -1 && audioPartIdx !== -1 && reqPartIdx < audioPartIdx);

      // Verify all-or-nothing routing object (never partial explicit mode)
      const { buildRoutingObject } = await import('../src/services/spekoRouter.js');
      assert.throws(() =>
        buildRoutingObject({ mode: 'explicit', provider: 'openai', model: '' }),
      );
      const autoObj = buildRoutingObject({
        mode: 'auto',
        objective: 'latency',
        allowProviders: ['deepgram', 'cartesia'],
      });
      assert.deepEqual(autoObj, {
        mode: 'auto',
        objective: 'latency',
        allow_providers: ['deepgram', 'cartesia'],
      });
    } finally {
      config.spekoApiKey = prevKey;
      config.spekoRouterUrl = prevRouterUrl;
      await new Promise<void>((resolve) => mockRouter.close(() => resolve()));
    }
  });

  it('returns fast 200 fallback on call.pre_call and lifecycle webhooks even with missing or malformed payloads', async () => {
    const preBody = JSON.stringify({
      type: 'call.pre_call',
      metadata: 'malformed-string-metadata',
      from: 12345,
    });
    const preRes = await fetch(`${baseUrl}/api/webhooks/speko`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...signPayload(preBody) },
      body: preBody,
    });
    assert.equal(preRes.status, 200);
    const preJson = (await preRes.json()) as {
      firstMessage: string;
      systemPrompt: string;
      voice: string;
      metadata: { personaId: string; sessionCode: string };
    };
    assert.ok(preJson.firstMessage.length > 10);
    assert.ok(preJson.systemPrompt.length > 20);
    assert.ok(preJson.voice.length > 0);
    assert.equal(preJson.metadata.personaId, 'skeptical_seed_vc');
    assert.ok(preJson.metadata.sessionCode.length > 0);

    const reportBody = JSON.stringify({
      type: 'call.report',
      sequence: 'not-a-number',
      transcript: 'malformed-transcript',
      custom_data: 'not-an-object',
    });
    const reportRes = await fetch(`${baseUrl}/api/webhooks/speko`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...signPayload(reportBody) },
      body: reportBody,
    });
    assert.equal(reportRes.status, 200);
    const reportJson = (await reportRes.json()) as { ok: boolean };
    assert.equal(reportJson.ok, true);
  });

  it('validates PUBLIC_BASE_URL format and detects ephemeral Cloudflare Quick Tunnel hostnames', async () => {
    const { validatePublicBaseUrlFormat, checkPublicTunnelReachability } = await import(
      '../src/utils/tunnelHealth.js'
    );

    const missing = validatePublicBaseUrlFormat('');
    assert.equal(missing.valid, false);
    assert.equal(missing.issue, 'missing');

    const httpOnly = validatePublicBaseUrlFormat('http://localhost:3001');
    assert.equal(httpOnly.valid, false);
    assert.equal(httpOnly.issue, 'not_https');

    const quick = validatePublicBaseUrlFormat('https://addressed-wins-pads-pty.trycloudflare.com');
    assert.equal(quick.valid, true);
    assert.equal(quick.isEphemeralQuickTunnel, true);

    const deadProbe = await checkPublicTunnelReachability(
      'https://nonexistent-pitchit-tunnel-check.trycloudflare.com',
      800,
    );
    assert.equal(deadProbe.ok, false);
    assert.equal(deadProbe.issue, 'unreachable');
  });

  it('enforces strict per-user X-Client-Id isolation while allowing signed Speko webhooks and session-code claims', async () => {
    const clientA = 'client-a-isolation-test';
    const clientB = 'client-b-isolation-test';

    // 1. User A prepares a private diligence session
    const prepA = await fetch(`${baseUrl}/api/sessions/prepare`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Client-Id': clientA,
      },
      body: JSON.stringify({
        personaId: 'skeptical_seed_vc',
        ideaBrief: 'Stealth proprietary semiconductor compiler for photonic chips.',
        callerPhone: '+14155550222',
      }),
    });
    assert.equal(prepA.status, 201);
    const { session: sessionA } = (await prepA.json()) as {
      session: { id: string; sessionCode: string; spekoSessionId: string | null };
    };

    // 2. User A sees their session; User B does NOT see User A's session in GET /api/sessions
    const listARes = await fetch(`${baseUrl}/api/sessions`, {
      headers: { 'X-Client-Id': clientA },
    });
    const listA = (await listARes.json()) as {
      sessions: Array<{ id: string; isDemo?: boolean }>;
    };
    assert.ok(listA.sessions.some((s) => s.id === sessionA.id));

    const listBRes = await fetch(`${baseUrl}/api/sessions`, {
      headers: { 'X-Client-Id': clientB },
    });
    const listB = (await listBRes.json()) as {
      sessions: Array<{ id: string; isDemo?: boolean }>;
    };
    assert.equal(listB.sessions.some((s) => s.id === sessionA.id), false);
    assert.ok(listB.sessions.every((s) => s.isDemo === true));

    // 3. User B gets 403 Forbidden on User A's single-session GET & mutation endpoints
    const getB = await fetch(`${baseUrl}/api/sessions/${sessionA.id}`, {
      headers: { 'X-Client-Id': clientB },
    });
    assert.equal(getB.status, 403);

    const syncB = await fetch(`${baseUrl}/api/sessions/${sessionA.id}/sync`, {
      method: 'POST',
      headers: { 'X-Client-Id': clientB },
    });
    assert.equal(syncB.status, 403);

    const txB = await fetch(`${baseUrl}/api/sessions/${sessionA.id}/client-transcript`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Client-Id': clientB,
      },
      body: JSON.stringify({ transcript: [{ source: 'user', text: 'hijack' }], finalize: false }),
    });
    assert.equal(txB.status, 403);

    const speakB = await fetch(`${baseUrl}/api/sessions/${sessionA.id}/speak`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Client-Id': clientB,
      },
      body: JSON.stringify({ text: 'hijack' }),
    });
    assert.equal(speakB.status, 403);

    // 4. Signed Speko webhook still updates User A's session without X-Client-Id
    const preBody = JSON.stringify({
      type: 'call.pre_call',
      call_id: 'speko_isolation_call_1',
      session_id: 'speko_isolation_call_1',
      metadata: { sessionCode: sessionA.sessionCode },
    });
    const preRes = await fetch(`${baseUrl}/api/webhooks/speko`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...signPayload(preBody) },
      body: preBody,
    });
    assert.equal(preRes.status, 200);

    const reportBody = JSON.stringify({
      type: 'call.report',
      call_id: 'speko_isolation_call_1',
      session_id: 'speko_isolation_call_1',
      sequence: 2,
      transcript: { entries: [{ id: '1', source: 'user', text: 'Photonic compiler pitch.' }] },
    });
    const repRes = await fetch(`${baseUrl}/api/webhooks/speko`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...signPayload(reportBody) },
      body: reportBody,
    });
    assert.equal(repRes.status, 200);

    // User A sees the updated status & memo; User B still gets 403
    const getA = await fetch(`${baseUrl}/api/sessions/${sessionA.id}`, {
      headers: { 'X-Client-Id': clientA },
    });
    assert.equal(getA.status, 200);
    const getAJson = (await getA.json()) as { session: { status: string; memo: unknown } };
    assert.equal(getAJson.session.status, 'completed');
    assert.ok(getAJson.session.memo);

    // 5. Unprepared cold inbound call is hidden until claimed via sessionCode
    const coldBody = JSON.stringify({
      type: 'call.pre_call',
      call_id: 'speko_cold_unclaimed_1',
      session_id: 'speko_cold_unclaimed_1',
      from: '+14155559999',
      metadata: {},
    });
    const coldRes = await fetch(`${baseUrl}/api/webhooks/speko`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...signPayload(coldBody) },
      body: coldBody,
    });
    assert.equal(coldRes.status, 200);
    const coldJson = (await coldRes.json()) as {
      metadata: { pitchitSessionId: string; sessionCode: string };
    };

    // Neither A nor B can read the cold call before claiming
    const coldBeforeClaim = await fetch(
      `${baseUrl}/api/sessions/${coldJson.metadata.pitchitSessionId}`,
      { headers: { 'X-Client-Id': clientB } },
    );
    assert.equal(coldBeforeClaim.status, 403);

    // User A claims it with sessionCode; User B cannot hijack it afterward
    const claimA = await fetch(`${baseUrl}/api/sessions/claim`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Client-Id': clientA,
      },
      body: JSON.stringify({ sessionCode: coldJson.metadata.sessionCode }),
    });
    assert.equal(claimA.status, 200);

    const claimB = await fetch(`${baseUrl}/api/sessions/claim`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Client-Id': clientB,
      },
      body: JSON.stringify({ sessionCode: coldJson.metadata.sessionCode }),
    });
    assert.equal(claimB.status, 403);
  });

  it('requires valid E.164 callerPhone on /sessions/prepare and matches inbound calls without sessionCode while keeping owner isolation', async () => {
    const ownerClient = 'inbound-phone-owner-1';
    const otherClient = 'inbound-phone-other-2';

    const missingRes = await fetch(`${baseUrl}/api/sessions/prepare`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Client-Id': ownerClient,
      },
      body: JSON.stringify({
        personaId: 'operator_angel',
        ideaBrief: 'Vertical payroll for maritime crews.',
      }),
    });
    assert.equal(missingRes.status, 400);

    const invalidRes = await fetch(`${baseUrl}/api/sessions/prepare`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Client-Id': ownerClient,
      },
      body: JSON.stringify({
        personaId: 'operator_angel',
        ideaBrief: 'Vertical payroll for maritime crews.',
        callerPhone: '12345',
      }),
    });
    assert.equal(invalidRes.status, 400);

    const prepRes = await fetch(`${baseUrl}/api/sessions/prepare`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Client-Id': ownerClient,
      },
      body: JSON.stringify({
        personaId: 'operator_angel',
        ideaBrief: 'Vertical payroll for maritime crews.',
        callerPhone: '+1 (415) 555-0333',
      }),
    });
    assert.equal(prepRes.status, 201);
    const prepJson = (await prepRes.json()) as {
      session: { id: string; callerPhone: string; personaId: string };
    };
    assert.equal(prepJson.session.callerPhone, '+14155550333');

    // Inbound call.pre_call arrives without sessionCode and with unprefixed digits in `from`
    const preCallBody = JSON.stringify({
      type: 'call.pre_call',
      call_id: 'speko_phone_match_1',
      session_id: 'speko_phone_match_1',
      direction: 'inbound',
      from: '14155550333',
      metadata: {},
    });
    const preRes = await fetch(`${baseUrl}/api/webhooks/speko`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...signPayload(preCallBody) },
      body: preCallBody,
    });
    assert.equal(preRes.status, 200);
    const preJson = (await preRes.json()) as {
      systemPrompt: string;
      metadata: { pitchitSessionId: string; personaId: string };
    };
    assert.equal(preJson.metadata.pitchitSessionId, prepJson.session.id);
    assert.equal(preJson.metadata.personaId, 'operator_angel');
    assert.ok(preJson.systemPrompt.includes('Vertical payroll for maritime crews.'));

    // Lifecycle call.report completes the memo under ownerClient
    const reportBody = JSON.stringify({
      type: 'call.report',
      call_id: 'speko_phone_match_1',
      session_id: 'speko_phone_match_1',
      sequence: 2,
      transcript: {
        entries: [{ id: '1', source: 'user', text: 'Maritime crew payroll with 12 fleets live.' }],
      },
    });
    const repRes = await fetch(`${baseUrl}/api/webhooks/speko`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...signPayload(reportBody) },
      body: reportBody,
    });
    assert.equal(repRes.status, 200);

    const ownerGet = await fetch(`${baseUrl}/api/sessions/${prepJson.session.id}`, {
      headers: { 'X-Client-Id': ownerClient },
    });
    assert.equal(ownerGet.status, 200);
    const ownerData = (await ownerGet.json()) as { session: { status: string; memo: unknown } };
    assert.equal(ownerData.session.status, 'completed');
    assert.ok(ownerData.session.memo);

    const otherGet = await fetch(`${baseUrl}/api/sessions/${prepJson.session.id}`, {
      headers: { 'X-Client-Id': otherClient },
    });
    assert.equal(otherGet.status, 403);
  });
});
