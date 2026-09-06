// Offline interactive Chromium check: no HTTP server, credentials, or provider.
// Run from portal-v2 after npm run build: node tests/financial-facts/browser.verify.mjs
import { build } from 'esbuild';
import { chromium } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
const code = await build({stdin:{contents:`
import React from 'react';
import {createRoot} from 'react-dom/client';
import FinancialFacts from './components/finance/FinancialFacts';
import {calculate,sampleInput,SKILLS} from './lib/finance-kernels/financial-facts';
const records = new Map();
window.fetch = async (url, init) => {
 const skill='finance.'+String(url).split('/').at(-1).split('?')[0];
 if(!init?.method) {
  if(String(url).includes('?runId=')) return Response.json(records.get(String(url).split('?runId=')[1]));
  return Response.json({runs:[...records.values()].filter(r=>r.trial.skillId===skill).map(r=>({id:r.runId,createdAt:'2026-09-05'}))});
 }
 const body=JSON.parse(init.body);
 if(body.action==='feedback')return Response.json({runId:body.runId,eventId:'synthetic-feedback-event'});
 if(body.action==='export')return new Response(body.format==='html'?records.get(body.runId).output.html:JSON.stringify(records.get(body.runId)));
 const input=body.action==='sample'?sampleInput:body.action==='replay'?records.get(body.runId).input:body.input;
 const run={runId:'synthetic-'+records.size,input,output:calculate(input,skill),trial:{skillId:skill,mode:body.action==='sample'?'sample':'upload'},replayResult:body.action==='replay'?'identical':'not_requested'};
 records.set(run.runId,run);return Response.json(run);
};
createRoot(document.getElementById('root')).render(<FinancialFacts allowedSkills={[...SKILLS]}/>);
`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,platform:'browser',format:'iife',define:{'process.env.NODE_ENV':'"production"'},tsconfig:'tsconfig.json'});
const cssDir='.next/static/css';
const css=readdirSync(cssDir).filter(p=>p.endsWith('.css')).map(p=>readFileSync(cssDir+'/'+p,'utf8')).join('\n');
const browser=await chromium.launch({headless:true});
try {
 const page=await browser.newPage();const errors=[];const requests=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>requests.push(r.url()));await page.route('**/*',r=>r.abort());
 await page.setContent('<html><head><meta charset="utf-8"></head><body><main class="mx-auto max-w-6xl px-6 py-10"><div id="root"></div></main></body></html>');
 await page.addStyleTag({content:css});await page.addScriptTag({content:code.outputFiles[0].text});
 await page.getByRole('button',{name:'一键运行合成样例',exact:true}).waitFor();
 for(const width of [320,768,1024,1440]){
  await page.setViewportSize({width,height:1000});
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);if(overflow)throw Error('Page overflows at '+width);
 }
 await page.getByLabel('搜索当前事实',{exact:true}).fill('no-such-metric');await page.getByText('没有匹配事实；只搜索当前数据集。').waitFor();
 await page.getByLabel('搜索当前事实',{exact:true}).fill('revenue');
 await page.getByLabel('period 筛选',{exact:true}).fill('2');await page.getByLabel('period 筛选',{exact:true}).fill('2026Q2');
 await page.getByRole('button',{name:'财报解读',exact:true}).click();await page.getByText('现金转换 OCF / 净利润：1.2',{exact:false}).waitFor();
 await page.getByRole('button',{name:'一键运行合成样例',exact:true}).click();
 await page.waitForFunction(()=>!Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='导出 JSON').disabled);
 await page.getByLabel('反馈说明',{exact:true}).fill('Synthetic browser evidence');await page.getByRole('button',{name:'反馈：有帮助',exact:true}).click();await page.getByText('反馈证据已保存',{exact:false}).waitFor();
 await page.getByRole('button',{name:'经营分析',exact:true}).click();
 const editor=page.locator('textarea');const input=JSON.parse(await editor.inputValue());input.facts.find(f=>f.id==='volume').value=60;await editor.fill(JSON.stringify(input,null,2));await page.getByText('经营驱动勾稽 · unreconciled',{exact:true}).waitFor();
 await page.screenshot({path:'/tmp/f4-workbench.png',fullPage:true});
 if(errors.length||requests.length)throw Error(JSON.stringify({errors,requests}));
 console.log(JSON.stringify({viewports:[320,768,1024,1440],query:true,partialFilter:true,modeSwitch:true,sample:true,feedback:true,unsavedReconciliation:true,pageErrors:errors,networkRequests:requests,screenshot:'/tmp/f4-workbench.png'}));
}finally{await browser.close();}
