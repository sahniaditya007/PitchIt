import { useEffect, useRef, useState } from 'react';
import {
  VoiceConversation,
  type ConversationMessage,
  type ConversationMode,
  type ConversationStatus,
} from '@spekoai/client';
import {
  AlertCircle,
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
import { formatHotlineNumber } from '../utils/formatters';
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

const STATUS_STEPS: Array<{ key: CallStatus; code: string; label: string }> = [
  { key: 'ringing', code: '01', label: 'Ringing' },
  { key: 'in_diligence', code: '02', label: 'In Diligence' },
  { key: 'generating_memo', code: '03', label: 'Generating Memo' },
  { key: 'completed', code: '04', label: 'Memo Ready' },
];

function formatResearchStepLabel(toolName: string): string {
  const lower = toolName.toLowerCase();
  if (lower.includes('competitor') || lower.includes('market')) {
    return 'Researching market competitors...';
  }
  if (lower.includes('accelerator') || lower.includes('angel')) {
    return 'Matching accelerators & angels...';
  }
  return 'Running diligence research...';
}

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
  const transcriptScrollRef = useRef<HTMLDivElement | null>(null);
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
            err instanceof Error
              ? err.message
              : 'Could not connect microphone/voice stream.',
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

  useEffect(() => {
    if (session.status === 'completed' || session.status === 'failed') return;
    const id = window.setInterval(() => {
      setElapsed(Math.floor((Date.now() - startedAtRef.current) / 1000));
    }, 1000);
    return () => window.clearInterval(id);
  }, [session.status]);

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
  }, [
    session.id,
    session.status,
    session.spekoSessionId,
    session.channel,
    onSessionUpdate,
  ]);

  const displayedLines = liveLines.length > 0 ? liveLines : session.transcript;

  useEffect(() => {
    const el = transcriptScrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [displayedLines.length]);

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
        setErrorMsg(
          err instanceof Error ? err.message : 'Microphone access denied',
        );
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
      setErrorMsg(
        err instanceof Error ? err.message : 'Voice turn failed',
      );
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
    if (convRef.current) {
      await convRef.current.startAudioPlayback();
    } else if (audioRef.current) {
      await audioRef.current.play().catch(() => {});
    }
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
        setErrorMsg(err instanceof Error ? err.message : 'Voice turn failed');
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
        session.channel === 'router_voice' || transcriptRef.current.length === 0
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
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to finalize memo',
      );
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

  const isLive = session.status !== 'completed' && session.status !== 'failed';

  return (
    <section
      aria-label="Live Call Console"
      className="animate-enter rounded-[12px] bg-[#0f1011] shadow-[inset_0_0_0_1px_#23252a]"
    >
      {/* Top Issue / Agent Inspection Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#23252a] px-6 py-4">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-[6px] bg-[#161718] text-[#d0d6e0] shadow-[inset_0_0_0_1px_#23252a]">
            <Radio className="h-4 w-4 text-[#02b8cc]" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[15px] font-[510] tracking-[-0.011em] text-white">
                {persona?.name ?? 'Investor Diligence'}
              </h2>
              <span className="rounded-[4px] bg-[#161718] px-2 py-0.5 font-mono text-[11px] text-[#d0d6e0] shadow-[inset_0_0_0_1px_#23252a]">
                #{session.sessionCode}
              </span>
              {isLive && (
                <span className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#27a644]/40 bg-[#27a644]/10 px-2 py-0.5 text-[11px] font-[510] text-[#5cd879]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#27a644] animate-live-dot" />
                  Live
                </span>
              )}
            </div>
            <p className="mt-0.5 text-[12px] text-[#8a8f98]">
              {session.channel === 'browser'
                ? `Live Browser Call · ${
                    rtcStatus === 'connected'
                      ? mode === 'speaking'
                        ? 'Partner speaking'
                        : 'Listening'
                      : rtcStatus === 'connecting'
                        ? 'Connecting...'
                        : 'Disconnected'
                  }`
                : session.channel === 'router_voice'
                  ? `Instant Voice Session · ${
                      sendingRouterTurn
                        ? 'Partner responding...'
                        : recordingTurn
                          ? 'Recording your pitch...'
                          : 'Ready for your turn'
                    }`
                  : session.channel === 'phone_outbound'
                    ? `Outbound Call → ${session.callerPhone ?? 'Your phone'}`
                    : `Inbound Hotline · Dial ${
                        hotlinePhoneNumber
                          ? formatHotlineNumber(hotlinePhoneNumber)
                          : 'the hotline number'
                      }`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="rounded-[6px] bg-[#161718] px-3 py-1.5 font-mono text-[13px] tabular-nums text-white shadow-[inset_0_0_0_1px_#23252a]">
            {formatDuration(elapsed)}
          </div>

          {session.channel === 'router_voice' ? (
            <>
              <button
                type="button"
                disabled={sendingRouterTurn}
                onClick={handleToggleRouterRecording}
                className={`inline-flex h-9 items-center gap-1.5 rounded-[6px] px-3.5 text-[13px] font-[510] transition-colors disabled:opacity-60 ${
                  recordingTurn
                    ? 'bg-[#eb5757] text-white'
                    : 'bg-[#e4f222] text-[#08090a] hover:bg-[#ecf74f]'
                }`}
              >
                {sendingRouterTurn ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : recordingTurn ? (
                  <MicOff className="h-3.5 w-3.5" />
                ) : (
                  <Mic className="h-3.5 w-3.5" />
                )}
                {sendingRouterTurn
                  ? 'Partner Responding...'
                  : recordingTurn
                    ? 'Stop & Send Turn'
                    : 'Hold/Click to Speak'}
              </button>
              <button
                type="button"
                disabled={finalizing}
                onClick={handleEndAndGenerateMemo}
                className="inline-flex h-9 items-center gap-1.5 rounded-[6px] border border-[#23252a] bg-[#161718] px-3.5 text-[13px] font-[510] text-[#d0d6e0] transition-colors hover:border-[#eb5757]/60 hover:text-white disabled:opacity-60"
              >
                {finalizing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <PhoneOff className="h-3.5 w-3.5 text-[#eb5757]" />
                )}
                End &amp; Generate Memo
              </button>
            </>
          ) : session.channel === 'browser' ? (
            <>
              <button
                type="button"
                onClick={handleToggleMic}
                disabled={!convRef.current}
                className={`inline-flex h-9 items-center gap-1.5 rounded-[6px] border px-3 text-[13px] font-[510] transition-colors disabled:opacity-50 ${
                  micMuted
                    ? 'border-[#eb5757]/50 bg-[#eb5757]/10 text-[#f69393]'
                    : 'border-[#23252a] bg-[#161718] text-[#d0d6e0] hover:border-[#383b3f] hover:text-white'
                }`}
              >
                {micMuted ? (
                  <MicOff className="h-3.5 w-3.5" />
                ) : (
                  <Mic className="h-3.5 w-3.5" />
                )}
                {micMuted ? 'Muted' : 'Mic Live'}
              </button>
              <button
                type="button"
                disabled={finalizing}
                onClick={handleEndAndGenerateMemo}
                className="inline-flex h-9 items-center gap-1.5 rounded-[6px] bg-[#e4f222] px-3.5 text-[13px] font-[510] text-[#08090a] transition-colors hover:bg-[#ecf74f] disabled:opacity-60"
              >
                {finalizing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <PhoneOff className="h-3.5 w-3.5" />
                )}
                End &amp; Generate Memo
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={finalizing}
              onClick={handleManualSync}
              className="inline-flex h-9 items-center gap-1.5 rounded-[6px] border border-[#23252a] bg-[#161718] px-3.5 text-[13px] font-[510] text-[#d0d6e0] transition-colors hover:border-[#383b3f] hover:text-white disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${finalizing ? 'animate-spin' : ''}`}
              />
              Sync Call Status
            </button>
          )}
        </div>
      </div>

      {/* 4-Stage Pipeline Bar */}
      <div className="grid grid-cols-2 border-b border-[#23252a] sm:grid-cols-4">
        {STATUS_STEPS.map((step, idx) => {
          const isDone = idx < activeStepIdx || session.status === 'completed';
          const isCurrent =
            idx === activeStepIdx &&
            session.status !== 'completed' &&
            session.status !== 'failed';

          return (
            <div
              key={step.key}
              className={`flex items-center justify-between border-b border-[#23252a] px-5 py-2.5 text-[12px] sm:border-b-0 sm:border-r sm:last:border-r-0 ${
                isCurrent
                  ? 'bg-[#161718] text-white'
                  : isDone
                    ? 'bg-[#0f1011] text-[#5cd879]'
                    : 'bg-[#08090a]/40 text-[#8a8f98]'
              }`}
            >
              <span className="flex items-center gap-2">
                <span className="font-mono text-[11px] tabular-nums text-[#8a8f98]">
                  {step.code}
                </span>
                <span className="font-[510]">{step.label}</span>
              </span>
              {isCurrent && (
                <span className="h-1.5 w-1.5 rounded-full bg-[#02b8cc] animate-live-dot" />
              )}
              {isDone && !isCurrent && (
                <span aria-hidden="true" className="text-[#27a644]">
                  ✓
                </span>
              )}
            </div>
          );
        })}
      </div>

      <div className="space-y-4 p-6">
        {session.status === 'failed' && (
          <div className="flex items-center gap-2.5 rounded-[6px] border border-[#eb5757]/40 bg-[#eb5757]/10 px-4 py-3 text-[13px] text-[#f69393]">
            <AlertCircle className="h-4 w-4 shrink-0 text-[#eb5757]" />
            <span>
              This diligence session ended unexpectedly. Inspect any captured
              transcript below, or start a new session.
            </span>
          </div>
        )}

        {session.ideaBrief && (
          <div className="rounded-[6px] bg-[#161718] px-4 py-2.5 text-[13px] text-[#d0d6e0] shadow-[inset_0_0_0_1px_#23252a]">
            <span className="mr-2 font-[510] text-[#8a8f98]">
              Queued brief:
            </span>
            <span>{session.ideaBrief}</span>
          </div>
        )}

        {session.channel === 'phone_inbound' &&
          session.status === 'prepared' && (
            <div className="rounded-[6px] bg-[#161718] p-4 shadow-[inset_0_0_0_1px_#383b3f]">
              <div className="flex items-center gap-2 text-[14px] font-[510] text-white">
                <Phone className="h-4 w-4 text-[#02b8cc]" />
                Ready for your call — Dial{' '}
                <span className="font-mono text-white">
                  {hotlinePhoneNumber
                    ? formatHotlineNumber(hotlinePhoneNumber)
                    : 'the hotline number'}
                </span>
              </div>
              <p className="mt-1.5 text-[13px] leading-relaxed text-[#8a8f98]">
                Your partner ({persona?.name}) and brief are queued. When you
                call from{' '}
                <span className="font-mono text-[#d0d6e0]">
                  {session.callerPhone || 'your phone'}
                </span>
                , your brief loads automatically as soon as the line connects.
              </p>
            </div>
          )}

        {session.channel === 'browser' && !browserCredentials && isLive && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] bg-[#161718] px-4 py-3 text-[13px] text-[#d0d6e0] shadow-[inset_0_0_0_1px_#23252a]">
            <span>
              Live voice audio is bound to the originating browser tab. Sync
              status or finalize the memo below.
            </span>
            <button
              type="button"
              onClick={handleManualSync}
              className="inline-flex items-center gap-1.5 rounded-[6px] border border-[#23252a] bg-[#0f1011] px-3 py-1.5 text-[12px] font-[510] text-[#d0d6e0] hover:border-[#383b3f] hover:text-white"
            >
              <RefreshCw className="h-3 w-3" />
              Sync
            </button>
          </div>
        )}

        {audioBlocked && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] border border-[#02b8cc]/40 bg-[#02b8cc]/10 px-4 py-3">
            <span className="text-[13px] text-[#d0d6e0]">
              Browser autoplay paused investor audio. Click to enable playback.
            </span>
            <button
              type="button"
              onClick={handleUnblockAudio}
              className="inline-flex items-center gap-1.5 rounded-[6px] bg-white px-3 py-1.5 text-[12px] font-[510] text-[#08090a]"
            >
              <Volume2 className="h-3.5 w-3.5" />
              Enable Audio
            </button>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-[6px] border border-[#eb5757]/40 bg-[#eb5757]/10 px-4 py-2.5 text-[13px] text-[#f69393]">
            {errorMsg}
          </div>
        )}

        {/* Main Inspection Panels: Transcript + Mid-Call Tool Events */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="flex flex-col rounded-[6px] bg-[#161718] shadow-[inset_0_0_0_1px_#23252a] lg:col-span-8">
            <div className="flex items-center justify-between border-b border-[#23252a] px-4 py-2.5">
              <span className="text-[12px] font-[510] text-[#d0d6e0]">
                Live Transcript Feed
              </span>
              <span className="font-mono text-[11px] tabular-nums text-[#8a8f98]">
                {displayedLines.length}{' '}
                {displayedLines.length === 1 ? 'turn' : 'turns'}
              </span>
            </div>

            <div
              ref={transcriptScrollRef}
              className="h-72 space-y-3 overflow-y-auto p-4"
            >
              {displayedLines.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center text-center">
                  <p className="text-[14px] font-[510] text-[#d0d6e0]">
                    Waiting for speech
                  </p>
                  <p className="mt-1 max-w-sm text-[13px] text-[#8a8f98]">
                    Speak naturally into your microphone, or type a text turn
                    below to pitch.
                  </p>
                </div>
              ) : (
                displayedLines.map((line, i) => {
                  const isUser = line.source === 'user';
                  const isSystem = line.source === 'system';

                  return (
                    <div
                      key={`${line.source}-${i}`}
                      className="border-l border-[#23252a] pl-3.5 py-0.5"
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded-[4px] px-1.5 py-0.5 text-[11px] font-[510] ${
                            isUser
                              ? 'bg-[#23252a] text-[#d0d6e0]'
                              : isSystem
                                ? 'border border-[#02b8cc]/40 bg-[#02b8cc]/10 text-[#5ce1f0]'
                                : 'border border-[#6366f1]/40 bg-[#6366f1]/10 text-[#a5b4fc]'
                          }`}
                        >
                          {isUser
                            ? 'You'
                            : isSystem
                              ? 'Update'
                              : persona?.name ?? 'Investor Partner'}
                        </span>
                        <span className="font-mono text-[11px] tabular-nums text-[#8a8f98]">
                          #{String(i + 1).padStart(2, '0')}
                        </span>
                      </div>
                      <p
                        className={`mt-1.5 text-[13px] leading-relaxed ${
                          isUser
                            ? 'text-[#d0d6e0]'
                            : isSystem
                              ? 'text-[#8a8f98]'
                              : 'text-white'
                        }`}
                      >
                        {line.text}
                      </p>
                    </div>
                  );
                })
              )}
            </div>

            {((session.channel === 'browser' && rtcStatus === 'connected') ||
              session.channel === 'router_voice') && (
              <form
                onSubmit={handleSendChat}
                className="flex gap-2 border-t border-[#23252a] bg-[#0f1011] p-3"
              >
                <input
                  type="text"
                  aria-label="Follow-up answer text fallback"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="Type a follow-up answer if you prefer text..."
                  className="flex-1 rounded-[6px] border border-white/[0.08] bg-white/[0.02] px-3 py-2 text-[13px] text-white placeholder:text-[#8a8f98] focus:border-[#d0d6e0] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={sendingRouterTurn}
                  className="inline-flex items-center gap-1.5 rounded-[6px] border border-[#23252a] bg-[#161718] px-3.5 py-2 text-[13px] font-[510] text-[#d0d6e0] transition-colors hover:border-[#383b3f] hover:text-white disabled:opacity-60"
                >
                  <Send className="h-3.5 w-3.5" />
                  Send
                </button>
              </form>
            )}
          </div>

          {/* Live Mid-Call Diligence Research */}
          <div className="flex flex-col rounded-[6px] bg-[#161718] shadow-[inset_0_0_0_1px_#23252a] lg:col-span-4">
            <div className="flex items-center justify-between border-b border-[#23252a] px-4 py-2.5">
              <span className="flex items-center gap-1.5 text-[12px] font-[510] text-[#d0d6e0]">
                <Wrench className="h-3.5 w-3.5 text-[#02b8cc]" />
                Live Diligence Research
              </span>
              <span className="font-mono text-[11px] tabular-nums text-[#8a8f98]">
                {session.toolEvents.length}
              </span>
            </div>

            <div className="max-h-80 flex-1 space-y-3 overflow-y-auto p-4">
              {session.toolEvents.length === 0 ? (
                <div className="space-y-3">
                  <p className="text-[13px] leading-relaxed text-[#8a8f98]">
                    Live market checks appear here as the partner cross-examines
                    your pitch.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[#23252a] bg-[#0f1011] px-2.5 py-1 text-[11px] text-[#8a8f98]">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#02b8cc]/60" />
                      Researching market competitors...
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[#23252a] bg-[#0f1011] px-2.5 py-1 text-[11px] text-[#8a8f98]">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#6366f1]/60" />
                      Matching accelerators &amp; angels...
                    </span>
                  </div>
                </div>
              ) : (
                session.toolEvents.map((ev) => (
                  <div
                    key={ev.id}
                    className="border-l border-[#02b8cc]/50 pl-3 py-0.5"
                  >
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[#02b8cc]/40 bg-[#02b8cc]/10 px-2.5 py-0.5 text-[11px] font-[510] text-[#5ce1f0]">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#02b8cc]" />
                      {formatResearchStepLabel(ev.tool)}
                    </span>
                    <p className="mt-1.5 text-[12px] leading-relaxed text-[#d0d6e0]">
                      {ev.resultSummary}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
