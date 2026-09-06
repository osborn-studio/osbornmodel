import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {expect,it} from 'vitest';
import ResultViews from '@/components/finance-lab/ResultViews';
import {LAB_SKILLS} from '@/lib/finance-lab/catalog';
import {sampleDraft,type SavedRun} from '@/lib/finance-lab/model';
import {calculate as trading,sampleInput as tradingInput} from '@/lib/finance-kernels/trading-comps';
import {calculate as forecast,sampleInput as forecastInput} from '@/lib/finance-kernels/three-statement';
import {calculate as facts,sampleInput as factsInput,type FactSkill} from '@/lib/finance-kernels/financial-facts';
import {calculate as review,sampleInput as reviewInput,type ReviewSkill} from '@/lib/finance-kernels/portfolio-review';
import {calculate as onepager,sampleInput as onepagerInput} from '@/lib/finance-kernels/company-onepager';
import {calculate as update,adaptOnePager,demoCurrent} from '@/lib/finance-kernels/company-update';
for(const skill of LAB_SKILLS.filter(s=>s.ready))it(`${skill.id}: renders its actual retained output as business tables without JSON or iframe`,()=>{
 const previous=adaptOnePager(onepagerInput,'11111111-1111-4111-8111-111111111111');
 const output=skill.family==='trading'?trading(tradingInput):skill.family==='forecast'?forecast(forecastInput):skill.family==='facts'?facts(factsInput,skill.id as FactSkill):skill.family==='review'?review(reviewInput,skill.id as ReviewSkill):skill.family==='onepager'?onepager(onepagerInput):update(previous,demoCurrent(previous));
 const saved={runId:'cloud-retained-run',input:sampleDraft(skill.id)??{},output,trial:{mode:'sample'}} as unknown as SavedRun;
 const html=renderToStaticMarkup(<ResultViews skillId={skill.id} saved={saved}/>);
 expect(html).toContain('<table');expect(html).not.toContain('<iframe');expect(html).not.toContain('<pre');expect(html).not.toContain('即时预览');
});
