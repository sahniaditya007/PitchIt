import type { AcceleratorMatch, AngelProfileMatch } from '../db.js';

export interface FundingMatchArgs {
  idea_summary?: string;
  stage?: string;
  domain?: string;
  geography?: string;
  traction?: string;
  funding_need?: string;
}

interface AcceleratorCatalogEntry {
  name: string;
  domains: string[];
  stages: string[];
  geos: string[];
  terms: string;
  whatTheyLookFor: string;
}

const ACCELERATOR_CATALOG: AcceleratorCatalogEntry[] = [
  {
    name: 'Y Combinator',
    domains: ['b2b', 'saas', 'ai', 'devtools', 'fintech', 'health', 'consumer', 'marketplace', 'logistics', 'general'],
    stages: ['idea', 'mvp', 'pre-seed', 'seed', 'early_revenue'],
    geos: ['global', 'us', 'north america'],
    terms: '$500k ($125k for 7% + $375k uncapped MFN SAFE)',
    whatTheyLookFor: 'Technical founders shipping fast, weekly user/revenue growth, and authentic customer insight.',
  },
  {
    name: 'Techstars',
    domains: ['b2b', 'saas', 'fintech', 'health', 'supply chain', 'logistics', 'climate', 'enterprise', 'general'],
    stages: ['mvp', 'pre-seed', 'early_revenue'],
    geos: ['global', 'us', 'europe'],
    terms: '$120k ($20k equity + $100k convertible note)',
    whatTheyLookFor: 'Coachable teams, industry mentor leverage, and early pilot validation in vertical markets.',
  },
  {
    name: 'Antler',
    domains: ['ai', 'b2b', 'fintech', 'climate', 'consumer', 'general'],
    stages: ['idea', 'pre-team', 'mvp'],
    geos: ['global', 'europe', 'asia', 'us', 'uk', 'singapore', 'india'],
    terms: '$100k - $250k pre-seed check (varies by regional cohort)',
    whatTheyLookFor: 'Day-zero founders looking for co-founder matching or first institutional capital before full traction.',
  },
  {
    name: 'Entrepreneur First (EF)',
    domains: ['ai', 'devtools', 'deeptech', 'biotech', 'security', 'infra'],
    stages: ['idea', 'pre-team', 'research'],
    geos: ['europe', 'uk', 'us', 'india', 'singapore', 'global'],
    terms: '£80k / $250k equivalent pre-seed investment on formation',
    whatTheyLookFor: 'Exceptional technical edge or domain spike ready to form a high-conviction deep-tech company.',
  },
  {
    name: 'Seedcamp',
    domains: ['b2b', 'saas', 'fintech', 'ai', 'devtools', 'enterprise'],
    stages: ['pre-seed', 'seed', 'mvp', 'early_revenue'],
    geos: ['europe', 'uk', 'global'],
    terms: '€250k - €500k first check',
    whatTheyLookFor: 'European founders with global category ambition and early enterprise or PLG pull.',
  },
  {
    name: 'a16z Speedrun',
    domains: ['gaming', 'consumer', 'ai', 'media', 'entertainment', 'social', '3d'],
    stages: ['idea', 'mvp', 'pre-seed'],
    geos: ['us', 'global'],
    terms: 'Up to $750k - $1M for early interactive/AI-native consumer & tech teams',
    whatTheyLookFor: 'High-velocity consumer/AI builders pushing new interaction paradigms or gaming/media tech.',
  },
  {
    name: 'PearX (Pear VC)',
    domains: ['ai', 'b2b', 'saas', 'health', 'devtools', 'consumer', 'fintech'],
    stages: ['idea', 'mvp', 'pre-seed'],
    geos: ['us', 'north america'],
    terms: '$250k - $2M pre-seed',
    whatTheyLookFor: 'Small hands-on cohort focused on reaching repeatable PMF before Series A.',
  },
  {
    name: 'Alchemist Accelerator',
    domains: ['enterprise', 'b2b', 'saas', 'devtools', 'security', 'infra', 'logistics'],
    stages: ['mvp', 'pre-seed', 'early_revenue'],
    geos: ['us', 'global'],
    terms: '$36k+ seed investment + enterprise customer council access',
    whatTheyLookFor: 'Enterprise-first founders selling high-ACV B2B software who need Fortune 500 design partners.',
  },
  {
    name: 'Climatebase Fellowship / Elemental Impact',
    domains: ['climate', 'energy', 'hardware', 'sustainability', 'carbon', 'agtech'],
    stages: ['idea', 'mvp', 'pre-seed', 'seed'],
    geos: ['us', 'global'],
    terms: 'Non-dilutive grants / $100k-$500k catalytic project capital',
    whatTheyLookFor: 'Quantifiable emissions/resource impact plus bankable unit economics for real-world deployment.',
  },
  {
    name: 'South Park Commons (Founder Fellowship)',
    domains: ['ai', 'devtools', 'infra', 'deeptech', 'consumer', 'general'],
    stages: ['idea', 'pre-idea', 'research'],
    geos: ['us', 'india', 'global'],
    terms: '$400k + $600k guaranteed follow-on (-1 to 0 stage)',
    whatTheyLookFor: 'Strong builders at the "-1 to 0" exploration phase validating non-obvious hypotheses.',
  },
];

export interface FundingMatchOutput {
  recommendedFundingStrategy: string;
  accelerators: AcceleratorMatch[];
  angelProfiles: AngelProfileMatch[];
  readinessSummary: string;
  spokenCoachingSnippet: string;
}

export function evaluateFundingAndAccelerators(
  rawArgs: FundingMatchArgs,
): FundingMatchOutput {
  const textBlob = [
    rawArgs.idea_summary ?? '',
    rawArgs.domain ?? '',
    rawArgs.stage ?? '',
    rawArgs.geography ?? '',
    rawArgs.traction ?? '',
    rawArgs.funding_need ?? '',
  ]
    .join(' ')
    .toLowerCase();

  const isIdeaOnly =
    /idea|no product|haven't built|pre-launch|not launched|concept|zero users/.test(textBlob);
  const hasRevenueOrPilots =
    /mrr|arr|revenue|paying|pilot|customers|\$\d+|growth|users/.test(textBlob);
  const isEurope = /europe|uk|london|berlin|paris|eu\b/.test(textBlob);
  const isIndiaOrAsia = /india|bangalore|singapore|asia|sea\b/.test(textBlob);

  // Score every accelerator in catalog against caller's domain, stage, and geo
  const scored = ACCELERATOR_CATALOG.map((acc) => {
    let score = 58;
    for (const d of acc.domains) {
      if (textBlob.includes(d)) score += 11;
    }
    if (isEurope && acc.geos.includes('europe')) score += 14;
    if (isIndiaOrAsia && (acc.geos.includes('india') || acc.geos.includes('singapore'))) score += 14;
    if (isIdeaOnly && acc.stages.includes('idea')) score += 8;
    if (hasRevenueOrPilots && acc.stages.includes('early_revenue')) score += 10;
    // Slight deterministic bump for YC & Techstars as canonical baselines unless domain-specific wins
    if (acc.name === 'Y Combinator') score += 6;
    return { acc, score: Math.min(96, score) };
  }).sort((a, b) => b.score - a.score);

  const topAccelerators: AcceleratorMatch[] = scored.slice(0, 2).map(({ acc, score }) => ({
    name: acc.name,
    fitScore: score,
    checkSizeOrTerms: acc.terms,
    applicationAngle: rawArgs.domain
      ? `Position as a sharp ${rawArgs.domain} wedge; emphasize: ${acc.whatTheyLookFor}`
      : acc.whatTheyLookFor,
    readinessGap: isIdeaOnly
      ? 'Ship a clickable or concierge MVP and run 10 customer discovery calls before applying.'
      : hasRevenueOrPilots
        ? 'Quantify weekly retention and payback math so partners see repeatable pull.'
        : 'Get 3-5 design-partner commitments or live weekly active users first.',
  }));

  // Build tailored angel investor profiles
  const angelProfiles: AngelProfileMatch[] = [];
  if (/b2b|saas|enterprise|logistics|supply|fintech|health|dental|legal/.test(textBlob)) {
    angelProfiles.push({
      archetype: 'Vertical Operator Angels (Ex-Founders / Early GTM Execs)',
      typicalCheck: '$15k - $50k',
      whatTheyLookFor: 'Whether you deeply understand buyer pain and can convert 3-5 warm intros into paid pilots.',
      recommendedPath: 'Cold-DM operators who built V1/GTM at category incumbents with a 2-sentence traction update.',
    });
  } else if (/ai|dev|api|infra|security|open source/.test(textBlob)) {
    angelProfiles.push({
      archetype: 'DevTools & AI Infra Angels / Micro-Syndicates',
      typicalCheck: '$25k - $100k',
      whatTheyLookFor: 'Bottom-up developer adoption, GitHub/API usage velocity, and technical moat beyond prompting.',
      recommendedPath: 'Ship a live demo or repo first, then share telemetry with technical angels.',
    });
  } else {
    angelProfiles.push({
      archetype: 'Scrappy Pre-Seed Micro-VCs & Operator Angels (e.g., Hustle Fund / Weekend Fund style)',
      typicalCheck: '$25k - $50k',
      whatTheyLookFor: 'Founder hustle, cheap customer acquisition tests, and rapid iteration loops.',
      recommendedPath: 'Run a $0 distribution sprint for 14 days so you pitch proof instead of slides.',
    });
  }

  angelProfiles.push({
    archetype: 'Domain Customer Angels (Your First Buyers)',
    typicalCheck: '$10k - $25k',
    whatTheyLookFor: 'Solving a painful workflow they personally hate enough to co-invest and become reference customer #1.',
    recommendedPath: 'Convert your sharpest pilot champion into an advisor/angel after delivering ROI.',
  });

  const recommendedFundingStrategy = isIdeaOnly
    ? 'Bootstrap & validate first (2-4 weeks), then target an accelerator like YC/Antler or $25k operator angels once you have pilot proof.'
    : hasRevenueOrPilots
      ? 'Apply to your top-matched accelerator with live weekly growth numbers while raising $150k-$300k from domain operator angels.'
      : 'Stay lean—close 3 paying design partners before spending time fundraising; then pair an accelerator application with 2-3 operator angels.';

  const firstAcc = topAccelerators[0];
  const secondAcc = topAccelerators[1];
  const firstAngel = angelProfiles[0];

  const spokenCoachingSnippet = `Best program fits are ${firstAcc?.name ?? 'Y Combinator'} (${firstAcc?.checkSizeOrTerms}) and ${secondAcc?.name ?? 'Techstars'}—they care most about ${firstAcc?.applicationAngle.toLowerCase()}. On the angel side, target ${firstAngel.archetype} writing ${firstAngel.typicalCheck} checks. ${recommendedFundingStrategy}`;

  return {
    recommendedFundingStrategy,
    accelerators: topAccelerators,
    angelProfiles,
    readinessSummary: isIdeaOnly
      ? 'Pre-MVP / Idea Stage — high risk of premature fundraising; validate willingness-to-pay first.'
      : hasRevenueOrPilots
        ? 'Early Traction Stage — ready for accelerator interviews and operator angel conversations.'
        : 'MVP / Pre-Traction Stage — tighten initial customer wedge before pitching VCs.',
    spokenCoachingSnippet,
  };
}
