// 「Ink & Gold」指标跑马灯（登录页左墙 + 首页 hero 共用）。
// 纯 CSS 循环（.ticker-track 位移 -50%），无 JS；展示值为模型层真实口径的静态样例。

export const TICKER_ITEMS: ReadonlyArray<readonly [string, string]> = [
  ["MSM 杠杆 IRR", "60.4%"],
  ["MSM 投资人 MOIC", "1.71×"],
  ["BLTH-DCF 每股", "¥57.2"],
  ["BLTH 峰值收入", "308.5亿"],
  ["DC-IDC 杠杆 IRR", "25.5%"],
  ["DC-IDC 稳定 YoC", "19.8%"],
  ["物流开发 项目 IRR", "19.0%"],
  ["物流开发 退出估值", "¥1.67B"],
  ["收益持有 股本倍数", "2.40×"],
];

export default function LuxTicker() {
  const items = [...TICKER_ITEMS, ...TICKER_ITEMS]; // 复制一遍做无缝循环
  return (
    <div className="ticker-mask overflow-hidden" style={{ borderTop: "1px solid var(--ink-edge)" }}>
      <div className="ticker-track flex w-max items-center gap-10" style={{ padding: "14px 0" }}>
        {items.map(([label, value], i) => (
          <span key={i} className="flex items-baseline gap-2 whitespace-nowrap">
            <span style={{ fontSize: 11, letterSpacing: ".08em", color: "var(--panel-muted)" }}>{label}</span>
            <b className="num" style={{ fontSize: 13, color: "var(--gold-bright)", fontWeight: 600 }}>{value}</b>
          </span>
        ))}
      </div>
    </div>
  );
}
