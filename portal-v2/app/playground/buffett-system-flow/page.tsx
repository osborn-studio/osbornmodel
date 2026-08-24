/**
 * WP-2F：/playground/buffett-system-flow 页面（服务端组件）。
 *
 * 授权：pageAccess("skill", "investment.buffett-system-flow") —— 未登录跳
 * /login，已登录无权限渲染 Upsell；与 API assertSkill 同一 grant 语义。
 * 特性开关 fail-closed：BUFFETT_WORKFLOW_ENABLED !== "true" 时给出未开放提示。
 * 下游移交映射由 playground registry 在服务端派生（listPlaygrounds/getPlayground），
 * 客户端只接收窄呈现数据（skillId/label/href），不 import registry/engine。
 */
import { BuffettFlowWorkbench } from "@/components/playground/buffett-system-flow/BuffettFlowWorkbench";
import type { DownstreamSkillLink } from "@/components/playground/buffett-system-flow/contract";
import { Upsell } from "@/components/Upsell";
import { pageAccess } from "@/lib/access/page-guard";
import { getModel } from "@/lib/engine/registry";
import {
  BUFFETT_SYSTEM_FLOW_SKILL_ID,
  listPlaygrounds,
  getPlayground,
} from "@/lib/playground/registry";

export const dynamic = "force-dynamic";

function ClosedNotice() {
  return (
    <main style={{ maxWidth: 520, margin: "12vh auto", textAlign: "center", fontFamily: "system-ui" }}>
      <h2>Buffett 工作流暂未开放</h2>
      <p>该功能当前未启用（BUFFETT_WORKFLOW_ENABLED）。请稍后再试。</p>
    </main>
  );
}

export default async function BuffettSystemFlowPlaygroundPage() {
  const access = await pageAccess("skill", BUFFETT_SYSTEM_FLOW_SKILL_ID);
  if (!access.ok) return <Upsell tier={access.tier} />;
  if (process.env.BUFFETT_WORKFLOW_ENABLED !== "true") return <ClosedNotice />;

  const playground = getPlayground(BUFFETT_SYSTEM_FLOW_SKILL_ID);
  if (!playground || playground.kind !== "workflow") return <ClosedNotice />;

  // 窄呈现映射：仅向客户端传递 skillId / 展示名 / 路由（无引擎与元数据）。
  const downstream: DownstreamSkillLink[] = listPlaygrounds()
    .filter((def): def is Extract<typeof def, { kind: "model" }> => def.kind === "model")
    .map((def) => ({
      skillId: def.skillId,
      label: getModel(def.modelId)?.name ?? def.modelId,
      href: def.route,
    }));

  return <BuffettFlowWorkbench version={playground.version} downstream={downstream} />;
}
