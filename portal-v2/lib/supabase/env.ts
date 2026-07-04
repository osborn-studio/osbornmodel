type Env = Record<string, string | undefined>;
export interface SupabaseEnv { url: string; anonKey: string; serviceRoleKey?: string }

export function readSupabaseEnv(env: Env = process.env, opts: { requireServiceRole?: boolean } = {}): SupabaseEnv {
  const url = env.SUPABASE_URL;
  const anonKey = env.SUPABASE_ANON_KEY;
  if (!url) throw new Error("缺少环境变量 SUPABASE_URL");
  if (!anonKey) throw new Error("缺少环境变量 SUPABASE_ANON_KEY");
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY;
  if (opts.requireServiceRole !== false && !serviceRoleKey) {
    // 默认不强制；admin 客户端显式要求时才校验（见 admin.ts）
  }
  return { url, anonKey, serviceRoleKey };
}
