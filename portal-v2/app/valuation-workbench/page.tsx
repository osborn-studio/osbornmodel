/**
 * WP-30/31/33：统一估值工作台 landing（注册表驱动索引，非计算引擎）。
 *
 *   * 旧 profile 深链服务端重定向到四个原子 Skill 的专属工作台；
 *     nike-china-sotp 保留为显式标注的有限示例 / 回归视图（非原子卡片、不自动计算）。
 *   * 未登录 → /login；登录但四个原子 Skill/模型 grant（含遗留 model/dcf）
 *     均未命中 → Upsell。卡片可用性由服务端 grant 引擎逐卡片计算。
 *   * 本页不 import 任何数值公式 / Buffett 内核；旧 API 与旧组件保持原样。
 */
import TradingComps from "@/components/valuation-workbench/TradingComps";
import { tradingCompsEnabled } from "@/lib/playground/finance-flags";
import Link from "next/link";
import { FinanceNavigation } from "@/components/FinanceNavigation";
import { redirect } from "next/navigation";
import { pageValuationLandingAccess } from "@/lib/access/page-guard";
import { Upsell } from "@/components/Upsell";
import { ModelShell } from "@/components/shell/ModelShell";
import UnifiedRecentRuns from "@/components/valuation-workbench/UnifiedRecentRuns";
import {
  COMPOSITE_NO_FORMULA_STATEMENT,
  COMPOSITE_SKILL_ID,
  COMPOSITE_SKILL_VERSION,
  LANDING_CARD_COPY,
  LANDING_FLOW_STEPS,
  LANDING_WARNINGS,
  LEGACY_PROFILE_REDIRECTS,
  NIKE_EXAMPLE_DISCLOSURE,
  NIKE_EXAMPLE_PROFILE,
  assertLandingCardCount,
  buildLandingCards,
} from "@/lib/valuation-workbench/landing";
import { listPlaygrounds } from "@/lib/playground/registry";

export const dynamic = "force-dynamic";

function firstProfile(params: Record<string, string | string[] | undefined>): string | undefined {
  const raw = params.profile;
  if (Array.isArray(raw)) return raw[0];
  return raw;
}

export default async function ValuationWorkbenchPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const profile = firstProfile(params);

  // 旧 profile 迁移：服务端 302 到原子工作台（Nike 示例除外，见下）。
  if (profile && profile !== NIKE_EXAMPLE_PROFILE && LEGACY_PROFILE_REDIRECTS[profile]) {
    redirect(LEGACY_PROFILE_REDIRECTS[profile]);
  }

  const access = await pageValuationLandingAccess();
  if (!access.ok) return <Upsell tier={access.tier} />;

  // Nike China · SOTP：显式标注的有限示例 / 回归视图 —— 非原子卡片、无输入、
  // 无自动计算、无历史 fetch；仅说明其口径与来源限制。
  if (profile === NIKE_EXAMPLE_PROFILE) {
    return (
      <ModelShell title="可审计估值工作台 · 有限示例" currency="USD" version={COMPOSITE_SKILL_VERSION}>
        <section aria-labelledby="nike-example-title" style={{ maxWidth: 760 }}>
          <h1 id="nike-example-title" style={{ fontSize: 20, fontWeight: 700 }}>Nike China · SOTP（有限示例 / 回归视图）</h1>
          <p role="note" style={{ margin: "12px 0", padding: "10px 14px", background: "#fff8e6", border: "1px solid #e6d9a8", borderRadius: 10, fontSize: 13 }}>
            {NIKE_EXAMPLE_DISCLOSURE}
          </p>
          <p style={{ fontSize: 13, color: "var(--muted)" }}>
            该示例只复算文档披露的分部估值桥（大中华区 / 北美 / EMEA / APLA 的 EV 与净债务桥接），
            不把缺失的现金流预测伪装成 DCF；缺省输入即来源披露值，用于回归文档口径。
          </p>
          <p style={{ fontSize: 13 }}>
            <Link href="/valuation-workbench">返回统一估值工作台 →</Link>
          </p>
        </section>
      </ModelShell>
    );
  }

  const cards = buildLandingCards(access.cards);
  assertLandingCardCount(cards);

  return (
    <ModelShell title="可审计估值工作台" currency="CNY / USD" version={COMPOSITE_SKILL_VERSION}>
      {/* 组合 Skill：路由 / 审计聚合器，无公式 */}
      <section aria-labelledby="composite-title">
        <h1 id="composite-title" style={{ fontSize: 20, fontWeight: 700 }}>
          {COMPOSITE_SKILL_ID}@{COMPOSITE_SKILL_VERSION} · 统一入口
        </h1>
        <p style={{ margin: "8px 0 4px", fontSize: 13, color: "var(--muted)" }}>{COMPOSITE_NO_FORMULA_STATEMENT}</p>
      </section>

      {/* research → gate → 模型选择 → run → checks → report */}
      <ol aria-label="统一估值流程" style={{ listStyle: "none", padding: 0, margin: "18px 0", display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))" }}>
        {LANDING_FLOW_STEPS.map((step, index) => (
          <li key={step.key} style={{ background: "#fff", border: "1px solid var(--border)", borderRadius: 10, padding: "10px 12px" }}>
            <div className="num" style={{ fontSize: 10.5, color: "var(--soft)" }}>{index + 1} / {LANDING_FLOW_STEPS.length}</div>
            <div style={{ fontSize: 13.5, fontWeight: 600 }}>{step.title}</div>
            <div style={{ fontSize: 12, color: "var(--muted)" }}>{step.description}</div>
          </li>
        ))}
      </ol>

      {/* 恰好四张注册表原子卡片 */}
      <section aria-labelledby="cards-title">
        <h2 id="cards-title" style={{ fontSize: 15, fontWeight: 600 }}>原子 Skill 工作台</h2>
        <div style={{ display: "grid", gap: 12, margin: "12px 0", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))" }}>
          {cards.map((card) => (
            <article key={card.skillId} aria-label={`${card.skillId} 卡片`}
              style={{ background: "#fff", border: "1px solid var(--border)", borderRadius: 12, padding: "14px 16px", display: "flex", flexDirection: "column", gap: 8, opacity: card.available ? 1 : 0.72 }}>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="num" style={{ fontSize: 10.5, color: "var(--navy)", background: "#eaf1fb", borderRadius: 6, padding: "1px 6px" }}>{card.skillId}</span>
                <span className="num" style={{ fontSize: 10.5, color: "var(--soft)", background: "#f2f4f8", border: "1px solid var(--border)", borderRadius: 6, padding: "1px 6px" }}>skill v{card.skillVersion}</span>
                <span className="num" style={{ fontSize: 10.5, color: "var(--soft)", background: "#f2f4f8", border: "1px solid var(--border)", borderRadius: 6, padding: "1px 6px" }}>engine v{card.engineVersion}</span>
                <span className="num" style={{ fontSize: 10.5, color: "var(--soft)", background: "#f2f4f8", border: "1px solid var(--border)", borderRadius: 6, padding: "1px 6px" }}>{card.runtimeKind === "workflow" ? "workflow" : "model"}</span>
              </div>
              <p style={{ fontSize: 13, margin: 0 }}>{card.responsibilities}</p>
              <p style={{ fontSize: 12, color: "var(--muted)", margin: 0 }}>来源状态：{card.sourceStatus}</p>
              <div style={{ marginTop: "auto" }}>
                {card.available ? (
                  <Link href={card.route} className="inline-flex items-center" aria-label={`打开 ${card.skillId} 工作台`}
                    style={{ fontSize: 13, fontWeight: 600, color: "var(--navy)", border: "1px solid #d8e6f7", background: "#eaf1fb", borderRadius: 8, padding: "6px 14px" }}>
                    打开工作台 →
                  </Link>
                ) : (
                  <span role="note" style={{ fontSize: 12, color: "var(--soft)" }}>未授权 · 需对应 Skill grant</span>
                )}
              </div>
            </article>
          ))}
        </div>
      </section>

      <FinanceNavigation only="valuation" />
      {tradingCompsEnabled() && (access.cards["equity.trading-comps"] ? <TradingComps /> : <p>可比公司估值：未授权 · 需要 equity.trading-comps Skill grant</p>)}

      {/* 预警中心 */}
      <section aria-labelledby="warnings-title" style={{ marginTop: 20 }}>
        <h2 id="warnings-title" style={{ fontSize: 15, fontWeight: 600 }}>预警中心</h2>
        <ul style={{ listStyle: "none", padding: 0, margin: "10px 0", display: "grid", gap: 8 }}>
          {LANDING_WARNINGS.map((warning) => (
            <li key={warning.key} style={{ background: "#fff", borderLeft: "3px solid #d9a441", borderRadius: 8, padding: "8px 12px", fontSize: 13 }}>
              <strong>{warning.title}</strong>
              <span style={{ color: "var(--muted)" }}> — {warning.description}</span>
            </li>
          ))}
        </ul>
      </section>

      {/* 最近运行（客户端显式加载历史；本页不执行计算） */}
      <UnifiedRecentRuns
        sources={listPlaygrounds().map((def) => {
          const copy = LANDING_CARD_COPY[def.skillId];
          return {
            skillId: def.skillId,
            label: copy.label,
            kind: def.kind === "workflow" ? ("workflow" as const) : ("model" as const),
            modelId: def.kind === "model" ? def.modelId : null,
            available: access.cards[def.skillId] === true,
          };
        })}
      />

      {/* 有限示例入口（非原子卡片） */}
      <p style={{ marginTop: 20, fontSize: 12, color: "var(--soft)" }}>
        有限示例：<Link href={`/valuation-workbench?profile=${NIKE_EXAMPLE_PROFILE}`}>Nike China · SOTP 回归视图</Link>（显式标注的有限示例，非原子卡片，不自动计算）。
      </p>
    </ModelShell>
  );
}
