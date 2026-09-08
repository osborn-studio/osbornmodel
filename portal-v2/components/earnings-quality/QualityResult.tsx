import type { QualityReceipt } from '@/lib/earnings-quality/http';
import type { Measure } from '@/lib/earnings-quality/vendor/earnings-quality.mjs';

export function value(m:Measure,percent=false){return m.value===null?`不可用 · ${m.reason}`:percent?`${(m.value*100).toFixed(2)}%`:m.value.toLocaleString('zh-CN',{maximumFractionDigits:4});}
const status=(s:string)=>s==='met'?'条件满足':s==='breached'?'条件不满足':'未评估';
export default function QualityResult({receipt}:{receipt:QualityReceipt}){
 const o=receipt.output;
 return <>
  <h3>{o.entity} · 截至 {o.asOf}</h3><p className="eq-conclusion">{o.cashRelation.text}</p>
  <div className="eq-scroll"><table><caption>当期／前期计算及可回查公式</caption><thead><tr><th>指标</th><th>当期</th><th>前期</th><th>公式／事实编号</th></tr></thead><tbody>
   {([['cashConversion','现金转化 CFO／净利润',false],['netMargin','净利率',true],['cashLessCapex','CFO−capex（不是FCFF）',false]] as const).map(([key,label,pct])=><tr key={key}><th>{label}</th><td>{value(o.current[key],pct)}</td><td>{value(o.prior[key],pct)}</td><td><code>{o.current[key].formula}</code><br/>{[...o.current[key].factIds,...o.prior[key].factIds].join(', ')}</td></tr>)}
  </tbody></table></div>
  <div className="eq-scroll"><table><caption>报告值变动（未年化或按周调整）</caption><thead><tr><th>指标</th><th>绝对变化</th><th>报告值增长率</th><th>事实编号</th></tr></thead><tbody>{Object.entries(o.changes).map(([k,c])=><tr key={k}><th>{k}</th><td>{value(c.absolute)}</td><td>{value(c.growth,true)}</td><td>{c.growth.factIds.join(', ')}</td></tr>)}</tbody></table></div>
  <h3>前置 Thesis 条件变化</h3><p>只判断用户写明的数值条件，不等于证实或证伪投资 Thesis。</p>
  <ul>{o.thesis.map(t=><li key={t.id}><strong>{t.text}</strong><p>{status(t.prior)} → {status(t.current)}{t.reason?` · ${t.reason}`:''}</p></li>)}</ul>
  <h3>核查限制</h3><ul>{o.warnings.map(w=><li key={w}>{w}</li>)}</ul>
  <details><summary>每个操作数的来源与定位</summary><div className="eq-scroll"><table><thead><tr><th>事实</th><th>数值／口径</th><th>来源</th></tr></thead><tbody>{o.facts.map(f=><tr key={f.id}><th>{f.id}</th><td>{f.value} {f.currency} / {f.unit}<br/>{f.basis} · {f.role}<br/>{f.period.start}—{f.period.end}</td><td>{o.sources.filter(s=>s.id===f.sourceId).map(s=><a key={s.id} href={s.url} target="_blank" rel="noopener noreferrer">{s.title}</a>)}<br/>{f.locator}</td></tr>)}</tbody></table></div></details>
 </>;
}
