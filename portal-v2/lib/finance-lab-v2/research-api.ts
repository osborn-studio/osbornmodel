import { z } from 'zod';
import { isResearchSkill, researchTaskType } from './catalog';

const headers = { 'cache-control': 'private, no-store' };
const uuid = z.string().uuid();
const key = z.string().regex(/^[A-Za-z0-9._:\-]{8,128}$/);
const source = z.object({ id: z.string().min(1).max(80), locator: z.string().min(1).max(300), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), text: z.string().min(1).max(60000) }).strict();
const packet = z.object({ entity: z.string().min(1).max(200), asOf: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), currency: z.string().regex(/^[A-Z]{3}$/), question: z.string().min(1).max(2000), documents: z.array(source).min(1).max(16) }).strict().refine(p => p.documents.reduce((n, s) => n + s.text.length, 0) <= 120000, '材料文字总量超过限制');
const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('sample'), idempotencyKey: key }).strict(),
  z.object({ action: z.literal('run'), packet, mode: z.enum(['sample', 'sample_derived', 'user']), derivedFromSampleId: z.string().max(200).optional(), idempotencyKey: key }).strict(),
  z.object({ action: z.literal('retain'), jobId: uuid }).strict(),
  z.object({ action: z.literal('cancel'), jobId: uuid }).strict(),
  z.object({ action: z.literal('reanalyze'), runId: uuid, idempotencyKey: key }).strict(),
  z.object({ action: z.literal('export'), runId: uuid, format: z.enum(['json', 'html']) }).strict(),
  z.object({ action: z.literal('feedback'), runId: uuid, rating: z.enum(['helpful', 'not-helpful']), comment: z.string().max(2000).default('') }).strict(),
]);
type ProxyInit = { method?: string; body?: string; headers: Record<string, string> };
type EventInput = { kind: 'export'; format: 'json' | 'html' } | { kind: 'feedback'; rating: 'helpful' | 'not-helpful'; comment: string };
export interface ResearchApiDeps {
  authorize(skillId: string): Promise<{ id: string }>;
  enabled(skillId: string): boolean;
  limit(userId: string, action: 'submit' | 'replay' | 'list' | 'detail'): Promise<boolean>;
  proxy(path: string, init: ProxyInit): Promise<Response>;
  retain(userId: string, skillId: string, artifact: unknown): Promise<unknown>;
  get(userId: string, skillId: string, runId: string): Promise<unknown>;
  list(userId: string, skillId: string, options: { cursor?: string; limit?: number }): Promise<unknown>;
  event(userId: string, skillId: string, runId: string, input: EventInput): Promise<{ eventId: string; artifact?: string | null; contentType?: string }>;
}
export class ResearchApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
function failure(error: unknown): Response {
  if (error instanceof ResearchApiError) return Response.json({ code: error.code, error: error.message }, { status: error.status, headers });
  if (error instanceof z.ZodError) return Response.json({ code: 'INVALID_REQUEST', error: '请检查材料、请求字段或日期格式。', issues: error.issues.map(i => ({ path: i.path.join('.'), message: i.message })).slice(0, 12) }, { status: 422, headers });
  const status = error && typeof error === 'object' && 'status' in error ? Number(error.status) : 503;
  const safeStatus = [400, 401, 403, 404, 409, 413, 422, 429].includes(status) ? status : 503;
  const message = ({ 401: '请先登录。', 403: '当前账号没有此技能的使用权限。', 404: '没有找到本人可访问的运行记录。', 409: '运行尚未完成或保存证据未通过完整性检查。', 429: '请求较多，请稍后重试。' } as Record<number, string>)[safeStatus] ?? '研究服务暂不可用；未保留的结果不会被标为成功。';
  return Response.json({ code: 'RESEARCH_UNAVAILABLE', error: message }, { status: safeStatus, headers });
}
function query(request: Request) {
  const params = new URL(request.url).searchParams;
  const allowed = ['skillId', 'sample', 'runId', 'jobId', 'cursor', 'limit', 'jobs'];
  if ([...params.keys()].some(k => !allowed.includes(k) || params.getAll(k).length !== 1)) throw new ResearchApiError(422, 'INVALID_QUERY', '查询字段重复或不受支持。');
  const skillId = params.get('skillId') ?? '';
  if (!isResearchSkill(skillId)) throw new ResearchApiError(422, 'UNKNOWN_SKILL', '请选择已注册的研究技能。');
  const exclusive = ['sample', 'runId', 'jobId', 'jobs'].filter(k => params.has(k));
  if (exclusive.length > 1 || exclusive.length && (params.has('cursor') || params.has('limit'))) throw new ResearchApiError(422, 'INVALID_QUERY', '查询目标不能混用。');
  for (const k of ['sample', 'jobs']) if (params.has(k) && params.get(k) !== 'true') throw new ResearchApiError(422, 'INVALID_QUERY', '查询开关必须为 true。');
  for (const k of ['runId', 'jobId']) if (params.has(k)) uuid.parse(params.get(k));
  if (params.has('cursor')) z.string().min(1).max(1000).parse(params.get('cursor'));
  if (params.has('limit')) z.coerce.number().int().min(1).max(50).parse(params.get('limit'));
  return { params, skillId };
}
async function authorized(request: Request, deps: ResearchApiDeps) {
  const q = query(request), user = await deps.authorize(q.skillId);
  if (!deps.enabled(q.skillId)) throw new ResearchApiError(503, 'RESEARCH_DISABLED', '此研究能力的云端运行尚未启用。');
  // Financial research is always owner-scoped, including administrators' own Lab runs.
  return { ...q, user, actorHeaders: { 'x-osborn-actor-id': user.id, 'x-osborn-actor-role': 'user', 'x-osborn-finance-skill': q.skillId } };
}
async function limited(deps: ResearchApiDeps, userId: string, action: 'submit' | 'replay' | 'list' | 'detail') {
  if (!await deps.limit(userId, action)) throw new ResearchApiError(429, 'RATE_LIMITED', '请求较多，请稍后重试。');
}
async function boundedJSON(request: Request): Promise<unknown> {
  const max = 500000;
  if (Number(request.headers.get('content-length')) > max) throw new ResearchApiError(413, 'INPUT_TOO_LARGE', '材料超过 500 KB。');
  const reader = request.body?.getReader();
  if (!reader) throw new ResearchApiError(400, 'MISSING_BODY', '缺少输入材料。');
  const chunks: Uint8Array[] = []; let size = 0;
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    size += value.length;
    if (size > max) { await reader.cancel(); throw new ResearchApiError(413, 'INPUT_TOO_LARGE', '材料超过 500 KB。'); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
  catch { throw new ResearchApiError(400, 'INVALID_JSON', '输入格式不完整。'); }
}
async function ownJob(deps: ResearchApiDeps, jobId: string, skillId: string, actorHeaders: Record<string, string>) {
  const response = await deps.proxy(`/jobs/${jobId}`, { headers: actorHeaders });
  if (!response.ok) return { response, job: null };
  const job = z.object({ id: uuid, taskType: z.string(), status: z.enum(['queued', 'running', 'done', 'failed', 'cancelled']) }).passthrough().parse(await response.clone().json());
  if (job.id !== jobId || job.taskType !== researchTaskType(skillId)) throw new ResearchApiError(404, 'RUN_NOT_FOUND', '没有找到此技能的本人运行。');
  return { response, job };
}
export async function researchGet(request: Request, deps: ResearchApiDeps): Promise<Response> {
  try {
    const { params, skillId, user, actorHeaders } = await authorized(request, deps);
    await limited(deps, user.id, params.has('runId') || params.has('jobId') ? 'detail' : 'list');
    if (params.has('sample')) return deps.proxy(`/finance-lab/catalog?skillId=${encodeURIComponent(skillId)}`, { headers: actorHeaders });
    if (params.has('jobs')) return deps.proxy(`/jobs?taskType=${encodeURIComponent(researchTaskType(skillId))}`, { headers: actorHeaders });
    if (params.has('jobId')) return (await ownJob(deps, params.get('jobId')!, skillId, actorHeaders)).response;
    if (params.has('runId')) return Response.json(await deps.get(user.id, skillId, params.get('runId')!), { headers });
    return Response.json(await deps.list(user.id, skillId, { ...(params.has('cursor') ? { cursor: params.get('cursor')! } : {}), ...(params.has('limit') ? { limit: Number(params.get('limit')) } : {}) }), { headers });
  } catch (error) { return failure(error); }
}
export async function researchPost(request: Request, deps: ResearchApiDeps): Promise<Response> {
  try {
    const origin = request.headers.get('origin');
    if (origin && origin !== new URL(request.url).origin) throw new ResearchApiError(403, 'ORIGIN_MISMATCH', '请从本站研究工作区提交。');
    const { params, skillId, user, actorHeaders } = await authorized(request, deps);
    if ([...params.keys()].some(k => k !== 'skillId')) throw new ResearchApiError(422, 'INVALID_QUERY', '提交只接受技能编号查询。');
    await limited(deps, user.id, 'submit');
    const body = schema.parse(await boundedJSON(request));
    if (body.action === 'retain' || body.action === 'cancel') {
      const checked = await ownJob(deps, body.jobId, skillId, actorHeaders);
      if (!checked.job) return checked.response;
      if (body.action === 'cancel') return deps.proxy(`/jobs/${body.jobId}/cancel`, { method: 'POST', headers: actorHeaders });
      if (checked.job.status !== 'done') throw new ResearchApiError(409, 'NOT_COMPLETE', '报告尚未完成，请等待云端任务结束。');
      const artifact = await deps.proxy(`/jobs/${body.jobId}/finance-artifact`, { headers: actorHeaders });
      if (!artifact.ok) return artifact;
      return Response.json(await deps.retain(user.id, skillId, await artifact.json()), { status: 201, headers });
    }
    if (body.action === 'feedback' || body.action === 'export') {
      const event = await deps.event(user.id, skillId, body.runId, body.action === 'feedback' ? { kind: 'feedback', rating: body.rating, comment: body.comment } : { kind: 'export', format: body.format });
      if (body.action === 'feedback') return Response.json({ eventId: event.eventId, runId: body.runId }, { headers });
      if (typeof event.artifact !== 'string') throw new ResearchApiError(503, 'EXPORT_UNAVAILABLE', '保留产物暂时无法导出。');
      return new Response(event.artifact, { headers: { ...headers, 'x-content-type-options': 'nosniff', 'content-security-policy': "sandbox; default-src 'none'; style-src 'unsafe-inline'", 'content-type': body.format === 'html' ? 'text/html; charset=utf-8' : 'application/json', 'content-disposition': `attachment; filename="finance-research-${body.runId}.${body.format}"` } });
    }
    let input: unknown;
    if (body.action === 'sample') {
      const sampleResponse = await deps.proxy(`/finance-lab/catalog?skillId=${encodeURIComponent(skillId)}`, { headers: actorHeaders });
      if (!sampleResponse.ok) return sampleResponse;
      const sample = z.object({ sampleId: z.string().min(1).max(200), packet }).passthrough().parse(await sampleResponse.json());
      input = { skillId, packet: sample.packet, mode: 'sample', derivedFromSampleId: sample.sampleId };
    } else if (body.action === 'reanalyze') {
      await limited(deps, user.id, 'replay');
      const saved = await deps.get(user.id, skillId, body.runId);
      if (!saved || typeof saved !== 'object' || !('input' in saved)) throw new ResearchApiError(409, 'SAVED_INPUT_MISSING', '保留输入不可用。');
      // This enqueues a new model analysis; it never promises byte-identical regeneration.
      input = saved.input;
    } else input = { skillId, packet: body.packet, mode: body.mode, ...(body.derivedFromSampleId ? { derivedFromSampleId: body.derivedFromSampleId } : {}) };
    return deps.proxy('/jobs', { method: 'POST', headers: actorHeaders, body: JSON.stringify({ taskType: researchTaskType(skillId), input, idempotencyKey: body.idempotencyKey }) });
  } catch (error) { return failure(error); }
}
