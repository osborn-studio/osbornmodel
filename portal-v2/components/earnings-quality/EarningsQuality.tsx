'use client';
import { useState } from 'react';
import fixtures from '@/lib/earnings-quality/vendor/quality-fixtures.json';
import manifest from '@/lib/earnings-quality/vendor/manifest.json';
import { validateInput, fromSecCompanyFacts } from '@/lib/earnings-quality/vendor/earnings-quality.mjs';
import type { QualityReceipt } from '@/lib/earnings-quality/http';
import QualityResult from './QualityResult';
import '../finance-lab/lab.css';
import './quality.css';

const stringify=(v:unknown)=>JSON.stringify(v,null,2);
const demo=fixtures.cases[1];
export default function EarningsQuality(){
 const [caseId,setCaseId]=useState(demo.id),[editor,setEditor]=useState(stringify(demo.input));
 const [receipt,setReceipt]=useState<QualityReceipt|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [cik,setCik]=useState('320193'),[accession,setAccession]=useState('0000320193-24-000123');
 const selected=fixtures.cases.find(c=>c.id===caseId)!;
 let draft:ReturnType<typeof validateInput>|null=null,validation='';
 try{draft=validateInput(JSON.parse(editor));}catch(e){validation=e instanceof Error?e.message:'JSON格式有误';}
 const dirty=receipt&&JSON.stringify(draft)!==JSON.stringify(receipt.input);
 const reference=receipt?fixtures.cases.find(c=>JSON.stringify(c.input)===JSON.stringify(receipt.input)):undefined;
 async function run(){
  if(!draft)return;setBusy(true);setError('');
  try{
   const response=await fetch('/api/finance/earnings-quality',{method:'POST',headers:{'content-type':'application/json'},credentials:'same-origin',body:JSON.stringify(draft)});
   const body=await response.json();if(!response.ok)throw new Error(body.error?.message??'评测失败');setReceipt(body);
  }catch(e){setError(e instanceof Error?e.message:'评测失败，请重试。');}finally{setBusy(false);}
 }
 function download(){if(!receipt)return;const url=URL.createObjectURL(new Blob([stringify(receipt)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='earnings-quality-evidence.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 function choose(id:string){const c=fixtures.cases.find(c=>c.id===id)!;setCaseId(id);setEditor(stringify(c.input));setReceipt(null);setError('');}
 return <div className="finance-lab eq-page"><main className="eq-main">
  <header className="eq-nav"><a href="/finance/lab">← 金融实验室</a><a href="https://osbornhub.com" target="_blank" rel="noopener noreferrer">OsbornHub ↗</a></header>
  <p className="lab-eyebrow">FINANCE · EARNINGS QUALITY / CANDIDATE</p><h1>财报质量：看证据，不看高分</h1>
  <p className="lab-lead">财报更新 → 现金质量核查 → 前置 Thesis 条件变化。一个固定内核，由 Model 与 Alpha 共同采用。</p>
  <p className="lab-limitation">候选版 {manifest.engineVersion} · 仅全年有来源事实的确定性计算。不是完整研报，不是投资建议。原来的95分不适用于这里。</p>
  <section className="lab-panel"><h2>1 / 哪些质量已经检验？</h2><div className="eq-scroll"><table><thead><tr><th>证据层</th><th>当前状态</th><th>能说明什么</th></tr></thead><tbody>
   <tr><th>数值与边界回归</th><td>发布候选记录：45项通过</td><td>含跨币种、错期、非正分母、缺证据、重复事实；并非45家公司的研报。</td></tr>
   <tr><th>固定真实财报样本</th><td>Apple FY2024／FY2023</td><td>8个年报事实人工核对；下面可以比较标准答案与实际结果。</td></tr>
   <tr><th>原始数据抽取</th><td>SEC JSON解析合约已测</td><td>只支持显式CIK、accession、全年期间和USD；尚无实时端到端抽取证明。</td></tr>
   <tr><th>模型同题对比／研报人审</th><td>未完成</td><td>尚不能声称超过旧版、其他模型或库库。算术回归不能代替专家评测。</td></tr>
  </tbody></table></div><details><summary>历史错误为什么没有被旧评分发现？</summary><blockquote>{fixtures.cases[0].historical?.excerpt}</blockquote><p>保留的旧模型段落包含反向比较，尽管18大于12。这里只重建两个操作数的回归，不是假装重跑原始完整任务。</p><code>{fixtures.cases[0].historical?.sha256}</code></details></section>
  <section className="lab-panel"><h2>2 / 用同一题目核查</h2><fieldset disabled={busy}><label className="lab-field">固定案例<select aria-label="固定案例" value={caseId} onChange={e=>choose(e.target.value)}>{fixtures.cases.map(c=><option key={c.id} value={c.id}>{c.label}</option>)}</select></label>
   <p>{selected.kind==='synthetic'?'合成回归，不是真实公司或模型复跑。':'官方年报人工核对值；不是实时行情。示例Thesis为教学设置，并非真实历史观点。'}</p>
   <details><summary>编辑输入／检查来源／修改Thesis条件</summary><label className="lab-field">完整事实JSON<textarea aria-label="完整事实JSON" rows={16} maxLength={131072} value={editor} onChange={e=>setEditor(e.target.value)}/></label><p>更改数据后不再套用原案例的标准答案。来源正文未经系统认证，须自行回查。</p></details>
   <details><summary>从已下载的SEC Companyfacts JSON抽取</summary><p>在浏览器本地解析，不抓取网络；原始JSON不会上传。日期使用当前案例JSON的asOf和两期起止日，请先核对。</p><div className="lab-fields"><label className="lab-field">CIK<input value={cik} onChange={e=>setCik(e.target.value)}/></label><label className="lab-field">明确的accession<input value={accession} onChange={e=>setAccession(e.target.value)}/></label><label className="lab-field">Companyfacts文件<input type="file" accept="application/json,.json" onChange={async e=>{
    const f=e.target.files?.[0];if(!f||!draft)return;setError('');
    if(f.size>20*1024*1024){setError('SEC文件超过20 MiB。');return;}
    try{setEditor(stringify(fromSecCompanyFacts(JSON.parse(await f.text()),{cik:Number(cik),accession,asOf:draft.asOf,current:draft.periods.current,prior:draft.periods.prior,thesis:draft.thesis})));}catch(err){setError(err instanceof Error?err.message:'SEC解析失败');}
   }}/></label></div></details>
   {validation&&<p role="alert" className="lab-error">{validation}</p>}
   <div className="lab-actions"><button type="button" className="lab-primary" disabled={busy||!draft} onClick={run}>{busy?'核查中…':'运行当前输入'}</button><button type="button" onClick={()=>choose(caseId)}>恢复固定案例</button></div>
  </fieldset><p className="lab-muted">通过现有账号鉴权和限流；成功的使用请求计入审计。此次候选输出不会存入云端运行历史，请下载证据保存。不会创建监控或交易。</p>{error&&<p role="alert" className="lab-error">{error}</p>}</section>
  <section className="lab-panel" aria-live="polite" aria-busy={busy}><h2>3 / 核对实际结果与标准答案</h2>
   {!receipt?<p className="lab-empty">尚未运行。点击上方按钮后显示实际输出，不预填成功结论。</p>:<>
    {dirty&&<p className="lab-dirty">输入已修改。下方仍是上一次输出，请重新运行后再比较。</p>}
    {reference?<div className="eq-scroll"><table><caption>固定案例标准答案（不是模型胜率）</caption><thead><tr><th>核查项</th><th>独立标准答案</th><th>本次结果</th><th>差异</th></tr></thead><tbody>{([['现金转化',reference.expected.cashConversion,receipt.output.current.cashConversion.value],['净利率',reference.expected.currentNetMargin,receipt.output.current.netMargin.value],['CFO−capex',reference.expected.currentCashLessCapex,receipt.output.current.cashLessCapex.value]] as const).map(([label,expected,actual])=><tr key={label}><th>{label}</th><td>{expected.toFixed(4)}</td><td>{actual===null?'不可用':actual.toFixed(4)}</td><td>{actual!==null&&Math.abs(expected-actual)<1e-9?'一致':'需核查'}</td></tr>)}</tbody></table></div>:<p className="lab-dirty">自定义输入：没有独立标准答案，不自动评分。</p>}
    <QualityResult receipt={receipt}/><details><summary>可复现证据与版本</summary><dl className="eq-receipt"><dt>内核</dt><dd>{receipt.output.engineVersion}</dd><dt>Catalog提交</dt><dd>{receipt.sourceCommit}</dd><dt>发布摘要</dt><dd>{receipt.releaseDigest}</dd><dt>输入摘要</dt><dd>{receipt.inputDigest}</dd><dt>输出摘要</dt><dd>{receipt.outputDigest}</dd><dt>保留状态</dt><dd>未存入云端运行历史</dd></dl></details><button type="button" onClick={download}>下载本次证据JSON</button>
   </>}
  </section><footer className="lab-footer">只提供可复核的财报计算与条件检查。结论解释、非财务证据、估值与决策仍需人工研究。</footer>
 </main></div>;
}
