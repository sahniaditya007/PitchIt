export type PersonaId =
  | 'skeptical_seed_vc'
  | 'unit_economics_hawk'
  | 'hype_contrarian'
  | 'accelerator_partner'
  | 'operator_angel';

export interface PersonaSummary {
  id: PersonaId;
  name: string;
  firmRole: string;
  tagline: string;
  focusAreas: string[];
  accentColor: string;
  openingLine: string;
}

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
  channel: 'phone_inbound' | 'phone_outbound' | 'browser' | 'router_voice' | 'demo';
  personaId: PersonaId;
  ideaBrief: string;
  callerPhone: string | null;
  status: CallStatus;
  durationSeconds: number | null;
  recordingUrl: string | null;
  spekoOutcome: string | null;
  spekoSummary: string | null;
  transcript: TranscriptEntry[];
  toolEvents: ToolEventRecord[];
  routerTraces?: RouterTraceRecord[];
  memo: DiligenceMemo | null;
  isDemo?: boolean;
  isPublicDemo: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AppConfigResponse {
  hotlinePhoneNumber: string | null;
  spekoConfigured: boolean;
  agentConfigured: boolean;
  personas: PersonaSummary[];
}
