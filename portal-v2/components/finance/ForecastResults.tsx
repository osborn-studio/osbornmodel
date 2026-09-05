import type { ForecastOutput } from "@/lib/finance-kernels/three-statement";
export default function ForecastResults({ output, currency, scenario }: { output: ForecastOutput; currency: string; scenario: string }) {
 const { forecast, bridges } = output;
 const sections = [
  { title: "利润表 / Income statement", rows: forecast.periods.map(p => p.income_statement) },
  { title: "资产负债表 / Balance sheet", rows: forecast.periods.map(p => p.balance_sheet) },
  { title: "现金流量表 / Cash flow", rows: forecast.periods.map(p => p.cash_flow_statement) },
  { title: "现金桥、留存收益滚动、独立资产负债差额", rows: bridges },
  { title: "内核检查 / Kernel checks", rows: forecast.periods.map(p => p.checks) },
 ];
 return <div aria-label="三表即时结果" className="my-5">
   <p role="status" className="font-semibold">即时预览 · {currency} · {scenario} · {output.status === "succeeded" ? "OK" : "ERROR"}</p>
   <p className="text-sm">显示保留精度，勾稽容差 1e-9。来源 ID：{forecast.source_document_ids.join(", ")}</p>
   {sections.map(section => <div key={section.title} className="my-4 overflow-x-auto"><table className="w-full text-sm"><caption className="text-left font-semibold">{section.title}</caption><thead><tr><th className="p-2 text-left">项目</th>{forecast.periods.map(p => <th key={p.period} className="p-2 text-right">{p.period}</th>)}</tr></thead><tbody>{Object.keys(section.rows[0]).map(key => <tr key={key} className="border-b border-[var(--border)]"><th className="p-2 text-left font-normal">{key}</th>{section.rows.map((row, i) => { const value = (row as unknown as Record<string, unknown>)[key]; return <td data-field={key} key={i} className="p-2 text-right tabular-nums">{typeof value === "number" ? value.toLocaleString("en-US", { maximumFractionDigits: 9 }) : String(value)}</td>; })}</tr>)}</tbody></table></div>)}
   <p className="text-sm">{forecast.periods.map(p => `${p.period}: ${p.source_document_ids.join(", ")}`).join(" · ")}</p>
 </div>;
}
