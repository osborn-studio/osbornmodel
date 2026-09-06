import { expect, it } from 'vitest';
import { adaptOnePager, calculate, demoCurrent, SnapshotSchema } from '@/lib/finance-kernels/company-update';
import { sampleInput } from '@/lib/finance-kernels/company-onepager';
const previous = () => adaptOnePager(sampleInput, '00000000-0000-4000-8000-000000000001');
it('adapts stable label keys and rejects collisions', () => {
 const p=previous(); expect(p.metrics[0].key).toBe('onepager:key_metrics:Revenue');
 const changed=structuredClone(sampleInput); changed.key_metrics.reverse();
 expect(adaptOnePager(changed,'x').metrics.map(m=>m.key).sort()).toEqual(p.metrics.map(m=>m.key).sort());
 changed.key_metrics[1].label=changed.key_metrics[0].label; expect(()=>adaptOnePager(changed,'x')).toThrow();
});
it('compares values and keeps source locators',()=>{const p=previous(), c=demoCurrent(p);const r=calculate(p,c);expect(r.summary.changed).toBe(1);expect(r.summary.unchanged).toBe(2);expect(r.html).toContain('Bundled');expect(r.trade_action).toBe('none');});
it.each(['unit','basis','period','currency'] as const)('rejects cross %s arithmetic',field=>{const p=previous(),c=demoCurrent(p);c.metrics[0].observation[field]=field==='currency'?'USD':'different';expect(calculate(p,c).summary.incomparable).toBe(1);});
it('distinguishes zero and absent and reports no change',()=>{const p=previous(),c=demoCurrent(p);p.metrics[0].observation.value=0;expect(calculate(p,c).changes.find(m=>m.key===p.metrics[0].key)?.pct_delta).toBeNull();c.metrics=structuredClone(p.metrics);expect(calculate(p,c).status).toBe('no-change');c.metrics.pop();c.metrics.push({...c.metrics[0],key:'added'});const r=calculate(p,c);expect(r.summary.added).toBe(1);expect(r.summary.removed).toBe(1);});
it('rejects same and nonforward versions, future dates, unknown fields and controls',()=>{const p=previous();expect(()=>calculate(p,p)).toThrow();const c=demoCurrent(p);c.as_of=p.as_of;expect(()=>calculate(p,c)).toThrow();expect(()=>SnapshotSchema.parse({...p,as_of:'2999-01-01'})).toThrow();expect(()=>SnapshotSchema.parse({...p,extra:1})).toThrow();expect(()=>SnapshotSchema.parse({...p,version_id:'bad\u0000'})).toThrow();});
it('escapes HTML and surfaces old as-of gaps',()=>{const p=previous(),c=demoCurrent(p);c.metrics[0].label='<script>alert(1)</script>';const r=calculate(p,c);expect(r.html).not.toContain('<script>');expect(r.html).toContain('&lt;script&gt;');expect(r.gaps.join(' ')).toContain('as-of');});
it('all prose carries source ids and visible locators, thesis stays a review draft',()=>{
 const p=previous(),c=demoCurrent(p);
 for(const kind of ['evidence','assumptions','thesis'] as const)c[kind]=[{key:kind,text:'User supplied statement 42',source_document_ids:[c.sources[0].id],locator:'Uploaded document p.4 /'+kind}];
 const r=calculate(p,c);expect(r.newEvidence).toBe(1);for(const kind of ['evidence','assumptions','thesis'])expect(r.html).toContain('Uploaded document p.4 /'+kind);expect(r.thesis_action).toContain('human-review-required');expect(r.monitor_action).toContain('human-confirmation-required');
 c.thesis[0].source_document_ids=['unknown'];expect(()=>SnapshotSchema.parse(c)).toThrow();
});
it('bounds each collection and rejects unknown nested fields, nonfinite values and source gaps',()=>{
 const p=previous();for(const kind of ['evidence','assumptions','thesis'] as const)expect(()=>SnapshotSchema.parse({...p,[kind]:Array(33).fill({key:'k',text:'t',source_document_ids:['x'],locator:'p1'})})).toThrow();
 expect(()=>SnapshotSchema.parse({...p,metrics:Array(65).fill(p.metrics[0])})).toThrow();
 expect(()=>SnapshotSchema.parse({...p,sources:Array(33).fill(p.sources[0])})).toThrow();
 const c=demoCurrent(p);c.metrics[0].observation.value=Infinity;expect(()=>SnapshotSchema.parse(c)).toThrow();
 c.metrics[0].observation.value=NaN;expect(()=>SnapshotSchema.parse(c)).toThrow();
 c.metrics[0].observation.value=42;c.metrics[0].observation.locator='';expect(()=>SnapshotSchema.parse(c)).toThrow();
});
it('NFC label collisions fail closed while category namespaces stay distinct',()=>{
 const input=structuredClone(sampleInput);input.key_metrics[0].label='é';input.key_metrics[1].label='e\u0301';expect(()=>adaptOnePager(input,'run')).toThrow();
 input.key_metrics.pop();input.valuation[0].label='é';expect(adaptOnePager(input,'run').metrics.map(m=>m.key)).toEqual(['onepager:key_metrics:%C3%A9','onepager:valuation:%C3%A9']);
});
