/**
 * WP-30/31/33：统一估值工作台 landing（注册表驱动索引，非计算引擎）。
 *
 *   * 旧 profile 深链服务端重定向到四个原子 Skill 的专属工作台；
 *     nike-china-sotp 保留为显式标注的有限示例 / 回归视图（非原子卡片、不自动计算）。
 *   * 未登录 → /login；登录但四个原子 Skill/模型 grant（含遗留 model/dcf）
 *     均未命中 → Upsell。卡片可用性由服务端 grant 引擎逐卡片计算。
 *   * 本页不 import 任何数值公式 / Buffett 内核；旧 API 与旧组件保持原样。
 */
import Link from "next/link";
import { redirect } from "next/navigation";
import { pageValuationLandingAccess } from "@/lib/access/page-guard";
import { Upsell } from "@/components/Upsell";
import { ModelShell } from "@/components/shell/ModelShell";
import {
  COMPOSITE_SKILL_VERSION,
  LEGACY_PROFILE_REDIRECTS,
  NIKE_EXAMPLE_DISCLOSURE,
  NIKE_EXAMPLE_PROFILE,
} from "@/lib/valuation-workbench/landing";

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

  if(profile !== NIKE_EXAMPLE_PROFILE)redirect('/?category=valuation');

  const access = await pageValuationLandingAccess();
  if (!access.ok) return <Upsell tier={access.tier} />;

  // Nike China · SOTP：显式标注的有限示例 / 回归视图 —— 非原子卡片、无输入、
  // 无自动计算、无历史 fetch；仅说明其口径与来源限制。
  if (profile === NIKE_EXAMPLE_PROFILE) {
    return (
      <ModelShell hideTitle title="可审计估值工作台 · 有限示例" currency="USD" version={COMPOSITE_SKILL_VERSION}>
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
            <Link href="/valuation-workbench">浏览估值与投资能力 →</Link>
          </p>
        </section>
      </ModelShell>
    );
  }

  redirect('/?category=valuation');
}
