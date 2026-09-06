import type { ReactNode } from 'react';
import { labelFor, WORDS } from '@/lib/finance-lab/fields';
import type { SavedRun } from '@/lib/finance-lab/model';
import type { CompsOutput } from '@/lib/finance-kernels/trading-comps';
import type { ForecastOutput } from '@/lib/finance-kernels/three-statement';
import type { FactOutput } from '@/lib/finance-kernels/financial-facts';
import type { ReviewOutput } from '@/lib/finance-kernels/portfolio-review';
import type { OnePagerOutput } from '@/lib/finance-kernels/company-onepager';
import type { UpdateOutput } from '@/lib/finance-kernels/company-update';
const object = (v:unknown):Record<string,unknown> => v && typeof v==='object' && !Array.isArray(v)?v as Record<string,unknown>:{};
export function ValueView({value}:{value:unknown}):ReactNode {
 if(value===null||value===undefined)return <span className="lab-muted">未提供 / 不可用</span>;
 if(typeof value==='boolean')return value?'是':'否';
 if(typeof value==='number')return <span className="lab-number" title={String(value)}>{value.toLocaleString('zh-CN',{maximumFractionDigits:8})}</span>;
 if(typeof value==='string')return WORDS[value]??value;
 if(Array.isArray(value))return value.length?<ul className="lab-value-list">{value.map((v,i)=><li key={i}><ValueView value={v}/></li>)}</ul>:<span className="lab-muted">无记录</span>;
 return <dl className="lab-values">{Object.entries(object(value)).filter(([k])=>!['html','source_document_ids','source_document_id','source_locator','locator','reference'].includes(k)).map(([k,v])=><div key={k}><dt>{labelFor(k)}</dt><dd><ValueView value={v}/></dd></div>)}</dl>;
}
export function ResultTable({title,rows,columns}:{title:string;rows:unknown[];columns?:string[]}) {
 const keys=columns??[...new Set(rows.flatMap(r=>Object.keys(object(r))))];
 return <div className="lab-result-table"><h3>{title}</h3>{rows.length?<div className="lab-scroll"><table><thead><tr>{keys.map(k=><th key={k}>{labelFor(k)}</th>)}</tr></thead><tbody>{rows.map((row,i)=><tr key={i}>{keys.map(k=><td key={k}><ValueView value={object(row)[k]}/></td>)}</tr>)}</tbody></table></div>:<p className="lab-muted">无符合条件的记录。</p>}</div>;
}
function Statistics({value}:{value:unknown}) {return <ResultTable title="比较指标分布 · EV 倍数；溢价为小数比率" rows={Object.entries(object(value)).map(([metric,stats])=>({metric:labelFor(metric),...object(stats)}))}/>;}
function Forecast({output}:{output:ForecastOutput}) {
 const periods=output.forecast.periods;
 return <>{(['income_statement','balance_sheet','cash_flow_statement','checks'] as const).map(section=><div className="lab-result-table" key={section}><h3>{labelFor(section)}</h3><div className="lab-scroll"><table><thead><tr><th>项目</th>{periods.map(p=><th key={p.period}>{p.period}</th>)}</tr></thead><tbody>{Object.keys(periods[0]?.[section]??{}).map(k=><tr key={k}><th>{labelFor(k)}</th>{periods.map(p=><td key={p.period}><ValueView value={object(p[section])[k]}/></td>)}</tr>)}</tbody></table></div></div>)}<ResultTable title="现金与留存收益勾稽 · 容差 1e-9" rows={output.bridges} columns={['period','closingCash','cashDifference','closingRetainedEarnings','retainedEarningsDifference','balanceDifference','status']}/></>;
}
function Facts({output}:{output:FactOutput}) {
 return <>{output.search&&<ResultTable title={`匹配事实 · ${output.search.length} 条`} rows={output.search} columns={['entity','metric','role','value','currency','unit','period','basis']}/>}
 {output.earnings&&<><ResultTable title="财报比较 · 上年同期与预期" rows={output.earnings.metrics} columns={['key','actual','prior','consensus','actual_vs_prior','actual_vs_estimate','surprise']}/><h3>现金转换 · 经营现金流 / 净利润</h3><ValueView value={output.earnings.cash_conversion}/></>}
 {output.operating&&<><div className="lab-metrics"><ValueView value={{reconciliation_status:output.operating.reconciliation_status,derived_total:output.operating.derived_total,absolute_gap:output.operating.absolute_gap,tolerance_ratio:output.operating.tolerance_ratio}}/></div><ResultTable title="量价组合贡献" rows={output.operating.drivers} columns={['label','kind','fact']}/><details><summary>缺失驱动、管理层说法与分析师推断</summary><ValueView value={{missing_driver_keys:output.operating.missing_driver_keys,management_claims:output.operating.management_claims,analyst_inferences:output.operating.analyst_inferences}}/></details></>}
 </>;
}
function Review({output}:{output:ReviewOutput}) {
 const tx=output.transactions,p=output.portfolio,r=output.review;
 return <>{tx&&<><p>纳入 {tx.sample_size} · 排除 {tx.excluded_size} · {tx.currency} / {tx.unit} · 基准中位数</p><Statistics value={tx.statistics}/><ResultTable title="已纳入交易" rows={tx.included}/><ResultTable title="排除交易与原因" rows={tx.excluded}/></>}
 {p&&<><p>不同币种分别计算；跨币种总额不可用。权重只基于已报价持仓。</p>{Object.entries(p.currencies).map(([currency,b])=><section className="lab-currency" key={currency}><h3>{currency} · {b.complete?'报价完整':'报价不完整'}</h3><ValueView value={{totalMarketValue:b.totalMarketValue,quotedUnrealizedPnl:b.quotedUnrealizedPnl,realizedPnl:b.realizedPnl,top1WeightPct:b.top1WeightPct,top3WeightPct:b.top3WeightPct,hhi:b.hhi}}/><ResultTable title="持仓明细" rows={b.positions} columns={['ticker','shares','price','marketValue','unrealizedPnl','unrealizedPct','weightPct']}/></section>)}</>}
 {r&&<><h3>保留的原始决策</h3><ValueView value={r.decision_snapshot}/><p>{r.window_policy}</p><ResultTable title="后续窗口收益（%）" rows={Object.entries(r.windows).map(([period,w])=>({period,...w}))}/><ValueView value={{confidence_bucket:r.confidence_bucket,hit:r.hit,score:r.score}}/></>}
 {output.limitations&&<details><summary>计算限制</summary><ValueView value={output.limitations}/></details>}</>;
}
function Onepager({output}:{output:OnePagerOutput}) {
 const d=output.document;
 return <article className="lab-brief"><p className="lab-eyebrow">研究草稿 · 待人工审核</p><h3>{d.company.name} · {d.company.ticker}</h3><p>{d.as_of} · {d.audience}</p><p className="lab-lead">{d.summary.text}</p><ResultTable title="关键指标" rows={d.key_metrics}/><ResultTable title="用户提供的估值观察 · 非本工具计算" rows={d.valuation}/><div className="lab-two-column">{(['catalysts','risks','open_questions','data_gaps'] as const).map(k=><section key={k}><h3>{labelFor(k)}</h3><ValueView value={d[k]}/></section>)}</div></article>;
}
function Update({output}:{output:UpdateOutput}) {
 return <><ValueView value={output.summary}/><ResultTable title="基线 → 当前快照" rows={output.changes} columns={['label','status','previous','current','absolute_delta','pct_delta','reason']}/><p>新增证据 {output.newEvidence} 条。论点变更需人工审核，监控动作需人工确认。</p>{output.notes.map(n=><details key={n.kind}><summary>{labelFor(n.kind)} · {n.changed?'已变化':'未变化'}</summary><div className="lab-two-column"><section><h3>原始内容</h3><ValueView value={n.previous}/></section><section><h3>当前内容</h3><ValueView value={n.current}/></section></div></details>)}</>;
}
export default function ResultViews({skillId,saved}:{skillId:string;saved:SavedRun}) {
 const out=saved.output;
 let view:ReactNode;
 if(skillId==='equity.trading-comps') {const o=out as unknown as CompsOutput;view=<><Statistics value={o.statistics}/><ResultTable title="纳入同业 · EV 与倍数" rows={o.peers} columns={['ticker','equity_value','net_debt','enterprise_value','multiples']}/><ResultTable title="排除原因" rows={o.excluded}/><p className="lab-muted">只计算同业倍数分布；没有目标公司估值。</p></>;}
 else if(skillId==='finance.three-statement-forecast')view=<><p>金额单位：{String(saved.input.currency)} · 情景：{WORDS[String(saved.input.scenario)]??String(saved.input.scenario)}</p><Forecast output={out as unknown as ForecastOutput}/></>;
 else if(skillId==='research.company-onepager')view=<Onepager output={out as unknown as OnePagerOutput}/>;
 else if(skillId==='research.company-update')view=<Update output={out as unknown as UpdateOutput}/>;
 else if(['equity.transaction-comps','finance.portfolio-diagnosis','finance.investment-review'].includes(skillId))view=<Review output={out as unknown as ReviewOutput}/>;
 else view=<Facts output={out as unknown as FactOutput}/>;
 return <div className="lab-output">{view}{Array.isArray(out.gaps)&&out.gaps.length>0&&<details className="lab-gaps"><summary>数据缺口与计算提示 · {out.gaps.length} 项</summary><ValueView value={out.gaps}/></details>}</div>;
}
export function Sources({saved}:{saved:SavedRun}) {
 const input=saved.input;
 const references:Record<string,unknown>[]=[];
 const walk=(v:unknown,path:string)=>{
  if(!v||typeof v!=='object')return;
  const record=object(v);
  if(record.source_document_id||record.source_document_ids)references.push({path,...Object.fromEntries(['source_document_id','source_document_ids','source_locator','locator','as_of','currency','unit','period','basis'].filter(k=>record[k]!==undefined).map(k=>[k,record[k]]))});
  Object.entries(v).forEach(([k,child])=>walk(child,path+'/'+k));
 };
 walk(input,'');
 // Preserve every provenance field in the opt-in original snapshot, including stable pointers.
 return <div className="lab-output"><p>以下来源绑定运行 {saved.runId}，不随当前草稿编辑变化。</p><ResultTable title="保留的来源登记" rows={(input.sources??object(input.current).sources??[]) as unknown[]}/><details><summary>逐条原始数据的期间、币种与来源定位 · {references.length} 条</summary><ResultTable title="输入路径与证据引用" rows={references}/></details>{input.peers&&<ResultTable title="同业来源引用" rows={input.peers as unknown[]} columns={['ticker','source_document_ids','as_of','currency','unit','ltm_period','ntm_period']}/>}<details><summary>完整保留输入与来源定位（只读 JSON）</summary><pre>{JSON.stringify(input,null,2)}</pre></details></div>;
}
