import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  KeyRound,
  Loader2,
  Mic,
  PhoneCall,
  PhoneIncoming,
} from 'lucide-react';
import { api } from './api';
import {
  recordLocalSessionId,
  resetClientWorkspaceIdentity,
} from './clientIdentity';
import { DiligenceMemoView } from './components/DiligenceMemoView';
import { LiveCallConsole } from './components/LiveCallConsole';
import { PersonaSelector } from './components/PersonaSelector';
import {
  formatChannelLabel,
  formatHotlineNumber,
  toTelHref,
} from './utils/formatters';
import type {
  AppConfigResponse,
  DiligenceSession,
  PersonaId,
  VerdictType,
} from './types';

type VerdictFilter =
  | 'all'
  | 'yours'
  | VerdictType
  | 'in_progress';

const COUNTRY_CODES = [
  { value: '+91', label: '+91 IN', placeholder: '9876543210' },
  { value: '+1', label: '+1 US/CA', placeholder: '4155551234' },
  { value: '+44', label: '+44 UK', placeholder: '7700900123' },
  { value: '+65', label: '+65 SG', placeholder: '81234567' },
  { value: '+971', label: '+971 AE', placeholder: '501234567' },
  { value: 'custom', label: 'Custom +', placeholder: '+14155551234' },
] as const;

type CountryCodeValue = (typeof COUNTRY_CODES)[number]['value'];

const E164_REGEX = /^\+[1-9]\d{6,14}$/;

function normalizeToE164(countryCode: CountryCodeValue, raw: string): string {
  const cleaned = raw.trim().replace(/[\s\-().]/g, '');
  if (!cleaned) return '';
  if (cleaned.startsWith('+')) {
    return `+${cleaned.slice(1).replace(/\D/g, '')}`;
  }
  const digits = cleaned.replace(/\D/g, '').replace(/^0+/, '');
  if (!digits) return '';
  if (countryCode === 'custom') {
    return `+${digits}`;
  }
  return `${countryCode}${digits}`;
}

export function App() {
  const [appConfig, setAppConfig] = useState<AppConfigResponse | null>(null);
  const [sessions, setSessions] = useState<DiligenceSession[]>([]);
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [selectedPersona, setSelectedPersona] =
    useState<PersonaId>('skeptical_seed_vc');
  const [ideaBrief, setIdeaBrief] = useState('');
  const [countryCode, setCountryCode] = useState<CountryCodeValue>('+91');
  const [phoneInput, setPhoneInput] = useState('');
  const [outboundConsent, setOutboundConsent] = useState(true);
  const [outboundError, setOutboundError] = useState<string | null>(null);
  const [inboundError, setInboundError] = useState<string | null>(null);
  const [activeSession, setActiveSession] = useState<DiligenceSession | null>(
    null,
  );
  const [browserCreds, setBrowserCreds] = useState<{
    sessionId: string;
    transport: 'livekit' | 'daily';
    transportToken: string;
    transportUrl: string;
  } | null>(null);
  const [routerOpeningAudio, setRouterOpeningAudio] = useState<string | null>(
    null,
  );
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [copiedPhone, setCopiedPhone] = useState(false);
  const [verdictFilter, setVerdictFilter] = useState<VerdictFilter>('all');
  const [claimCodeInput, setClaimCodeInput] = useState('');
  const [claimError, setClaimError] = useState<string | null>(null);
  const [claiming, setClaiming] = useState(false);

  const loadData = useCallback(async () => {
    setLoadingInitial(true);
    try {
      const [cfg, list] = await Promise.all([
        api.getConfig(),
        api.listSessions(),
      ]);
      setAppConfig(cfg);
      setSessions(list.sessions);
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Could not reach PitchIt backend',
      );
    } finally {
      setLoadingInitial(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const upsertSessionInList = useCallback((updated: DiligenceSession) => {
    if (!(updated.isDemo || updated.isPublicDemo)) {
      recordLocalSessionId(updated.id);
    }
    setActiveSession(updated);
    setSessions((prev) => {
      const idx = prev.findIndex((s) => s.id === updated.id);
      if (idx === -1) return [updated, ...prev];
      const next = [...prev];
      next[idx] = updated;
      return next;
    });
  }, []);

  const handleStartBrowserCall = async () => {
    setBusyAction('browser');
    setErrorBanner(null);
    setOutboundError(null);
    setRouterOpeningAudio(null);
    try {
      const res = await api.startBrowserSession({
        personaId: selectedPersona,
        ideaBrief,
      });
      setBrowserCreds(res.credentials);
      upsertSessionInList(res.session);
    } catch (err) {
      setErrorBanner(
        err instanceof Error
          ? err.message
          : 'Unable to start browser voice call',
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleStartRouterVoice = async () => {
    setBusyAction('router');
    setErrorBanner(null);
    setOutboundError(null);
    setBrowserCreds(null);
    try {
      const res = await api.startRouterVoiceSession({
        personaId: selectedPersona,
        ideaBrief,
        objective: 'latency',
      });
      setRouterOpeningAudio(res.audioWavBase64);
      upsertSessionInList(res.session);
    } catch (err) {
      setErrorBanner(
        err instanceof Error
          ? err.message
          : 'Unable to start instant voice session',
      );
    } finally {
      setBusyAction(null);
    }
  };

  const normalizedPhone = useMemo(
    () => normalizeToE164(countryCode, phoneInput),
    [countryCode, phoneInput],
  );

  const selectedCountryOption = useMemo(
    () => COUNTRY_CODES.find((c) => c.value === countryCode) ?? COUNTRY_CODES[0],
    [countryCode],
  );

  const handleStartOutboundCall = async () => {
    setOutboundError(null);
    setErrorBanner(null);

    if (!phoneInput.trim()) {
      setOutboundError(
        `Enter a phone number (e.g., ${selectedCountryOption.placeholder}) to place an outbound AI call.`,
      );
      return;
    }

    if (!E164_REGEX.test(normalizedPhone)) {
      setOutboundError(
        `Invalid phone number "${normalizedPhone || phoneInput.trim()}". Enter 7–15 digits in valid E.164 format (e.g., +919876543210).`,
      );
      return;
    }

    if (!outboundConsent) {
      setOutboundError(
        'Please confirm that you own or have permission to call this number.',
      );
      return;
    }

    setBusyAction('outbound');
    setBrowserCreds(null);
    try {
      const res = await api.startOutboundCall({
        to: normalizedPhone,
        personaId: selectedPersona,
        ideaBrief,
      });
      upsertSessionInList(res.session);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Outbound call failed';
      setOutboundError(msg);
      setErrorBanner(msg);
    } finally {
      setBusyAction(null);
    }
  };

  const handlePrepareInbound = async () => {
    setInboundError(null);
    setErrorBanner(null);
    setOutboundError(null);

    if (!phoneInput.trim() || !E164_REGEX.test(normalizedPhone)) {
      setInboundError(
        'Enter your phone number with country code so we can recognize your call.',
      );
      return;
    }

    setBusyAction('prepare');
    setBrowserCreds(null);
    try {
      const res = await api.preparePhoneSession({
        personaId: selectedPersona,
        ideaBrief,
        callerPhone: normalizedPhone,
      });
      upsertSessionInList(res.session);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Failed to prepare session code';
      setInboundError(msg);
      setErrorBanner(msg);
    } finally {
      setBusyAction(null);
    }
  };

  const handleClaimInboundSession = async (e: React.FormEvent) => {
    e.preventDefault();
    setClaimError(null);
    const code = claimCodeInput.trim().toUpperCase();
    if (!code) {
      setClaimError('Enter the 6-character session code from your inbound call.');
      return;
    }
    setClaiming(true);
    try {
      const res = await api.claimInboundSession({ sessionCode: code });
      setClaimCodeInput('');
      upsertSessionInList(res.session);
    } catch (err) {
      setClaimError(
        err instanceof Error ? err.message : 'Unable to claim session code',
      );
    } finally {
      setClaiming(false);
    }
  };

  const handleResetWorkspace = async () => {
    resetClientWorkspaceIdentity();
    setActiveSession(null);
    setBrowserCreds(null);
    setRouterOpeningAudio(null);
    setClaimError(null);
    setErrorBanner(null);
    await loadData();
  };

  const copyHotline = async () => {
    if (!appConfig?.hotlinePhoneNumber) return;
    await navigator.clipboard.writeText(appConfig.hotlinePhoneNumber);
    setCopiedPhone(true);
    setTimeout(() => setCopiedPhone(false), 1800);
  };

  const personaMap = useMemo(
    () => new Map((appConfig?.personas ?? []).map((p) => [p.id, p])),
    [appConfig?.personas],
  );

  const selectedPersonaInfo = personaMap.get(selectedPersona);

  const userSessionsCount = useMemo(
    () => sessions.filter((s) => !(s.isDemo || s.isPublicDemo)).length,
    [sessions],
  );

  const filteredSessions = useMemo(() => {
    if (verdictFilter === 'all') return sessions;
    if (verdictFilter === 'yours') {
      return sessions.filter((s) => !(s.isDemo || s.isPublicDemo));
    }
    if (verdictFilter === 'in_progress') {
      return sessions.filter((s) => !s.memo);
    }
    return sessions.filter((s) => s.memo?.verdict === verdictFilter);
  }, [sessions, verdictFilter]);

  return (
    <div className="min-h-screen bg-[#08090a] text-[#d0d6e0]">
      {/* Sticky Top Navigation (1200px centered) */}
      <header className="sticky top-0 z-20 border-b border-[#23252a] bg-[#08090a]/95 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-[1200px] items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-8">
            <button
              type="button"
              onClick={() => {
                setActiveSession(null);
                setBrowserCreds(null);
              }}
              className="flex items-center gap-2.5 text-left"
            >
              {/* Crisp white inline SVG geometric mark */}
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className="h-5 w-5 shrink-0"
                fill="none"
              >
                <rect
                  x="1.5"
                  y="1.5"
                  width="21"
                  height="21"
                  rx="4"
                  stroke="#ffffff"
                  strokeWidth="1.6"
                />
                <path
                  d="M7.5 16.5V7.5h4.8c1.9 0 3.2 1.1 3.2 2.85 0 1.75-1.3 2.85-3.2 2.85H9.8v3.3H7.5Z"
                  fill="#ffffff"
                />
                <circle cx="16.2" cy="15.7" r="1.4" fill="#ffffff" />
              </svg>
              <span className="text-[16px] font-[510] tracking-[-0.012em] text-white">
                PitchIt
              </span>
            </button>

            {!activeSession && (
              <nav
                aria-label="War room sections"
                className="hidden items-center gap-6 md:flex"
              >
                <a
                  href="#evaluators"
                  className="text-[13px] font-normal text-[#d0d6e0] transition-colors hover:text-white"
                >
                  Evaluators
                </a>
                <a
                  href="#launchpad"
                  className="text-[13px] font-normal text-[#d0d6e0] transition-colors hover:text-white"
                >
                  Launchpad
                </a>
                <a
                  href="#archive"
                  className="text-[13px] font-normal text-[#d0d6e0] transition-colors hover:text-white"
                >
                  Archive
                </a>
              </nav>
            )}
          </div>

          <div className="flex items-center gap-3">
            {appConfig?.hotlinePhoneNumber ? (
              <div className="inline-flex h-8 items-center rounded-full bg-white pl-3.5 pr-1.5 text-[12px] font-[510] text-[#08090a]">
                <a
                  href={toTelHref(appConfig.hotlinePhoneNumber)}
                  title="Call PitchIt Hotline"
                  className="inline-flex items-center gap-2 transition-opacity hover:opacity-80"
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-[#27a644] animate-live-dot" />
                  <span className="font-mono tabular-nums">
                    {formatHotlineNumber(appConfig.hotlinePhoneNumber)}
                  </span>
                </a>
                <button
                  type="button"
                  onClick={copyHotline}
                  aria-label="Copy hotline number"
                  title={copiedPhone ? 'Copied!' : 'Copy hotline number'}
                  className="ml-1.5 inline-flex h-6 w-6 items-center justify-center rounded-full text-[#08090a]/70 transition-colors hover:bg-[#08090a]/10 hover:text-[#08090a]"
                >
                  {copiedPhone ? (
                    <Check className="h-3 w-3 text-[#27a644]" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                </button>
              </div>
            ) : (
              <a
                href={activeSession ? undefined : '#launchpad'}
                onClick={
                  activeSession
                    ? (e) => {
                        e.preventDefault();
                        setActiveSession(null);
                        setBrowserCreds(null);
                      }
                    : undefined
                }
                className="inline-flex h-8 items-center gap-2 rounded-full bg-white px-3.5 text-[12px] font-[510] text-[#08090a] transition-colors hover:bg-[#d0d6e0]"
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    appConfig === null ? 'bg-[#8a8f98]' : 'bg-[#27a644]'
                  }`}
                />
                {appConfig === null ? 'Connecting...' : 'Start Pitch'}
              </a>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1200px] px-4 pb-20 pt-10 sm:px-6">
        {errorBanner && (
          <div
            role="alert"
            className="mb-6 flex items-center justify-between gap-3 rounded-[6px] border border-[#eb5757]/40 bg-[#eb5757]/10 px-4 py-3 text-[13px] text-[#f69393]"
          >
            <span>{errorBanner}</span>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              className="shrink-0 text-[12px] font-[510] text-white underline underline-offset-4"
            >
              Dismiss
            </button>
          </div>
        )}

        {activeSession ? (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#23252a] pb-4">
              <button
                type="button"
                onClick={() => {
                  setActiveSession(null);
                  setBrowserCreds(null);
                }}
                className="inline-flex h-9 items-center gap-2 rounded-[6px] border border-[#23252a] bg-[#0f1011] px-3.5 text-[13px] font-[510] text-[#d0d6e0] transition-colors hover:border-[#383b3f] hover:text-white"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to War Room
              </button>

              <span className="text-[13px] text-[#8a8f98]">
                Session{' '}
                <span className="font-mono text-[#d0d6e0]">
                  #{activeSession.sessionCode}
                </span>{' '}
                ·{' '}
                {personaMap.get(activeSession.personaId)?.name ??
                  activeSession.personaId}
              </span>
            </div>

            {activeSession.status !== 'completed' && (
              <LiveCallConsole
                session={activeSession}
                persona={personaMap.get(activeSession.personaId)}
                browserCredentials={browserCreds}
                initialRouterAudioBase64={routerOpeningAudio}
                hotlinePhoneNumber={appConfig?.hotlinePhoneNumber ?? null}
                onSessionUpdate={upsertSessionInList}
              />
            )}

            {activeSession.memo && (
              <DiligenceMemoView
                session={activeSession}
                persona={personaMap.get(activeSession.personaId)}
              />
            )}
          </div>
        ) : (
          <div className="space-y-14">
            {/* Hero Masthead */}
            <section className="animate-enter space-y-5 pt-2">
              <div className="inline-flex items-center gap-2 rounded-[4px] border border-[#23252a] bg-[#0f1011] px-2.5 py-1 text-[12px] text-[#8a8f98]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#27a644]" />
                <span>24/7 Voice AI VC &amp; Accelerator Diligence Hotline</span>
              </div>

              <h1 className="max-w-4xl text-[44px] font-[510] leading-[1.06] tracking-[-0.022em] text-white sm:text-[58px]">
                Call the hotline. Pitch your startup. Leave with an Investment
                Memo.
              </h1>

              <p className="max-w-2xl text-[15px] leading-relaxed tracking-[-0.011em] text-[#8a8f98] sm:text-[17px]">
                Dial straight in cold or brief an investor partner below.
                Mid-call, the partner searches real-world competitors, matches
                accelerators and angel archetypes, and writes a verdict
                scorecard when you hang up.
              </p>

              <div className="flex flex-wrap items-center gap-6 pt-1">
                <a
                  href="#launchpad"
                  className="inline-flex items-center gap-2 text-[14px] font-[510] text-[#d0d6e0] transition-colors hover:text-white"
                >
                  <span>Open Call Launchpad</span>
                  <ArrowRight className="h-4 w-4" />
                </a>
                <a
                  href="#archive"
                  className="inline-flex items-center gap-2 text-[14px] font-[510] text-[#8a8f98] transition-colors hover:text-[#d0d6e0]"
                >
                  <span>Inspect Sample Memos</span>
                  <ArrowRight className="h-4 w-4" />
                </a>
              </div>
            </section>

            {/* Step 01 · Evaluator Personas */}
            <section id="evaluators" className="space-y-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-[20px] font-[510] tracking-[-0.012em] text-white">
                  Choose an Evaluator Desk
                </h2>
                <span className="text-[13px] text-[#8a8f98]">
                  Seed VCs, Accelerators &amp; Operator Angels
                </span>
              </div>
              <PersonaSelector
                personas={appConfig?.personas ?? []}
                selectedId={selectedPersona}
                onSelect={setSelectedPersona}
                loading={loadingInitial}
              />
            </section>

            {/* Step 02 · Launchpad Console with Subtle Mist Floor Gradient */}
            <section id="launchpad" className="relative">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -inset-x-6 -bottom-6 top-10 -z-10 bg-[radial-gradient(ellipse_80%_60%_at_50%_100%,rgba(208,214,224,0.06),transparent_70%)]"
              />

              <div className="rounded-[12px] bg-[#0f1011] p-6 shadow-[inset_0_0_0_1px_#23252a]">
                {/* Top Strip: Active Desk */}
                <div className="flex flex-col gap-3 border-b border-[#23252a] pb-5 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="text-[20px] font-[510] tracking-[-0.012em] text-white">
                      Brief the Partner &amp; Launch Call
                    </h2>
                    <p className="mt-1 text-[13px] text-[#8a8f98]">
                      Active desk:{' '}
                      <span className="text-[#d0d6e0]">
                        {selectedPersonaInfo?.name ?? 'Skeptical Seed VC'}
                      </span>
                    </p>
                  </div>

                  <span className="inline-flex w-fit items-center gap-2 rounded-[6px] bg-[#161718] px-3 py-1.5 text-[12px] text-[#8a8f98] shadow-[inset_0_0_0_1px_#23252a]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#27a644] animate-live-dot" />
                    <span>Browser or Phone · 24/7</span>
                  </span>
                </div>

                {/* Primary Mode Grid: Pitch Brief (Left) + Browser / Callback Options (Right) */}
                <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
                  <div className="flex flex-col justify-between space-y-2 lg:col-span-6">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="idea-brief-input"
                          className="block text-[13px] font-[510] text-[#d0d6e0]"
                        >
                          Startup / Product Idea (optional — leave blank for
                          Cold-Call Mode)
                        </label>
                        {ideaBrief.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setIdeaBrief('')}
                            className="shrink-0 text-[12px] font-[510] text-[#8a8f98] hover:text-white"
                          >
                            Clear for Cold-Call
                          </button>
                        )}
                      </div>
                      <textarea
                        id="idea-brief-input"
                        rows={7}
                        maxLength={2000}
                        value={ideaBrief}
                        onChange={(e) => setIdeaBrief(e.target.value)}
                        placeholder="e.g., Autonomous freight-damage claims recovery for mid-market 3PL warehouses. We take 22% of recovered claims and already have 3 paid pilots..."
                        className="mt-2 w-full rounded-[6px] border border-white/[0.08] bg-white/[0.02] p-3.5 text-[14px] leading-relaxed text-white placeholder:text-[#8a8f98] focus:border-[#d0d6e0] focus:outline-none"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-3 text-[12px] text-[#8a8f98]">
                      <span>
                        {ideaBrief.trim()
                          ? 'Briefed mode: partner opens on your specifics'
                          : 'Cold-call mode: partner interrogates you from scratch'}
                      </span>
                      <span className="shrink-0 whitespace-nowrap font-mono tabular-nums">
                        {ideaBrief.length} / 2000
                      </span>
                    </div>
                  </div>

                  {/* Right Column: Primary Mode (Option A Browser + Option B Outbound Callback) */}
                  <div className="flex flex-col justify-between gap-5 border-t border-[#23252a] pt-5 lg:col-span-6 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
                    {/* Option A: Talk Right Here in Your Browser */}
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-[510] text-white">
                          Talk Right Here in Your Browser
                        </span>
                        <span className="rounded-[4px] border border-[#27a644]/40 bg-[#27a644]/10 px-2 py-0.5 text-[11px] font-[510] text-[#5cd879]">
                          Instant · Free
                        </span>
                      </div>

                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={handleStartBrowserCall}
                        className="flex w-full items-center justify-center gap-2 rounded-[6px] bg-[#e4f222] px-4 py-2.5 text-[14px] font-[510] text-[#08090a] shadow-[inset_0_1px_0_rgba(255,255,255,0.4),0_1px_2px_rgba(0,0,0,0.4)] transition-colors hover:bg-[#ecf74f] disabled:opacity-60"
                      >
                        <Mic className="h-4 w-4" />
                        {busyAction === 'browser'
                          ? 'Connecting Browser Voice...'
                          : 'Launch Live Browser Call'}
                      </button>

                      <p className="text-[12px] leading-relaxed text-[#8a8f98]">
                        Uses your computer or phone mic — no phone call needed.{' '}
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={handleStartRouterVoice}
                          className="text-[#d0d6e0] underline decoration-[#383b3f] underline-offset-2 transition-colors hover:text-white disabled:opacity-60"
                        >
                          {busyAction === 'router'
                            ? 'Starting turn-based session...'
                            : 'Or use turn-based voice'}
                        </button>
                      </p>
                    </div>

                    {/* Option B: Receive a Call From the Investor */}
                    <div className="space-y-3 border-t border-[#23252a] pt-5">
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <label
                            htmlFor="phone-callback-input"
                            className="block text-[13px] font-[510] text-white"
                          >
                            Receive a Call From the Investor
                          </label>
                          {normalizedPhone &&
                            E164_REGEX.test(normalizedPhone) && (
                              <span className="font-mono text-[11px] tabular-nums text-[#5cd879]">
                                {normalizedPhone}
                              </span>
                            )}
                        </div>
                        <p className="mt-1 text-[12px] leading-relaxed text-[#8a8f98]">
                          Enter your phone number and the AI partner will ring
                          you within 5 seconds.
                        </p>

                        <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
                          <select
                            id="country-code-select"
                            aria-label="Country dialing code"
                            value={countryCode}
                            onChange={(e) => {
                              setCountryCode(e.target.value as CountryCodeValue);
                              setOutboundError(null);
                              setInboundError(null);
                            }}
                            className="h-10 shrink-0 rounded-[6px] border border-white/[0.08] bg-white/[0.02] px-2.5 font-mono text-[12px] text-white focus:border-[#d0d6e0] focus:outline-none"
                          >
                            {COUNTRY_CODES.map((c) => (
                              <option
                                key={c.value}
                                value={c.value}
                                className="bg-[#0f1011] text-white"
                              >
                                {c.label}
                              </option>
                            ))}
                          </select>

                          <input
                            id="phone-callback-input"
                            type="tel"
                            inputMode="tel"
                            autoComplete="off"
                            value={phoneInput}
                            onChange={(e) => {
                              setPhoneInput(e.target.value);
                              if (outboundError) setOutboundError(null);
                              if (inboundError) setInboundError(null);
                            }}
                            placeholder={selectedCountryOption.placeholder}
                            aria-invalid={Boolean(outboundError)}
                            aria-describedby={
                              outboundError ? 'outbound-phone-error' : undefined
                            }
                            className="h-10 w-full min-w-0 rounded-[6px] border border-white/[0.08] bg-white/[0.02] px-3 font-mono text-[12px] text-white placeholder:text-[#8a8f98] focus:border-[#d0d6e0] focus:outline-none sm:w-auto sm:flex-1"
                          />

                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={handleStartOutboundCall}
                            className={`inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-[6px] border px-3.5 text-[13px] font-[510] transition-colors disabled:opacity-60 ${
                              outboundConsent
                                ? 'border-[#383b3f] bg-[#161718] text-white hover:border-[#d0d6e0] hover:bg-[#1e2022]'
                                : 'border-[#23252a] bg-transparent text-[#8a8f98]'
                            }`}
                          >
                            {busyAction === 'outbound' ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <PhoneCall className="h-3.5 w-3.5 text-[#27a644]" />
                            )}
                            {busyAction === 'outbound'
                              ? 'Dialing...'
                              : 'Call My Phone Now'}
                          </button>
                        </div>

                        <label className="mt-2.5 flex cursor-pointer items-start gap-2 text-[12px] text-[#8a8f98]">
                          <input
                            id="outbound-consent-checkbox"
                            type="checkbox"
                            checked={outboundConsent}
                            onChange={(e) => {
                              setOutboundConsent(e.target.checked);
                              if (outboundError) setOutboundError(null);
                            }}
                            className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-[#27a644]"
                          />
                          <span>
                            I confirm I own or have permission to call this
                            number.
                          </span>
                        </label>

                        {outboundError && (
                          <p
                            id="outbound-phone-error"
                            role="alert"
                            className="mt-2 rounded-[6px] border border-[#eb5757]/40 bg-[#eb5757]/10 px-3 py-2 text-[12px] leading-relaxed text-[#f69393]"
                          >
                            {outboundError}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Secondary Mode: Or Dial the AI Hotline Yourself (Inbound) */}
                <div className="mt-6 space-y-4 rounded-[8px] border border-[#23252a] bg-[#161718] p-4 sm:p-5">
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between lg:gap-6">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="h-1.5 w-1.5 rounded-full bg-[#27a644] animate-live-dot" />
                        <h3 className="text-[14px] font-[510] text-white">
                          Or Dial the AI Hotline Yourself
                        </h3>
                      </div>
                      <p className="text-[12px] leading-relaxed text-[#8a8f98]">
                        Dial{' '}
                        {appConfig?.hotlinePhoneNumber ? (
                          <a
                            href={toTelHref(appConfig.hotlinePhoneNumber)}
                            className="font-mono text-[#d0d6e0] underline decoration-[#383b3f] underline-offset-2 hover:text-white"
                          >
                            {formatHotlineNumber(appConfig.hotlinePhoneNumber)}
                          </a>
                        ) : (
                          'the hotline number'
                        )}{' '}
                        from any phone to pitch cold, or enter your number below
                        to bind your brief and generate a 6-digit session code.
                      </p>
                    </div>

                    {appConfig?.hotlinePhoneNumber ? (
                      <div className="inline-flex h-10 shrink-0 items-center justify-between gap-2.5 self-start rounded-[6px] border border-[#23252a] bg-[#0f1011] px-3 lg:self-center">
                        <a
                          href={toTelHref(appConfig.hotlinePhoneNumber)}
                          className="font-mono text-[13px] tabular-nums text-white transition-colors hover:text-[#d0d6e0]"
                        >
                          {formatHotlineNumber(appConfig.hotlinePhoneNumber)}
                        </a>
                        <button
                          type="button"
                          onClick={copyHotline}
                          className="inline-flex h-6 items-center gap-1 rounded-[4px] border border-[#23252a] bg-[#161718] px-2 text-[11px] font-[510] text-[#d0d6e0] transition-colors hover:border-[#383b3f] hover:text-white"
                        >
                          {copiedPhone ? (
                            <Check className="h-3 w-3 text-[#27a644]" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          {copiedPhone ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                    ) : (
                      <span className="shrink-0 self-start rounded-[6px] border border-[#23252a] bg-[#0f1011] px-3 py-2 font-mono text-[12px] text-[#8a8f98] lg:self-center">
                        Hotline number unavailable
                      </span>
                    )}
                  </div>

                  <div className="border-t border-[#23252a] pt-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label
                        htmlFor="inbound-caller-phone-input"
                        className="block text-[12px] font-[510] text-white"
                      >
                        Your Phone Number (Required so we know it&apos;s you)
                      </label>
                      {normalizedPhone &&
                        E164_REGEX.test(normalizedPhone) && (
                          <span className="font-mono text-[11px] tabular-nums text-[#5cd879]">
                            {normalizedPhone}
                          </span>
                        )}
                    </div>

                    <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
                      <select
                        id="inbound-country-code-select"
                        aria-label="Inbound caller country dialing code"
                        value={countryCode}
                        onChange={(e) => {
                          setCountryCode(e.target.value as CountryCodeValue);
                          setOutboundError(null);
                          setInboundError(null);
                        }}
                        className="h-10 shrink-0 rounded-[6px] border border-white/[0.08] bg-[#0f1011] px-2.5 font-mono text-[12px] text-white focus:border-[#d0d6e0] focus:outline-none"
                      >
                        {COUNTRY_CODES.map((c) => (
                          <option
                            key={c.value}
                            value={c.value}
                            className="bg-[#0f1011] text-white"
                          >
                            {c.label}
                          </option>
                        ))}
                      </select>

                      <input
                        id="inbound-caller-phone-input"
                        type="tel"
                        inputMode="tel"
                        autoComplete="off"
                        required
                        value={phoneInput}
                        onChange={(e) => {
                          setPhoneInput(e.target.value);
                          if (inboundError) setInboundError(null);
                          if (outboundError) setOutboundError(null);
                        }}
                        placeholder={selectedCountryOption.placeholder}
                        aria-invalid={Boolean(inboundError)}
                        aria-describedby={
                          inboundError ? 'inbound-phone-error' : undefined
                        }
                        className="h-10 w-full min-w-0 rounded-[6px] border border-white/[0.08] bg-[#0f1011] px-3 font-mono text-[12px] text-white placeholder:text-[#8a8f98] focus:border-[#d0d6e0] focus:outline-none sm:w-auto sm:flex-1"
                      />

                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={handlePrepareInbound}
                        className={`inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-[6px] border px-3.5 text-[13px] font-[510] transition-colors disabled:opacity-60 ${
                          E164_REGEX.test(normalizedPhone)
                            ? 'border-[#383b3f] bg-[#0f1011] text-white hover:border-[#d0d6e0] hover:bg-[#1e2022]'
                            : 'border-[#23252a] bg-[#0f1011] text-[#8a8f98] hover:border-[#383b3f] hover:text-[#d0d6e0]'
                        }`}
                      >
                        <KeyRound className="h-3.5 w-3.5 text-[#8a8f98]" />
                        {busyAction === 'prepare'
                          ? 'Preparing Session Code...'
                          : 'Pre-Load Brief & Get Session Code'}
                      </button>
                    </div>

                    <p className="mt-2 text-[12px] leading-relaxed text-[#8a8f98]">
                      Call from this exact number so the partner immediately
                      knows it&apos;s you and loads your brief.
                    </p>

                    {inboundError && (
                      <p
                        id="inbound-phone-error"
                        role="alert"
                        className="mt-2 rounded-[6px] border border-[#eb5757]/40 bg-[#eb5757]/10 px-3 py-2 text-[12px] leading-relaxed text-[#f69393]"
                      >
                        {inboundError}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            </section>

            {/* Step 03 · Diligence Memos & Archive */}
            <section id="archive" className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#23252a] pb-4">
                <div>
                  <div className="flex items-center gap-2.5">
                    <h2 className="text-[20px] font-[510] tracking-[-0.012em] text-white">
                      Diligence Memos &amp; Archive
                    </h2>
                    <span className="rounded-[4px] border border-[#23252a] bg-[#0f1011] px-2 py-0.5 font-mono text-[11px] tabular-nums text-[#8a8f98]">
                      {userSessionsCount} private
                    </span>
                  </div>
                  <p className="mt-1 text-[13px] text-[#8a8f98]">
                    Your calls are isolated to this browser workspace. Sample
                    dossiers are labeled for reference.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div
                    role="tablist"
                    aria-label="Filter memos by verdict"
                    className="flex flex-wrap items-center gap-1.5"
                  >
                    {(
                      [
                        { key: 'all', label: 'All' },
                        { key: 'yours', label: 'Your Sessions' },
                        { key: 'Term Sheet / Accept', label: 'Term Sheet' },
                        { key: 'Follow-Up Interview', label: 'Follow-Up' },
                        { key: 'Hard Pass', label: 'Hard Pass' },
                      ] as Array<{ key: VerdictFilter; label: string }>
                    ).map((tab) => {
                      const active = verdictFilter === tab.key;
                      return (
                        <button
                          key={tab.key}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setVerdictFilter(tab.key)}
                          className={`rounded-[6px] px-3 py-1.5 text-[12px] font-[510] transition-colors ${
                            active
                              ? 'bg-white text-[#08090a]'
                              : 'bg-[#0f1011] text-[#8a8f98] shadow-[inset_0_0_0_1px_#23252a] hover:text-[#d0d6e0]'
                          }`}
                        >
                          {tab.label}
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={handleResetWorkspace}
                    className="rounded-[6px] border border-[#23252a] bg-transparent px-2.5 py-1.5 text-[12px] text-[#8a8f98] transition-colors hover:border-[#383b3f] hover:text-[#d0d6e0]"
                  >
                    Reset Local Workspace
                  </button>
                </div>
              </div>

              {/* Claim Cold Inbound Phone Call Bar */}
              <div className="flex flex-col gap-2 rounded-[12px] bg-[#0f1011] px-4 py-3 shadow-[inset_0_0_0_1px_#23252a] sm:flex-row sm:items-center sm:justify-between">
                <span className="text-[12px] text-[#8a8f98]">
                  Dialed the hotline cold without pre-loading? Claim your call
                  by session code:
                </span>
                <form
                  onSubmit={handleClaimInboundSession}
                  className="flex items-center gap-2"
                >
                  <input
                    id="claim-session-code-input"
                    type="text"
                    aria-label="Claim inbound call session code"
                    value={claimCodeInput}
                    onChange={(e) => {
                      setClaimCodeInput(e.target.value.toUpperCase());
                      if (claimError) setClaimError(null);
                    }}
                    placeholder="Session code (e.g. A4F29C)"
                    className="h-8 w-44 rounded-[6px] border border-white/[0.08] bg-white/[0.02] px-2.5 font-mono text-[12px] uppercase text-white placeholder:normal-case placeholder:text-[#8a8f98] focus:border-[#d0d6e0] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={claiming}
                    className="inline-flex h-8 items-center rounded-[6px] border border-[#23252a] bg-[#161718] px-3 text-[12px] font-[510] text-[#d0d6e0] transition-colors hover:border-[#383b3f] hover:text-white disabled:opacity-60"
                  >
                    {claiming ? 'Claiming...' : 'Claim Inbound Call'}
                  </button>
                </form>
              </div>
              {claimError && (
                <p
                  role="alert"
                  className="rounded-[6px] border border-[#eb5757]/40 bg-[#eb5757]/10 px-3 py-2 text-[12px] text-[#f69393]"
                >
                  {claimError}
                </p>
              )}

              {loadingInitial && sessions.length === 0 ? (
                <div className="grid grid-cols-1 gap-2 md:grid-cols-2 lg:grid-cols-3">
                  {Array.from({ length: 3 }).map((_, idx) => (
                    <div
                      key={idx}
                      className="h-44 rounded-[12px] bg-[#0f1011] p-6 shadow-[inset_0_0_0_1px_#23252a] animate-pulse"
                    >
                      <div className="h-4 w-24 rounded-[4px] bg-[#161718]" />
                      <div className="mt-4 h-5 w-44 rounded-[4px] bg-[#161718]" />
                      <div className="mt-2 h-3 w-full rounded-[4px] bg-[#161718]" />
                    </div>
                  ))}
                </div>
              ) : filteredSessions.length === 0 ? (
                <div className="rounded-[12px] bg-[#0f1011] p-8 text-center shadow-[inset_0_0_0_1px_#23252a]">
                  <p className="text-[14px] font-[510] text-white">
                    No diligence sessions match this filter
                  </p>
                  <p className="mt-1 text-[13px] text-[#8a8f98]">
                    Switch filters above or launch a live voice session to
                    generate a new Investment Memo.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-2 md:grid-cols-2 lg:grid-cols-3">
                  {filteredSessions.map((s) => {
                    const p = personaMap.get(s.personaId);
                    const verdict = s.memo?.verdict ?? s.status;
                    const score = s.memo?.convictionScore;

                    const badgeClass =
                      verdict === 'Term Sheet / Accept'
                        ? 'border-[#27a644]/40 bg-[#27a644]/10 text-[#5cd879]'
                        : verdict === 'Hard Pass'
                          ? 'border-[#eb5757]/40 bg-[#eb5757]/10 text-[#f69393]'
                          : verdict === 'Follow-Up Interview'
                            ? 'border-[#6366f1]/40 bg-[#6366f1]/10 text-[#a5b4fc]'
                            : 'border-[#23252a] bg-[#161718] text-[#8a8f98]';

                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => {
                          setBrowserCreds(null);
                          setActiveSession(s);
                        }}
                        className="group flex flex-col justify-between rounded-[12px] bg-[#0f1011] p-6 text-left shadow-[inset_0_0_0_1px_#23252a] transition-colors hover:bg-[#161718] hover:shadow-[inset_0_0_0_1px_#383b3f]"
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`rounded-[4px] border px-2 py-0.5 text-[11px] font-[510] ${badgeClass}`}
                              >
                                {verdict}
                              </span>
                              {(s.isDemo || s.isPublicDemo) && (
                                <span className="rounded-[4px] border border-[#23252a] bg-[#161718] px-1.5 py-0.5 text-[11px] text-[#8a8f98]">
                                  Sample Dossier
                                </span>
                              )}
                            </div>
                            {score !== undefined && (
                              <span className="font-mono text-[13px] tabular-nums text-white">
                                {score}
                                <span className="text-[#8a8f98]">/100</span>
                              </span>
                            )}
                          </div>
                          <h3 className="mt-3.5 text-[15px] font-[510] tracking-[-0.011em] text-white">
                            {s.memo?.startupName ??
                              `Session #${s.sessionCode}`}
                          </h3>
                          <p className="mt-1.5 line-clamp-2 text-[13px] leading-relaxed text-[#8a8f98]">
                            {s.memo?.oneLiner ||
                              s.ideaBrief ||
                              'Cold inbound pitch session'}
                          </p>
                        </div>

                        <div className="mt-5 flex items-center justify-between border-t border-[#23252a] pt-3 text-[12px] text-[#8a8f98]">
                          <span className="flex items-center gap-1.5">
                            <PhoneIncoming className="h-3 w-3 text-[#d0d6e0]" />
                            {p?.name ?? s.personaId}
                          </span>
                          <span>
                            {s.memo?.recommendedFundingPath.primaryPath ??
                              formatChannelLabel(s.channel)}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}
      </main>
    </div>
  );
}

export default App;
