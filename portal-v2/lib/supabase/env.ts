type Env = Record<string, string | undefined>;
export interface SupabaseEnv { url: string; anonKey: string; serviceRoleKey?: string }

export function readSupabaseEnv(env: Env = process.env): SupabaseEnv {
  const url = env.SUPABASE_URL;
  const anonKey = env.SUPABASE_ANON_KEY;
  if (!url) throw new Error("缺少环境变量 SUPABASE_URL");
  if (!anonKey) throw new Error("缺少环境变量 SUPABASE_ANON_KEY");
  const deployed = env.NODE_ENV === 'production' || env.VERCEL_ENV === 'production' || env.VERCEL_ENV === 'preview';
  if (deployed) {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || !/^[a-z0-9-]+\.supabase\.co$/.test(parsed.hostname) || parsed.port || parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash) throw new Error('SUPABASE_URL must use a managed cloud origin');
  }
  // The public browser key may never be the service-role credential.
  let role: unknown;
  try { role = JSON.parse(atob(anonKey.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role; } catch { /* Publishable keys need not be JWTs. */ }
  if (anonKey.startsWith('sb_secret_') || role === 'service_role' || (env.SUPABASE_SERVICE_ROLE_KEY && anonKey === env.SUPABASE_SERVICE_ROLE_KEY)) throw new Error('SUPABASE_ANON_KEY must be public');
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY;
  return { url, anonKey, serviceRoleKey };
}
