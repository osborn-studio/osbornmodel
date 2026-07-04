import "server-only";
// 服务角色客户端（仅服务端、nodejs runtime；绕过 RLS，只用于 admin 操作）。切勿用于用户请求路径。
import { createClient } from "@supabase/supabase-js";
import { readSupabaseEnv } from "./env";

export function supabaseAdmin() {
  const { url, serviceRoleKey } = readSupabaseEnv();
  if (!serviceRoleKey) throw new Error("缺少环境变量 SUPABASE_SERVICE_ROLE_KEY（admin 操作必需）");
  return createClient(url, serviceRoleKey, { auth: { persistSession: false } });
}
