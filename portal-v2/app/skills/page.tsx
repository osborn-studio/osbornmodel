import Link from "next/link";
import { FinanceNavigation } from "@/components/FinanceNavigation";
import FinanceLabEntry from "@/components/FinanceLabEntry";
import { redirect } from "next/navigation";
import { isAuthenticated, sessionUser } from "@/lib/auth-server";
import LogoutButton from "@/components/LogoutButton";
import { BrandMark, Arrow } from "@/components/icons";
import hub from "@/lib/hub-skills.json";
import { HUB_ROUTE, DOMAIN_LABEL, DOMAIN_ACCENT } from "@/lib/hub-routes";
import { APP_RUNTIME, type AppRuntimeKind } from "@/lib/app-runtime";

export const dynamic = "force-dynamic";

type Skill = (typeof hub.skills)[number];

export default async function SkillHubIndex() {
  if (!(await isAuthenticated())) redirect("/login");
  const user = await sessionUser();
  const skills = hub.skills as Skill[];
  const domains = [...new Set(skills.map((s) => s.domain))];
  const cliCount = skills.filter((s) => s.scripts.length > 0).length;

  return (
    <>
      <header className="sticky top-0 z-20" style={{ background: "rgba(244,246,251,.82)", backdropFilter: "blur(12px)", borderBottom: "1px solid var(--border)" }}>
        <div className="mx-auto flex flex-wrap gap-3 items-center justify-between" style={{ maxWidth: 1180, padding: "14px 28px" }}>
          <Link href="/" className="flex items-center gap-3 font-semibold tracking-tight"><BrandMark /> OsbornModel</Link>
          <div className="flex flex-wrap items-center gap-3.5" style={{ color: "var(--muted)", fontSize: 13, overflowWrap: "anywhere" }}>
            <Link href="/" style={{ fontSize: 12, color: "var(--navy)" }}>← 模型目录</Link>
            {user && <span style={{ fontSize: 12, color: "var(--muted)" }}>{user}</span>}
            <LogoutButton />
          </div>
        </div>
      </header>

      <main className="mx-auto" style={{ maxWidth: 1180, padding: "38px 28px 60px" }}>
        <div style={{ fontSize: 12, letterSpacing: ".14em", textTransform: "uppercase", color: "var(--blue)", fontWeight: 600 }}>OSBORN Studio · Skill Hub</div>
        <h1 className="font-semibold tracking-tight" style={{ fontSize: 30, margin: "10px 0 8px" }}>技能全集</h1>
        <p style={{ color: "var(--muted)", maxWidth: "64ch", lineHeight: 1.7, fontSize: 15 }}>
          本门户的每个模型与研究任务，已按 Anthropic Agent Skills 规格标准化为可治理的技能——版本化、评分、evals 门禁、可打包。当前一律 <b>private</b>。点开任一技能查看契约与评分，或直接进入对应工作台。
        </p>
        <p style={{ color: "var(--muted)", fontSize: 13, marginTop: 10 }}>
          运行位置标注在卡片上，均无需启动个人电脑后台。Hub 评分衡量技能材料质量，不代表实时服务状态；浏览器计算的数据不会自动同步到云端。
        </p>

        <div className="flex flex-wrap gap-8" style={{ margin: "26px 0", padding: "18px 0", borderTop: "1px solid var(--border)", borderBottom: "1px solid var(--border)" }}>
          <Stat label="收编技能" value={String(skills.length)} />
          <Stat label="领域" value={String(domains.length)} />
          <Stat label="确定性 CLI" value={String(cliCount)} pos />
          <Stat label="可见性" value="Private" />
        </div>

        <FinanceLabEntry />
        {domains.map((d) => (
          <section key={d} style={{ marginTop: 34 }}>
            <div className="flex items-baseline gap-3" style={{ marginBottom: 14 }}>
              <span style={{ width: 9, height: 9, borderRadius: 3, background: DOMAIN_ACCENT[d] ?? "var(--navy)", display: "inline-block" }} />
              <h2 className="font-semibold tracking-tight" style={{ fontSize: 17 }}>{DOMAIN_LABEL[d] ?? d}</h2>
              <span className="num" style={{ fontSize: 12, color: "var(--soft)" }}>{d} · {skills.filter((s) => s.domain === d).length}</span>
            </div>
            <div className="grid gap-[14px]" style={{ gridTemplateColumns: "repeat(auto-fill,minmax(min(100%,320px),1fr))" }}>
              {skills.filter((s) => s.domain === d).map((s) => <SkillCard key={s.id} s={s} />)}
            </div>
          </section>
        ))}
      <FinanceNavigation />
      </main>
    </>
  );
}

function Stat({ label, value, pos }: { label: string; value: string; pos?: boolean }) {
  return (
    <div>
      <small className="block mb-1.5" style={{ fontSize: 11, letterSpacing: ".07em", textTransform: "uppercase", color: "var(--muted)" }}>{label}</small>
      <b className={pos ? "pos" : "num"} style={{ fontSize: 22, fontWeight: 600, color: pos ? "var(--positive)" : undefined }}>{value}</b>
    </div>
  );
}

function SkillCard({ s }: { s: Skill }) {
  const acc = DOMAIN_ACCENT[s.domain] ?? "var(--navy)";
  const tool = HUB_ROUTE[s.id];
  const runtime = APP_RUNTIME[s.id];
  const labels: Record<AppRuntimeKind, string> = {
    "cloud-compute": "云端计算", "cloud-workflow": "云端工作流",
    "cloud-generation": "云端 AI 生成", "cloud-research": "云端研究队列",
    "browser-compute": "浏览器计算",
  };
  const enabled = runtime?.requiredFlags.every(flag => process.env[flag] === "true");
  return (
    <Link href={`/skills/${s.id}`} className="group relative block overflow-hidden rounded-[16px] p-5 transition hover:-translate-y-[3px]"
      style={{ background: "var(--surface)", border: "1px solid var(--border)", boxShadow: "0 18px 36px -26px rgba(15,27,48,.18)" }}>
      <span style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 3, background: acc }} />
      <div className="flex items-start justify-between gap-3">
        <div className="font-semibold tracking-tight" style={{ fontSize: 15.5, lineHeight: 1.25 }}>{s.name}</div>
        <span className="num" style={{ fontSize: 13, color: "var(--ink)", fontWeight: 600 }}>{s.score ?? "—"}</span>
      </div>
      <div className="num" style={{ fontSize: 11, color: acc, letterSpacing: ".04em", marginTop: 3 }}>{s.id}</div>
      <p style={{ color: "var(--muted)", fontSize: 13, lineHeight: 1.6, margin: "11px 0 14px", minHeight: 54 }}>{s.summary}</p>
      <div className="flex flex-wrap items-center gap-[6px]">
        {runtime && <Tag>{enabled ? labels[runtime.kind] : "运行开关未开放"}</Tag>}
        <Tag>{s.gate}</Tag>
        {s.scripts.length > 0 && <Tag tone="cli">CLI</Tag>}
        <Tag tone="lock">private</Tag>
        <Tag>v{s.version}</Tag>
        {tool && <span className="ml-auto flex items-center gap-1 font-semibold" style={{ fontSize: 12, color: "var(--navy)" }}>详情 <Arrow /></span>}
      </div>
    </Link>
  );
}

function Tag({ children, tone }: { children: React.ReactNode; tone?: "cli" | "lock" }) {
  const map = {
    cli: { color: "#1f7a4d", bg: "#eaf6ef", bd: "#cfe7d9" },
    lock: { color: "#9a7117", bg: "#f9f3e3", bd: "#eee3c8" },
    default: { color: "#3a4860", bg: "#f1f4fa", bd: "#e6ecf5" },
  };
  const t = map[tone ?? "default"];
  return <span className="num" style={{ fontSize: 11, color: t.color, background: t.bg, border: `1px solid ${t.bd}`, borderRadius: 6, padding: "3px 8px" }}>{children}</span>;
}
