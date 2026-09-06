import { GET as getUpdate } from '@/lib/finance-kernels/company-update/routes';
import { assertEntitled, accessErrorResponse } from '@/lib/auth-server';
import { consumeRunRateLimit } from '@/lib/runs/server';
import { companyUpdateEnabled } from '@/lib/playground/finance-flags';
export { POST } from '@/lib/finance-kernels/company-update/routes';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
/** Host query guard preserves the frozen F6 release while rejecting ambiguous selectors. */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  if ([...params.keys()].every(k => ['runId', 'baselineRunId'].includes(k) && params.getAll(k).length === 1) && !(params.has('runId') && params.has('baselineRunId'))) return getUpdate(request);
  const headers = { 'cache-control': 'private, no-store' };
  try {
    const user = await assertEntitled('skill', 'research.company-update');
    if (!companyUpdateEnabled()) return Response.json({ error: 'Company update disabled' }, { status: 503, headers });
    if (!await consumeRunRateLimit(user.id, 'list')) return Response.json({ error: 'Too many requests' }, { status: 429, headers });
    return Response.json({ error: 'Invalid query fields' }, { status: 422, headers });
  } catch (error) {
    return accessErrorResponse(error) ?? Response.json({ error: 'Update unavailable' }, { status: 503, headers });
  }
}
