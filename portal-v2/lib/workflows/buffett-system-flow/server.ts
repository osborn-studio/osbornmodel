/**
 * WP-2B persistence：Buffett workflow 服务组合边界。
 *
 * 写路径：service-role 客户端 + migration 0015 的 service-role-only RPC。
 * 读路径：owner 读取可选两条边界 —— service-role 存储（按服务端派生 userId 过滤）
 * 或 cookie 绑定客户端（RLS 为第二边界）。userId 一律由 requireUser() 从已验证
 * 会话派生；绝不接受载荷中的 owner。本文件不提供 HTTP 路由 / UI。
 */
import "server-only";
import { randomUUID } from "node:crypto";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServer } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth-server";
import { SupabaseBuffettWorkflowStore } from "./supabase-store";
import type { StoredBuffettWorkflowRun } from "./store";
import type { BuffettRunState } from "./definition";

/** service-role 写存储（service.ts 组合用；路由只见窄端口）。 */
export function serverBuffettWorkflowStore(): SupabaseBuffettWorkflowStore {
  return new SupabaseBuffettWorkflowStore(supabaseAdmin());
}

export interface BuffettOwnerContext {
  /** 服务端会话派生（requireUser）；不接受载荷提供的 owner。 */
  userId: string;
  store: SupabaseBuffettWorkflowStore;
  /** 新 run 的服务端生成 runId。 */
  newRunId(): string;
}

/**
 * 解析已验证会话并组合 owner-scoped 服务上下文。
 * userId 唯一来源是 requireUser()（401 fail-closed 由 AccessError 保证）。
 */
export async function serverBuffettOwnerContext(): Promise<BuffettOwnerContext> {
  const user = await requireUser();
  return {
    userId: user.id,
    store: serverBuffettWorkflowStore(),
    newRunId: () => randomUUID(),
  };
}

/**
 * Cookie 绑定客户端的 owner 读取（RLS 为第二边界）：cookie 会话只能看到
 * 自己的行；跨 owner 行与不存在行同样返回 null。
 */
export async function serverOwnerBuffettRunRead(runId: string): Promise<BuffettRunState | null> {
  const client = await supabaseServer();
  const { data, error } = await client
    .from("workflow_runs")
    .select("id,user_id,workflow_id,skill_id,state,revision")
    .eq("id", runId)
    .eq("workflow_id", "buffett-system-flow")
    .maybeSingle();
  if (error) throw new Error("buffett workflow run read unavailable");
  return data ? (data as unknown as StoredBuffettWorkflowRun).state : null;
}
