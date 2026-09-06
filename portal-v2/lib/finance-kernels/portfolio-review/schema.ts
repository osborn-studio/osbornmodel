import { z } from 'zod';
export const VERSION = '1.0.0';
export const MAX_BYTES = 65536;
export const SKILLS = ['equity.transaction-comps','finance.portfolio-diagnosis','finance.investment-review'] as const;
export type ReviewSkill = typeof SKILLS[number];
export const isReviewSkill = (v: unknown): v is ReviewSkill => SKILLS.some(s=>s===v);
export const modelId = (s: ReviewSkill) => s.replace('.', '-');
export const reviewSkillForModel = (m:string) => SKILLS.find(s=>modelId(s)===m);
const text = (n:number) => z.string().trim().min(1).max(n).refine(s=>!/[\u0000-\u001f\u007f]/.test(s),'Unsafe control characters');
const num = z.number().finite().min(-1e12).max(1e12).refine(n=>n===0 || Math.abs(n)>=1e-8,'Below supported precision');
const money = num.nullable();
const currency = z.string().regex(/^[A-Z]{3}$/);
export const provenance = {
 source_document_id:text(64), source_locator:text(256), as_of:z.string().date(), period:text(64), basis:text(64), unit:z.enum(['units','millions']), currency,
 coverage:z.enum(['synthetic','user-provided']),
};
export const DealSchema = z.object({
 ...provenance, id:text(64), target:text(160), stage:z.enum(['announced','signed','completed','withdrawn','unknown']),
 control_percent:money, price_source:z.enum(['agreement','announcement','user-estimate','missing']), price_locator:text(256).nullable(),
 announced_date:z.string().date().nullable(), signed_date:z.string().date().nullable(), completed_date:z.string().date().nullable(),
 equity_value:money, equity_value_basis:z.enum(['100-percent-equity','stake-consideration','unknown']), enterprise_value:money, assumed_debt:money, cash_acquired:money,
 revenue:money, ebitda:money, denominator_unit:z.enum(['units','millions']), share_price_unit:z.literal('units-per-share'), denominator_basis:z.enum(['LTM','NTM','unknown']), denominator_currency:currency, denominator_period:text(64), denominator_locator:text(256),
 unaffected_price:money, offer_price:money,
 fx:z.object({rate:num.refine(n=>n>0),from:currency,to:currency,...{source_document_id:text(64),source_locator:text(256),as_of:z.string().date()}}).strict().nullable(),
}).strict();
export const PositionSchema = z.object({...provenance,ticker:text(24),shares:num.refine(n=>n>=0),avg_cost:num.refine(n=>n>=0),realized_pnl:num,closed_at:z.string().datetime({offset:true}).nullable()}).strict();
export const QuoteSchema = z.object({...provenance,ticker:text(24),price:money}).strict();
export const DecisionSchema = z.object({...provenance,id:text(64),ticker:text(24),market:z.enum(['A','HK','US']),decided_at:z.string().datetime({offset:true}),action:z.enum(['buy','add','sell','trim','pass','hold']),confidence:z.number().finite().min(0).max(100).nullable(),thesis:text(2000)}).strict();
export const InputSchema = z.object({
 schema_version:z.literal(VERSION),...provenance,
 sources:z.array(z.object({id:text(64),title:text(160),locator:text(256),as_of:z.string().date(),coverage:z.enum(['synthetic','user-provided'])}).strict()).min(1).max(32),
 transactions:z.object({stage:z.enum(['announced','signed','completed']),control_level:z.literal('majority'),price_source:z.enum(['agreement','announcement']),denominator_basis:z.literal('LTM'),max_age_days:z.number().int().min(1).max(1825),deals:z.array(DealSchema).max(64)}).strict(),
 portfolio:z.object({positions:z.array(PositionSchema).max(64),quotes:z.array(QuoteSchema).max(64)}).strict(),
 review:z.object({decision:DecisionSchema,bars:z.array(z.object({...provenance,time:z.string().date(),close:money}).strict()).max(260),facts:z.array(z.object({...provenance,text:text(1000)}).strict()).max(32)}).strict(),
}).strict().superRefine((v,c)=>{
 const fail=(message:string)=>c.addIssue({code:'custom',message});
 const unique=(a:string[])=>new Set(a).size===a.length;
 for(const a of [v.sources.map(s=>s.id),v.transactions.deals.map(d=>d.id),v.portfolio.positions.map(p=>p.ticker),v.portfolio.quotes.map(q=>q.ticker),v.review.bars.map(b=>b.time)])if(!unique(a))fail('Duplicate IDs or tickers or bar dates');
 const sources=new Map(v.sources.map(s=>[s.id,s]));
 const records=[v,...v.transactions.deals,...v.portfolio.positions,...v.portfolio.quotes,v.review.decision,...v.review.bars,...v.review.facts];
 for(const r of records){const s=sources.get(r.source_document_id);if(!s)fail('Unknown source document ID');if(r.coverage!==v.coverage || s?.coverage!==v.coverage)fail('Coverage mismatch');if(r.as_of>v.as_of)fail('Future as-of');}
 if(v.sources.some(s=>s.coverage!==v.coverage || s.as_of>v.as_of))fail('Source coverage/as-of mismatch');
 for(const d of v.transactions.deals)if(d.fx && (!sources.has(d.fx.source_document_id)||d.fx.as_of>v.as_of))fail('Invalid FX provenance');
 if(v.review.bars.some((b,i)=>b.time>v.as_of || (i>0 && b.time<=v.review.bars[i-1].time)))fail('Bars must be ordered and no later than as-of');
 if(v.review.decision.decided_at.slice(0,10)>v.as_of)fail('Future decision');
});
export type ReviewInput=z.infer<typeof InputSchema>;
export function parseJSON(s:string):ReviewInput {if(new TextEncoder().encode(s).length>MAX_BYTES)throw Error('Input exceeds 64 KiB');return InputSchema.parse(JSON.parse(s));}
