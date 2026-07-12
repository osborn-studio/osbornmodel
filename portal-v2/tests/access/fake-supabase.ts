// 共享的假 Supabase 客户端（hermetic：零网络、零真实用户 ID）。
// 由 guard.test.ts 的 fakeClient 提炼而来，扩展出 auth surface 需要的方法：
// signInWithPassword / signUp / resetPasswordForEmail / updateUser / signOut / exchangeCodeForSession，
// 以及 from("profiles").select("status"|"tier,role").eq().single()。

export interface FakeAuthResult {
  data?: any;
  error?: { status?: number; message?: string; code?: string } | null;
}

export interface FakeClientOpts {
  // resolveUserWith / callback 用：当前会话用户（合成 ID）。
  userId?: string | null;
  // profiles 行（status/tier/role）。null ⇒ 行缺失。
  profile?: { status?: string; tier?: string; role?: string } | null;
  // 可编程 auth 方法的返回值；未提供时给出合理默认。
  signIn?: FakeAuthResult;
  signUp?: FakeAuthResult;
  resetPassword?: FakeAuthResult;
  updateUser?: FakeAuthResult;
  // 记录调用参数，便于断言。
  calls?: Record<string, any[]>;
}

export function fakeSupabase(opts: FakeClientOpts = {}) {
  const calls = opts.calls ?? {};
  const record = (name: string, ...args: any[]) => {
    (calls[name] ??= []).push(args);
  };
  const user = opts.userId ? { id: opts.userId, email: `${opts.userId}@example.test` } : null;

  return {
    __calls: calls,
    auth: {
      getUser: async () => ({ data: { user }, error: null }),
      signInWithPassword: async (a: any) => {
        record("signInWithPassword", a);
        return opts.signIn ?? { data: { user }, error: null };
      },
      signUp: async (a: any) => {
        record("signUp", a);
        return opts.signUp ?? { data: { user: { id: "synthetic-new" } }, error: null };
      },
      resetPasswordForEmail: async (email: string, o: any) => {
        record("resetPasswordForEmail", email, o);
        return opts.resetPassword ?? { data: {}, error: null };
      },
      updateUser: async (a: any) => {
        record("updateUser", a);
        return opts.updateUser ?? { data: { user: user ?? { id: "synthetic-recovered" } }, error: null };
      },
      exchangeCodeForSession: async (code: string) => {
        record("exchangeCodeForSession", code);
        return { data: {}, error: null };
      },
      signOut: async () => {
        record("signOut");
        return { error: null };
      },
    },
    from(table: string) {
      return {
        select: (cols?: string) => ({
          eq: () => ({
            single: async () =>
              table === "profiles"
                ? { data: opts.profile === null ? null : opts.profile ?? { status: "active", tier: "free", role: "owner" }, error: null }
                : { data: null, error: null },
          }),
        }),
      };
    },
  } as any;
}
