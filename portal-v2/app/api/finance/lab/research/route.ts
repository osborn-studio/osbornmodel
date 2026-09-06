import { assertEntitled } from '@/lib/auth-server';
import { proxyBackend } from '@/lib/backend-proxy';
import { consumeRunRateLimit } from '@/lib/runs/server';
import { extendedEnabled } from '@/lib/finance-lab-v2/catalog';
import { researchGet, researchPost, type ResearchApiDeps } from '@/lib/finance-lab-v2/research-api';
import { retainResearchArtifact, getResearchRun, listResearchRuns, researchRunEvent } from '@/lib/finance-lab-v2/research-retention';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;
const deps: ResearchApiDeps = {
  authorize: skillId => assertEntitled('skill', skillId),
  enabled: skillId => process.env.VERCEL === '1' && extendedEnabled(skillId),
  limit: consumeRunRateLimit,
  proxy: proxyBackend,
  retain: retainResearchArtifact,
  get: getResearchRun,
  list: listResearchRuns,
  event: researchRunEvent,
};
export const GET = (request: Request) => researchGet(request, deps);
export const POST = (request: Request) => researchPost(request, deps);
