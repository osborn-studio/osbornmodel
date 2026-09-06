import type { CloudResearchProvider } from '../finance-lab-v2/engine';
import type { GenerateRequest } from './types';

type Profile = 'qwen' | 'deepseek';
const PROFILES = {
  qwen: { model: 'qwen3.8-max-0902', identities: ['qwen3.8-max-0902'], url: 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions', overshoot: 10 },
  deepseek: { model: 'deepseek-v4-pro', identities: ['deepseek-v4-pro', 'deepseek-v4-pro-0813'], url: 'https://api.deepseek.com/chat/completions', overshoot: 0 },
} as const;
export interface FinanceJsonUsageMetadata {
  profile: Profile; model: string; returnedModel: string | null;
  status: 'completed' | 'rejected'; code: string | null; httpStatus: number | null;
  promptTokens: number | null; completionTokens: number | null; totalTokens: number | null; reasoningTokens: number | null;
  requestOutputLimit: number; outputTokenBound: number; inputTokenBound: number;
}
class FinanceJsonError extends Error {
  constructor(readonly code: string) { super(code); this.name = 'FinanceJsonError'; }
}
function fail(code: string): never { throw new FinanceJsonError(code); }
const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const integer = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;

/** Fixed official endpoints only. This adapter performs no retries or billing settlement. */
export function createFinanceJsonProvider(profile: Profile, apiKey: string, options: {
  fetchFn?: typeof fetch; onUsage?: (metadata: FinanceJsonUsageMetadata) => void;
} = {}): CloudResearchProvider {
  if (profile !== 'qwen' && profile !== 'deepseek') fail('PROVIDER_CONFIGURATION_REQUIRED');
  const config = PROFILES[profile];
  if (!config || typeof apiKey !== 'string' || !apiKey.trim()) fail('PROVIDER_CONFIGURATION_REQUIRED');
  const fetchFn = options.fetchFn ?? fetch;
  async function generate(request: GenerateRequest, externalSignal?: AbortSignal): Promise<string> {
    const requested = request.maxTokens ?? 4000;
    if (!integer(requested) || requested < 1 || requested > 12000) fail('INVALID_OUTPUT_BUDGET');
    if (typeof request.prompt !== 'string' || request.prompt.length > 260000 ||
      (request.system !== undefined && (typeof request.system !== 'string' || request.system.length > 30000))) fail('INVALID_REQUEST');
    if (externalSignal?.aborted) fail('CANCELLED');
    const requestOutputLimit = requested + 4000;
    const metadata: FinanceJsonUsageMetadata = {
      profile, model: config.model, returnedModel: null, status: 'rejected', code: null, httpStatus: null,
      promptTokens: null, completionTokens: null, totalTokens: null, reasoningTokens: null,
      requestOutputLimit, outputTokenBound: requestOutputLimit + config.overshoot, inputTokenBound: 1048576,
    };
    const controller = new AbortController();
    let timedOut = false;
    const cancel = () => controller.abort();
    externalSignal?.addEventListener('abort', cancel, { once: true });
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, 180000);
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    let rejectAbort: () => void = () => {};
    const interrupted = new Promise<never>((_resolve, reject) => {
      rejectAbort = () => reject(new FinanceJsonError(timedOut ? 'TIMEOUT' : 'CANCELLED'));
      controller.signal.addEventListener('abort', rejectAbort, { once: true });
    });
    const body = {
      model: config.model,
      messages: [...(request.system ? [{ role: 'system', content: request.system }] : []), { role: 'user', content: request.prompt }],
      stream: true, stream_options: { include_usage: true }, response_format: { type: 'json_object' },
      ...(profile === 'qwen' ? { max_completion_tokens: requestOutputLimit, enable_thinking: true, thinking_budget: 3000 } :
        { max_tokens: requestOutputLimit, thinking: { type: 'enabled' }, reasoning_effort: 'low' }),
    };
    function checkAbort() { if (controller.signal.aborted) fail(timedOut ? 'TIMEOUT' : 'CANCELLED'); }
    async function receive(): Promise<string> {
      checkAbort();
      const response = await fetchFn(config.url, {
        method: 'POST', redirect: 'error', headers: { Authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify(body), signal: controller.signal,
      });
      if (controller.signal.aborted) { void response.body?.cancel().catch(() => {}); checkAbort(); }
      metadata.httpStatus = response.status;
      if (response.body) reader = response.body.getReader();
      if (!response.ok) fail('HTTP_ERROR');
      if (!response.headers.get('content-type')?.toLowerCase().includes('text/event-stream') || !reader) fail('INVALID_STREAM');
      const streamReader = reader;
      const decoder = new TextDecoder('utf-8', { fatal: true });
      let buffer = '', event = '', content = '', identity: string | null = null;
      let bodyBytes = 0, done = false, finished = false, usageKey: string | null = null;
      function processEvent() {
        const data = event.trim(); event = '';
        if (!data) return;
        if (done) fail('DATA_AFTER_DONE');
        if (data === '[DONE]') { done = true; return; }
        let part: unknown;
        try { part = JSON.parse(data); } catch { fail('INVALID_STREAM_JSON'); }
        if (!object(part) || part.error) fail('INVALID_STREAM_JSON');
        if (part.model !== undefined && part.model !== null) {
          if (typeof part.model !== 'string' || !(config.identities as readonly string[]).includes(part.model)) {
            metadata.returnedModel = null; fail('MODEL_IDENTITY_MISMATCH');
          }
          if (identity !== null && identity !== part.model) { metadata.returnedModel = null; fail('MIXED_MODEL_IDENTITY'); }
          identity = part.model; metadata.returnedModel = identity;
        }
        if (part.usage !== undefined && part.usage !== null) {
          const terminalChoice = Array.isArray(part.choices) && part.choices.length === 1 &&
            object(part.choices[0]) && typeof part.choices[0].finish_reason === 'string';
          if (!finished && !terminalChoice) fail('USAGE_BEFORE_FINISH');
          const usage = part.usage;
          if (!object(usage) || !integer(usage.prompt_tokens) || !integer(usage.completion_tokens) || !integer(usage.total_tokens) ||
            usage.total_tokens !== usage.prompt_tokens + usage.completion_tokens) fail('INVALID_USAGE');
          if (usage.prompt_tokens > metadata.inputTokenBound || usage.completion_tokens > metadata.outputTokenBound) fail('USAGE_OUT_OF_BOUND');
          let reasoning: number | null = null;
          if (usage.completion_tokens_details !== undefined && usage.completion_tokens_details !== null) {
            if (!object(usage.completion_tokens_details)) fail('INVALID_USAGE');
            const value = usage.completion_tokens_details.reasoning_tokens;
            if (value !== undefined) { if (!integer(value) || value > usage.completion_tokens) fail('INVALID_USAGE'); reasoning = value; }
          }
          const key = JSON.stringify([usage.prompt_tokens, usage.completion_tokens, usage.total_tokens, reasoning]);
          if (usageKey !== null && usageKey !== key) fail('CONFLICTING_USAGE');
          usageKey = key;
          metadata.promptTokens = usage.prompt_tokens; metadata.completionTokens = usage.completion_tokens;
          metadata.totalTokens = usage.total_tokens; metadata.reasoningTokens = reasoning;
        }
        if (part.choices !== undefined) {
          if (!Array.isArray(part.choices) || part.choices.length > 1) fail('INVALID_CHOICES');
          if (part.choices.length === 1) {
            const choice: unknown = part.choices[0];
            if (!object(choice) || (choice.index !== undefined && choice.index !== 0)) fail('INVALID_CHOICES');
            if (choice.delta !== undefined) {
              if (!object(choice.delta) || choice.delta.tool_calls) fail('INVALID_CHOICES');
              const value = choice.delta.content;
              if (value !== undefined && value !== null) {
                if (typeof value !== 'string') fail('INVALID_CHOICES');
                if (finished && value.length) fail('CONTENT_AFTER_FINISH');
                content += value;
                if (content.length > 100000) fail('OUTPUT_BUDGET_EXCEEDED');
              }
              // reasoning_content is deliberately neither accumulated nor emitted.
            }
            if (choice.finish_reason !== undefined && choice.finish_reason !== null) {
              if (choice.finish_reason !== 'stop') fail('OUTPUT_INCOMPLETE');
              if (finished) fail('DUPLICATE_FINISH');
              finished = true;
            }
          }
        }
      }
      function line(value: string) {
        if (!value) { processEvent(); return; }
        if (value.startsWith('data:')) event += (event ? '\n' : '') + value.slice(5).replace(/^ /, '');
        if (event.length > 256000) fail('TRANSPORT_FRAME_BUDGET');
      }
      while (true) {
        checkAbort();
        const next = await streamReader.read();
        checkAbort();
        if (next.done) break;
        bodyBytes += next.value.byteLength;
        if (bodyBytes > 8000000) fail('TRANSPORT_ENVELOPE_BUDGET');
        buffer += decoder.decode(next.value, { stream: true });
        let end: number;
        while ((end = buffer.indexOf('\n')) !== -1) { line(buffer.slice(0, end).replace(/\r$/, '')); buffer = buffer.slice(end + 1); }
        if (buffer.length > 256000) fail('TRANSPORT_FRAME_BUDGET');
        // [DONE] ends the SSE message; a keep-alive HTTP socket need not reach EOF.
        // Still reject contradictory records already received in this same frame.
        if (done) break;
      }
      buffer += decoder.decode();
      if (buffer.length) line(buffer.replace(/\r$/, ''));
      processEvent();
      if (!done) fail('MISSING_DONE');
      if (!finished) fail('OUTPUT_INCOMPLETE');
      if (!identity) fail('MODEL_IDENTITY_MISSING');
      if (usageKey === null) fail('MISSING_USAGE');
      let json: unknown;
      try { json = JSON.parse(content); } catch { fail('INVALID_FINAL_JSON'); }
      if (!object(json)) fail('INVALID_FINAL_JSON');
      return content;
    }
    try {
      const result = await Promise.race([receive(), interrupted]);
      checkAbort(); metadata.status = 'completed';
      return result;
    } catch (error) {
      const code = controller.signal.aborted ? (timedOut ? 'TIMEOUT' : 'CANCELLED') : error instanceof FinanceJsonError ? error.code : 'TRANSPORT_FAILED';
      metadata.code = code;
      // A rejected/incomplete envelope cannot authorize releasing a billing reservation.
      metadata.promptTokens = null; metadata.completionTokens = null;
      metadata.totalTokens = null; metadata.reasoningTokens = null;
      throw new FinanceJsonError(code);
    } finally {
      clearTimeout(timer); externalSignal?.removeEventListener('abort', cancel);
      controller.signal.removeEventListener('abort', rejectAbort);
      controller.abort();
      if (reader) {
        // Do not let an uncooperative stream's cancellation promise defeat the deadline.
        void reader.cancel().catch(() => {});
        reader.releaseLock();
      }
      try { options.onUsage?.({ ...metadata }); } catch { throw new FinanceJsonError('USAGE_OBSERVER_FAILED'); }
    }
  }
  return { name: `finance-json-${profile}`, model: config.model, generate: request => generate(request), generateAbortable: generate };
}
