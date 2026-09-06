import { describe, expect, it } from 'vitest';
import { LAB_SKILLS } from '@/lib/finance-lab/catalog';
import { sampleDraft, setAt, getAt, runBody, feedbackRequest, validateDraft, draftFromSaved, numericValue } from '@/lib/finance-lab/model';
import { InputSchema as Facts } from '@/lib/finance-kernels/financial-facts/schema';
import { InputSchema as Review } from '@/lib/finance-kernels/portfolio-review/schema';

describe('Finance Lab input contract', () => {
  it('shows 29 canonical skills, exactly ten implemented', () => {
    expect(LAB_SKILLS).toHaveLength(29);
    expect(new Set(LAB_SKILLS.map(s => s.id)).size).toBe(29);
    expect(LAB_SKILLS.filter(s => s.ready)).toHaveLength(10);
  });
  it('keeps empty numeric input empty, never zero', () => {
    expect(numericValue('')).toBe(''); expect(numericValue('0')).toBe(0);
    const d = setAt(sampleDraft('finance.three-statement-forecast')!, ['forecasts', 0, 'revenue_growth'], '');
    expect(validateDraft('finance.three-statement-forecast', d).length).toBeGreaterThan(0);
  });
  it('validates required text, null required numbers, duplicate identifiers and rate units', () => {
    const base=sampleDraft('finance.three-statement-forecast')!;
    for(const [path,value] of [[['company','name'],''],[['actual','revenue'],null],[['forecasts',0,'tax_rate'],20]] as const)
      expect(validateDraft('finance.three-statement-forecast',setAt(base,[...path],value)).length).toBeGreaterThan(0);
    const peers=sampleDraft('equity.trading-comps')!;
    expect(validateDraft('equity.trading-comps',setAt(peers,['peers',1,'ticker'],'AAA')).join(' ')).toContain('重复');
    expect(validateDraft('finance.data-search',sampleDraft('finance.data-search'))).toEqual([]);
  });
  for (const skill of LAB_SKILLS.filter(s => s.ready && s.id !== 'research.company-update')) {
    it(`${skill.id}: business mutation round-trips provenance and submits upload`, () => {
      const original = sampleDraft(skill.id)!;
      const before = JSON.stringify(original);
      const old = getAt(original, skill.exercise.path);
      const edited = setAt(original, skill.exercise.path, skill.exercise.value);
      expect(getAt(edited, skill.exercise.path)).toEqual(skill.exercise.value);
      expect(setAt(edited, skill.exercise.path, old)).toEqual(original);
      expect(JSON.stringify(original)).toBe(before);
      const request = runBody(skill.id, edited, 'run');
      expect(request.mode).toBe('upload');
      expect(runBody(skill.id, edited, 'sample')).toEqual({ action: 'sample' });
      expect(validateDraft(skill.id, edited)).toEqual([]);
      if (skill.family === 'review') { expect(request.input.coverage).toBe('user-provided'); expect(Review.safeParse(request.input).success).toBe(true); }
      if (skill.family === 'facts') { expect(request.input).not.toHaveProperty('coverage'); expect(Facts.safeParse(request.input).success).toBe(true); }
    });
  }
  it('company update retains its exact baseline while editing only current', () => {
    const saved = { input: { baselineRunId: 'retained-baseline', baseline: { snapshot: {} }, current: { metrics: [{ observation: { value: 125 } }] } } };
    const draft = draftFromSaved('research.company-update', saved);
    const changed = setAt(draft, ['current', 'metrics', 0, 'observation', 'value'], 140);
    expect(runBody('research.company-update', changed, 'run')).toEqual({ action: 'run', input: { baselineRunId: 'retained-baseline', current: { metrics: [{ observation: { value: 140 } }] } } });
  });
  it('trading feedback uses persisted run events and others use their endpoint', () => {
    expect(feedbackRequest('equity.trading-comps', 'saved-a', 'helpful', 'ok')).toEqual({ url: '/api/runs/saved-a/events', body: { kind: 'feedback', rating: 'helpful', comment: 'ok' } });
    expect(feedbackRequest('research.company-update', 'saved-b', 'not-helpful', '').body).toEqual({ action: 'feedback', runId: 'saved-b', rating: 'not-helpful' });
  });
});
