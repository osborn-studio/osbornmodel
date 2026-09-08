// Actual component in Chromium; only HTTP/auth boundary is mocked. Not a live
// deployment, persisted run, provider/LLM evaluation or visual snapshot of prod.
import { build } from 'esbuild';
import { chromium } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
const built=await build({stdin:{contents:`
import React from 'react';
import {createRoot} from 'react-dom/client';
import EarningsQuality from './components/earnings-quality/EarningsQuality';
import {analyzeEarnings} from './lib/earnings-quality/vendor/earnings-quality.mjs';
import manifest from './lib/earnings-quality/vendor/manifest.json';
window.fetch=async(url,init)=>{
 if(url!=='/api/finance/earnings-quality')throw Error('Unexpected URL');
 const input=JSON.parse(init.body);
 if(input.entity==='SERVICE_UNAVAILABLE_TEST')return Response.json({error:{message:'审计服务暂不可用'}},{status:503});
 return Response.json({input,output:analyzeEarnings(input),sourceCommit:manifest.sourceCommit,releaseDigest:manifest.sha256,inputDigest:'browser-boundary-stub',outputDigest:'browser-boundary-stub',retention:'not-saved'});
};
createRoot(document.getElementById('root')).render(<EarningsQuality/>);
`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,outfile:'browser.js',platform:'browser',format:'iife',define:{'process.env.NODE_ENV':'"production"'},tsconfig:'tsconfig.json'});
const browser=await chromium.launch({headless:true});
const artifacts=mkdtempSync(join(tmpdir(),'earnings-quality-browser-'));
try{
 const page=await browser.newPage(),errors=[],requests=[];
 page.setDefaultTimeout(8000);
 page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(['error','warning'].includes(m.type()))errors.push(m.text());});page.on('request',r=>requests.push(r.url()));
 await page.route('**/*',r=>r.abort());
 await page.setContent('<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div></body></html>');
 await page.addStyleTag({content:built.outputFiles.find(f=>f.path.endsWith('.css')).text});
 await page.addScriptTag({content:built.outputFiles.find(f=>f.path.endsWith('.js')).text});
 await page.getByRole('heading',{name:'财报质量：看证据，不看高分'}).waitFor();
 await page.getByText('尚未运行。点击上方按钮后显示实际输出，不预填成功结论。',{exact:true}).waitFor();
 await page.getByRole('button',{name:'运行当前输入',exact:true}).click();
 await page.getByText('1.2616',{exact:true}).first().waitFor();
 assert.equal(await page.getByText('一致',{exact:true}).count(),3);
 await page.getByText(/期间长度不同：当期 364 天，前期 371 天/).waitFor();
 for(const width of [320,768,1024,1440]){
  await page.setViewportSize({width,height:1000});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,`overflow at${width}`);
 }
 await page.screenshot({path:join(artifacts,'apple-desktop.png'),fullPage:true});
 await page.getByLabel('固定案例',{exact:true}).selectOption('synthetic-cfo18-ni12');
 await page.getByRole('button',{name:'运行当前输入',exact:true}).click();
 await page.getByText('1.5000',{exact:true}).first().waitFor();
 await page.getByText(/经营现金流 18 大于净利润 12/).waitFor();
 await page.getByText('编辑输入／检查来源／修改Thesis条件',{exact:true}).click();
 const editor=page.getByLabel('完整事实JSON',{exact:true});
 const input=JSON.parse(await editor.inputValue());input.facts.find(f=>f.id==='current-cfo').value=6;
 await editor.fill(JSON.stringify(input));await page.getByText(/输入已修改。下方仍是上一次输出/).waitFor();
 await page.getByRole('button',{name:'运行当前输入',exact:true}).click();
 await page.getByText(/经营现金流 6 小于净利润 12/).waitFor();
 await page.getByText('自定义输入：没有独立标准答案，不自动评分。',{exact:true}).waitFor();
 await editor.fill('{');assert.equal(await page.getByRole('button',{name:'运行当前输入',exact:true}).isDisabled(),true);
 const errorInput=structuredClone(input);errorInput.entity='SERVICE_UNAVAILABLE_TEST';errorInput.facts.forEach(f=>f.entity=errorInput.entity);
 await editor.fill(JSON.stringify(errorInput));await page.getByRole('button',{name:'运行当前输入',exact:true}).click();
 await page.getByRole('alert').filter({hasText:'审计服务暂不可用'}).waitFor();
 await page.getByRole('button',{name:'恢复固定案例',exact:true}).click();
 await page.getByRole('button',{name:'运行当前输入',exact:true}).click();
 const download=page.waitForEvent('download');await page.getByRole('button',{name:'下载本次证据JSON',exact:true}).click();
 assert.equal((await download).suggestedFilename(),'earnings-quality-evidence.json');
 await page.getByRole('link',{name:'← 金融实验室',exact:true}).focus();await page.keyboard.press('Tab');
 assert.match(await page.evaluate(()=>document.activeElement?.textContent??''),/OsbornHub/);
 await page.setViewportSize({width:320,height:900});await page.screenshot({path:join(artifacts,'synthetic-mobile.png'),fullPage:true});
 await page.screenshot({path:join(artifacts,'mobile-viewport.png'),fullPage:false});
 assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
 console.log(JSON.stringify({scope:'real-component/mock-auth-http-boundary',viewports:[320,768,1024,1440],checks:['empty','apple-reference','period-warning','synthetic-regression','edited-input-no-score','dirty-output','invalid-json','service-error','download','keyboard-focus'],errors,networkRequests:requests,artifacts}));
}finally{await browser.close();}
