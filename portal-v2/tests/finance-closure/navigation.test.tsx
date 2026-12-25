// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { FINANCE_CAPABILITIES } from '@/lib/playground/finance-registry';
import { FINANCE_MODELS } from '@/lib/runs/finance-integrity';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { skills, commonFlags } from './fixtures';
const auth = vi.hoisted(() => ({currentUser:vi.fn(),fetchAccessContext:vi.fn(),isAuthenticated:vi.fn()}));
vi.mock('@/lib/auth-server', () => auth);
vi.mock('@/lib/supabase/server', () => ({supabaseServer:async()=>({})}));
vi.mock('next/navigation', () => ({redirect:(path:string)=>{throw new Error('redirect:'+path);}}));
import Finance from '@/app/playground/[skillId]/page';
import {skillDestination} from '@/lib/experience/catalog';
beforeEach(() => {
 for (const f of [...skills.map(s=>s[1]),...commonFlags]) vi.stubEnv(f,'true');
 auth.currentUser.mockResolvedValue({id:'member-a',role:null,status:'active',tier:'free'});
 auth.isAuthenticated.mockResolvedValue(true);
 auth.fetchAccessContext.mockResolvedValue({grants:skills.map(([id])=>({resourceKind:'skill',resourceId:id,effect:'allow'})),memberships:[]});
});
afterEach(()=>vi.unstubAllEnvs());
it('all ten catalog links reach one selected Lab workspace with no duplicate anchors',async()=>{
 for (const capability of FINANCE_CAPABILITIES) {
  const route=skillDestination(capability.skillId)!;
  const url=new URL(route,'https://example.test');
  expect(url.pathname).toBe('/playground/'+capability.skillId);
  const page=document.createElement('div');
  page.innerHTML=renderToStaticMarkup(await Finance({params:Promise.resolve({skillId:capability.skillId}),searchParams:Promise.resolve({})}));
  expect(page.querySelectorAll('h1')).toHaveLength(1);
  expect(page.querySelector('h1')?.textContent).toBe(capability.title);
  expect(page.querySelector('nav[aria-label="金融技能"]')).toBeNull();
  expect(page.querySelector('main textarea,main input,main button')).not.toBeNull();
  expect(page.textContent).toContain('准备输入');
  const ids=[...page.querySelectorAll('[id]')].map(e=>e.id);
  expect(new Set(ids).size).toBe(ids.length);
  const endpoint=capability.skillId==='finance.three-statement-forecast'?'three-statement':capability.skillId.split('.')[1];
  expect(existsSync(resolve(__dirname,`../../app/api/finance/${endpoint}/route.ts`))).toBe(true);
  expect(FINANCE_MODELS[capability.skillId]).toBeTruthy();
 }
});

import { HUB_ROUTE } from '@/lib/hub-routes';
import { APP_RUNTIME } from '@/lib/app-runtime';
it('retains the exact standalone app IDs and destinations, independently of finance additions',()=>{
 const baseline = {
  "equity.auditable-valuation-workbench": "/valuation-workbench",
  "investment.buffett-system-flow": "/playground/buffett-system-flow",
  "equity.cxmt-double-band": "/models/cxmt-double-band",
  "re.mixeduse-dev-underwriting": "/models/msm",
  "re.income-hold-underwriting": "/models/income-hold",
  "re.logistics-dev-underwriting": "/models/logistics-dev-core",
  "re.datacenter-idc-underwriting": "/models/dc-idc",
  "equity.blth-dcf": "/models/blth-dcf",
  "equity.valuation-model-core": "/models/valuation-model-core",
  "equity.generic-dcf": "/dcf",
  "research.company-diligence": "/diligence",
  "research.ic-memo": "/research/ic-memo",
  "research.industry-chain-diligence": "/research/industry-chain",
  "research.investor-lp-tracking": "/research/investor-tracking",
  "research.ma-scan": "/research/ma-scan",
  "research.pe-portfolio": "/research/pe-portfolio",
  "deck.project-pitch": "/pitch",
  "osborn-pa.osborn-pa-team": "/playground/osborn-pa-team",
  "dashboard.market-tracking": "/dashboard/market",
  "dashboard.asset-operations": "/dashboard/operations",
  "signals.group-effect-ledger": "/signals/group-effect",
  "ecommerce.review-analyzer": "/review-analyzer",
  "content.article-quality-analyzer": "/article-quality",
  "re.dc-platform-model": "/dc-platform"
};
 expect(HUB_ROUTE).toEqual(baseline);
 expect(Object.keys(APP_RUNTIME).sort()).toEqual(Object.keys(baseline).sort());
});
