// DCF 报告（generic-dcf §D）：A4 可打印自包含 HTML。
// 封面(每股区间) / 收入解构 / 成本结构 / 关键假设 / 4 变体对比 / 逐年 forecast /
// WACC×g 敏感性热力图 / narrative / warnings。复用 pitch/report 的转义与 @media print。

import { mdToHtml } from "../pipeline/report";
import type { DcfAssumptions, DcfResult, VariantValuation } from "./engine";

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

const CSS = `
  @page { size: A4; margin: 16mm 14mm; }
  :root { --navy:#1f3864; --muted:#5a6678; --border:#dfe5ee; --accent:#2e75b6; }
  * { box-sizing: border-box; }
  body { font-family:"Source Han Sans SC","Noto Sans CJK SC","PingFang SC",sans-serif;
         color:#1c2533; max-width:210mm; margin:0 auto; padding:24px; line-height:1.7; font-size:13px; }
  .cover { border-bottom:3px solid var(--navy); padding-bottom:16px; margin-bottom:22px; }
  .cover .kicker { font-size:11px; letter-spacing:.16em; text-transform:uppercase; color:var(--navy); font-weight:600; }
  .cover h1 { font-size:23px; margin:8px 0 4px; }
  .cover .meta { color:var(--muted); font-size:12px; }
  .range-card { display:flex; gap:22px; margin-top:14px; align-items:flex-end; }
  .range-card .big { font-size:30px; font-weight:700; color:var(--navy); }
  .range-card .lo, .range-card .hi { font-size:15px; color:var(--muted); }
  .range-card .unit { font-size:12px; color:var(--muted); margin-left:4px; }
  section { margin-bottom:20px; break-inside:avoid; }
  h3 { font-size:15px; border-left:4px solid var(--navy); padding-left:10px; margin:0 0 10px; }
  table { width:100%; border-collapse:collapse; font-size:12px; margin:6px 0; }
  th, td { border:1px solid var(--border); padding:5px 8px; text-align:right; }
  th { background:#f3f6fb; color:var(--navy); font-weight:600; }
  td.l, th.l { text-align:left; }
  .num { font-variant-numeric: tabular-nums; }
  .warn { background:#fdf3e3; border:1px solid #f3e2bd; border-radius:8px; padding:8px 12px; margin-top:8px; font-size:12px; color:#9a6a12; }
  .heat td { color:#1c2533; }
  .narrative { font-size:12.5px; }
  .narrative h4 { font-size:13.5px; margin:12px 0 4px; } .narrative h5 { font-size:13px; margin:10px 0 4px; }
  .narrative ul { margin:6px 0; padding-left:20px; }
  footer { border-top:1px solid var(--border); margin-top:24px; padding-top:10px; font-size:11.5px; color:var(--muted); }
  @media print { .no-print { display:none; } body { padding:0; } }
`;

function fmt(x: number, digits = 2): string {
  if (!Number.isFinite(x)) return "—";
  return x.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function pct(x: number, digits = 1): string {
  if (!Number.isFinite(x)) return "—";
  return `${(x * 100).toFixed(digits)}%`;
}

/** 把每股价值映射为热力背景色（线性插值绿→黄→红，越高越绿）。 */
function heatColor(v: number, min: number, max: number): string {
  if (!Number.isFinite(v) || max <= min) return "#ffffff";
  const t = (v - min) / (max - min); // 0..1，1=最高
  // 低=红(#fdeaea) → 中=黄(#fdf3e3) → 高=绿(#e8f5ee)
  if (t < 0.5) {
    const k = t / 0.5;
    return mix("#fdeaea", "#fdf3e3", k);
  }
  return mix("#fdf3e3", "#e8f5ee", (t - 0.5) / 0.5);
}

function mix(a: string, b: string, k: number): string {
  const pa = [parseInt(a.slice(1, 3), 16), parseInt(a.slice(3, 5), 16), parseInt(a.slice(5, 7), 16)];
  const pb = [parseInt(b.slice(1, 3), 16), parseInt(b.slice(3, 5), 16), parseInt(b.slice(5, 7), 16)];
  const c = pa.map((x, i) => Math.round(x + (pb[i] - x) * k));
  return `#${c.map((x) => x.toString(16).padStart(2, "0")).join("")}`;
}

const VARIANT_LABELS: Array<{ key: keyof DcfResult["valuation"]; label: string }> = [
  { key: "fcff", label: "FCFF（标准无杠杆）" },
  { key: "adjusted", label: "FCFF 扣非（剔除非经常性）" },
  { key: "exSbc", label: "FCF 扣 SBC（保守）" },
  { key: "ebitda", label: "EBITDA 退出倍数" },
];

function variantRows(result: DcfResult, unit: string): string {
  return VARIANT_LABELS.map(({ key, label }) => {
    const v = result.valuation[key] as VariantValuation;
    return `<tr>
      <td class="l">${esc(label)}</td>
      <td class="num">${fmt(v.perShare)}</td>
      <td class="num">${fmt(v.ev)}</td>
      <td class="num">${fmt(v.equity)}</td>
      <td class="num">${fmt(v.pvExplicit)}</td>
      <td class="num">${fmt(v.pvTerminal)}</td>
      <td class="num">${pct(v.terminalPctEv)}</td>
    </tr>`;
  }).join("");
}

function revenueDecompTable(a: DcfAssumptions): string {
  const total = a.revenueLines.reduce((s, l) => s + l.baseRevenue, 0);
  const rows = a.revenueLines
    .map(
      (l) => `<tr>
        <td class="l">${esc(l.name)}</td>
        <td class="num">${fmt(l.baseRevenue)}</td>
        <td class="num">${total > 0 ? pct(l.baseRevenue / total) : "—"}</td>
        <td class="num">${pct(l.cagr)}</td>
        <td class="l">${esc(l.note ?? "")}</td>
      </tr>`,
    )
    .join("");
  return `<table>
    <thead><tr><th class="l">收入分部 / 产品线</th><th>基年收入(${esc(a.currencyUnit)})</th><th>占比</th><th>CAGR</th><th class="l">备注</th></tr></thead>
    <tbody>${rows}<tr><td class="l"><strong>合计</strong></td><td class="num"><strong>${fmt(total)}</strong></td><td class="num">100.0%</td><td></td><td></td></tr></tbody>
  </table>`;
}

function costStructureTable(a: DcfAssumptions): string {
  const items: Array<[string, string]> = [
    ["毛利率", pct(a.grossMarginPct)],
    ["销售费用率 SG&A", pct(a.sgaPct)],
    ["研发费用率 R&D", pct(a.rdPct)],
    ["股权激励 SBC", pct(a.sbcPct)],
    ["折旧摊销 D&A", pct(a.daPct)],
    ["资本开支 CapEx", pct(a.capexPct)],
    ["营运资本占收入比", pct(a.wcPctOfRev)],
    ["所得税率", pct(a.taxRate)],
  ];
  return `<table><tbody>${items
    .map(([k, v]) => `<tr><td class="l">${esc(k)}</td><td class="num">${v}</td></tr>`)
    .join("")}</tbody></table>`;
}

function assumptionsTable(a: DcfAssumptions): string {
  const items: Array<[string, string]> = [
    ["WACC（折现率）", pct(a.wacc)],
    ["永续增长 g", pct(a.terminalG)],
    ["预测年数", String(a.forecastYears)],
    ["全面摊薄股本", fmt(a.sharesDiluted, 0)],
    [`净负债(${a.currencyUnit})`, fmt(a.netDebt)],
    ["退出 EV/EBITDA", `${fmt(a.exitEvEbitda, 1)}x`],
    ["货币", `${esc(a.currency)} / ${esc(a.currencyUnit)}`],
  ];
  return `<table><tbody>${items
    .map(([k, v]) => `<tr><td class="l">${esc(k)}</td><td class="num">${v}</td></tr>`)
    .join("")}</tbody></table>`;
}

function forecastTable(result: DcfResult, unit: string): string {
  const head = `<thead><tr>
    <th class="l">年份</th><th>收入</th><th>EBIT</th><th>NOPAT</th><th>EBITDA</th>
    <th>D&A</th><th>CapEx</th><th>ΔWC</th><th>SBC</th><th>FCFF</th><th>扣非</th><th>扣SBC</th>
  </tr></thead>`;
  const rows = result.forecast
    .map(
      (r) => `<tr>
        <td class="l">${r.year}E</td>
        <td class="num">${fmt(r.revenue)}</td>
        <td class="num">${fmt(r.ebit)}</td>
        <td class="num">${fmt(r.nopat)}</td>
        <td class="num">${fmt(r.ebitda)}</td>
        <td class="num">${fmt(r.da)}</td>
        <td class="num">${fmt(r.capex)}</td>
        <td class="num">${fmt(r.dWc)}</td>
        <td class="num">${fmt(r.sbc)}</td>
        <td class="num">${fmt(r.fcff)}</td>
        <td class="num">${fmt(r.fcffAdj)}</td>
        <td class="num">${fmt(r.fcfExSbc)}</td>
      </tr>`,
    )
    .join("");
  return `<table>${head}<tbody>${rows}</tbody></table><div class="meta" style="font-size:11px;color:#5a6678">单位：${esc(unit)}</div>`;
}

function sensitivityTable(result: DcfResult): string {
  const s = result.sensitivity;
  const flat = s.grid.flat().filter((x) => Number.isFinite(x));
  const min = flat.length ? Math.min(...flat) : 0;
  const max = flat.length ? Math.max(...flat) : 0;
  const head = `<thead><tr><th class="l">${esc(s.rowLabel)} ＼ ${esc(s.colLabel)}</th>${s.cols
    .map((g) => `<th>${pct(g)}</th>`)
    .join("")}</tr></thead>`;
  const rows = s.grid
    .map(
      (row, i) =>
        `<tr><th class="l">${pct(s.rows[i])}</th>${row
          .map((v) => `<td class="num" style="background:${heatColor(v, min, max)}">${fmt(v)}</td>`)
          .join("")}</tr>`,
    )
    .join("");
  return `<table class="heat">${head}<tbody>${rows}</tbody></table>`;
}

/**
 * §D 组装 A4 可打印 DCF 报告 HTML（自包含）。
 */
export function assembleDcfReport(company: string, result: DcfResult, assumptions: DcfAssumptions): string {
  const a = assumptions;
  const r = result.valuation.rangePerShare;
  const unit = a.currencyUnit;
  const cur = a.currency;
  const generatedAt = new Date().toISOString().slice(0, 10);

  const warnings: string[] = [
    "本报告的关键假设由 AI 自动从公开资料解构，可能存在误差，关键数据请人工复核后再用于投资决策。",
    "终值采用 Gordon 永续增长（FCF 类变体）与 EV/EBITDA 退出倍数（EBITDA 变体）交叉验证；对 WACC−g 敏感，详见敏感性热力图。",
    "SBC 默认视作真实费用（已含于 EBIT），另设「扣 SBC」保守变体把其当作额外现金流出。",
  ];

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>DCF 估值报告 · ${esc(company)}</title>
<style>${CSS}</style>
</head>
<body>
  <div class="cover">
    <div class="kicker">RE-Fund-AI · 通用 DCF 估值</div>
    <h1>${esc(company)} — DCF 估值报告</h1>
    <div class="meta">生成日期 ${esc(generatedAt)} · 货币 ${esc(cur)}（单位 ${esc(unit)}） · 预测 ${a.forecastYears} 年 · WACC ${pct(a.wacc)} / g ${pct(a.terminalG)}</div>
    <div class="range-card">
      <div><div class="meta">下限</div><div class="lo num">${fmt(r.min)}</div></div>
      <div><div class="meta">每股价值（中位）</div><div class="big num">${fmt(r.median)}<span class="unit">${esc(cur)}/股</span></div></div>
      <div><div class="meta">上限</div><div class="hi num">${fmt(r.max)}</div></div>
    </div>
  </div>

  <section>
    <h3>一、收入结构解构</h3>
    ${revenueDecompTable(a)}
  </section>

  <section>
    <h3>二、成本结构</h3>
    ${costStructureTable(a)}
  </section>

  <section>
    <h3>三、关键假设</h3>
    ${assumptionsTable(a)}
  </section>

  <section>
    <h3>四、组合估值对比（4 现金流变体）</h3>
    <table>
      <thead><tr><th class="l">变体</th><th>每股(${esc(cur)})</th><th>EV(${esc(unit)})</th><th>股权价值</th><th>PV(显性)</th><th>PV(终值)</th><th>终值占EV</th></tr></thead>
      <tbody>${variantRows(result, unit)}</tbody>
    </table>
  </section>

  <section>
    <h3>五、逐年 Forecast</h3>
    ${forecastTable(result, unit)}
  </section>

  <section>
    <h3>六、WACC × g 敏感性（FCFF 每股价值，${esc(cur)}）</h3>
    ${sensitivityTable(result)}
  </section>

  <section class="narrative">
    <h3>七、估值结论</h3>
    ${mdToHtml(buildNarrative(company, result, a))}
  </section>

  <section>
    <h3>八、风险与提示</h3>
    ${warnings.map((w) => `<div class="warn">⚠ ${esc(w)}</div>`).join("")}
  </section>

  <footer>本报告由 RE-Fund-AI 通用 DCF 引擎（确定性计算）+ AI 假设解构生成。AI 抽取的假设仅供参考，请人工复核。</footer>
</body>
</html>`;
}

/** 收入解构 + 成本解构 + 估值结论的 markdown 叙述。 */
function buildNarrative(company: string, result: DcfResult, a: DcfAssumptions): string {
  const r = result.valuation.rangePerShare;
  const topLine = a.revenueLines.slice().sort((x, y) => y.baseRevenue - x.baseRevenue)[0];
  const totalRev = a.revenueLines.reduce((s, l) => s + l.baseRevenue, 0);
  return [
    `**${company}** 基年收入合计约 ${fmt(totalRev)} ${a.currencyUnit}，其中「${topLine?.name ?? "主营业务"}」为主要收入来源（基年增速 ${pct(topLine?.cagr ?? 0)}）。`,
    "",
    `基于自下而上的收入解构与 ${a.forecastYears} 年显性预测，采用 mid-year 折现（WACC ${pct(a.wacc)}）与 4 个现金流口径交叉验证：`,
    `- FCFF 标准变体每股价值约 **${fmt(result.valuation.fcff.perShare)} ${a.currency}**，终值占 EV ${pct(result.valuation.fcff.terminalPctEv)}。`,
    `- 扣非变体 ${fmt(result.valuation.adjusted.perShare)}、扣 SBC 保守变体 ${fmt(result.valuation.exSbc.perShare)}、EBITDA 退出倍数变体 ${fmt(result.valuation.ebitda.perShare)}。`,
    "",
    `综合 4 变体，每股价值区间为 **${fmt(r.min)} ~ ${fmt(r.max)} ${a.currency}**，中位约 **${fmt(r.median)} ${a.currency}**。`,
    "估值对 WACC 与永续增长 g 较为敏感，详见敏感性热力图。",
  ].join("\n");
}
