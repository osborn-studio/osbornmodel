import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { isAuthenticated, sessionUser } from "@/lib/auth-server";
import LogoutButton from "@/components/LogoutButton";
import { BrandMark, Arrow } from "@/components/icons";
import hub from "@/lib/hub-skills.json";
import { HUB_ROUTE, DOMAIN_LABEL, DOMAIN_ACCENT } from "@/lib/hub-routes";

export const dynamic = "force-dynamic";

type Skill = (typeof hub.skills)[number];

export default async function SkillDetail({ params }: { params: Promise<{ id: string }> }) {
  if (!(await isAuthenticated())) redirect("/login");
  const user = await sessionUser();
  const { id } = await params;
  const s = (hub.skills as Skill[]).find((x) => x.id === id);
  if (!s) notFound();
  const acc = DOMAIN_ACCENT[s.domain] ?? "var(--navy)";
  const tool = HUB_ROUTE[s.id];

  return (
    <>
      <header className="sticky top-0 z-20" style={{ background: "rgba(244,246,251,.82)", backdropFilter: "blur(12px)", borderBottom: "1px solid var(--border)" }}>
        <div className="mx-auto flex items-center justify-between" style={{ maxWidth: 980, padding: "14px 28px" }}>
          <Link href="/" className="flex items-center gap-3 font-semibold tracking-tight"><BrandMark /> OsbornModel</Link>
          <div className="flex items-center gap-3.5" style={{ color: "var(--muted)", fontSize: 13 }}>
            <Link href="/skills" style={{ fontSize: 12, color: "var(--navy)" }}>← Skill Hub</Link>
            {user && <span style={{ fontSize: 12, color: "var(--muted)" }}>{user}</span>}
            <LogoutButton />
          </div>
        </div>
      </header>

      <main className="mx-auto" style={{ maxWidth: 980, padding: "34px 28px 64px" }}>
        <div className="num" style={{ fontSize: 12, letterSpacing: ".1em", textTransform: "uppercase", color: acc, fontWeight: 600 }}>
          {DOMAIN_LABEL[s.domain] ?? s.domain} · {s.capability_type}
        </div>
        <h1 className="font-semibold tracking-tight" style={{ fontSize: 28, margin: "8px 0 4px" }}>{s.name}</h1>
        <div className="num" style={{ fontSize: 12.5, color: "var(--soft)" }}>{s.id} · v{s.version} · {s.status}</div>

        {/* score gauge */}
        <div className="flex items-center gap-4" style={{ margin: "22px 0", padding: "16px 0", borderTop: "1px solid var(--border)", borderBottom: "1px solid var(--border)" }}>
          <b style={{ fontSize: 26, fontWeight: 700 }}>{s.score ?? "—"}<span style={{ fontSize: 13, color: "var(--soft)", fontWeight: 400 }}>/100</span></b>
          <div style={{ flex: 1, height: 8, borderRadius: 6, background: "#eef2f8", overflow: "hidden", border: "1px solid var(--border)" }}>
            <i style={{ display: "block", height: "100%", width: `${s.score ?? 0}%`, background: acc }} />
          </div>
          <span className="num" style={{ fontSize: 12, color: "var(--muted)" }}>{s.gate} gate</span>
          {tool && (
            <Link href={tool} className="flex items-center gap-1.5 font-semibold rounded-[10px]"
              style={{ fontSize: 13, color: "#fff", background: "var(--navy)", padding: "9px 15px" }}>
              进入工作台 <Arrow />
            </Link>
          )}
        </div>

        <p style={{ color: "var(--ink)", fontSize: 14.5, lineHeight: 1.75, maxWidth: "72ch" }}>{s.description || s.summary}</p>

        <Sec title="输入 Inputs"><Pills items={s.inputs} /></Sec>
        <Sec title="输出 Outputs"><Pills items={s.outputs} /></Sec>
        <Sec title="禁止 Forbidden"><Pills items={s.forbidden} no /></Sec>

        <Sec title="验证 Validation">
          <div className="flex flex-wrap gap-[6px]">
            <Pill>{s.evals.pos} 正向 evals</Pill>
            <Pill>{s.evals.neg} near-miss evals</Pill>
            {s.scripts.map((x) => <Pill key={x} tone="cli">scripts/{x}</Pill>)}
          </div>
        </Sec>

        <Sec title="运行时与权利 Runtime & Rights">
          <dl className="grid gap-[7px_24px]" style={{ gridTemplateColumns: "auto 1fr", fontSize: 13.5 }}>
            <Dt>visibility</Dt><dd style={{ margin: 0 }}>{s.visibility}</dd>
            <Dt>clients</Dt><dd style={{ margin: 0 }}>{(s.runtime.clients ?? []).join(", ") || "—"}</dd>
            <Dt>network</Dt><dd style={{ margin: 0 }}>{s.runtime.requires_network ? "required" : "offline"}</dd>
            <Dt>commercial</Dt><dd style={{ margin: 0 }}>{s.commercial?.allowed ? "allowed" : "blocked (private)"}</dd>
            {s.captured_from && (<><Dt>provenance</Dt><dd style={{ margin: 0 }}><code style={{ fontFamily: "var(--font-mono)", background: "#eef2f8", border: "1px solid #e2e8f1", borderRadius: 6, padding: "2px 6px", fontSize: 12 }}>{s.captured_from}</code></dd></>)}
          </dl>
        </Sec>

        {s.commercial?.reason && (
          <Sec title="商业说明 Commercial note"><p style={{ color: "var(--muted)", fontSize: 13.5, margin: 0 }}>{s.commercial.reason}</p></Sec>
        )}
      </main>
    </>
  );
}

function Sec({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section style={{ borderTop: "1px solid var(--border)", padding: "16px 0" }}>
      <h4 className="num" style={{ fontSize: 11.5, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--soft)", margin: "0 0 10px" }}>{title}</h4>
      {children}
    </section>
  );
}
function Pills({ items, no }: { items: string[]; no?: boolean }) {
  if (!items?.length) return <span style={{ color: "var(--soft)", fontSize: 13 }}>—</span>;
  return <div className="flex flex-wrap gap-[6px]">{items.map((x) => <Pill key={x} tone={no ? "no" : undefined}>{x}</Pill>)}</div>;
}
function Pill({ children, tone }: { children: React.ReactNode; tone?: "cli" | "no" }) {
  const map = {
    cli: { color: "#1f7a4d", bg: "#eaf6ef", bd: "#cfe7d9" },
    no: { color: "#b23a48", bg: "#fbeef0", bd: "#f0d4d8" },
    default: { color: "#3a4860", bg: "#f1f4fa", bd: "#e6ecf5" },
  };
  const t = map[tone ?? "default"];
  return <span className="num" style={{ fontSize: 12, color: t.color, background: t.bg, border: `1px solid ${t.bd}`, borderRadius: 6, padding: "4px 9px" }}>{children}</span>;
}
function Dt({ children }: { children: React.ReactNode }) {
  return <dt className="num" style={{ fontSize: 11, letterSpacing: ".05em", textTransform: "uppercase", color: "var(--soft)" }}>{children}</dt>;
}
