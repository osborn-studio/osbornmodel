import Link from "next/link";
import { FinanceNavigation } from "@/components/FinanceNavigation";
import FinanceLabEntry from "@/components/FinanceLabEntry";
import { redirect } from "next/navigation";
import { listModels } from "@/lib/engine/registry";
import { isAuthenticated, sessionUser } from "@/lib/auth-server";
import LogoutButton from "@/components/LogoutButton";
import LuxTicker from "@/components/LuxTicker";
import { Arrow } from "@/components/icons";

export const dynamic = "force-dynamic";

type Highlight = {
  pills: string[];
  metrics: { label: string; value: string; pos?: boolean }[];
  dark?: boolean;
  span?: boolean;
};

const HL: Record<string, Highlight> = {
  msm: {
    span: true,
    pills: ["月度引擎", "利润瀑布", "GST 开关", "38 项输入"],
    metrics: [
      { label: "杠杆 IRR", value: "60.4%", pos: true },
      { label: "投资人 MOIC", value: "1.71×" },
      { label: "总成本", value: "$27.08M" },
      { label: "退出收入", value: "$43.02M" },
    ],
  },
  "income-hold": {
    pills: ["年度引擎", "两种退出"],
    metrics: [
      { label: "杠杆 IRR", value: "20.8%", pos: true },
      { label: "股本倍数", value: "2.40×" },
    ],
  },
  "logistics-dev-core": {
    dark: true,
    pills: ["两段式债务", "中国税制", "JV 80/20"],
    metrics: [
      { label: "项目 IRR", value: "19.0%", pos: true },
      { label: "稳定 YoC", value: "7.0%" },
      { label: "退出估值", value: "¥1.67B" },
    ],
  },
  "blth-dcf": {
    span: true,
    pills: ["创新药 ADC", "5 适应症 Bottom-up", "Mid-Year DCF", "WACC×g 敏感性"],
    metrics: [
      { label: "每股价值", value: "¥57.2", pos: true },
      { label: "峰值收入(2034)", value: "308.5亿" },
      { label: "企业价值 EV", value: "229.6亿" },
      { label: "WACC / g", value: "10% / 3%" },
    ],
  },
  "dc-idc": {
    pills: ["年度引擎", "PUE 能耗", "上架率爬坡", "先息后本"],
    metrics: [
      { label: "杠杆 IRR", value: "25.5%", pos: true },
      { label: "稳定 YoC", value: "19.8%" },
      { label: "退出估值", value: "¥11.12亿" },
    ],
  },
};

// ── 研究 Agent 分区 ─────────────────────────────────────────────────────────
const RESEARCH = [
  { href: "/research/industry-chain", title: "产业链全景尽调", tag: "#7", desc: "输入行业→拆解上中下游细分领域→每个领域按 15 维标准框架联网研究+交叉校验→产业链全景报告。", pills: ["上中下游拆解", "15 维框架", "交叉校验"] },
  { href: "/research/investor-tracking", title: "投资人 & LP 动向追踪", tag: "#5", desc: "录入投资人/LP 名录，定期联网追踪新增投资、市场拓展、撤资与投资成果，交叉校验输出动态汇报。", pills: ["名录批量", "定期追踪", "双模型校验"] },
  { href: "/research/ma-scan", title: "投资并购事项追踪", tag: "#6", desc: "按行业/企业/产品关键词抓取已发生并购事项（买卖方/对价/估值/方案）与并购意向。", pills: ["关键词抓取", "对价/估值", "并购意向"] },
  { href: "/research/pe-portfolio", title: "私募基金 Portfolio 统计", tag: "#9", desc: "梳理基金投资组合：被投/收购企业的时间、背景、价格、财务表现与近期动态。", pills: ["组合梳理", "交易明细", "近期动态"] },
  { href: "/research/ic-memo", title: "投资上会报告", tag: "上会", desc: "输入公司/项目名（可附交易背景条款）→按 8 段标准上会框架联网研究+交叉校验→投委会上会材料初稿。", pills: ["8 段框架", "回报/退出测算", "交叉校验"] },
];

// ── 工作台 & 看板分区 ────────────────────────────────────────────────────────
const WORKBENCH = [
  { href: "/valuation-workbench", title: "可审计估值工作台", tag: "NEW", desc: "长鑫双带 / 通用 FCFF / Nike China SOTP 三条隔离路径，统一呈现估值桥、现金流、校验失败与来源限制。", pills: ["双带估值", "确定性计算", "来源审计"] },
  { href: "/article-quality", title: "Article Quality Analyzer · 文章评级", tag: "内容", desc: "粘贴或上传文章，浏览器本地八维度确定性评级：110 分制、S/A/B/C、金融精确画像 + 五个重建画像，零网络零存储。", pills: ["8 维 110 分", "S/A/B/C", "本地计算"] },
  { href: "/review-analyzer", title: "Review Analyzer · 评论洞察", tag: "VOC", desc: "粘贴评论或上传 CSV，提取 22 维信号、用户画像、优势痛点、异常信号与 P0–P2 产品行动。", pills: ["22 维标签", "VOC / 痛点", "异常信号"] },
  { href: "/dcf", title: "DCF 估值（输入公司名）", tag: "DCF", desc: "输入公司名→AI 自动解构收入与成本结构→组合式 DCF 四变体每股估值区间 + WACC×g 敏感性。", pills: ["自动解构", "4 变体组合", "敏感性"] },
  { href: "/pitch", title: "项目介绍 PPT 生成", tag: "PPT", desc: "粘贴或上传项目资料，自动提炼为结构化幻灯片，在线预览、打印导出 PDF，对话式反复调整。", pills: ["一键成稿", "导出 PDF", "对话式调整"] },
  { href: "/dc-platform", title: "数据中心平台模型", tag: "DC", desc: "分期开发投资测算：MW 产能→capex→上架爬坡→托管收入→EBITDA→债务→EV/EBITDA 退出，多相/多资产合并。", pills: ["分期开发", "YoC / EV·EBITDA", "IRR·MoIC"] },
  { href: "/dashboard/market", title: "市场追踪 Dashboard", tag: "看板", desc: "录入区域供需、竞争对手、租户需求、租金走势与交易，实时生成指标卡与图表（本地存储）。", pills: ["供需对比", "租金走势", "竞品份额"] },
  { href: "/dashboard/operations", title: "项目运营 Dashboard", tag: "看板", desc: "录入上架率爬坡、PUE 能耗、收入、运维成本与资管指标，生成爬坡曲线与标准化资管报告。", pills: ["爬坡曲线", "PUE 能耗", "资管报告"] },
  { href: "/signals/group-effect", title: "集团效应台账", tag: "台账", desc: "输入股票信号记录→确定性汇总为总览仪表盘 + 强/中/弱信号分区、重返 MA20、盲区挖掘、二次发现。", pills: ["UP/DC 共振", "强/中/弱分区", "可调阈值"] },
];

export default async function PortalHome() {
  // 页面级会话校验（Supabase 会话，拒绝未登录访问）。
  if (!(await isAuthenticated())) redirect("/login");
  const user = await sessionUser();
  const models = listModels();
  return (
    <>
      <header className="sticky top-0 z-20" style={{ background: "rgba(244,246,251,.86)", backdropFilter: "blur(12px)", borderBottom: "1px solid var(--border)" }}>
        <div className="mx-auto flex items-center justify-between" style={{ maxWidth: 1180, padding: "13px 28px" }}>
          <div className="flex items-center gap-3">
            <span className="grid place-items-center" style={{ width: 32, height: 32, borderRadius: 9, background: "linear-gradient(150deg,#12223c,#0a1322)", border: "1px solid rgba(201,164,78,.4)" }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                <path d="M4 19V7l8-4 8 4v12" stroke="#e7c87d" strokeWidth="1.6" strokeLinejoin="round" />
                <path d="M9 19v-6h6v6" stroke="#c9a44e" strokeWidth="1.6" strokeLinejoin="round" />
              </svg>
            </span>
            <span className="font-display" style={{ fontSize: 14.5, letterSpacing: ".18em", fontWeight: 550 }}>OSBORN&nbsp;MODEL</span>
          </div>
          <nav className="hidden items-center gap-6 md:flex" style={{ fontSize: 13, color: "var(--muted)" }}>
            <a href="#models" className="transition hover:text-[var(--navy)]">模型</a>
            <a href="#research" className="transition hover:text-[var(--navy)]">研究</a>
            <a href="#workbench" className="transition hover:text-[var(--navy)]">工作台</a>
            <Link href="/history" className="transition hover:text-[var(--navy)]">记录</Link>
            <Link href="/skills" className="transition hover:text-[var(--navy)]">Skill Hub</Link>
            <Link href="/finance/lab" className="transition hover:text-[var(--navy)]">金融实验室</Link>
          </nav>
          <div className="flex items-center gap-3" style={{ color: "var(--muted)", fontSize: 13 }}>
            <span className="hidden items-center gap-2 rounded-full bg-white sm:flex" style={{ border: "1px solid var(--border)", padding: "5px 11px", fontSize: 12 }}>
              <span className="inline-block rounded-full" style={{ width: 6, height: 6, background: "var(--positive)", boxShadow: "0 0 0 3px rgba(31,122,77,.16)" }} /> 黑匣子在线
            </span>
            {user && <span className="hidden md:block" style={{ fontSize: 12 }}>{user}</span>}
            <Link
              href="/account"
              className="rounded-[9px] transition active:translate-y-px"
              style={{ background: "var(--navy)", color: "#fff", border: "1px solid var(--navy)", padding: "7px 14px", fontSize: 12.5, fontWeight: 600 }}
            >
              账户 / 改密码
            </Link>
            <LogoutButton />
          </div>
        </div>
      </header>

      <main className="mx-auto" style={{ maxWidth: 1180, padding: "26px 28px 64px" }}>
        {/* Hero：与登录页同语言的墨金幕墙 */}
        <section className="ink-grid rise relative overflow-hidden rounded-[22px]" style={{ background: "var(--ink-deep)", border: "1px solid rgba(201,164,78,.22)", color: "var(--panel-text)", boxShadow: "0 30px 60px -38px rgba(10,19,34,.75)" }}>
          <div style={{ padding: "44px 46px 34px" }}>
            <div style={{ fontSize: 11.5, letterSpacing: ".3em", color: "var(--gold)", fontWeight: 600, textTransform: "uppercase" }}>承销测算门户</div>
            <h1 className="font-display" style={{ fontSize: 40, lineHeight: 1.18, fontWeight: 550, margin: "14px 0 12px", letterSpacing: "-.01em" }}>
              模型工作台
            </h1>
            <p style={{ color: "var(--panel-muted)", maxWidth: "58ch", lineHeight: 1.8, fontSize: 14.5 }}>
              选择一个承销模型进入工作台，调整输入与假设，实时得到 IRR / MOIC / 现金流 / 敏感性 / 利润瀑布——公式与口径全部留在服务端黑匣子内。
            </p>
            <div className="mt-8 flex flex-wrap gap-x-12 gap-y-5">
              <HeroStat label="在册模型" value={String(models.length)} />
              <HeroStat label="币种" value={[...new Set(models.map((m) => m.currency))].join(" · ")} />
              <HeroStat label="计算位置" value="服务端" />
              <HeroStat label="源公式下发" value="无" gold />
              <HeroStat label="发布" value="版本化" gold />
            </div>
          </div>
          <LuxTicker />
        </section>

        <FinanceLabEntry />
        {/* 01 承销模型 */}
        <SectionHead no="01" id="models" title="承销模型" desc="黑匣子计算引擎 · 服务端口径 · golden 测试钉死数字" />
        <div className="grid gap-[18px] md:grid-cols-[1.4fr_1fr]">
          {models.map((m) => {
            const hl = HL[m.id] ?? { pills: [], metrics: [] };
            return <ModelCard key={m.id} id={m.id} name={m.name} currency={m.currency} description={m.description} hl={hl} />;
          })}
        </div>

        {/* 02 研究 Agent */}
        <SectionHead no="02" id="research" title="研究 Agent" desc="联网检索 · 双模型交叉校验 · A4 可打印报告" />
        <div className="grid gap-[18px]">
          <DiligenceCard />
          <div className="grid gap-[18px] md:grid-cols-2 xl:grid-cols-3">
            {RESEARCH.map((r) => (
              <CatalogCard key={r.href} {...r} />
            ))}
          </div>
        </div>

        {/* 03 工作台 & 看板 */}
        <SectionHead no="03" id="workbench" title="工作台 & 看板" desc="估值 · 成稿 · 追踪，一站式操作面" />
        <div className="grid gap-[18px] md:grid-cols-2 xl:grid-cols-3">
          {WORKBENCH.map((w) => (
            <CatalogCard key={w.href} {...w} />
          ))}
          <div className="rounded-[18px] p-6 flex flex-col justify-center" style={{ border: "1px dashed #cdd7e6", color: "var(--muted)" }}>
            <div className="font-semibold mb-1.5" style={{ color: "#3a4860" }}>新增模型</div>
            <span style={{ fontSize: 13, lineHeight: 1.6 }}>
              新建 <code style={{ fontFamily: "var(--font-mono)", background: "#eef2f8", border: "1px solid #e2e8f1", borderRadius: 6, padding: "2px 6px", fontSize: 12 }}>lib/engine/models/&lt;id&gt;/</code> 并在 registry 注册即可，无需改动 API 与前端框架。
            </span>
          </div>
        </div>
      <FinanceNavigation />
      </main>

      <footer style={{ borderTop: "1px solid var(--border)", color: "var(--soft)", fontSize: 12 }}>
        <div className="mx-auto flex flex-wrap items-center justify-between gap-3" style={{ maxWidth: 1180, padding: "18px 28px" }}>
          <span className="font-display" style={{ letterSpacing: ".18em" }}>OSBORN&nbsp;MODEL</span>
          <span>服务端黑匣子计算 · 版本化发布 · 内测阶段</span>
        </div>
      </footer>
    </>
  );
}

function HeroStat({ label, value, gold }: { label: string; value: string; gold?: boolean }) {
  return (
    <div>
      <small className="block mb-1.5" style={{ fontSize: 10.5, letterSpacing: ".12em", textTransform: "uppercase", color: "var(--panel-muted)" }}>{label}</small>
      <b className="num" style={{ fontSize: 20, fontWeight: 600, color: gold ? "var(--gold-bright)" : "var(--panel-text)" }}>{value}</b>
    </div>
  );
}

function SectionHead({ no, id, title, desc }: { no: string; id: string; title: string; desc: string }) {
  return (
    <div id={id} className="flex items-baseline gap-4" style={{ margin: "44px 0 18px", scrollMarginTop: 76 }}>
      <span className="font-display num" style={{ fontSize: 13, color: "var(--gold)", letterSpacing: ".14em" }}>{no}</span>
      <h2 className="font-semibold tracking-tight" style={{ fontSize: 21 }}>{title}</h2>
      <span className="hidden sm:block" style={{ fontSize: 12.5, color: "var(--soft)" }}>{desc}</span>
      <span className="ml-auto hidden h-px flex-1 sm:block" style={{ maxWidth: 220, background: "linear-gradient(90deg, var(--border), rgba(201,164,78,.5))" }} />
    </div>
  );
}

function ModelCard({ id, name, currency, description, hl }: { id: string; name: string; currency: string; description: string; hl: Highlight }) {
  const dark = hl.dark;
  return (
    <Link href={`/models/${id}`}
      className="lux-card group relative block overflow-hidden rounded-[18px] p-6"
      style={{
        gridColumn: hl.span ? "1 / -1" : undefined,
        background: dark ? "linear-gradient(135deg,#16294a,#0f1d36)" : "var(--surface)",
        border: `1px solid ${dark ? "#16294a" : "var(--border)"}`,
        boxShadow: "0 18px 36px -26px rgba(15,27,48,.18)",
        color: dark ? "#dfe9f8" : "inherit",
      }}>
      <div className="flex items-start justify-between gap-3">
        <div className="font-semibold tracking-tight" style={{ fontSize: 17, lineHeight: 1.25 }}>{name}</div>
        <span className="num" style={{ fontSize: 11, color: dark ? "#cfe0f6" : "var(--navy)", background: dark ? "rgba(255,255,255,.08)" : "#eaf1fb", border: `1px solid ${dark ? "rgba(255,255,255,.14)" : "#d8e6f7"}`, borderRadius: 999, padding: "3px 9px" }}>{currency}</span>
      </div>
      <p style={{ color: dark ? "#a7b6cf" : "var(--muted)", fontSize: 13.5, lineHeight: 1.65, margin: "12px 0 18px", maxWidth: "48ch" }}>{description}</p>
      <div className="flex flex-wrap gap-[7px] mb-[18px]">
        {hl.pills.map((p) => (
          <span key={p} style={{ fontSize: 11.5, color: dark ? "#bccce4" : "#3a4860", background: dark ? "rgba(255,255,255,.06)" : "#f1f4fa", border: `1px solid ${dark ? "rgba(255,255,255,.1)" : "#e6ecf5"}`, borderRadius: 7, padding: "4px 9px" }}>{p}</span>
        ))}
      </div>
      <div className="flex gap-7 pt-4" style={{ borderTop: `1px solid ${dark ? "rgba(255,255,255,.12)" : "var(--border)"}` }}>
        {hl.metrics.map((mt) => (
          <div key={mt.label}>
            <small className="block mb-1" style={{ fontSize: 10.5, letterSpacing: ".06em", textTransform: "uppercase", color: dark ? "#9fb2cd" : "var(--muted)" }}>{mt.label}</small>
            <b className={mt.pos ? "pos" : "num"} style={{ fontSize: 18, fontWeight: 600, color: mt.pos ? (dark ? "#7fd6a6" : "var(--positive)") : dark ? "#eaf2fd" : undefined }}>{mt.value}</b>
          </div>
        ))}
      </div>
      <span className="absolute flex items-center gap-1.5 font-semibold" style={{ right: 22, bottom: 22, fontSize: 13, color: dark ? "#e7c87d" : "var(--gold)" }}>
        打开 <Arrow />
      </span>
    </Link>
  );
}

function DiligenceCard() {
  return (
    <Link href="/diligence"
      className="lux-card group relative block overflow-hidden rounded-[18px] p-6"
      style={{
        background: "linear-gradient(135deg,#f8f4ea,#fdfbf6)",
        border: "1px solid #e8ddc4",
        boxShadow: "0 18px 36px -26px rgba(15,27,48,.18)",
      }}>
      <div className="flex items-start justify-between gap-3">
        <div className="font-semibold tracking-tight" style={{ fontSize: 17, lineHeight: 1.25 }}>公司智能尽调 · 研究 Agent</div>
        <span className="num" style={{ fontSize: 11, color: "#8a6a14", background: "#f6eed8", border: "1px solid #e8ddc4", borderRadius: 999, padding: "3px 9px" }}>NEW</span>
      </div>
      <p style={{ color: "var(--muted)", fontSize: 13.5, lineHeight: 1.65, margin: "12px 0 14px", maxWidth: "62ch" }}>
        输入公司名，AI 联网检索并按 7 段模板（行业 / 竞争 / 业务 / 客户 / 伙伴 / 供应链 / 股东）起草尽调报告，第二模型交叉校验，输出 A4 可打印版本。
      </p>
      <div className="flex flex-wrap gap-[7px]">
        {["联网检索", "7 段模板", "双模型交叉校验", "A4 报告"].map((p) => (
          <span key={p} style={{ fontSize: 11.5, color: "#7a5a17", background: "#f9f3e3", border: "1px solid #eee3c8", borderRadius: 7, padding: "4px 9px" }}>{p}</span>
        ))}
      </div>
      <span className="absolute flex items-center gap-1.5 font-semibold" style={{ right: 22, bottom: 22, fontSize: 13, color: "var(--gold)" }}>
        进入 <Arrow />
      </span>
    </Link>
  );
}

function CatalogCard({ href, title, tag, desc, pills }: { href: string; title: string; tag: string; desc: string; pills: string[] }) {
  return (
    <Link href={href} className="lux-card group relative block overflow-hidden rounded-[18px] p-6"
      style={{ background: "var(--surface)", border: "1px solid var(--border)", boxShadow: "0 18px 36px -26px rgba(15,27,48,.18)" }}>
      <div className="flex items-start justify-between gap-3">
        <div className="font-semibold tracking-tight" style={{ fontSize: 16, lineHeight: 1.25 }}>{title}</div>
        <span className="num" style={{ fontSize: 11, color: "var(--navy)", background: "#eaf1fb", border: "1px solid #d8e6f7", borderRadius: 999, padding: "3px 9px" }}>{tag}</span>
      </div>
      <p style={{ color: "var(--muted)", fontSize: 13, lineHeight: 1.6, margin: "10px 0 14px", maxWidth: "46ch", paddingBottom: 24 }}>{desc}</p>
      <div className="flex flex-wrap gap-[7px]">
        {pills.map((p) => (<span key={p} style={{ fontSize: 11.5, color: "#3a4860", background: "#f1f4fa", border: "1px solid #e6ecf5", borderRadius: 7, padding: "4px 9px" }}>{p}</span>))}
      </div>
      <span className="absolute flex items-center gap-1.5 font-semibold" style={{ right: 22, bottom: 22, fontSize: 13, color: "var(--gold)" }}>进入 <Arrow /></span>
    </Link>
  );
}
