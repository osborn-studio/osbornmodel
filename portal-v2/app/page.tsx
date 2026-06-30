import Link from "next/link";
import { redirect } from "next/navigation";
import { listModels } from "@/lib/engine/registry";
import { isAuthenticated, sessionUser } from "@/lib/auth-server";
import LogoutButton from "@/components/LogoutButton";
import { BrandMark, Arrow } from "@/components/icons";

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

export default async function PortalHome() {
  // 页面级会话校验（运行时读 AUTH_SECRET，拒绝伪造会话）。
  if (!(await isAuthenticated())) redirect("/login");
  const user = await sessionUser();
  const models = listModels();
  return (
    <>
      <header className="sticky top-0 z-20" style={{ background: "rgba(244,246,251,.82)", backdropFilter: "blur(12px)", borderBottom: "1px solid var(--border)" }}>
        <div className="mx-auto flex items-center justify-between" style={{ maxWidth: 1180, padding: "14px 28px" }}>
          <div className="flex items-center gap-3 font-semibold tracking-tight"><BrandMark /> RE-Fund-AI</div>
          <div className="flex items-center gap-3.5" style={{ color: "var(--muted)", fontSize: 13 }}>
            <Link href="/skills" style={{ fontSize: 12, color: "var(--navy)", fontWeight: 600 }}>Skill Hub</Link>
            <span className="flex items-center gap-2 rounded-full bg-white" style={{ border: "1px solid var(--border)", padding: "5px 11px", fontSize: 12 }}>
              <span className="inline-block rounded-full" style={{ width: 6, height: 6, background: "var(--positive)", boxShadow: "0 0 0 3px rgba(31,122,77,.16)" }} /> 黑匣子在线
            </span>
            {user && <span style={{ fontSize: 12, color: "var(--muted)" }}>{user}</span>}
            <LogoutButton />
          </div>
        </div>
      </header>

      <main className="mx-auto" style={{ maxWidth: 1180, padding: "38px 28px 60px" }}>
        <div style={{ fontSize: 12, letterSpacing: ".14em", textTransform: "uppercase", color: "var(--blue)", fontWeight: 600 }}>承销测算门户</div>
        <h1 className="font-semibold tracking-tight" style={{ fontSize: 30, margin: "10px 0 8px" }}>模型目录</h1>
        <p style={{ color: "var(--muted)", maxWidth: "62ch", lineHeight: 1.7, fontSize: 15 }}>
          登录保护 · 多模型黑匣子计算引擎。选择一个承销模型进入工作台，调整输入与假设，实时得到 IRR / MOIC / 现金流 / 敏感性 / 利润瀑布。
        </p>

        <div className="flex flex-wrap gap-8" style={{ margin: "26px 0", padding: "18px 0", borderTop: "1px solid var(--border)", borderBottom: "1px solid var(--border)" }}>
          <Stat label="在册模型" value={String(models.length)} />
          <Stat label="币种" value={[...new Set(models.map((m) => m.currency))].join(" · ")} />
          <Stat label="计算位置" value="服务端" />
          <Stat label="源公式下发" value="否" pos />
        </div>

        <div className="grid gap-[18px] mt-[30px]" style={{ gridTemplateColumns: "1.4fr 1fr" }}>
          {models.map((m) => {
            const hl = HL[m.id] ?? { pills: [], metrics: [] };
            return <ModelCard key={m.id} id={m.id} name={m.name} currency={m.currency} description={m.description} hl={hl} />;
          })}
          <DiligenceCard />
          <ResearchCard href="/research/industry-chain" title="产业链全景尽调" tag="#7" desc="输入行业→拆解上中下游细分领域→每个领域按 15 维标准框架联网研究+交叉校验→产业链全景报告。" pills={["上中下游拆解", "15 维框架", "多区域市场", "交叉校验"]} />
          <ResearchCard href="/research/investor-tracking" title="投资人 & LP 动向追踪" tag="#5" desc="录入投资人/LP 名录，定期联网追踪新增投资、市场拓展、撤资与投资成果，交叉校验输出动态汇报。" pills={["名录批量", "定期追踪", "双模型校验"]} />
          <ResearchCard href="/research/ma-scan" title="投资并购事项追踪" tag="#6" desc="按行业/企业/产品关键词抓取已发生并购事项（买卖方/对价/估值/方案）与并购意向。" pills={["关键词抓取", "对价/估值", "并购意向"]} />
          <ResearchCard href="/research/pe-portfolio" title="私募基金 Portfolio 统计" tag="#9" desc="梳理基金投资组合：被投/收购企业的时间、背景、价格、财务表现与近期动态。" pills={["组合梳理", "交易明细", "近期动态"]} />
          <ResearchCard href="/research/ic-memo" title="投资上会报告" tag="上会" desc="输入公司/项目名（可附交易背景条款）→按 8 段标准上会框架（交易结构/标的/财务估值/风险/退出）联网研究+交叉校验→投委会上会材料初稿。" pills={["8 段框架", "交易结构/估值", "回报/退出测算", "交叉校验"]} />
          <ResearchCard href="/dashboard/market" title="市场追踪 Dashboard" tag="看板" desc="手填录入区域供需、竞争对手、租户需求、租金水平与走势、土地及成熟项目交易，实时生成指标卡与图表（本地存储，后续可接外部数据源）。" pills={["供需对比", "租金走势", "竞品份额", "本地存储"]} />
          <ResearchCard href="/dashboard/operations" title="项目运营 Dashboard" tag="看板" desc="录入上架率爬坡、PUE 能耗、收入、出租率、运维成本与资管指标（IRR/YoC/估值/EBITDA），生成爬坡曲线与标准化资管报告。" pills={["爬坡曲线", "PUE 能耗", "资管报告", "IRR/YoC"]} />
          <ResearchCard href="/pitch" title="项目介绍 PPT 生成" tag="PPT" desc="粘贴或上传项目资料，模型自动提炼为结构化幻灯片，可在线预览、打印导出 PDF，并通过对话式调整指令反复迭代。" pills={["资料一键成稿", "8-12 页结构化", "打印/导出 PDF", "对话式调整"]} />
          <ResearchCard href="/dcf" title="DCF 估值（输入公司名）" tag="DCF" desc="输入公司名→AI 自动解构收入与成本结构→组合式 DCF（FCFF/EBITDA/扣非/扣SBC 四变体）每股估值区间 + WACC×g 敏感性。" pills={["输入公司名", "自动解构", "4 变体组合", "敏感性"]} />
          <ResearchCard href="/dc-platform" title="数据中心平台模型" tag="DC" desc="数据中心分期开发投资测算：MW 产能→capex→上架爬坡→托管收入→EBITDA→债务→EV/EBITDA 退出，合并多相/多资产，输出稳定 YoC 与无杠杆/杠杆 IRR·MoIC。" pills={["分期开发", "平台/多资产", "YoC / EV·EBITDA", "IRR·MoIC"]} />
          <ResearchCard href="/signals/group-effect" title="集团效应台账" tag="台账" desc="输入股票信号记录 → 确定性汇总为总览仪表盘 + 强/中/弱信号分区、重返 MA20、盲区挖掘、二次发现，可调阈值实时重算。" pills={["UP/DC 共振", "强/中/弱分区", "重返/盲区/二次", "可调阈值重算"]} />
          <div className="rounded-[18px] p-6 flex flex-col justify-center" style={{ border: "1px dashed #cdd7e6", color: "var(--muted)" }}>
            <div className="font-semibold mb-1.5" style={{ color: "#3a4860" }}>新增模型</div>
            <span style={{ fontSize: 13, lineHeight: 1.6 }}>
              新建 <code style={{ fontFamily: "var(--font-mono)", background: "#eef2f8", border: "1px solid #e2e8f1", borderRadius: 6, padding: "2px 6px", fontSize: 12 }}>lib/engine/models/&lt;id&gt;/</code> 并在 registry 注册即可，无需改动 API 与前端框架。
            </span>
          </div>
        </div>
      </main>
    </>
  );
}

function Stat({ label, value, pos }: { label: string; value: string; pos?: boolean }) {
  return (
    <div>
      <small className="block mb-1.5" style={{ fontSize: 11, letterSpacing: ".07em", textTransform: "uppercase", color: "var(--muted)" }}>{label}</small>
      <b className={pos ? "pos" : "num"} style={{ fontSize: 22, fontWeight: 600 }}>{value}</b>
    </div>
  );
}

function ModelCard({ id, name, currency, description, hl }: { id: string; name: string; currency: string; description: string; hl: Highlight }) {
  const dark = hl.dark;
  return (
    <Link href={`/models/${id}`}
      className="group relative block overflow-hidden rounded-[18px] p-6 transition hover:-translate-y-[3px]"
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
            <b className={mt.pos ? "pos" : "num"} style={{ fontSize: 18, fontWeight: 600, color: mt.pos ? "var(--positive)" : dark ? "#eaf2fd" : undefined }}>{mt.value}</b>
          </div>
        ))}
      </div>
      <span className="absolute flex items-center gap-1.5 font-semibold" style={{ right: 22, bottom: 22, fontSize: 13, color: dark ? "#bcd3f2" : "var(--navy)" }}>
        打开 <Arrow />
      </span>
    </Link>
  );
}

function DiligenceCard() {
  return (
    <Link href="/diligence"
      className="group relative block overflow-hidden rounded-[18px] p-6 transition hover:-translate-y-[3px]"
      style={{
        gridColumn: "1 / -1",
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
      <span className="absolute flex items-center gap-1.5 font-semibold" style={{ right: 22, bottom: 22, fontSize: 13, color: "var(--navy)" }}>
        进入 <Arrow />
      </span>
    </Link>
  );
}

function ResearchCard({ href, title, tag, desc, pills }: { href: string; title: string; tag: string; desc: string; pills: string[] }) {
  return (
    <Link href={href} className="group relative block overflow-hidden rounded-[18px] p-6 transition hover:-translate-y-[3px]"
      style={{ background: "var(--surface)", border: "1px solid var(--border)", boxShadow: "0 18px 36px -26px rgba(15,27,48,.18)" }}>
      <div className="flex items-start justify-between gap-3">
        <div className="font-semibold tracking-tight" style={{ fontSize: 16, lineHeight: 1.25 }}>{title}</div>
        <span className="num" style={{ fontSize: 11, color: "var(--navy)", background: "#eaf1fb", border: "1px solid #d8e6f7", borderRadius: 999, padding: "3px 9px" }}>{tag}</span>
      </div>
      <p style={{ color: "var(--muted)", fontSize: 13, lineHeight: 1.6, margin: "10px 0 14px", maxWidth: "46ch" }}>{desc}</p>
      <div className="flex flex-wrap gap-[7px]">
        {pills.map((p) => (<span key={p} style={{ fontSize: 11.5, color: "#3a4860", background: "#f1f4fa", border: "1px solid #e6ecf5", borderRadius: 7, padding: "4px 9px" }}>{p}</span>))}
      </div>
      <span className="absolute flex items-center gap-1.5 font-semibold" style={{ right: 22, bottom: 22, fontSize: 13, color: "var(--navy)" }}>进入 <Arrow /></span>
    </Link>
  );
}
