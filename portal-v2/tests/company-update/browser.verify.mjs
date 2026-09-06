// Offline UI harness; no HTTP server or external providers. API persistence is tested separately.
import {build} from 'esbuild';
import {chromium} from '@playwright/test';
import {readFileSync,readdirSync} from 'node:fs';
const code=await build({stdin:{contents:`
import React from 'react';
import {createRoot} from 'react-dom/client';
import CompanyUpdate from './components/company-research/CompanyUpdate';
import {adaptOnePager,demoCurrent,calculate} from './lib/finance-kernels/company-update';
import {sampleInput} from './lib/finance-kernels/company-onepager';
const baseline={runId:'11111111-1111-4111-8111-111111111111',snapshot:adaptOnePager(sampleInput,'11111111-1111-4111-8111-111111111111'),outputHash:'sha256:synthetic',snapshotDigest:'sha256:synthetic'};
const records=new Map();
window.fetch=async(url,init)=>{
 if(init?.method!=='POST')return Response.json({runs:[...records.values()].map(r=>({id:r.runId,modelId:'finance-company-update',createdAt:'2026-09-05'}))});
 const body=JSON.parse(init.body);
 if(body.action==='feedback')return Response.json({eventId:'synthetic-feedback'});
 const current=body.action==='sample'?demoCurrent(baseline.snapshot):body.action==='replay'?records.get(body.runId).input.current:body.input.current;
 const r={runId:crypto.randomUUID(),input:{baselineRunId:baseline.runId,baseline,current},output:calculate(baseline.snapshot,current),trial:{mode:body.action==='sample'?'sample':'upload'},replayResult:body.action==='replay'?'identical':'not_requested'};
 records.set(r.runId,r);return Response.json(r);
};
createRoot(document.getElementById('root')).render(<CompanyUpdate/>);
`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,platform:'browser',format:'iife',define:{'process.env.NODE_ENV':'"production"'},tsconfig:'tsconfig.json'});
const css=readdirSync('.next/static/css').filter(p=>p.endsWith('.css')).map(p=>readFileSync('.next/static/css/'+p,'utf8')).join('\n');
const browser=await chromium.launch({headless:true});
try{
 const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',r=>r.abort());
 await page.setContent('<html><body><main class="mx-auto max-w-6xl px-6 py-10"><div id="root"></div></main></body></html>');await page.addStyleTag({content:css});await page.addScriptTag({content:code.outputFiles[0].text});
 await page.getByRole('button',{name:'一键合成更新样例',exact:true}).click();
 await page.getByText('差异草稿',{exact:false}).waitFor();
 for(const width of [320,768,1024,1440]){await page.setViewportSize({width,height:1000});if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1))throw Error('Overflow '+width);}
 const editor=page.locator('textarea'),current=JSON.parse(await editor.inputValue());current.metrics[0].observation.value=150;await editor.fill(JSON.stringify(current,null,2));await page.getByText('即时预览 · 未保存',{exact:true}).waitFor();
 await page.getByRole('button',{name:'保存新更新',exact:true}).click();await page.waitForFunction(()=>!Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='重放已保存更新').disabled);
 await page.getByRole('button',{name:'重放已保存更新',exact:true}).click();await page.getByText('identical',{exact:false}).waitFor();
 await page.getByRole('button',{name:'反馈：有帮助',exact:true}).click();await page.getByText('反馈证据已保存',{exact:false}).waitFor();
 await page.screenshot({path:'/private/tmp/f6-workbench.png',fullPage:true});if(errors.length)throw Error(JSON.stringify(errors));console.log(JSON.stringify({viewports:[320,768,1024,1440],sample:true,preview:true,save:true,replay:true,feedback:true,pageErrors:errors}));
}finally{await browser.close();}
