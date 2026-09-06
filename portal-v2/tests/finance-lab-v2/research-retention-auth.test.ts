import { beforeEach, describe, expect, it, vi } from 'vitest';
const deps = vi.hoisted(() => ({ authorize: vi.fn(), store: vi.fn(), history: vi.fn(), events: vi.fn() }));
vi.mock('@/lib/auth-server', () => ({ assertEntitled: deps.authorize }));
vi.mock('@/lib/runs/server', () => ({ serverRunStore: deps.store, serverOwnerRunHistory: deps.history, serverTrialEventStore: deps.events }));
import { getResearchRun, retainResearchArtifact } from '../../lib/finance-lab-v2/research-retention';
describe('research retention server authorization', () => {
  beforeEach(() => { vi.clearAllMocks(); vi.unstubAllEnvs(); });
  it('does not initialize privileged stores for denied skills or mismatched caller identity', async () => {
    deps.authorize.mockRejectedValueOnce(new Error('denied'));
    await expect(retainResearchArtifact('owner', 'equity.stock-analysis', {})).rejects.toThrow();
    deps.authorize.mockResolvedValueOnce({ id: 'different-owner' });
    await expect(getResearchRun('owner', 'equity.stock-analysis', 'id')).rejects.toMatchObject({ status: 403 });
    expect(deps.store).not.toHaveBeenCalled(); expect(deps.history).not.toHaveBeenCalled();
  });
  it('requires all cloud retention feature gates even with an exact skill entitlement', async () => {
    deps.authorize.mockResolvedValue({ id: 'owner' });
    vi.stubEnv('FINANCE_LAB_V2_RESEARCH_ENABLED', 'true');
    vi.stubEnv('RUN_PERSISTENCE_ENABLED', 'true');
    vi.stubEnv('RUN_HISTORY_ENABLED', 'true');
    vi.stubEnv('FINANCE_TRIAL_EVENTS_ENABLED', 'false');
    await expect(getResearchRun('owner', 'equity.stock-analysis', 'id')).rejects.toMatchObject({ status: 503 });
    expect(deps.store).not.toHaveBeenCalled();
  });
  it('rejects calculation and unregistered capabilities before entitlement lookup', async () => {
    for (const skill of ['research.fake', 'finance.trading-comps']) await expect(getResearchRun('owner', skill, 'id')).rejects.toThrow();
    expect(deps.authorize).not.toHaveBeenCalled();
  });
});
