// 共享的假 Supabase 客户端（hermetic：零网络、零真实用户 ID）。
// 由 guard.test.ts 的 fakeClient 提炼而来，扩展出 auth surface 需要的方法：
// signInWithPassword / signUp / resetPasswordForEmail / updateUser / signOut / exchangeCodeForSession / verifyOtp，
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
  verifyOtp?: FakeAuthResult;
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
      verifyOtp: async (params: any) => {
        record("verifyOtp", params);
        return opts.verifyOtp ?? { data: { user }, error: null };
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

// ─────────────────────────────────────────────────────────────────────────────
// 内存版 service-role 客户端（RA-3 policy-service 单测用；零网络、合成 ID）。
// 支持 policy-service 用到的链式：select/insert/update/delete + eq(链) + order + single，
// 且 builder 可直接 await（执行累积的操作）。可注入 failAudit 模拟审计写失败以验证 best-effort 补偿。
// ─────────────────────────────────────────────────────────────────────────────

export interface AdminStoreSeed {
  profiles?: Record<string, any>[];
  access_grants?: Record<string, any>[];
  usage?: Record<string, any>[];
  memory_items?: Record<string, any>[];
  admin_audit_events?: Record<string, any>[];
  access_stage_policies?: Record<string, any>[];
  usage_events?: Record<string, any>[];
}

export function fakeAdminStore(seed: AdminStoreSeed = {}) {
  const tables: Record<string, Record<string, any>[]> = {
    profiles: [...(seed.profiles ?? [])],
    access_grants: [...(seed.access_grants ?? [])],
    usage: [...(seed.usage ?? [])],
    memory_items: [...(seed.memory_items ?? [])],
    admin_audit_events: [...(seed.admin_audit_events ?? [])],
    access_stage_policies: [...(seed.access_stage_policies ?? [])],
    usage_events: [...(seed.usage_events ?? [])],
  };
  const state = { failAudit: false, failDelete: new Set<string>(), failUpdate: new Set<string>(), auditErrorMessage: "audit store down" };
  let seq = 0;
  const nextId = (prefix: string) => `${prefix}-${++seq}`;

  class Builder {
    private op: "select" | "insert" | "update" | "delete" | null = null;
    private payload: any = null;
    private filters: [string, any][] = [];
    private ilikeFilters: [string, string][] = [];
    private orderCol: string | null = null;
    private orderAsc = true;
    private limitN: number | null = null;
    private wantSingle = false;

    constructor(private table: string) {}

    select(_cols?: string) { if (!this.op) this.op = "select"; return this; }
    insert(row: any) { this.op = "insert"; this.payload = row; return this; }
    update(patch: any) { this.op = "update"; this.payload = patch; return this; }
    delete() { this.op = "delete"; return this; }
    eq(col: string, val: any) { this.filters.push([col, val]); return this; }
    ilike(col: string, pattern: string) { this.ilikeFilters.push([col, pattern]); return this; }
    order(col: string, opts?: { ascending?: boolean }) { this.orderCol = col; this.orderAsc = opts?.ascending !== false; return this; }
    limit(n: number) { this.limitN = n; return this; }
    single() { this.wantSingle = true; return this; }

    private rows() { return tables[this.table] ?? (tables[this.table] = []); }
    private match(r: any) { return this.filters.every(([c, v]) => r[c] === v); }

    private exec() {
      const rows = this.rows();
      if (this.op === "insert") {
        // failAudit 让审计写失败，但放行孤儿标记 audit_orphan_detected（否则 S1 的标记分支不可达）。
        const evtType = Array.isArray(this.payload) ? this.payload[0]?.event_type : this.payload?.event_type;
        if (this.table === "admin_audit_events" && state.failAudit && evtType !== "audit_orphan_detected") {
          return { data: null, error: { message: state.auditErrorMessage } };
        }
        const items = Array.isArray(this.payload) ? this.payload : [this.payload];
        const inserted = items.map((it) => {
          const id = it.id ?? nextId(this.table === "admin_audit_events" ? "evt" : "row");
          const row = { id, ...it };
          rows.push(row);
          return row;
        });
        if (this.wantSingle) return { data: { id: inserted[0].id, ...inserted[0] }, error: null };
        return { data: inserted, error: null };
      }
      if (this.op === "update") {
        if (state.failUpdate.has(this.table)) throw new Error(`update on ${this.table} down`);
        for (const r of rows) if (this.match(r)) Object.assign(r, this.payload);
        return { data: null, error: null };
      }
      if (this.op === "delete") {
        if (state.failDelete.has(this.table)) throw new Error(`delete on ${this.table} down`);
        const keep = rows.filter((r) => !this.match(r));
        tables[this.table] = keep;
        return { data: null, error: null };
      }
      // select
      let out = rows.filter((r) => this.match(r));
      // ilike：%sub% 视为大小写不敏感的子串匹配（覆盖 policy-service 的标题过滤用法）。
      for (const [col, pattern] of this.ilikeFilters) {
        const sub = pattern.replace(/%/g, "").toLowerCase();
        out = out.filter((r) => String(r[col] ?? "").toLowerCase().includes(sub));
      }
      if (this.orderCol) {
        out = [...out].sort((a, b) => String(a[this.orderCol!]).localeCompare(String(b[this.orderCol!])));
        if (!this.orderAsc) out.reverse();
      }
      if (this.limitN != null) out = out.slice(0, this.limitN);
      if (this.wantSingle) return { data: out[0] ?? null, error: null };
      return { data: out, error: null };
    }

    then(resolve: (v: any) => void, reject?: (e: any) => void) {
      try {
        resolve(this.exec());
      } catch (e) {
        reject?.(e);
      }
    }
  }

  // 0006 事务型 RPC 仿真：mutation+audit 原子（failAudit ⇒ 整个操作无效果，等价回滚）、
  // 特权上限、唯一约束。与 supabase/migrations/0006_policy_hardening.sql 的语义对齐。
  const PRIV = new Set(["access.manage", "audit.read", "run.read_all"]);
  function rpcAudit(event_type: string, a: any, subject: string | null, detail: Record<string, any>) {
    if (state.failAudit) return { id: null, error: { message: state.auditErrorMessage } };
    const id = nextId("evt");
    tables.admin_audit_events.push({ id, event_type, actor: a.p_actor, subject_user_id: subject, purpose_code: null, detail });
    return { id, error: null };
  }
  async function execRpc(fn: string, a: any): Promise<{ data: any; error: any }> {
    switch (fn) {
      case "policy_approve_registration":
      case "policy_reject_registration": {
        const status = fn === "policy_approve_registration" ? "active" : "rejected";
        const evt = fn === "policy_approve_registration" ? "registration_approved" : "registration_rejected";
        const r = rpcAudit(evt, a, a.p_target, { correlation_id: a.p_correlation ?? null });
        if (r.error) return { data: null, error: r.error };
        for (const p of tables.profiles) if (p.id === a.p_target) p.status = status;
        return { data: r.id, error: null };
      }
      case "policy_grant": {
        if (a.p_effect === "allow" && a.p_kind === "skill" && PRIV.has(a.p_id)) {
          const holders = new Set(
            tables.access_grants
              .filter((g) => g.resource_kind === "skill" && g.resource_id === a.p_id && g.effect === "allow")
              .map((g) => g.subject_user_id),
          );
          if (!holders.has(a.p_target) && holders.size >= 2) {
            return { data: null, error: { message: "DENY_PRIVILEGED_SKILL_CAP" } };
          }
        }
        const r = rpcAudit("grant_created", a, a.p_target, {
          resource_kind: a.p_kind, resource_id: a.p_id, effect: a.p_effect, correlation_id: a.p_correlation ?? null,
        });
        if (r.error) return { data: null, error: r.error };
        // ON CONFLICT DO NOTHING：幂等 re-grant 不重复落行。
        const dup = tables.access_grants.some(
          (g) =>
            g.subject_user_id === a.p_target && g.resource_kind === a.p_kind && g.resource_id === a.p_id && g.effect === a.p_effect,
        );
        if (!dup) {
          tables.access_grants.push({
            id: nextId("row"), subject_user_id: a.p_target, resource_kind: a.p_kind, resource_id: a.p_id,
            effect: a.p_effect, origin: "admin_api", granted_by: a.p_actor,
          });
        }
        return { data: r.id, error: null };
      }
      case "policy_revoke": {
        const r = rpcAudit("grant_revoked", a, a.p_target, {
          resource_kind: a.p_kind, resource_id: a.p_id, effect: a.p_effect, correlation_id: a.p_correlation ?? null,
        });
        if (r.error) return { data: null, error: r.error };
        tables.access_grants = tables.access_grants.filter(
          (g) =>
            !(g.subject_user_id === a.p_target && g.resource_kind === a.p_kind && g.resource_id === a.p_id && g.effect === a.p_effect),
        );
        return { data: r.id, error: null };
      }
      default:
        return { data: null, error: { message: `unknown rpc ${fn}` } };
    }
  }

  const client = { from: (table: string) => new Builder(table), rpc: (fn: string, args: any) => execRpc(fn, args) } as any;
  return {
    client,
    tables,
    /** 让对 admin_audit_events 的常规 insert 失败（放行孤儿标记），用于验证 best-effort 补偿。
     *  可传入自定义错误 message（如含假密钥）以验证脱敏。 */
    breakAudit(message?: string) { state.failAudit = true; if (message) state.auditErrorMessage = message; },
    /** 让对某表的 delete 抛错，用于验证补偿失败路径（S1）。 */
    breakDelete(table: string) { state.failDelete.add(table); },
    /** 让对某表的 update 抛错，用于验证补偿失败路径（S1，autoPromote 的 compensate 是 profiles.update）。 */
    breakUpdate(table: string) { state.failUpdate.add(table); },
  };
}
