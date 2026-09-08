import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFinanceJsonProvider, type FinanceJsonUsageMetadata } from '../src/providers/finance-json';

const request = { system: 'Return JSON.', prompt: 'Synthetic only', maxTokens: 100 };
const usage = { prompt_tokens: 20, completion_tokens: 30, total_tokens: 50, completion_tokens_details: { reasoning_tokens: 10 } };
const chunk = (model = 'qwen3.8-max-0902', content = '{"结论":"有效😀"}') => ({ model, choices: [{ index: 0, delta: { content, reasoning_content: 'PRIVATE_REASONING' }, finish_reason: null }] });
const finish = (model = 'qwen3.8-max-0902') => ({ model, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] });
const sse = (parts: unknown[], done = true) => parts.map(p => `data: ${JSON.stringify(p)}\r\n\r\n`).join('') + (done ? 'data: [DONE]\r\n\r\n' : '');
function response(text: string, bytewise = false) {
  const bytes = new TextEncoder().encode(text);
  return new Response(new ReadableStream<Uint8Array>({ start(controller) {
    if (bytewise) for (const byte of bytes) controller.enqueue(new Uint8Array([byte]));
    else controller.enqueue(bytes);
    controller.close();
  } }), { headers: { 'content-type': 'text/event-stream' } });
}
function setup(text: string, bytewise = false) {
  const records: FinanceJsonUsageMetadata[] = [];
  const fetchFn = vi.fn<typeof fetch>(async () => response(text, bytewise));
  const provider = createFinanceJsonProvider('qwen', 'SECRET_KEY', { fetchFn, onUsage: m => records.push(m) });
  return { provider, fetchFn, records };
}
afterEach(() => vi.useRealTimers());
describe('finance-only JSON streaming provider', () => {
  it('rejects inherited-property profile names at the runtime boundary', () => {
    expect(() => createFinanceJsonProvider('toString' as 'qwen', 'key')).toThrow('PROVIDER_CONFIGURATION_REQUIRED');
  });
  it('decodes split UTF-8 and Qwen usage-only terminal without retaining reasoning or secrets', async () => {
    const { provider, fetchFn, records } = setup(sse([chunk(), finish(), { model: 'qwen3.8-max-0902', choices: [], usage }]), true);
    expect(await provider.generate(request)).toBe('{"结论":"有效😀"}');
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe('https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions');
    expect(JSON.parse(String(init?.body))).toMatchObject({ stream: true, stream_options: { include_usage: true }, response_format: { type: 'json_object' }, max_completion_tokens: 4100, thinking_budget: 3000 });
    expect(init?.redirect).toBe('error');
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ status: 'completed', completionTokens: 30, reasoningTokens: 10, outputTokenBound: 4110 });
    expect(JSON.stringify(records)).not.toMatch(/SECRET_KEY|PRIVATE_REASONING|Synthetic only|有效/);
  });
  it('accepts DeepSeek final-chunk usage and enforces its request parameters', async () => {
    const model = 'deepseek-v4-pro-0813';
    const fetchFn = vi.fn<typeof fetch>(async () => response(sse([chunk(model), { ...finish(model), usage }])));
    const provider = createFinanceJsonProvider('deepseek', 'key', { fetchFn });
    await expect(provider.generate(request)).resolves.toContain('有效');
    expect(JSON.parse(String(fetchFn.mock.calls[0][1]?.body))).toMatchObject({ max_tokens: 4100, thinking: { type: 'enabled' }, reasoning_effort: 'low' });
  });
  it('finishes on the terminal SSE marker even if the HTTP connection stays open', async () => {
    const cancel=vi.fn();
    const fetchFn:typeof fetch=async()=>new Response(new ReadableStream({start(controller){
      controller.enqueue(new TextEncoder().encode(sse([chunk(),finish(),{usage}])));
    },cancel}),{headers:{'content-type':'text/event-stream'}});
    const provider=createFinanceJsonProvider('qwen','key',{fetchFn});
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),40);
    try{await expect(provider.generateAbortable!(request,controller.signal)).resolves.toContain('有效');}
    finally{clearTimeout(timer);}
    expect(cancel).toHaveBeenCalledTimes(1);
  });
  it.each([
    ['MISSING_DONE', sse([chunk(), finish(), { usage, choices: [] }], false)],
    ['MODEL_IDENTITY_MISMATCH', sse([chunk('unknown'), finish(), { usage }])],
    ['MIXED_MODEL_IDENTITY', sse([chunk('deepseek-v4-pro'), finish('deepseek-v4-pro-0813'), { usage }])],
    ['MISSING_USAGE', sse([chunk(), finish()])],
    ['OUTPUT_INCOMPLETE', sse([chunk(), { model: 'qwen3.8-max-0902', choices: [{ delta: {}, finish_reason: 'length' }], usage }])],
    ['USAGE_OUT_OF_BOUND', sse([chunk(), finish(), { usage: { prompt_tokens: 20, completion_tokens: 4111, total_tokens: 4131 } }])],
    ['INVALID_USAGE', sse([chunk(), finish(), { usage: { ...usage, completion_tokens_details: { reasoning_tokens: 31 } } }])],
    ['INVALID_FINAL_JSON', sse([chunk(undefined, 'not JSON'), finish(), { usage }])],
    ['USAGE_BEFORE_FINISH', sse([{ model: 'qwen3.8-max-0902', choices: [], usage }, chunk(), finish()])],
    ['CONFLICTING_USAGE', sse([chunk(), finish(), { usage }, { usage: { prompt_tokens: 20, completion_tokens: 31, total_tokens: 51 } }])],
    ['DATA_AFTER_DONE', sse([chunk(), finish(), { usage }]) + sse([chunk()])],
  ])('rejects %s without retry or raw error exposure', async (code, text) => {
    const { provider, records, fetchFn } = setup(text);
    const target = code === 'MIXED_MODEL_IDENTITY' ? createFinanceJsonProvider('deepseek', 'SECRET_KEY', { fetchFn, onUsage: m => records.push(m) }) : provider;
    await expect(target.generate(request)).rejects.toThrow(code);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(records).toHaveLength(1);
    expect(records[0].status).toBe('rejected');
    expect(JSON.stringify(records)).not.toContain('SECRET_KEY');
  });
  it('accepts Qwen documented 10-token output overshoot', async () => {
    const { provider, records } = setup(sse([chunk(), finish(), { usage: { prompt_tokens: 20, completion_tokens: 4110, total_tokens: 4130 } }]));
    await provider.generate(request);
    expect(records[0].completionTokens).toBe(4110);
  });
  it('does not expose stale partial usage after a later identity violation', async () => {
    const { provider, records } = setup(sse([chunk(), finish(), { usage }, { model: 'unknown', choices: [] }]));
    await expect(provider.generate(request)).rejects.toThrow('MODEL_IDENTITY_MISMATCH');
    expect(records[0].completionTokens).toBeNull();
  });
  it('cancels the real transport and reader while a stream is stalled', async () => {
    const cancel = vi.fn(); let transportSignal: AbortSignal | undefined;
    const records: FinanceJsonUsageMetadata[] = [];
    const fetchFn: typeof fetch = async (_url, init) => { transportSignal = init?.signal ?? undefined; return new Response(new ReadableStream({ cancel }), { headers: { 'content-type': 'text/event-stream' } }); };
    const provider = createFinanceJsonProvider('qwen', 'key', { fetchFn, onUsage: m => records.push(m) });
    const controller = new AbortController();
    const running = provider.generateAbortable!(request, controller.signal);
    const rejected = expect(running).rejects.toThrow('CANCELLED');
    await Promise.resolve(); await Promise.resolve(); controller.abort(); await rejected;
    expect(transportSignal?.aborted).toBe(true); expect(cancel).toHaveBeenCalledTimes(1);
    expect(records).toHaveLength(1); expect(records[0].completionTokens).toBeNull();
  });
  it('enforces an internal deadline even when external signal never aborts', async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    const provider = createFinanceJsonProvider('qwen', 'key', { fetchFn: async (_url, init) => { signal = init?.signal ?? undefined; return new Promise(() => {}); } });
    const running = provider.generateAbortable!(request, new AbortController().signal);
    const rejected = expect(running).rejects.toThrow('TIMEOUT');
    await vi.advanceTimersByTimeAsync(180_000); await rejected; expect(signal?.aborted).toBe(true);
  });
  it('rejects pre-abort before any request and sanitizes HTTP errors', async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => new Response('SECRET_KEY provider detail', { status: 401 }));
    const provider = createFinanceJsonProvider('qwen', 'key', { fetchFn });
    const controller = new AbortController(); controller.abort();
    await expect(provider.generateAbortable!(request, controller.signal)).rejects.toThrow('CANCELLED');
    expect(fetchFn).not.toHaveBeenCalled();
    await expect(provider.generate(request)).rejects.toThrow(/^HTTP_ERROR$/);
  });
});
