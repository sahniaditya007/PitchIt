import crypto from 'node:crypto';
import { config, isSpekoConfigured } from '../config.js';
import type { RouterTraceRecord } from '../db.js';

export type RouterObjective = 'balanced' | 'quality' | 'latency' | 'cost';

export type RouterRoutingConfig =
  | {
      mode: 'auto';
      objective: RouterObjective;
      allow_providers?: string[];
      deny_providers?: string[];
    }
  | {
      mode: 'explicit';
      provider: string;
      model: string;
    };

export type RouterInputItem =
  | {
      type: 'message';
      role: 'system' | 'user' | 'assistant';
      content: Array<{ type: 'text'; text: string }>;
    }
  | {
      type: 'function_call';
      call_id: string;
      name: string;
      arguments: string;
    }
  | {
      type: 'function_result';
      call_id: string;
      result: string;
    };

export interface RouterFunctionTool {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface RouterResponseHeaders {
  requestId: string | null;
  attemptId: string | null;
  provider: string | null;
  model: string | null;
  region: string | null;
  usageCharacters: number | null;
}

function createTimeoutSignal(
  callerSignal?: AbortSignal,
  timeoutMs?: number,
): { signal: AbortSignal | undefined; cleanup: () => void } {
  if (!callerSignal && (!timeoutMs || timeoutMs <= 0)) {
    return { signal: undefined, cleanup: () => {} };
  }
  const controller = new AbortController();
  const onCallerAbort = () => controller.abort(callerSignal?.reason);

  if (callerSignal) {
    if (callerSignal.aborted) {
      controller.abort(callerSignal.reason);
    } else {
      callerSignal.addEventListener('abort', onCallerAbort, { once: true });
    }
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  if (timeoutMs && timeoutMs > 0) {
    timer = setTimeout(() => {
      controller.abort(new Error(`Speko Router request timed out after ${timeoutMs}ms`));
    }, timeoutMs);
  }

  return {
    signal: controller.signal,
    cleanup: () => {
      if (timer) clearTimeout(timer);
      if (callerSignal) callerSignal.removeEventListener('abort', onCallerAbort);
    },
  };
}

/**
 * Builds a strict all-or-nothing routing object per Speko Router contract.
 * Never emits partial fields or empty allow_providers/deny_providers arrays.
 */
export function buildRoutingObject(
  input:
    | {
        mode?: 'auto';
        objective?: RouterObjective;
        allowProviders?: string[];
        denyProviders?: string[];
      }
    | {
        mode: 'explicit';
        provider: string;
        model: string;
      },
): RouterRoutingConfig {
  if (input.mode === 'explicit') {
    if (!input.provider.trim() || !input.model.trim()) {
      throw new Error('Explicit routing requires both non-empty provider and model.');
    }
    return {
      mode: 'explicit',
      provider: input.provider.trim(),
      model: input.model.trim(),
    };
  }

  const out: Extract<RouterRoutingConfig, { mode: 'auto' }> = {
    mode: 'auto',
    objective: input.objective ?? 'balanced',
  };
  const allow = (input.allowProviders ?? []).map((p) => p.trim()).filter(Boolean);
  const deny = (input.denyProviders ?? []).map((p) => p.trim()).filter(Boolean);
  if (allow.length > 0) out.allow_providers = allow;
  if (deny.length > 0) out.deny_providers = deny;
  return out;
}

export function extractAndLogRouterHeaders(
  operation: RouterTraceRecord['operation'],
  headers: Headers,
  status: number,
  extra?: { sessionId?: string; idempotencyKey?: string },
): RouterResponseHeaders {
  const requestId = headers.get('speko-request-id');
  const attemptId = headers.get('speko-attempt-id');
  const provider = headers.get('speko-provider');
  const model = headers.get('speko-model');
  const region = headers.get('speko-region');
  const charsRaw = headers.get('speko-usage-characters');
  const usageCharacters = charsRaw !== null ? Number(charsRaw) : null;

  console.info(
    `[speko-router] op=${operation} status=${status}` +
      ` Speko-Request-ID=${requestId ?? 'none'}` +
      ` Speko-Attempt-ID=${attemptId ?? 'none'}` +
      ` provider=${provider ?? 'n/a'} model=${model ?? 'n/a'}` +
      (extra?.sessionId ? ` sessionId=${extra.sessionId}` : ''),
  );

  return {
    requestId,
    attemptId,
    provider,
    model,
    region,
    usageCharacters: Number.isFinite(usageCharacters) ? usageCharacters : null,
  };
}

function toTraceRecord(
  operation: RouterTraceRecord['operation'],
  idempotencyKey: string | null,
  hdrs: RouterResponseHeaders,
  route?: { provider?: string; model?: string; region?: string; attempt_id?: string },
): RouterTraceRecord {
  return {
    id: crypto.randomUUID(),
    operation,
    requestId: hdrs.requestId,
    attemptId: hdrs.attemptId ?? route?.attempt_id ?? null,
    provider: hdrs.provider ?? route?.provider ?? null,
    model: hdrs.model ?? route?.model ?? null,
    region: hdrs.region ?? route?.region ?? null,
    usageCharacters: hdrs.usageCharacters,
    idempotencyKey,
    timestamp: new Date().toISOString(),
  };
}

/**
 * Wraps raw PCM s16le bytes in a 44-byte RIFF/WAV header so browsers play TTS output natively.
 */
export function wrapPcm16AsWav(
  pcmBytes: Uint8Array,
  sampleRateHz = 24000,
  channels = 1,
): Uint8Array {
  const bitsPerSample = 16;
  const byteRate = (sampleRateHz * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  const wav = new Uint8Array(44 + pcmBytes.byteLength);
  const view = new DataView(wav.buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) {
      wav[offset + i] = s.charCodeAt(i);
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + pcmBytes.byteLength, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // AudioFormat = PCM
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRateHz, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeStr(36, 'data');
  view.setUint32(40, pcmBytes.byteLength, true);
  wav.set(pcmBytes, 44);
  return wav;
}

export async function routerFetchModels(params?: {
  signal?: AbortSignal;
  timeoutMs?: number;
}): Promise<{
  models: unknown;
  trace: RouterTraceRecord;
}> {
  if (!isSpekoConfigured()) {
    throw new Error('SPEKO_API_KEY is not configured.');
  }

  const { signal, cleanup } = createTimeoutSignal(
    params?.signal,
    params?.timeoutMs,
  );
  try {
    const resp = await fetch(`${config.spekoRouterUrl}/v1/models`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${config.spekoApiKey}`,
      },
      signal,
    });

    const hdrs = extractAndLogRouterHeaders('models', resp.headers, resp.status);
    const data = await resp.json();
    if (!resp.ok) {
      const errMsg =
        (data as { error?: { message?: string } })?.error?.message ??
        `Router /v1/models failed (${resp.status})`;
      throw new Error(errMsg);
    }
    return {
      models: data,
      trace: toTraceRecord('models', null, hdrs),
    };
  } finally {
    cleanup();
  }
}

export async function routerTranscribeAudio(params: {
  audioBytes: Uint8Array;
  isRawPcm?: boolean;
  sampleRateHz?: number;
  channels?: number;
  language?: string;
  keywords?: string[];
  routing?: RouterRoutingConfig;
  sessionId?: string;
  idempotencyKey?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}): Promise<{
  text: string;
  durationMs: number | null;
  trace: RouterTraceRecord;
}> {
  if (!isSpekoConfigured()) {
    throw new Error('SPEKO_API_KEY is not configured.');
  }

  const idempotencyKey = params.idempotencyKey ?? crypto.randomUUID();
  const routing =
    params.routing ??
    buildRoutingObject({ mode: 'auto', objective: 'latency' });

  const requestDoc: Record<string, unknown> = {
    routing,
    language: params.language ?? 'en',
  };

  if (params.isRawPcm) {
    requestDoc.audio = {
      encoding: 'pcm_s16le',
      sample_rate_hz: params.sampleRateHz ?? 16000,
      channels: params.channels ?? 1,
    };
  }

  if (params.keywords && params.keywords.length > 0) {
    requestDoc.options = {
      keywords: params.keywords.slice(0, 100),
    };
  }

  // Strictly two multipart parts in exact order: (1) request, (2) audio
  const form = new FormData();
  form.append(
    'request',
    new Blob([JSON.stringify(requestDoc)], { type: 'application/json' }),
  );
  const audioCopy = new Uint8Array(params.audioBytes);
  form.append(
    'audio',
    new Blob([audioCopy.buffer], {
      type: params.isRawPcm ? 'audio/pcm' : 'audio/wav',
    }),
    params.isRawPcm ? 'audio.pcm' : 'audio.wav',
  );

  const { signal, cleanup } = createTimeoutSignal(params.signal, params.timeoutMs);
  let resp: globalThis.Response;
  let data: {
    text?: string;
    route?: { provider?: string; model?: string; region?: string; attempt_id?: string };
    usage?: { duration_ms?: number };
    error?: { message?: string };
  };
  try {
    resp = await fetch(`${config.spekoRouterUrl}/v1/stt/transcriptions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.spekoApiKey}`,
        'Idempotency-Key': idempotencyKey,
      },
      body: form,
      signal,
    });

    data = (await resp.json()) as typeof data;
  } finally {
    cleanup();
  }

  const hdrs = extractAndLogRouterHeaders('stt', resp.headers, resp.status, {
    sessionId: params.sessionId,
    idempotencyKey,
  });

  if (!resp.ok) {
    throw new Error(data.error?.message ?? `Router STT failed (${resp.status})`);
  }

  return {
    text: String(data.text ?? ''),
    durationMs: data.usage?.duration_ms ?? null,
    trace: toTraceRecord('stt', idempotencyKey, hdrs, data.route),
  };
}

export async function routerSynthesizeSpeech(params: {
  text: string;
  language?: string;
  voice?: string;
  sampleRateHz?: number;
  routing?: RouterRoutingConfig;
  sessionId?: string;
  idempotencyKey?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}): Promise<{
  wavBytes: Uint8Array;
  pcmBytes: Uint8Array;
  sampleRateHz: number;
  trace: RouterTraceRecord;
}> {
  if (!isSpekoConfigured()) {
    throw new Error('SPEKO_API_KEY is not configured.');
  }

  const idempotencyKey = params.idempotencyKey ?? crypto.randomUUID();
  const sampleRateHz = params.sampleRateHz ?? 24000;
  const routing =
    params.routing ??
    buildRoutingObject({ mode: 'auto', objective: 'latency' });

  const body: Record<string, unknown> = {
    routing,
    input: params.text,
    language: params.language ?? 'en',
    audio: {
      encoding: 'pcm_s16le',
      sample_rate_hz: sampleRateHz,
      channels: 1,
    },
  };
  if (params.voice) {
    body.voice = params.voice;
  }

  const { signal, cleanup } = createTimeoutSignal(params.signal, params.timeoutMs);
  let resp: globalThis.Response;
  let hdrs: RouterResponseHeaders;
  let pcmBytes: Uint8Array;
  try {
    resp = await fetch(`${config.spekoRouterUrl}/v1/tts/speech`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.spekoApiKey}`,
        'Idempotency-Key': idempotencyKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal,
    });

    hdrs = extractAndLogRouterHeaders('tts', resp.headers, resp.status, {
      sessionId: params.sessionId,
      idempotencyKey,
    });

    if (!resp.ok) {
      let errText = `Router TTS failed (${resp.status})`;
      try {
        const errJson = (await resp.json()) as { error?: { message?: string } };
        if (errJson.error?.message) errText = errJson.error.message;
      } catch {
        // ignore non-json
      }
      throw new Error(errText);
    }

    pcmBytes = new Uint8Array(await resp.arrayBuffer());
  } finally {
    cleanup();
  }
  const wavBytes = wrapPcm16AsWav(pcmBytes, sampleRateHz, 1);

  return {
    wavBytes,
    pcmBytes,
    sampleRateHz,
    trace: toTraceRecord('tts', idempotencyKey, hdrs),
  };
}

export interface RouterLlmResponse {
  id: string;
  text: string;
  stopReason: 'stop' | 'max_output_tokens' | 'tool_call' | string;
  toolCalls: Array<{ call_id: string; name: string; arguments: string }>;
  rawOutput: Array<Record<string, unknown>>;
  trace: RouterTraceRecord;
}

export async function routerGenerateResponse(params: {
  input: RouterInputItem[];
  routing?: RouterRoutingConfig;
  tools?: RouterFunctionTool[];
  maxOutputTokens?: number;
  temperature?: number;
  sessionId?: string;
  idempotencyKey?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}): Promise<RouterLlmResponse> {
  if (!isSpekoConfigured()) {
    throw new Error('SPEKO_API_KEY is not configured.');
  }

  const idempotencyKey = params.idempotencyKey ?? crypto.randomUUID();
  const routing =
    params.routing ??
    buildRoutingObject({ mode: 'auto', objective: 'balanced' });

  const body: Record<string, unknown> = {
    routing,
    input: params.input,
    max_output_tokens: params.maxOutputTokens ?? 500,
    stream: false,
  };
  if (params.tools && params.tools.length > 0) {
    body.tools = params.tools;
  }
  if (params.temperature !== undefined) {
    body.temperature = params.temperature;
  }

  const { signal, cleanup } = createTimeoutSignal(params.signal, params.timeoutMs);
  let resp: globalThis.Response;
  let data: {
    id?: string;
    route?: { provider?: string; model?: string; region?: string; attempt_id?: string };
    output?: Array<Record<string, unknown>>;
    stop_reason?: string;
    error?: { message?: string };
  };
  try {
    resp = await fetch(`${config.spekoRouterUrl}/v1/llm/responses`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.spekoApiKey}`,
        'Idempotency-Key': idempotencyKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal,
    });

    data = (await resp.json()) as typeof data;
  } finally {
    cleanup();
  }

  const hdrs = extractAndLogRouterHeaders('llm', resp.headers, resp.status, {
    sessionId: params.sessionId,
    idempotencyKey,
  });

  if (!resp.ok) {
    throw new Error(data.error?.message ?? `Router LLM failed (${resp.status})`);
  }

  const rawOutput = data.output ?? [];
  const textParts: string[] = [];
  const toolCalls: Array<{ call_id: string; name: string; arguments: string }> = [];

  for (const item of rawOutput) {
    if (item.type === 'message' && Array.isArray(item.content)) {
      for (const part of item.content as Array<Record<string, unknown>>) {
        if (part.type === 'text' && typeof part.text === 'string') {
          textParts.push(part.text);
        }
      }
    } else if (item.type === 'function_call') {
      toolCalls.push({
        call_id: String(item.call_id ?? ''),
        name: String(item.name ?? ''),
        arguments: String(item.arguments ?? '{}'),
      });
    }
  }

  return {
    id: String(data.id ?? ''),
    text: textParts.join('').trim(),
    stopReason: String(data.stop_reason ?? 'stop'),
    toolCalls,
    rawOutput,
    trace: toTraceRecord('llm', idempotencyKey, hdrs, data.route),
  };
}
