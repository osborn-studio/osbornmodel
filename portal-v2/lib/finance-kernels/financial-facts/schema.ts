import { z } from 'zod';
export const VERSION = '1.0.0';
export const MAX_BYTES = 65536;
export const SKILLS = ['finance.data-search', 'finance.earnings-interpretation', 'finance.operating-analysis'] as const;
export type FactSkill = typeof SKILLS[number];
export const isFactSkill = (id: unknown): id is FactSkill => SKILLS.some(s => s === id);
export const modelId = (skill: FactSkill) => skill.replace('.', '-');
const text = (n: number) => z.string().trim().min(1).max(n).refine(s => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(s), 'Unsafe control characters');
const id = text(64);
const ids = z.array(id).max(8).refine(v => new Set(v).size === v.length, 'Duplicate IDs');
const period = z.string().regex(/^(FY\d{4}|\d{4}Q[1-4])$/);
const roles = z.enum(['actual', 'prior', 'consensus', 'estimate', 'driver']);
/** Null explicitly records unavailable metadata. Currency is mandatory for monetary facts; no implicit FX or unit conversion. */
export const FactSchema = z.object({
 id, entity: text(160), metric: text(80), role: roles, value: z.number().finite().min(-1e12).max(1e12).refine(v=>v===0 || Math.abs(v)>=1e-12, "Value below supported precision"),
 monetary: z.boolean(), unit: text(64).nullable(), currency: z.string().regex(/^[A-Z]{3}$/).nullable(),
 period: period.nullable(), basis: text(64).nullable(), as_of: z.string().date().nullable(),
 source_document_ids: ids, source_locator: text(256).nullable(),
}).strict().superRefine((f,c) => { if (!f.monetary && f.currency !== null) c.addIssue({code:'custom',message:'Nonmonetary currency must be null'}); });
const note = z.object({ text: text(500), source_document_ids: ids.min(1), source_locator: text(256) }).strict();
export const InputSchema = z.object({
 facts: z.array(FactSchema).max(128),
 sources: z.array(z.object({id, title:text(160), locator:text(256).nullable(), as_of:z.string().date().nullable()}).strict()).max(32),
 query: z.object({ text: z.string().trim().max(160), filters: z.object({entity:text(160).optional(), metric:text(80).optional(), role:roles.optional(), currency:z.string().regex(/^[A-Z]{3}$/).optional(), unit:text(64).optional(), period:period.optional(), basis:text(64).optional(), source_document_id:id.optional(), as_of:z.string().date().optional()}).strict(), limit:z.number().int().min(1).max(128) }).strict(),
 earnings: z.object({ reporting_period:period, metrics:z.array(z.object({key:text(80),actual:id.optional(),prior:id.optional(),consensus:id.optional(),favorable_direction:z.enum(['higher','lower']).optional()}).strict()).max(32), cash_conversion:z.object({operating_cash_flow:id.optional(),net_income:id.optional()}).strict() }).strict(),
 operating:z.object({reporting_period:period, reported_total:id.optional(), expected_driver_keys:z.array(id).min(1).max(32), drivers:z.array(z.object({key:id, label:text(160), kind:z.enum(['volume','price','mix','other']), fact_id:id}).strict()).max(32), tolerance_ratio:z.number().finite().min(0).max(0.1),management_claims:z.array(note).max(16),analyst_inferences:z.array(note).max(16)}).strict(),
}).strict().superRefine((v,c) => {
 const fail=(message:string)=>c.addIssue({code:'custom',message});
 const unique=(items:string[])=>new Set(items).size===items.length;
 if (!unique(v.facts.map(f=>f.id)) || !unique(v.sources.map(s=>s.id)) || !unique(v.earnings.metrics.map(m=>m.key)) || !unique(v.operating.expected_driver_keys) || !unique(v.operating.drivers.map(d=>d.key))) fail('Duplicate keys');
 const sources=new Set(v.sources.map(s=>s.id)), facts=new Map(v.facts.map(f=>[f.id,f]));
 for(const f of [...v.facts,...v.operating.management_claims,...v.operating.analyst_inferences]) if(f.source_document_ids.some(s=>!sources.has(s))) fail('Unknown source document ID');
 const ref=(key:string|undefined, allowed:string[])=> { if(key && (!facts.has(key) || !allowed.includes(facts.get(key)!.role))) fail('Unknown fact ID or invalid fact role'); };
 for(const m of v.earnings.metrics){ref(m.actual,['actual']);ref(m.prior,['prior']);ref(m.consensus,['consensus','estimate']); const selected=[m.actual,m.prior,m.consensus].filter(Boolean); if(!unique(selected as string[]))fail('Actual/prior/consensus must be distinct facts'); for(const key of selected)if(facts.get(key!)?.metric!==m.key)fail('Metric reference mismatch');}
 ref(v.earnings.cash_conversion.operating_cash_flow,['actual']);ref(v.earnings.cash_conversion.net_income,['actual']);
 for(const [key,metric] of Object.entries(v.earnings.cash_conversion))if(metric && facts.get(metric)?.metric!==key)fail('Cash conversion metric mismatch');
 ref(v.operating.reported_total,['actual']);
 for(const d of v.operating.drivers){ref(d.fact_id,['driver']);if(!v.operating.expected_driver_keys.includes(d.key))fail('Unexpected driver key');}
 if(!unique(v.operating.drivers.map(d=>d.fact_id)))fail('Driver facts cannot be counted twice');
});
export type FactInput = z.infer<typeof InputSchema>;
export type FinancialFact = z.infer<typeof FactSchema>;
export function parseJSON(text: string): FactInput {
 if(new TextEncoder().encode(text).length>MAX_BYTES)throw new Error('JSON exceeds 64 KiB');
 return InputSchema.parse(JSON.parse(text));
}

export const factSkillForModel = (model: string) => SKILLS.find(skill => modelId(skill) === model);
