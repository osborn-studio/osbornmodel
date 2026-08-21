import { listModels } from "@/lib/engine/registry";
import {
  resolveUserWith,
  fetchAccessContext,
  accessErrorResponse,
  AccessError,
} from "@/lib/auth-server";
import {
  resolveModelAccess,
  type AccessGrant,
  type AccessSubject,
  type CategoryMembership,
} from "@/lib/access/authz";
import { supabaseServer } from "@/lib/supabase/server";

export const runtime = "edge";
export const dynamic = "force-dynamic";

/**
 * 模型列表按访问权过滤（WP-27 复审修复：元数据 IDOR）。
 * 单次访问上下文取数（一个 client + 并行 grants/memberships），对全部模型
 * 复用同一 resolveModelAccess 判定核心，而不是逐模型重复查询 Supabase。
 * 未登录 → 401；无任何可见模型 → 空列表（而非 403，列表语义）。
 */
export async function GET() {
  let subject: AccessSubject;
  let grants: AccessGrant[];
  let memberships: CategoryMembership[];
  try {
    const client = await supabaseServer();
    const user = await resolveUserWith(client);
    if (!user) throw new AccessError(401, "未授权，请先登录");
    const ctx = await fetchAccessContext(client);
    grants = ctx.grants;
    memberships = ctx.memberships;
    subject = { userId: user.id, role: user.role, status: user.status };
  } catch (e) {
    const r = accessErrorResponse(e);
    if (r) return r;
    throw e;
  }
  const models = listModels()
    .filter((m) => resolveModelAccess(grants, subject, m.id, memberships))
    .map((m) => ({
      id: m.id,
      name: m.name,
      currency: m.currency,
      description: m.description,
      inputCount: m.inputs.length,
      // 附加：版本元数据（单一来源 releases.json；未登记模型为 null）
      activeVersion: m.version ?? null,
      inputSchemaVersion: m.inputSchemaVersion ?? null,
      outputSchemaVersion: m.outputSchemaVersion ?? null,
    }));
  return Response.json({ models });
}
