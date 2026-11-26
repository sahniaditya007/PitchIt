import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  KeyRound,
  Mic,
  PhoneCall,
  PhoneIncoming,
  Sparkles,
  Terminal,
} from 'lucide-react';
import { api } from './api';
import { DiligenceMemoView } from './components/DiligenceMemoView';
import { LiveCallConsole } from './components/LiveCallConsole';
import { PersonaSelector } from './components/PersonaSelector';
import type {
  AppConfigResponse,
  DiligenceSession,
  PersonaId,
} from './types';

export function App() {
  const [appConfig, setAppConfig] = useState<AppConfigResponse | null>(null);
  const [sessions, setSessions] = useState<DiligenceSession[]>([]);
  const [selectedPersona, setSelectedPersona] =
    useState<PersonaId>('skeptical_seed_vc');
  const [ideaBrief, setIdeaBrief] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [activeSession, setActiveSession] = useState<DiligenceSession | null>(
    null,
  );
  const [browserCreds, setBrowserCreds] = useState<{
    sessionId: string;
    transport: 'livekit' | 'daily';
    transportToken: string;
    transportUrl: string;
  } | null>(null);
  const [routerOpeningAudio, setRouterOpeningAudio] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [copiedPhone, setCopiedPhone] = useState(false);

  const loadData = useCallback(async () => {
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
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const upsertSessionInList = useCallback((updated: DiligenceSession) => {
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
        err instanceof Error ? err.message : 'Unable to start browser voice call',
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleStartRouterVoice = async () => {
    setBusyAction('router');
    setErrorBanner(null);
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
        err instanceof Error ? err.message : 'Unable to start Speko Router session',
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleStartOutboundCall = async () => {
    if (!phoneInput.trim()) {
      setErrorBanner('Enter your E.164 phone number (e.g. +14155551234) to receive an outbound call.');
      return;
    }
    setBusyAction('outbound');
    setErrorBanner(null);
    setBrowserCreds(null);
    try {
      const res = await api.startOutboundCall({
        to: phoneInput.trim(),
        personaId: selectedPersona,
        ideaBrief,
      });
      upsertSessionInList(res.session);
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Outbound call failed',
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handlePrepareInbound = async () => {
    setBusyAction('prepare');
    setErrorBanner(null);
    setBrowserCreds(null);
    try {
      const res = await api.preparePhoneSession({
        personaId: selectedPersona,
        ideaBrief,
        callerPhone: phoneInput.trim() || undefined,
      });
      upsertSessionInList(res.session);
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Failed to prepare session code',
      );
    } finally {
      setBusyAction(null);
    }
  };

  const copyHotline = async () => {
    if (!appConfig?.hotlinePhoneNumber) return;
    await navigator.clipboard.writeText(appConfig.hotlinePhoneNumber);
    setCopiedPhone(true);
    setTimeout(() => setCopiedPhone(false), 1800);
  };

  const personaMap = new Map(
    (appConfig?.personas ?? []).map((p) => [p.id, p]),
  );

  return (
    <div className="min-h-screen bg-[#090B10] text-zinc-100">
      {/* Top Terminal Nav */}
      <header className="sticky top-0 z-20 border-b border-zinc-800/80 bg-[#090B10]/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
          <button
            type="button"
            onClick={() => {
              setActiveSession(null);
              setBrowserCreds(null);
            }}
            className="flex items-center gap-2.5 text-left"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500 text-zinc-950 font-mono font-bold">
              <Terminal className="h-4 w-4" />
            </div>
            <div>
              <span className="text-sm font-bold tracking-tight text-white">
                PITCHIT
              </span>
              <span className="ml-2 hidden rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-amber-400 sm:inline">
                VC DILIGENCE HOTLINE
              </span>
            </div>
          </button>

          <div className="flex items-center gap-3">
            <span
              className={`hidden items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[11px] sm:inline-flex ${
                appConfig?.spekoConfigured
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                  : 'border-amber-500/40 bg-amber-500/10 text-amber-300'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  appConfig?.spekoConfigured ? 'bg-emerald-400' : 'bg-amber-400'
                }`}
              />
              {appConfig?.spekoConfigured
                ? 'Speko Voice Gateway Connected'
                : 'Demo Mode (Add SPEKO_API_KEY in .env)'}
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-8 px-4 py-8 sm:px-6">
        {errorBanner && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200 flex items-center justify-between gap-3">
            <span>{errorBanner}</span>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              className="font-mono text-rose-300 underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Active Session Console or Memo Detail */}
        {activeSession ? (
          <div className="space-y-6">
            <button
              type="button"
              onClick={() => {
                setActiveSession(null);
                setBrowserCreds(null);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800 hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to War Room
            </button>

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
          <>
            {/* Hero Inbound Phone Hotline Banner */}
            <section className="relative overflow-hidden rounded-2xl border border-zinc-800 bg-gradient-to-br from-zinc-900 via-[#0C1018] to-zinc-950 p-6 sm:p-8 shadow-2xl">
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-center">
                <div className="lg:col-span-7 space-y-3">
                  <div className="inline-flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 font-mono text-[11px] font-medium text-amber-300">
                    <Sparkles className="h-3 w-3" />
                    24/7 Adversarial Pitch &amp; Accelerator Diligence
                  </div>
                  <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">
                    Call the hotline. Pitch your startup. Get roasted, researched &amp; funded.
                  </h1>
                  <p className="max-w-2xl text-sm leading-relaxed text-zinc-300">
                    Dial straight in cold—or pick an investor persona below. Mid-call, our voice AI searches real-world competitors, matches top accelerators &amp; angel archetypes, and delivers a shareable Investment Memo the moment you hang up.
                  </p>
                </div>

                <div className="lg:col-span-5">
                  <div className="rounded-2xl border border-amber-500/40 bg-zinc-950/90 p-5 shadow-lg">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[11px] uppercase tracking-wider text-amber-400">
                        Inbound Hotline (Cold-Call Ready)
                      </span>
                      <span className="inline-flex items-center gap-1 font-mono text-[10px] text-emerald-400">
                        <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                        LIVE LINE
                      </span>
                    </div>

                    <div className="mt-3 flex items-center justify-between gap-2">
                      {appConfig?.hotlinePhoneNumber ? (
                        <a
                          href={`tel:${appConfig.hotlinePhoneNumber}`}
                          className="font-mono text-2xl font-bold tracking-tight text-white hover:text-amber-300 sm:text-3xl"
                        >
                          {appConfig.hotlinePhoneNumber}
                        </a>
                      ) : (
                        <span className="font-mono text-lg font-semibold text-zinc-400">
                          Set SPEKO_PHONE_NUMBER in .env
                        </span>
                      )}

                      {appConfig?.hotlinePhoneNumber && (
                        <button
                          type="button"
                          onClick={copyHotline}
                          className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800"
                        >
                          {copiedPhone ? (
                            <Check className="h-3.5 w-3.5 text-emerald-400" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          {copiedPhone ? 'Copied' : 'Copy'}
                        </button>
                      )}
                    </div>

                    <p className="mt-2.5 text-xs text-zinc-400 leading-relaxed">
                      Dial directly for cold-call mode, or brief the partner below before triggering a browser call or callback.
                    </p>
                  </div>
                </div>
              </div>
            </section>

            {/* Step 1: 5 Persona Selector */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  1 · Choose Your Evaluator Persona (VCs, Accelerators &amp; Angels)
                </h2>
              </div>
              <PersonaSelector
                personas={appConfig?.personas ?? []}
                selectedId={selectedPersona}
                onSelect={setSelectedPersona}
              />
            </section>

            {/* Step 2: Idea Brief & Call Launchpad */}
            <section className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-6">
              <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-zinc-400">
                2 · Brief the Partner &amp; Launch Diligence Call
              </h2>

              <div className="mt-4 grid grid-cols-1 gap-6 lg:grid-cols-12">
                <div className="lg:col-span-7 space-y-2">
                  <label className="block text-xs font-medium text-zinc-300">
                    Startup / Product Idea (optional — leave blank for Cold-Call Mode)
                  </label>
                  <textarea
                    rows={4}
                    value={ideaBrief}
                    onChange={(e) => setIdeaBrief(e.target.value)}
                    placeholder="e.g., Autonomous freight-damage claims recovery for mid-market 3PL warehouses. We take 22% of recovered claims and already have 3 paid pilots..."
                    className="w-full rounded-xl border border-zinc-800 bg-zinc-950 p-3.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-amber-500/60 focus:outline-none"
                  />
                </div>

                <div className="lg:col-span-5 flex flex-col justify-between gap-4 rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-4">
                  <div className="space-y-3">
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={handleStartBrowserCall}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-3 text-sm font-semibold text-zinc-950 shadow-lg shadow-amber-500/15 transition hover:bg-amber-400 disabled:opacity-60"
                    >
                      <Mic className="h-4 w-4" />
                      {busyAction === 'browser'
                        ? 'Connecting Browser Voice...'
                        : 'Launch Live Browser Call (WebRTC)'}
                    </button>

                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={handleStartRouterVoice}
                      className="flex w-full items-center justify-center gap-2 rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-4 py-2.5 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/20 disabled:opacity-60"
                    >
                      <Sparkles className="h-3.5 w-3.5 text-cyan-400" />
                      {busyAction === 'router'
                        ? 'Initializing Speko Router...'
                        : 'Launch Router Audio Pipeline (STT → LLM → TTS)'}
                    </button>

                    <div className="border-t border-zinc-800 pt-3">
                      <label className="block font-mono text-[11px] uppercase text-zinc-400">
                        Or Phone Callback / Session Code (E.164)
                      </label>
                      <div className="mt-2 flex gap-2">
                        <input
                          type="tel"
                          value={phoneInput}
                          onChange={(e) => setPhoneInput(e.target.value)}
                          placeholder="+14155551234"
                          className="flex-1 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-amber-500/60 focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={handleStartOutboundCall}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2 text-xs font-semibold text-zinc-100 hover:bg-zinc-700 disabled:opacity-60"
                        >
                          <PhoneCall className="h-3.5 w-3.5 text-emerald-400" />
                          Call Me
                        </button>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={handlePrepareInbound}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800 hover:text-white"
                  >
                    <KeyRound className="h-3.5 w-3.5 text-amber-400" />
                    Pre-Load Brief &amp; Get Inbound Session Code
                  </button>
                </div>
              </div>
            </section>

            {/* Recent Public & Demo Diligence Memos */}
            <section className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Recent Diligence Memos &amp; War Room Feed
                </h2>
                <span className="font-mono text-[11px] text-zinc-500">
                  Click any memo to inspect full scorecard &amp; transcript
                </span>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                {sessions.map((s) => {
                  const p = personaMap.get(s.personaId);
                  const verdict = s.memo?.verdict ?? s.status;
                  const score = s.memo?.convictionScore;

                  const badgeClass =
                    verdict === 'Term Sheet / Accept'
                      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                      : verdict === 'Hard Pass'
                        ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                        : 'border-amber-500/40 bg-amber-500/15 text-amber-300';

                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        setBrowserCreds(null);
                        setActiveSession(s);
                      }}
                      className="flex flex-col justify-between rounded-2xl border border-zinc-800/90 bg-zinc-900/40 p-5 text-left transition hover:border-zinc-700 hover:bg-zinc-900"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${badgeClass}`}
                          >
                            {verdict}
                          </span>
                          {score !== undefined && (
                            <span className="font-mono text-sm font-bold text-zinc-100">
                              {score}/100
                            </span>
                          )}
                        </div>
                        <h3 className="mt-3 text-base font-semibold text-white">
                          {s.memo?.startupName ?? `Session #${s.sessionCode}`}
                        </h3>
                        <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-zinc-400">
                          {s.memo?.oneLiner || s.ideaBrief || 'Cold inbound pitch session'}
                        </p>
                      </div>

                      <div className="mt-4 flex items-center justify-between border-t border-zinc-800/80 pt-3 font-mono text-[11px] text-zinc-500">
                        <span className="flex items-center gap-1">
                          <PhoneIncoming className="h-3 w-3" />
                          {p?.name ?? s.personaId}
                        </span>
                        <span>
                          {s.memo?.recommendedFundingPath.primaryPath ?? s.channel}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
}

export default App;
