import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import type { PersonaId } from './personas.js';
import { normalizePhoneToE164 } from './utils/phone.js';

export type CallStatus =
  | 'prepared'
  | 'ringing'
  | 'in_diligence'
  | 'generating_memo'
  | 'completed'
  | 'failed';

export type VerdictType =
  | 'Term Sheet / Accept'
  | 'Follow-Up Interview'
  | 'Hard Pass';

export interface TranscriptEntry {
  id: string;
  source: 'user' | 'agent' | 'system';
  text: string;
  timestamp?: string;
}

export interface CompetitorFinding {
  name: string;
  summary: string;
  differentiationGap: string;
  url?: string;
}

export interface AcceleratorMatch {
  name: string;
  fitScore: number;
  checkSizeOrTerms: string;
  applicationAngle: string;
  readinessGap: string;
}

export interface AngelProfileMatch {
  archetype: string;
  typicalCheck: string;
  whatTheyLookFor: string;
  recommendedPath: string;
}

export interface DiligenceMemo {
  startupName: string;
  oneLiner: string;
  verdict: VerdictType;
  convictionScore: number;
  verdictRationale: string;
  competitorsFound: CompetitorFinding[];
  differentiationAssessment: string;
  recommendedFundingPath: {
    primaryPath: 'Bootstrap First' | 'Target Angels' | 'Apply to Accelerator' | 'Pre-Seed VC';
    summary: string;
    accelerators: AcceleratorMatch[];
    angelProfiles: AngelProfileMatch[];
  };
  targetCustomerAndWedge: {
    idealFirstCustomer: string;
    distributionWedge: string;
    whyTheyPayNow: string;
  };
  risksAndBlindSpots: string[];
  sevenDayRoadmap: Array<{ day: string; action: string; successMetric: string }>;
  shareableTagline: string;
  generatedBy: 'speko_llm' | 'heuristic_fallback' | 'seeded_demo';
}

export interface ToolEventRecord {
  id: string;
  tool: string;
  timestamp: string;
  args: Record<string, unknown>;
  resultSummary: string;
  rawResult: unknown;
}

export interface RouterTraceRecord {
  id: string;
  operation: 'stt' | 'tts' | 'llm' | 'models';
  requestId: string | null;
  attemptId: string | null;
  provider: string | null;
  model: string | null;
  region: string | null;
  usageCharacters?: number | null;
  idempotencyKey?: string | null;
  timestamp: string;
}

export interface DiligenceSession {
  id: string;
  sessionCode: string;
  spekoSessionId: string | null;
  ownerId: string | null;
  isDemo: boolean;
  channel: 'phone_inbound' | 'phone_outbound' | 'browser' | 'router_voice' | 'demo';
  personaId: PersonaId;
  ideaBrief: string;
  callerPhone: string | null;
  status: CallStatus;
  lastSequence: number;
  durationSeconds: number | null;
  recordingUrl: string | null;
  spekoOutcome: string | null;
  spekoSummary: string | null;
  transcript: TranscriptEntry[];
  toolEvents: ToolEventRecord[];
  routerTraces: RouterTraceRecord[];
  memo: DiligenceMemo | null;
  isPublicDemo: boolean;
  createdAt: string;
  updatedAt: string;
}

let db: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (db) return db;
  const dbPath =
    process.env.SQLITE_DB_PATH ||
    process.env.DATABASE_PATH ||
    config.databasePath;
  const dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      session_code TEXT UNIQUE NOT NULL,
      speko_session_id TEXT UNIQUE,
      owner_id TEXT,
      is_demo INTEGER NOT NULL DEFAULT 0,
      channel TEXT NOT NULL,
      persona_id TEXT NOT NULL,
      idea_brief TEXT NOT NULL DEFAULT '',
      caller_phone TEXT,
      status TEXT NOT NULL,
      last_sequence INTEGER NOT NULL DEFAULT 0,
      duration_seconds INTEGER,
      recording_url TEXT,
      speko_outcome TEXT,
      speko_summary TEXT,
      transcript_json TEXT NOT NULL DEFAULT '[]',
      tool_events_json TEXT NOT NULL DEFAULT '[]',
      router_traces_json TEXT NOT NULL DEFAULT '[]',
      memo_json TEXT,
      is_public_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_speko_id ON sessions(speko_session_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_code ON sessions(session_code);
    CREATE INDEX IF NOT EXISTS idx_sessions_phone ON sessions(caller_phone);
  `);
  // Non-destructive migrations for existing DB files
  for (const ddl of [
    "ALTER TABLE sessions ADD COLUMN router_traces_json TEXT NOT NULL DEFAULT '[]'",
    'ALTER TABLE sessions ADD COLUMN owner_id TEXT',
    'ALTER TABLE sessions ADD COLUMN is_demo INTEGER NOT NULL DEFAULT 0',
  ]) {
    try {
      db.exec(ddl);
    } catch {
      // column already exists
    }
  }
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_sessions_owner ON sessions(owner_id);
    UPDATE sessions
    SET is_demo = 1, owner_id = COALESCE(owner_id, 'demo')
    WHERE is_public_demo = 1;
  `);
  seedDemoMemos(db);
  return db;
}

function rowToSession(row: Record<string, unknown>): DiligenceSession {
  const isDemo = Boolean(row.is_demo) || Boolean(row.is_public_demo);
  return {
    id: String(row.id),
    sessionCode: String(row.session_code),
    spekoSessionId: row.speko_session_id ? String(row.speko_session_id) : null,
    ownerId: row.owner_id ? String(row.owner_id) : null,
    isDemo,
    channel: row.channel as DiligenceSession['channel'],
    personaId: row.persona_id as PersonaId,
    ideaBrief: String(row.idea_brief ?? ''),
    callerPhone: row.caller_phone ? String(row.caller_phone) : null,
    status: row.status as CallStatus,
    lastSequence: Number(row.last_sequence ?? 0),
    durationSeconds:
      row.duration_seconds !== null && row.duration_seconds !== undefined
        ? Number(row.duration_seconds)
        : null,
    recordingUrl: row.recording_url ? String(row.recording_url) : null,
    spekoOutcome: row.speko_outcome ? String(row.speko_outcome) : null,
    spekoSummary: row.speko_summary ? String(row.speko_summary) : null,
    transcript: JSON.parse(String(row.transcript_json ?? '[]')) as TranscriptEntry[],
    toolEvents: JSON.parse(String(row.tool_events_json ?? '[]')) as ToolEventRecord[],
    routerTraces: JSON.parse(String(row.router_traces_json ?? '[]')) as RouterTraceRecord[],
    memo: row.memo_json
      ? (JSON.parse(String(row.memo_json)) as DiligenceMemo)
      : null,
    isPublicDemo: Boolean(row.is_public_demo) || isDemo,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function createSessionRecord(input: {
  id: string;
  sessionCode: string;
  spekoSessionId?: string | null;
  ownerId?: string | null;
  isDemo?: boolean;
  channel: DiligenceSession['channel'];
  personaId: PersonaId;
  ideaBrief?: string;
  callerPhone?: string | null;
  status?: CallStatus;
  isPublicDemo?: boolean;
}): DiligenceSession {
  const database = getDb();
  const now = new Date().toISOString();
  const demoFlag = input.isDemo || input.isPublicDemo ? 1 : 0;
  database
    .prepare(
      `INSERT INTO sessions (
        id, session_code, speko_session_id, owner_id, is_demo, channel, persona_id, idea_brief,
        caller_phone, status, last_sequence, transcript_json, tool_events_json,
        is_public_demo, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '[]', '[]', ?, ?, ?)`,
    )
    .run(
      input.id,
      input.sessionCode.toUpperCase(),
      input.spekoSessionId ?? null,
      input.ownerId ?? (demoFlag ? 'demo' : null),
      demoFlag,
      input.channel,
      input.personaId,
      input.ideaBrief ?? '',
      input.callerPhone ?? null,
      input.status ?? 'prepared',
      demoFlag,
      now,
      now,
    );
  return getSessionById(input.id)!;
}

export function getSessionById(id: string): DiligenceSession | null {
  const row = getDb()
    .prepare('SELECT * FROM sessions WHERE id = ?')
    .get(id) as Record<string, unknown> | undefined;
  return row ? rowToSession(row) : null;
}

export function getSessionBySpekoId(spekoSessionId: string): DiligenceSession | null {
  const row = getDb()
    .prepare('SELECT * FROM sessions WHERE speko_session_id = ?')
    .get(spekoSessionId) as Record<string, unknown> | undefined;
  return row ? rowToSession(row) : null;
}

export function getSessionByCode(code: string): DiligenceSession | null {
  const row = getDb()
    .prepare('SELECT * FROM sessions WHERE session_code = ?')
    .get(code.trim().toUpperCase()) as Record<string, unknown> | undefined;
  return row ? rowToSession(row) : null;
}

export function findLatestPreparedSessionForPhone(
  phone: string,
): DiligenceSession | null {
  const trimmed = phone.trim();
  if (!trimmed) return null;
  const normalized = normalizePhoneToE164(trimmed);
  const candidates =
    normalized && normalized !== trimmed
      ? [normalized, trimmed]
      : [normalized ?? trimmed];

  const row = (
    candidates.length === 2
      ? getDb()
          .prepare(
            `SELECT * FROM sessions
             WHERE channel = 'phone_inbound'
               AND status IN ('prepared', 'ringing')
               AND (caller_phone = ? OR caller_phone = ?)
             ORDER BY created_at DESC LIMIT 1`,
          )
          .get(candidates[0], candidates[1])
      : getDb()
          .prepare(
            `SELECT * FROM sessions
             WHERE channel = 'phone_inbound'
               AND status IN ('prepared', 'ringing')
               AND caller_phone = ?
             ORDER BY created_at DESC LIMIT 1`,
          )
          .get(candidates[0])
  ) as Record<string, unknown> | undefined;
  return row ? rowToSession(row) : null;
}

export function listRecentSessions(limit = 20): DiligenceSession[] {
  const rows = getDb()
    .prepare('SELECT * FROM sessions ORDER BY created_at DESC LIMIT ?')
    .all(limit) as Record<string, unknown>[];
  return rows.map(rowToSession);
}

export function listSessionsForOwner(
  ownerId: string | null,
  limit = 25,
): DiligenceSession[] {
  if (!ownerId) {
    const rows = getDb()
      .prepare(
        'SELECT * FROM sessions WHERE is_demo = 1 OR is_public_demo = 1 ORDER BY created_at DESC LIMIT ?',
      )
      .all(limit) as Record<string, unknown>[];
    return rows.map(rowToSession);
  }
  const rows = getDb()
    .prepare(
      `SELECT * FROM sessions
       WHERE owner_id = ? OR is_demo = 1 OR is_public_demo = 1
       ORDER BY is_demo ASC, created_at DESC
       LIMIT ?`,
    )
    .all(ownerId, limit) as Record<string, unknown>[];
  return rows.map(rowToSession);
}

export function updateSessionRecord(
  id: string,
  patch: Partial<{
    spekoSessionId: string | null;
    ownerId: string | null;
    channel: DiligenceSession['channel'];
    personaId: PersonaId;
    ideaBrief: string;
    callerPhone: string | null;
    status: CallStatus;
    lastSequence: number;
    durationSeconds: number | null;
    recordingUrl: string | null;
    spekoOutcome: string | null;
    spekoSummary: string | null;
    transcript: TranscriptEntry[];
    toolEvents: ToolEventRecord[];
    routerTraces: RouterTraceRecord[];
    memo: DiligenceMemo | null;
  }>,
): DiligenceSession | null {
  const current = getSessionById(id);
  if (!current) return null;
  const now = new Date().toISOString();

  getDb()
    .prepare(
      `UPDATE sessions SET
        speko_session_id = ?,
        owner_id = ?,
        channel = ?,
        persona_id = ?,
        idea_brief = ?,
        caller_phone = ?,
        status = ?,
        last_sequence = ?,
        duration_seconds = ?,
        recording_url = ?,
        speko_outcome = ?,
        speko_summary = ?,
        transcript_json = ?,
        tool_events_json = ?,
        router_traces_json = ?,
        memo_json = ?,
        updated_at = ?
      WHERE id = ?`,
    )
    .run(
      patch.spekoSessionId !== undefined ? patch.spekoSessionId : current.spekoSessionId,
      patch.ownerId !== undefined ? patch.ownerId : current.ownerId,
      patch.channel ?? current.channel,
      patch.personaId ?? current.personaId,
      patch.ideaBrief ?? current.ideaBrief,
      patch.callerPhone !== undefined ? patch.callerPhone : current.callerPhone,
      patch.status ?? current.status,
      patch.lastSequence ?? current.lastSequence,
      patch.durationSeconds !== undefined
        ? patch.durationSeconds
        : current.durationSeconds,
      patch.recordingUrl !== undefined ? patch.recordingUrl : current.recordingUrl,
      patch.spekoOutcome !== undefined ? patch.spekoOutcome : current.spekoOutcome,
      patch.spekoSummary !== undefined ? patch.spekoSummary : current.spekoSummary,
      JSON.stringify(patch.transcript ?? current.transcript),
      JSON.stringify(patch.toolEvents ?? current.toolEvents),
      JSON.stringify(patch.routerTraces ?? current.routerTraces),
      patch.memo !== undefined
        ? patch.memo
          ? JSON.stringify(patch.memo)
          : null
        : current.memo
          ? JSON.stringify(current.memo)
          : null,
      now,
      id,
    );

  return getSessionById(id);
}

export function appendToolEventToSession(
  spekoSessionId: string | undefined,
  event: ToolEventRecord,
): void {
  if (!spekoSessionId) return;
  const session = getSessionBySpekoId(spekoSessionId);
  if (!session) return;
  const events = [...session.toolEvents, event];
  updateSessionRecord(session.id, { toolEvents: events });
}

export function appendRouterTracesToSession(
  localSessionId: string,
  traces: RouterTraceRecord[],
): DiligenceSession | null {
  if (traces.length === 0) return getSessionById(localSessionId);
  const session = getSessionById(localSessionId);
  if (!session) return null;
  return updateSessionRecord(localSessionId, {
    routerTraces: [...session.routerTraces, ...traces],
  });
}

function seedDemoMemos(database: DatabaseSync): void {
  const countRow = database
    .prepare('SELECT COUNT(*) as cnt FROM sessions')
    .get() as { cnt: number };
  if (countRow.cnt > 0) return;

  const demos: Array<{
    id: string;
    code: string;
    persona: PersonaId;
    brief: string;
    duration: number;
    transcript: TranscriptEntry[];
    memo: DiligenceMemo;
  }> = [
    {
      id: 'demo-freight-claim',
      code: 'DEMO01',
      persona: 'unit_economics_hawk',
      brief: 'Autonomous freight-damage claims recovery agent for mid-market 3PL warehouses.',
      duration: 214,
      transcript: [
        {
          id: 't1',
          source: 'agent',
          text: "I'm the Unit-Economics Hawk. Tell me what you're selling, what you charge, and what it costs you to serve one warehouse.",
        },
        {
          id: 't2',
          source: 'user',
          text: 'We automate freight damage claims for 3PL warehouses. We take 22% of recovered claims, and average mid-market 3PL leaves $180k/year on the table.',
        },
        {
          id: 't3',
          source: 'agent',
          text: "Contingency pricing sounds nice until carriers slow-pay you for 90 days. What's your human QA cost per claim when a BOL photo is blurry?",
        },
        {
          id: 't4',
          source: 'user',
          text: 'Right now two founders review edge cases, maybe 8 minutes per disputed claim, and we already recovered $42k across 3 pilot warehouses in 6 weeks.',
        },
        {
          id: 't5',
          source: 'agent',
          text: "I just pulled CargoClaims AI and Loop Logistics—both focus on invoice audits, not physical OS&D damage photo workflows. That's a real wedge. Verdict: Follow-Up Interview at 78 conviction. Keep the 22% contingency for fast closes, add a $500/mo base SaaS fee for audit compliance, and apply to YC or Techstars Supply Chain.",
        },
      ],
      memo: {
        startupName: 'DockProof AI',
        oneLiner: 'Automated OS&D freight-damage claims recovery for mid-market 3PLs.',
        verdict: 'Term Sheet / Accept',
        convictionScore: 82,
        verdictRationale:
          'Strong non-obvious workflow wedge ($42k recovered in 6 weeks across 3 pilots) in an unsexy category where invoice auditors like Loop do not own dock-level photo evidence.',
        competitorsFound: [
          {
            name: 'Loop (loop.com)',
            summary: 'AI freight audit and payment platform for enterprise supply chains.',
            differentiationGap:
              'Loop focuses on invoice-to-contract rating discrepancies rather than dock-level physical damage evidence capture.',
          },
          {
            name: '71lbs / Refund Retriever',
            summary: 'Automated small-parcel late-delivery and FedEx/UPS refund recovery.',
            differentiationGap:
              'Commoditized parcel refunds; LTL/FTL OS&D pallet damage claims require multi-party photo & BOL reconciliation.',
          },
        ],
        differentiationAssessment:
          'High wedge clarity. Owning dock-camera photo + WMS integration creates proprietary carrier dispute win-rate data.',
        recommendedFundingPath: {
          primaryPath: 'Apply to Accelerator',
          summary:
            'With live pilot recoveries and strong unit math, you are prime for a top-tier accelerator or logistics-focused operator angels before raising a full priced Seed.',
          accelerators: [
            {
              name: 'Y Combinator',
              fitScore: 91,
              checkSizeOrTerms: '$500k standard deal ($125k for 7% + $375k uncapped MFN SAFE)',
              applicationAngle:
                'Lead with "$42k recovered for 3 3PLs in 6 weeks" and emphasize boring, high-margin B2B back-office automation.',
              readinessGap: 'Convert at least 2 pilot warehouses to signed annual contracts before interviews.',
            },
            {
              name: 'Techstars Supply Chain / Logistics',
              fitScore: 86,
              checkSizeOrTerms: '$120k ($20k equity + $100k convertible note)',
              applicationAngle:
                'Direct carrier & 3PL enterprise mentor network accelerates LTL carrier portal integrations.',
              readinessGap: 'Document exact gross margin excluding founder manual QA hours.',
            },
          ],
          angelProfiles: [
            {
              archetype: 'Supply Chain & Freight-Tech Operator Angels',
              typicalCheck: '$25k - $50k',
              whatTheyLookFor: 'Real 3PL intros, WMS integration speed (Manhattan/3PL Central), and claim win rate.',
              recommendedPath: 'Target ex-Flexport, Project44, or Convoy early operators on LinkedIn.',
            },
          ],
        },
        targetCustomerAndWedge: {
          idealFirstCustomer: 'Regional 3PL warehouses doing 500–3,000 LTL pallets/month with manual spreadsheet claims.',
          distributionWedge: 'Free 60-day historical claims audit using exported WMS OS&D logs.',
          whyTheyPayNow: 'Zero upfront budget risk via contingency share plus rising carrier claim rejections.',
        },
        risksAndBlindSpots: [
          'Pure contingency revenue creates 60–90 day cash-collection lag as volume scales.',
          'Carrier portals may rate-limit or block automated claim submissions without EDI/API partnerships.',
          'Hidden human-in-the-loop review labor could compress gross margins below 70% if photo quality is poor.',
        ],
        sevenDayRoadmap: [
          { day: 'Day 1-2', action: 'Measure exact founder minutes spent per claim across all 3 pilots to compute true COGS.', successMetric: 'True gross margin % documented' },
          { day: 'Day 3-4', action: 'Pitch a $499/mo platform floor + 15% recovery fee to 2 new 3PL prospects.', successMetric: '1 LOI or pricing validation call' },
          { day: 'Day 5-7', action: 'Automate top 2 LTL carrier claim packet templates and submit batch.', successMetric: 'Zero manual edits on standard claims' },
        ],
        shareableTagline: '82/100 Conviction · Term Sheet / Accept — "Unsexy $42k pilot traction beats pitch-deck vaporware."',
        generatedBy: 'seeded_demo',
      },
    },
    {
      id: 'demo-ai-meeting-notes',
      code: 'DEMO02',
      persona: 'hype_contrarian',
      brief: 'AI meeting assistant that joins Zoom calls, summarizes action items, and syncs to Notion.',
      duration: 162,
      transcript: [
        {
          id: 't1',
          source: 'agent',
          text: 'Pitch me without saying AI, platform, or productivity—and tell me why Zoom, Google Meet, and Notion do not eat this alive next quarter.',
        },
        {
          id: 't2',
          source: 'user',
          text: 'Well, our assistant has much cleaner templates and integrates across Slack and Notion automatically for startups.',
        },
        {
          id: 't3',
          source: 'agent',
          text: 'Granola, Otter, Fireflies, and Fathom already own horizontal note-taking, plus Zoom AI Companion is free. Cleaner templates are a feature, not a company. Pivot to a vertical where notes trigger regulated compliance workflows, or hard pass.',
        },
      ],
      memo: {
        startupName: 'SyncNotes',
        oneLiner: 'Horizontal AI meeting summarizer syncing Zoom notes to Notion and Slack.',
        verdict: 'Hard Pass',
        convictionScore: 28,
        verdictRationale:
          'Zero defensibility against bundled incumbents (Zoom AI Companion, Google Gemini in Meet, Notion AI) and heavily funded horizontal leaders (Granola, Otter, Fireflies).',
        competitorsFound: [
          {
            name: 'Granola',
            summary: 'Bot-free AI notepad built for founders and operators with deep template customization.',
            differentiationGap: 'Already owns the startup founder aesthetic and bot-free recording UX.',
          },
          {
            name: 'Fireflies.ai & Fathom',
            summary: 'Established meeting transcription bots with free tiers and native CRM/Notion sync.',
            differentiationGap: 'Free distribution + deep CRM integrations make horizontal switching unviable.',
          },
        ],
        differentiationAssessment:
          'Fatal "feature-not-a-company" trap. Better templates can be copied in a weekend.',
        recommendedFundingPath: {
          primaryPath: 'Bootstrap First',
          summary:
            'Do NOT raise VC or apply to top accelerators with a horizontal note-taker. Either pivot to a high-stakes regulated vertical (clinical, legal intake, insurance adjusting) or keep it a lean lifestyle micro-SaaS.',
          accelerators: [
            {
              name: 'South Park Commons (Founder Fellowship)',
              fitScore: 62,
              checkSizeOrTerms: '$400k + $600k follow-on (pre-idea / pivot exploration)',
              applicationAngle: 'Only viable if framed around exploring a deeper workflow pivot beyond generic notes.',
              readinessGap: 'Current idea lacks non-obvious insight.',
            },
          ],
          angelProfiles: [
            {
              archetype: 'Micro-SaaS / Indie Operators',
              typicalCheck: 'Self-funded / $0 outside capital',
              whatTheyLookFor: 'Profitable niche SEO/AppSumo distribution, not venture scale.',
              recommendedPath: 'Do not pitch institutional angels until pivoting to an actionable vertical wedge.',
            },
          ],
        },
        targetCustomerAndWedge: {
          idealFirstCustomer: 'Pivot away from "startups" toward a vertical like M&A due diligence calls or construction subcontractor field check-ins.',
          distributionWedge: 'Embed inside an industry-specific system of record where Notion/Zoom are absent.',
          whyTheyPayNow: 'Current general-purpose tools fail vertical terminology and downstream ERP/compliance entry.',
        },
        risksAndBlindSpots: [
          '100% platform wipeout risk from Zoom, Meet, and Notion bundling summaries for $0.',
          'No switching cost once transcripts live in Notion.',
          'Severe CAC inflation in the most crowded SaaS keyword category on Google.',
        ],
        sevenDayRoadmap: [
          { day: 'Day 1-2', action: 'Interview 10 professionals in one unsexy vertical (e.g., HVAC estimators, clinical intake coordinators).', successMetric: 'Identify 1 post-call workflow taking >30 mins/day' },
          { day: 'Day 3-5', action: 'Rebuild output directly into their vertical software instead of Notion.', successMetric: '1 working vertical prototype' },
          { day: 'Day 6-7', action: 'Ask 3 prospects to pay $99/mo upfront for the vertical workflow.', successMetric: 'At least 1 paid pilot commitment' },
        ],
        shareableTagline: '28/100 Conviction · Hard Pass — "Zoom & Granola already eat horizontal notes for breakfast. Pivot to a vertical workflow."',
        generatedBy: 'seeded_demo',
      },
    },
    {
      id: 'demo-voice-clinic',
      code: 'DEMO03',
      persona: 'accelerator_partner',
      brief: 'Bilingual AI phone triage & prior-auth follow-up agent for independent dental and ortho clinics.',
      duration: 196,
      transcript: [
        {
          id: 't1',
          source: 'agent',
          text: 'Accelerator Selection Partner here. Have you launched, and how many clinic owners did you talk to this week?',
        },
        {
          id: 't2',
          source: 'user',
          text: 'We launched 4 weeks ago, live in 6 dental clinics in Texas handling English and Spanish missed calls. Growing 25% week-over-week in booked appointments and charging $650 a month.',
        },
        {
          id: 't3',
          source: 'agent',
          text: 'Okay, $3,900 MRR in 4 weeks with bilingual routing is real movement. Competitors like TrueLark and Peerlogic are already in dental—why do clinics pick you over TrueLark?',
        },
        {
          id: 't4',
          source: 'user',
          text: 'TrueLark is mostly SMS webchat and struggles with live Spanglish switching + OpenDental writeback without a 3-week onboarding.',
        },
        {
          id: 't5',
          source: 'agent',
          text: 'Sharp answer. Verdict: Follow-Up Interview at 74 conviction. Nail your 10-minute OpenDental setup and target 15% weekly MRR growth before applying to YC or PearX.',
        },
      ],
      memo: {
        startupName: 'BocaVoice',
        oneLiner: 'Bilingual English/Spanish AI phone triage with instant OpenDental booking.',
        verdict: 'Follow-Up Interview',
        convictionScore: 74,
        verdictRationale:
          'Strong early velocity ($3.9k MRR across 6 clinics in 4 weeks) and clear bilingual wedge, but must prove retention and low-churn OpenDental PMS lock-in against funded incumbents.',
        competitorsFound: [
          {
            name: 'TrueLark / Weave',
            summary: 'Patient engagement and AI receptionist tools widely adopted across US dental practices.',
            differentiationGap:
              'Heavy SMS-first workflows and sluggish live bilingual code-switching during high-volume inbound calls.',
          },
          {
            name: 'Peerlogic',
            summary: 'Dental call intelligence and conversational AI analytics.',
            differentiationGap: 'Focused more on call scoring/analytics than instant two-way PMS booking.',
          },
        ],
        differentiationAssessment:
          'Real-time English/Spanish code-switching + zero-touch OpenDental writeback is a strong regional wedge in TX, CA, and FL.',
        recommendedFundingPath: {
          primaryPath: 'Apply to Accelerator',
          summary:
            'Apply immediately to YC or PearX with weekly MRR growth metrics, supplemented by $100k-$250k from healthcare/SMB operator angels.',
          accelerators: [
            {
              name: 'Y Combinator',
              fitScore: 88,
              checkSizeOrTerms: '$500k standard deal',
              applicationAngle: 'Highlight $3.9k MRR in 4 weeks and 10-minute self-serve OpenDental onboarding.',
              readinessGap: 'Show 60-day logo retention and prove clinics do not churn after honeymoon month.',
            },
            {
              name: 'PearX (Pear VC)',
              fitScore: 81,
              checkSizeOrTerms: '$250k - $2M pre-seed cohort',
              applicationAngle: 'Vertical AI replacing legacy DSO front-desk bottlenecks.',
              readinessGap: 'Clarify DSO expansion strategy beyond single-location clinics.',
            },
          ],
          angelProfiles: [
            {
              archetype: 'Dental / Healthcare SMB SaaS Angels',
              typicalCheck: '$25k - $50k',
              whatTheyLookFor: 'Low onboarding friction, HIPAA BAA readiness, and multi-clinic DSO pull.',
              recommendedPath: 'Reach out to early execs from Weave, Curve Dental, or Tend.',
            },
          ],
        },
        targetCustomerAndWedge: {
          idealFirstCustomer: 'Independent & 2–5 location dental practices in Texas, Florida, and California with >30% Spanish-speaking patients.',
          distributionWedge: 'Call clinics after 5 PM, record missed-call dropoff, and demo live bilingual booking.',
          whyTheyPayNow: 'Each missed implant/ortho consultation costs $1,500+ in lost chair revenue.',
        },
        risksAndBlindSpots: [
          'OpenDental / Dentrix PMS integration fragility can trigger silent booking failures.',
          'HIPAA BAA compliance and call recording consent rules across states.',
          'SMB dental churn risk if front-desk staff feels bypassed rather than assisted.',
        ],
        sevenDayRoadmap: [
          { day: 'Day 1-2', action: 'Audit every failed or dropped booking across the 6 live clinics.', successMetric: '<1% booking sync error rate' },
          { day: 'Day 3-5', action: 'Walk into 15 local bilingual clinics after lunch with a live phone demo.', successMetric: '3 new paid trials closed' },
          { day: 'Day 6-7', action: 'Publish a 60-second live Spanglish booking demo video for DSO outreach.', successMetric: '2 DSO multi-location intros booked' },
        ],
        shareableTagline: '74/100 Conviction · Follow-Up Interview — "$3.9k MRR in 4 weeks; prove retention & crush DSO distribution."',
        generatedBy: 'seeded_demo',
      },
    },
  ];

  const now = new Date().toISOString();
  const stmt = database.prepare(`
    INSERT INTO sessions (
      id, session_code, speko_session_id, owner_id, is_demo, channel, persona_id, idea_brief,
      caller_phone, status, last_sequence, duration_seconds, recording_url,
      speko_outcome, speko_summary, transcript_json, tool_events_json,
      memo_json, is_public_demo, created_at, updated_at
    ) VALUES (?, ?, NULL, 'demo', 1, 'demo', ?, ?, NULL, 'completed', 5, ?, NULL, ?, ?, ?, '[]', ?, 1, ?, ?)
  `);

  for (const d of demos) {
    stmt.run(
      d.id,
      d.code,
      d.persona,
      d.brief,
      d.duration,
      d.memo.verdict,
      d.memo.verdictRationale,
      JSON.stringify(d.transcript),
      JSON.stringify(d.memo),
      now,
      now,
    );
  }
}
