import { useEffect, useRef, useState } from 'react';
import {
  VoiceConversation,
  type ConversationMessage,
  type ConversationMode,
  type ConversationStatus,
} from '@spekoai/client';
import {
  Loader2,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Radio,
  RefreshCw,
  Send,
  Volume2,
  Wrench,
} from 'lucide-react';
import { api } from '../api';
import type { CallStatus, DiligenceSession, PersonaSummary } from '../types';
import { BrowserWavRecorder } from '../utils/wavRecorder';

interface Props {
  session: DiligenceSession;
  persona: PersonaSummary | undefined;
  browserCredentials: {
    sessionId: string;
    transport: 'livekit' | 'daily';
    transportToken: string;
    transportUrl: string;
  } | null;
  initialRouterAudioBase64?: string | null;
  hotlinePhoneNumber: string | null;
  onSessionUpdate: (updated: DiligenceSession) => void;
}

const STATUS_STEPS: Array<{ key: CallStatus; label: string }> = [
  { key: 'ringing', label: 'Ringing' },
  { key: 'in_diligence', label: 'In Diligence' },
  { key: 'generating_memo', label: 'Generating Memo' },
  { key: 'completed', label: 'Memo Ready' },
];

export function LiveCallConsole({
  session,
  persona,
  browserCredentials,
  initialRouterAudioBase64,
  hotlinePhoneNumber,
  onSessionUpdate,
}: Props) {
  const convRef = useRef<VoiceConversation | null>(null);
  const recorderRef = useRef<BrowserWavRecorder | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const transcriptRef = useRef<ConversationMessage[]>([]);
  const startedAtRef = useRef<number>(Date.now());

  const [rtcStatus, setRtcStatus] = useState<ConversationStatus>('connecting');
  const [mode, setMode] = useState<ConversationMode>('listening');
  const [micMuted, setMicMuted] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [liveLines, setLiveLines] = useState<ConversationMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [elapsed, setElapsed] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [finalizing, setFinalizing] = useState(false);
  const [recordingTurn, setRecordingTurn] = useState(false);
  const [sendingRouterTurn, setSendingRouterTurn] = useState(false);

  const playBase64Wav = (b64: string | null | undefined) => {
    if (!b64) return;
    if (audioRef.current) {
      audioRef.current.pause();
    }
    const audio = new Audio(`data:audio/wav;base64,${b64}`);
    audioRef.current = audio;
    void audio.play().catch(() => {
      setAudioBlocked(true);
    });
  };

  useEffect(() => {
    if (session.channel === 'router_voice' && initialRouterAudioBase64) {
      playBase64Wav(initialRouterAudioBase64);
    }
  }, [session.id, session.channel, initialRouterAudioBase64]);

  // Connect @spekoai/client VoiceConversation when browser credentials are supplied
  useEffect(() => {
    if (!browserCredentials || session.channel !== 'browser') return;
    let cancelled = false;
    startedAtRef.current = Date.now();
    setErrorMsg(null);

    VoiceConversation.create({
      transport: browserCredentials.transport,
      transportToken: browserCredentials.transportToken,
      transportUrl: browserCredentials.transportUrl,
      onStatusChange: (s) => {
        if (!cancelled) setRtcStatus(s);
      },
      onModeChange: (m) => {
        if (!cancelled) setMode(m);
      },
      onTranscript: (items) => {
        if (!cancelled) {
          transcriptRef.current = [...items];
          setLiveLines([...items]);
        }
      },
      onAudioPlaybackBlocked: () => {
        if (!cancelled) setAudioBlocked(true);
      },
      onError: (err) => {
        if (!cancelled) setErrorMsg(err.message);
      },
      onDisconnect: () => {
        if (!cancelled) setRtcStatus('disconnected');
      },
    })
      .then((conv) => {
        if (cancelled) {
          void conv.endSession();
          return;
        }
        convRef.current = conv;
        setRtcStatus('connected');
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setRtcStatus('disconnected');
          setErrorMsg(
            err instanceof Error ? err.message : 'Could not connect microphone/voice stream.',
          );
        }
      });

    return () => {
      cancelled = true;
      if (convRef.current) {
        void convRef.current.endSession();
        convRef.current = null;
      }
    };
  }, [browserCredentials, session.channel]);

  // Call timer
  useEffect(() => {
    if (session.status === 'completed' || session.status === 'failed') return;
    const id = window.setInterval(() => {
      setElapsed(Math.floor((Date.now() - startedAtRef.current) / 1000));
    }, 1000);
    return () => window.clearInterval(id);
  }, [session.status]);

  // Poll backend status + Speko sync fallback while call is live or generating memo
  useEffect(() => {
    if (
      session.status === 'completed' ||
      session.status === 'failed' ||
      session.channel === 'router_voice'
    ) {
      return;
    }
    const id = window.setInterval(async () => {
      try {
        const res =
          session.spekoSessionId && session.channel !== 'browser'
            ? await api.syncSession(session.id)
            : await api.getSession(session.id);
        onSessionUpdate(res.session);
      } catch {
        // silent poll retry
      }
    }, 2800);
    return () => window.clearInterval(id);
  }, [session.id, session.status, session.spekoSessionId, session.channel, onSessionUpdate]);

  const handleToggleRouterRecording = async () => {
    if (sendingRouterTurn) return;
    setErrorMsg(null);
    if (!recordingTurn) {
      try {
        const rec = new BrowserWavRecorder();
        await rec.start();
        recorderRef.current = rec;
        setRecordingTurn(true);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Microphone access denied');
      }
      return;
    }

    setRecordingTurn(false);
    setSendingRouterTurn(true);
    try {
      const wavB64 = await recorderRef.current?.stopAsWavBase64();
      recorderRef.current = null;
      if (!wavB64) return;
      const res = await api.sendRouterVoiceTurn(session.id, {
        audioWavBase64: wavB64,
        objective: 'latency',
      });
      onSessionUpdate(res.session);
      playBase64Wav(res.audioWavBase64);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Router voice turn failed');
    } finally {
      setSendingRouterTurn(false);
    }
  };

  const handleToggleMic = async () => {
    if (!convRef.current) return;
    const next = !micMuted;
    await convRef.current.setMicMuted(next);
    setMicMuted(next);
  };

  const handleUnblockAudio = async () => {
    if (!convRef.current) return;
    await convRef.current.startAudioPlayback();
    setAudioBlocked(false);
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    const text = chatInput.trim();
    setChatInput('');
    if (session.channel === 'router_voice') {
      setSendingRouterTurn(true);
      setErrorMsg(null);
      try {
        const res = await api.sendRouterVoiceTurn(session.id, {
          text,
          objective: 'latency',
        });
        onSessionUpdate(res.session);
        playBase64Wav(res.audioWavBase64);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Router turn failed');
      } finally {
        setSendingRouterTurn(false);
      }
      return;
    }
    if (!convRef.current) return;
    await convRef.current.sendChatMessage(text);
  };

  const handleEndAndGenerateMemo = async () => {
    setFinalizing(true);
    try {
      if (convRef.current) {
        await convRef.current.endSession();
        convRef.current = null;
      }
      if (audioRef.current) {
        audioRef.current.pause();
      }
      const mapped =
        session.channel === 'router_voice'
          ? session.transcript.map((m) => ({
              id: m.id,
              source: m.source,
              text: m.text,
            }))
          : transcriptRef.current.map((m, idx) => ({
              id: m.segmentId ?? `turn-${idx}`,
              source: m.source,
              text: m.text,
            }));
      const res = await api.saveClientTranscript(session.id, {
        transcript: mapped,
        finalize: true,
        durationSeconds: elapsed,
      });
      onSessionUpdate(res.session);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to finalize memo');
    } finally {
      setFinalizing(false);
    }
  };

  const handleManualSync = async () => {
    setFinalizing(true);
    try {
      const res = await api.syncSession(session.id);
      onSessionUpdate(res.session);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Sync failed');
    } finally {
      setFinalizing(false);
    }
  };

  const activeStepIdx = Math.max(
    0,
    STATUS_STEPS.findIndex((s) => s.key === session.status),
  );

  const formatDuration = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  return (
    <div className="rounded-2xl border border-zinc-800 bg-zinc-950/90 p-5 shadow-2xl">
      {/* Top status bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800/90 pb-4">
        <div className="flex items-center gap-3">
          <div className="relative flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400 border border-amber-500/30">
            <Radio className="h-5 w-5 animate-pulse" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-zinc-100">
                {persona?.name ?? 'Investor Diligence'}
              </span>
              <span className="rounded bg-zinc-900 px-2 py-0.5 font-mono text-[11px] text-amber-300 border border-zinc-800">
                CODE: {session.sessionCode}
              </span>
            </div>
            <p className="font-mono text-xs text-zinc-400">
              {session.channel === 'browser'
                ? `Browser WebRTC · ${rtcStatus.toUpperCase()} · ${mode === 'speaking' ? 'INVESTOR SPEAKING' : 'LISTENING'}`
                : session.channel === 'router_voice'
                  ? `Speko Router Pipeline (STT → LLM + Tools → TTS)`
                  : session.channel === 'phone_outbound'
                    ? `Outbound PSTN → ${session.callerPhone}`
                    : `Inbound Hotline · Dial ${hotlinePhoneNumber ?? 'your Speko number'}`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <span className="font-mono text-sm font-semibold text-zinc-200 tabular-nums">
            {formatDuration(elapsed)}
          </span>
          {session.channel === 'router_voice' ? (
            <>
              <button
                type="button"
                disabled={sendingRouterTurn}
                onClick={handleToggleRouterRecording}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                  recordingTurn
                    ? 'border-rose-500 bg-rose-600 text-white animate-pulse'
                    : 'border-amber-500/60 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                } disabled:opacity-60`}
              >
                {sendingRouterTurn ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : recordingTurn ? (
                  <MicOff className="h-3.5 w-3.5" />
                ) : (
                  <Mic className="h-3.5 w-3.5" />
                )}
                {sendingRouterTurn
                  ? 'Routing STT → LLM → TTS...'
                  : recordingTurn
                    ? 'Stop & Send Pitch Turn'
                    : 'Hold/Click to Speak'}
              </button>
              <button
                type="button"
                disabled={finalizing}
                onClick={handleEndAndGenerateMemo}
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-60"
              >
                {finalizing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <PhoneOff className="h-3.5 w-3.5" />
                )}
                End &amp; Generate Memo
              </button>
            </>
          ) : session.channel === 'browser' ? (
            <>
              <button
                type="button"
                onClick={handleToggleMic}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                  micMuted
                    ? 'border-rose-500/50 bg-rose-500/15 text-rose-300'
                    : 'border-zinc-700 bg-zinc-900 text-zinc-200 hover:bg-zinc-800'
                }`}
              >
                {micMuted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                {micMuted ? 'Muted' : 'Mic Live'}
              </button>
              <button
                type="button"
                disabled={finalizing}
                onClick={handleEndAndGenerateMemo}
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-60"
              >
                {finalizing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <PhoneOff className="h-3.5 w-3.5" />
                )}
                End & Generate Memo
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={finalizing}
              onClick={handleManualSync}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${finalizing ? 'animate-spin' : ''}`} />
              Sync Call Status
            </button>
          )}
        </div>
      </div>

      {/* Live pipeline indicator */}
      <div className="mt-4 grid grid-cols-4 gap-2">
        {STATUS_STEPS.map((step, idx) => {
          const isDone = idx < activeStepIdx || session.status === 'completed';
          const isCurrent = idx === activeStepIdx && session.status !== 'completed';
          return (
            <div
              key={step.key}
              className={`rounded-lg border px-3 py-2 text-center font-mono text-[11px] transition ${
                isCurrent
                  ? 'border-amber-500/60 bg-amber-500/15 text-amber-200'
                  : isDone
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                    : 'border-zinc-800 bg-zinc-900/40 text-zinc-500'
              }`}
            >
              {step.label}
            </div>
          );
        })}
      </div>

      {session.channel === 'phone_inbound' && session.status === 'prepared' && (
        <div className="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-100">
          <div className="flex items-center gap-2 font-semibold">
            <Phone className="h-4 w-4 text-amber-400" />
            Ready for Your Call — Dial {hotlinePhoneNumber ?? 'Your Speko Hotline Number'}
          </div>
          <p className="mt-1 text-xs text-amber-200/80">
            Your persona ({persona?.name}) and brief are queued. When you call from{' '}
            <span className="font-mono">{session.callerPhone || 'your phone'}</span>, Speko&apos;s{' '}
            <code className="rounded bg-zinc-900 px-1">call.pre_call</code> webhook loads this brief automatically.
          </p>
        </div>
      )}

      {audioBlocked && (
        <div className="mt-4 flex items-center justify-between rounded-xl border border-amber-500/50 bg-amber-500/15 px-4 py-3">
          <span className="text-xs text-amber-200">
            Browser autoplay paused investor audio. Click to unmute playback.
          </span>
          <button
            type="button"
            onClick={handleUnblockAudio}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1 text-xs font-semibold text-zinc-950"
          >
            <Volume2 className="h-3.5 w-3.5" />
            Enable Audio
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="mt-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
          {errorMsg}
        </div>
      )}

      {/* Live transcript + mid-call tool activity */}
      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2 rounded-xl border border-zinc-800 bg-zinc-900/50 p-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="font-mono text-[11px] uppercase tracking-wider text-zinc-400">
              Live Transcript Feed
            </span>
            <span className="font-mono text-[11px] text-zinc-500">
              {(liveLines.length > 0 ? liveLines : session.transcript).length} turns
            </span>
          </div>
          <div className="max-h-64 space-y-2.5 overflow-y-auto pr-1">
            {(liveLines.length > 0 ? liveLines : session.transcript).length === 0 ? (
              <p className="py-8 text-center text-xs text-zinc-500">
                Waiting for speech... Speak naturally or type below to pitch.
              </p>
            ) : (
              (liveLines.length > 0 ? liveLines : session.transcript).map((line, i) => (
                <div
                  key={`${line.source}-${i}`}
                  className={`rounded-lg px-3 py-2 text-xs leading-relaxed ${
                    line.source === 'user'
                      ? 'ml-8 bg-zinc-800/80 text-zinc-100 border border-zinc-700/60'
                      : 'mr-8 bg-amber-500/10 text-amber-100 border border-amber-500/20'
                  }`}
                >
                  <span className="mr-2 font-mono text-[10px] font-semibold uppercase text-zinc-400">
                    {line.source === 'user' ? 'Founder' : persona?.name ?? 'Investor'}
                  </span>
                  {line.text}
                </div>
              ))
            )}
          </div>

          {((session.channel === 'browser' && rtcStatus === 'connected') ||
            session.channel === 'router_voice') && (
            <form onSubmit={handleSendChat} className="mt-3 flex gap-2">
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Type a follow-up answer if you prefer text..."
                className="flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-amber-500/60 focus:outline-none"
              />
              <button
                type="submit"
                disabled={sendingRouterTurn}
                className="inline-flex items-center gap-1 rounded-lg bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-100 hover:bg-zinc-700 disabled:opacity-60"
              >
                <Send className="h-3.5 w-3.5" />
                Send
              </button>
            </form>
          )}
        </div>

        {/* Live Tool Calls */}
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4">
          <div className="mb-2 flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-zinc-400">
            <Wrench className="h-3.5 w-3.5 text-amber-400" />
            Live Research Tools
          </div>
          {session.toolEvents.length === 0 ? (
            <p className="py-6 text-xs text-zinc-500 leading-relaxed">
              Mid-call tools (<code className="text-zinc-400">research_competitors_and_market</code> &amp;{' '}
              <code className="text-zinc-400">match_accelerators_and_angels</code>) appear here as the investor runs live diligence.
            </p>
          ) : (
            <div className="space-y-2.5 max-h-64 overflow-y-auto">
              {session.toolEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="rounded-lg border border-zinc-800 bg-zinc-950 p-2.5 text-xs"
                >
                  <div className="font-mono text-[11px] font-semibold text-amber-300">
                    {ev.tool}
                  </div>
                  <p className="mt-1 text-[11px] text-zinc-300 leading-relaxed">
                    {ev.resultSummary}
                  </p>
                </div>
              ))}
            </div>
          )}

          {session.routerTraces && session.routerTraces.length > 0 && (
            <div className="mt-4 border-t border-zinc-800 pt-3">
              <div className="mb-2 font-mono text-[10px] uppercase tracking-wider text-zinc-400">
                Router Invoice Trace IDs ({session.routerTraces.length})
              </div>
              <div className="space-y-1.5 max-h-32 overflow-y-auto">
                {session.routerTraces.slice(-4).map((tr) => (
                  <div
                    key={tr.id}
                    className="rounded border border-zinc-800 bg-zinc-950 px-2 py-1 font-mono text-[10px] text-zinc-400"
                  >
                    <span className="uppercase text-cyan-400">{tr.operation}</span> ·{' '}
                    <span className="text-zinc-200">{tr.provider ?? 'auto'}</span>{' '}
                    <div className="truncate text-zinc-500">
                      req={tr.requestId ?? 'n/a'} · att={tr.attemptId ?? 'n/a'}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
