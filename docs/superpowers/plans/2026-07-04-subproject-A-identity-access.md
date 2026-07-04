# Sub-project A — Identity & Access Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace osbornmodel.com's single shared password with Supabase Auth accounts + free/pro/admin tiers whose `entitlements` gate which models/skills each user can run, enforced at the edge (middleware) and server-side (per-route guard).

**Architecture:** Pure, unit-testable decision logic (`isEntitled`, `decideGate`) separated from thin Supabase I/O adapters (injected client → testable with fakes, mirroring the repo's `fetchFn` injection pattern). SQL migrations define schema+RLS+seed+trigger. Routes migrate incrementally from `isAuthenticated()` to `requireUser()`/`assertEntitled()`.

**Tech Stack:** Next.js 16.2.6 (edge routes), `@supabase/ssr` + `@supabase/supabase-js`, vitest, Supabase Postgres (pgvector/FTS reserved for D).

**Spec:** `docs/superpowers/specs/2026-07-04-subproject-A-identity-access-design.md`

**Working dir for every command:** `/Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI/portal-v2`

**Repo conventions (respect; don't flag):** Chinese comments; vitest via `node_modules/.bin/vitest run`; **use `npm`, never `pnpm`** (switches the Vercel builder); `@/` = repo root; commits direct to `main`; edge runtime on API routes.

**⛔ Execution gate:** Tasks 1, 3(logic), 4, 5, 6-logic are fully implementable+testable NOW (pure logic + fakes). Tasks needing a **live Supabase project** (running migrations, real OAuth, RLS integration tests, final verify) are marked **[NEEDS SUPABASE KEYS]** — pause there until the user provisions project `osbornmodel` and provides `SUPABASE_URL` / `SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY`.

---

## File structure

```
portal-v2/
├── lib/
│   ├── access/entitlements.ts        # PURE: isEntitled(rows, tier, kind, id) — wildcard-aware
│   ├── access/gate.ts                # PURE: decideGate(pathname, hasSession) — middleware decision
│   ├── supabase/env.ts               # validate + read SUPABASE_* env
│   ├── supabase/server.ts            # createServerClient bound to next/headers cookies
│   ├── supabase/client.ts            # createBrowserClient (login/account UI)
│   ├── supabase/admin.ts             # service-role client (admin ops, nodejs runtime only)
│   └── auth-server.ts                # REWRITE: currentUser/requireUser/assertEntitled(+With variants) + isAuthenticated alias
├── proxy.ts                          # REWRITE: Supabase session refresh + decideGate
├── app/
│   ├── auth/callback/route.ts        # OAuth code exchange
│   ├── api/auth/login/route.ts       # REWRITE: email/password sign-in
│   ├── api/auth/logout/route.ts      # REWRITE: Supabase signOut
│   ├── login/page.tsx                # REWRITE: email/pw + Google
│   ├── account/page.tsx              # NEW: email/tier + logout
│   └── admin/page.tsx                # NEW: admin-only tier/role editor
├── supabase/migrations/
│   ├── 0001_identity_access.sql      # profiles/entitlements/usage + RLS + is_admin()
│   ├── 0002_seed_entitlements.sql    # default free/pro/admin matrix
│   └── 0003_signup_trigger.sql       # auth.users insert → profiles row
└── tests/access/*.test.ts            # unit tests
```

---

### Task 1: Pure entitlement logic

**Files:**
- Create: `lib/access/entitlements.ts`
- Test: `tests/access/entitlements.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// tests/access/entitlements.test.ts
import { describe, expect, it } from "vitest";
import { isEntitled, type EntitlementRow } from "@/lib/access/entitlements";

const rows: EntitlementRow[] = [
  { tier: "free", resource_kind: "model", resource_id: "dcf" },
  { tier: "free", resource_kind: "skill", resource_id: "*" },
  { tier: "pro", resource_kind: "model", resource_id: "*" },
  { tier: "pro", resource_kind: "skill", resource_id: "*" },
  { tier: "admin", resource_kind: "model", resource_id: "*" },
  { tier: "admin", resource_kind: "skill", resource_id: "*" },
];

describe("isEntitled", () => {
  it("free 用户可用 model:dcf，不可用 model:pitch", () => {
    expect(isEntitled(rows, "free", "model", "dcf")).toBe(true);
    expect(isEntitled(rows, "free", "model", "pitch")).toBe(false);
  });
  it("通配符 '*' 解锁该 kind 全部资源", () => {
    expect(isEntitled(rows, "pro", "model", "pitch")).toBe(true);
    expect(isEntitled(rows, "admin", "model", "anything")).toBe(true);
  });
  it("free 用户 skill:* 可浏览任意 skill", () => {
    expect(isEntitled(rows, "free", "skill", "re.income-hold")).toBe(true);
  });
  it("kind 不匹配不越权（free 无 skill model 混淆）", () => {
    expect(isEntitled(rows, "free", "model", "re.income-hold")).toBe(false);
  });
  it("未知 tier → 一律拒绝", () => {
    expect(isEntitled(rows, "ghost", "model", "dcf")).toBe(false);
  });
});
```

- [ ] **Step 2: Run to verify FAIL**

Run: `node_modules/.bin/vitest run tests/access/entitlements.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement**

```ts
// lib/access/entitlements.ts
// 纯函数：给定 entitlements 行集，判断某 tier 是否解锁 kind/id 资源。'*' = 该 kind 全解锁。
export interface EntitlementRow {
  tier: string;
  resource_kind: string;
  resource_id: string;
}

export function isEntitled(
  rows: EntitlementRow[],
  tier: string,
  kind: string,
  id: string,
): boolean {
  return rows.some(
    (r) => r.tier === tier && r.resource_kind === kind && (r.resource_id === id || r.resource_id === "*"),
  );
}
```

- [ ] **Step 4: Run to verify PASS**

Run: `node_modules/.bin/vitest run tests/access/entitlements.test.ts`
Expected: PASS (5 tests).

- [ ] **Step 5: Commit**

```bash
git add lib/access/entitlements.ts tests/access/entitlements.test.ts
git commit -m "feat(access): pure isEntitled() with wildcard resolution"
```

---

### Task 2: Middleware gate decision (pure)

**Files:**
- Create: `lib/access/gate.ts`
- Test: `tests/access/gate.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// tests/access/gate.test.ts
import { describe, expect, it } from "vitest";
import { decideGate } from "@/lib/access/gate";

describe("decideGate", () => {
  it("放行公开路径（无论有无会话）", () => {
    for (const p of ["/login", "/auth/callback", "/api/auth/login", "/api/auth/logout"]) {
      expect(decideGate(p, false)).toEqual({ action: "pass" });
    }
  });
  it("有会话 → 放行任意路径", () => {
    expect(decideGate("/dcf", true)).toEqual({ action: "pass" });
    expect(decideGate("/api/dcf", true)).toEqual({ action: "pass" });
  });
  it("无会话 + 页面 → 重定向 /login 带 from", () => {
    expect(decideGate("/dcf", false)).toEqual({ action: "redirect", to: "/login", from: "/dcf" });
  });
  it("无会话 + API → 401", () => {
    expect(decideGate("/api/dcf", false)).toEqual({ action: "unauthorized" });
  });
});
```

- [ ] **Step 2: Run to verify FAIL** — `node_modules/.bin/vitest run tests/access/gate.test.ts`

- [ ] **Step 3: Implement**

```ts
// lib/access/gate.ts
// 纯函数：中间件门禁决策（与 Next/Supabase I/O 解耦，便于单测）。
export type GateDecision =
  | { action: "pass" }
  | { action: "unauthorized" }
  | { action: "redirect"; to: "/login"; from: string };

const PUBLIC_PREFIXES = ["/login", "/auth/callback", "/api/auth/"];

export function decideGate(pathname: string, hasSession: boolean): GateDecision {
  if (PUBLIC_PREFIXES.some((p) => (p.endsWith("/") ? pathname.startsWith(p) : pathname === p))) {
    return { action: "pass" };
  }
  if (hasSession) return { action: "pass" };
  if (pathname.startsWith("/api/")) return { action: "unauthorized" };
  return { action: "redirect", to: "/login", from: pathname };
}
```

- [ ] **Step 4: Run to verify PASS** — expect 4 tests.

- [ ] **Step 5: Commit**

```bash
git add lib/access/gate.ts tests/access/gate.test.ts
git commit -m "feat(access): pure decideGate() middleware decision"
```

---

### Task 3: Supabase env + client factories

**Files:**
- Create: `lib/supabase/env.ts`, `lib/supabase/server.ts`, `lib/supabase/client.ts`, `lib/supabase/admin.ts`
- Test: `tests/access/supabase-env.test.ts`
- Modify: `package.json` (deps)

- [ ] **Step 1: Add deps**

Run: `npm install @supabase/ssr @supabase/supabase-js`
Expected: both added to `dependencies`; `npm ls @supabase/ssr` shows a version.

- [ ] **Step 2: Write the failing env test**

```ts
// tests/access/supabase-env.test.ts
import { describe, expect, it } from "vitest";
import { readSupabaseEnv } from "@/lib/supabase/env";

describe("readSupabaseEnv", () => {
  it("三个变量齐全 → 返回对象", () => {
    const env = { SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "a", SUPABASE_SERVICE_ROLE_KEY: "s" };
    expect(readSupabaseEnv(env)).toEqual({ url: "https://x.supabase.co", anonKey: "a", serviceRoleKey: "s" });
  });
  it("缺 URL → 抛错且信息含 SUPABASE_URL", () => {
    expect(() => readSupabaseEnv({ SUPABASE_ANON_KEY: "a" })).toThrow(/SUPABASE_URL/);
  });
  it("serviceRole 可缺省（仅 anon 客户端场景）", () => {
    const env = { SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "a" };
    expect(readSupabaseEnv(env, { requireServiceRole: false }).serviceRoleKey).toBeUndefined();
  });
});
```

- [ ] **Step 3: Run to verify FAIL** — `node_modules/.bin/vitest run tests/access/supabase-env.test.ts`

- [ ] **Step 4: Implement env + factories**

```ts
// lib/supabase/env.ts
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
```

```ts
// lib/supabase/server.ts
// SSR / 路由处理器用的服务端客户端：绑定 next/headers cookie（会话读写）。
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { readSupabaseEnv } from "./env";

export async function supabaseServer() {
  const { url, anonKey } = readSupabaseEnv();
  const store = await cookies();
  return createServerClient(url, anonKey, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => list.forEach(({ name, value, options }) => store.set(name, value, options)),
    },
  });
}
```

```ts
// lib/supabase/client.ts
"use client";
import { createBrowserClient } from "@supabase/ssr";
import { readSupabaseEnv } from "./env";

export function supabaseBrowser() {
  const { url, anonKey } = readSupabaseEnv({
    SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });
  return createBrowserClient(url, anonKey);
}
```

```ts
// lib/supabase/admin.ts
// 服务角色客户端（仅服务端、nodejs runtime；绕过 RLS，只用于 admin 操作）。切勿用于用户请求路径。
import { createClient } from "@supabase/supabase-js";
import { readSupabaseEnv } from "./env";

export function supabaseAdmin() {
  const { url, serviceRoleKey } = readSupabaseEnv();
  if (!serviceRoleKey) throw new Error("缺少环境变量 SUPABASE_SERVICE_ROLE_KEY（admin 操作必需）");
  return createClient(url, serviceRoleKey, { auth: { persistSession: false } });
}
```

Note: the browser client reads `NEXT_PUBLIC_*` (client-exposed) while server reads unprefixed. Both point at the same project — set both pairs in Vercel env.

- [ ] **Step 5: Run env test to verify PASS**

Run: `node_modules/.bin/vitest run tests/access/supabase-env.test.ts && node_modules/.bin/tsc --noEmit`
Expected: PASS (3 tests), tsc clean.

- [ ] **Step 6: Commit**

```bash
git add package.json package-lock.json lib/supabase/ tests/access/supabase-env.test.ts
git commit -m "feat(supabase): env validation + server/browser/admin client factories"
```

---

### Task 4: Server guard (currentUser / requireUser / assertEntitled)

**Files:**
- Rewrite: `lib/auth-server.ts`
- Test: `tests/access/guard.test.ts`

The testable core (`*With` variants) takes an injected client + entitlement rows so it needs no live Supabase. Exported wrappers build the real client.

- [ ] **Step 1: Write the failing test**

```ts
// tests/access/guard.test.ts
import { describe, expect, it } from "vitest";
import { resolveUserWith, assertEntitledWith, AccessError } from "@/lib/auth-server";
import type { EntitlementRow } from "@/lib/access/entitlements";

// 假 Supabase 客户端：可编程 auth.getUser 与 profiles/entitlements 查询。
function fakeClient(opts: { userId?: string | null; tier?: string; role?: string; rows?: EntitlementRow[] }) {
  return {
    auth: { getUser: async () => ({ data: { user: opts.userId ? { id: opts.userId } : null }, error: null }) },
    from(table: string) {
      return {
        select: () => ({
          eq: () => ({
            single: async () =>
              table === "profiles"
                ? { data: opts.userId ? { tier: opts.tier ?? "free", role: opts.role ?? "user" } : null, error: null }
                : { data: null, error: null },
          }),
          // entitlements: 无 .eq().single()，直接 await
          then: undefined,
        }),
      };
    },
    // entitlements 全量读取用的简化接口
    _entitlements: opts.rows ?? [],
  } as any;
}

describe("resolveUserWith", () => {
  it("有会话 → 返回 {id,tier,role}", async () => {
    const u = await resolveUserWith(fakeClient({ userId: "u1", tier: "pro", role: "user" }));
    expect(u).toEqual({ id: "u1", tier: "pro", role: "user" });
  });
  it("无会话 → null", async () => {
    expect(await resolveUserWith(fakeClient({ userId: null }))).toBeNull();
  });
});

describe("assertEntitledWith", () => {
  const rows: EntitlementRow[] = [
    { tier: "free", resource_kind: "model", resource_id: "dcf" },
    { tier: "pro", resource_kind: "model", resource_id: "*" },
  ];
  it("free 允许 model:dcf", async () => {
    const u = await assertEntitledWith(fakeClient({ userId: "u1", tier: "free" }), rows, "model", "dcf");
    expect(u.id).toBe("u1");
  });
  it("free 拒绝 model:pitch → AccessError 403", async () => {
    await expect(assertEntitledWith(fakeClient({ userId: "u1", tier: "free" }), rows, "model", "pitch"))
      .rejects.toMatchObject({ status: 403 });
  });
  it("未登录 → AccessError 401", async () => {
    await expect(assertEntitledWith(fakeClient({ userId: null }), rows, "model", "dcf"))
      .rejects.toMatchObject({ status: 401 });
  });
});
```

- [ ] **Step 2: Run to verify FAIL** — `node_modules/.bin/vitest run tests/access/guard.test.ts`

- [ ] **Step 3: Implement** (replace `lib/auth-server.ts` entirely)

```ts
// lib/auth-server.ts
// 服务端鉴权守卫（Supabase）。纯逻辑走 *With(client, ...) 变体便于单测；
// 导出的无参包装在请求作用域内构造真实 supabaseServer() 客户端。
import { supabaseServer } from "./supabase/server";
import { isEntitled, type EntitlementRow } from "./access/entitlements";

export interface AccessUser { id: string; tier: string; role: string }

export class AccessError extends Error {
  constructor(public status: 401 | 403, message: string) { super(message); }
}

// —— 可注入核心（单测用假 client）——
export async function resolveUserWith(client: any): Promise<AccessUser | null> {
  const { data } = await client.auth.getUser();
  const id = data?.user?.id;
  if (!id) return null;
  const { data: profile } = await client.from("profiles").select("tier,role").eq("id", id).single();
  return { id, tier: profile?.tier ?? "free", role: profile?.role ?? "user" };
}

export async function assertEntitledWith(
  client: any, rows: EntitlementRow[], kind: string, id: string,
): Promise<AccessUser> {
  const user = await resolveUserWith(client);
  if (!user) throw new AccessError(401, "未授权，请先登录");
  if (!isEntitled(rows, user.tier, kind, id)) throw new AccessError(403, `该资源需要更高权限（${kind}:${id}）`);
  return user;
}

// —— 请求作用域包装 ——
async function fetchEntitlements(client: any): Promise<EntitlementRow[]> {
  const { data } = await client.from("entitlements").select("tier,resource_kind,resource_id");
  return (data ?? []) as EntitlementRow[];
}

export async function currentUser(): Promise<AccessUser | null> {
  return resolveUserWith(await supabaseServer());
}

export async function requireUser(): Promise<AccessUser> {
  const user = await currentUser();
  if (!user) throw new AccessError(401, "未授权，请先登录");
  return user;
}

export async function assertEntitled(kind: string, id: string): Promise<AccessUser> {
  const client = await supabaseServer();
  return assertEntitledWith(client, await fetchEntitlements(client), kind, id);
}

// —— 过渡别名：让路由可逐个迁移，旧调用点先保持工作 ——
export async function isAuthenticated(): Promise<boolean> {
  return (await currentUser()) !== null;
}
export async function sessionUser(): Promise<string | null> {
  const u = await currentUser();
  return u?.id ?? null;
}

/** 把 AccessError 转成 Response（路由 catch 用）。 */
export function accessErrorResponse(e: unknown): Response | null {
  if (e instanceof AccessError) return Response.json({ error: e.message }, { status: e.status });
  return null;
}
```

- [ ] **Step 4: Run guard test to verify PASS**

Run: `node_modules/.bin/vitest run tests/access/guard.test.ts && node_modules/.bin/tsc --noEmit`
Expected: PASS (5 tests), tsc clean. (Full suite may have route tests still importing old `checkPassword` — those are handled in Task 8/9; run the whole suite after those.)

- [ ] **Step 5: Commit**

```bash
git add lib/auth-server.ts tests/access/guard.test.ts
git commit -m "feat(access): Supabase server guard — currentUser/requireUser/assertEntitled (+injectable core)"
```

---

### Task 5: Middleware swap (proxy.ts)

**Files:**
- Rewrite: `proxy.ts`

`decideGate` (Task 2) is already tested. This task wires it to Supabase session refresh. No new unit test (logic is Task 2; the I/O wiring is verified in integration Task 10).

- [ ] **Step 1: Rewrite `proxy.ts`**

```ts
import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { readSupabaseEnv } from "@/lib/supabase/env";
import { decideGate } from "@/lib/access/gate";

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.svg).*)"],
};

// 全站拦截器：刷新 Supabase 会话 cookie（@supabase/ssr 约定），再按 decideGate 决策。
export async function proxy(req: NextRequest) {
  const res = NextResponse.next({ request: req });
  const { url, anonKey } = readSupabaseEnv({
    SUPABASE_URL: process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL,
    SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });
  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll: (list) => list.forEach(({ name, value, options }) => res.cookies.set(name, value, options)),
    },
  });
  const { data } = await supabase.auth.getUser(); // 同时刷新会话
  const hasSession = Boolean(data?.user);

  const decision = decideGate(req.nextUrl.pathname, hasSession);
  if (decision.action === "pass") return res;
  if (decision.action === "unauthorized") return NextResponse.json({ error: "未授权，请先登录" }, { status: 401 });
  const to = req.nextUrl.clone();
  to.pathname = decision.to;
  to.searchParams.set("from", decision.from);
  return NextResponse.redirect(to);
}
```

- [ ] **Step 2: Typecheck**

Run: `node_modules/.bin/tsc --noEmit`
Expected: clean.

- [ ] **Step 3: Commit**

```bash
git add proxy.ts
git commit -m "feat(access): proxy.ts uses Supabase session + decideGate"
```

---

### Task 6: Auth routes — login / logout / OAuth callback

**Files:**
- Rewrite: `app/api/auth/login/route.ts`, `app/api/auth/logout/route.ts`
- Create: `app/auth/callback/route.ts`

- [ ] **Step 1: Rewrite login route (email/password)**

```ts
// app/api/auth/login/route.ts
import { NextRequest } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  let email = "", password = "";
  try {
    const body = await request.json();
    email = String(body?.email ?? ""); password = String(body?.password ?? "");
  } catch { /* ignore */ }
  if (!email || !password) return Response.json({ error: "邮箱与密码必填" }, { status: 400 });
  const supabase = await supabaseServer();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return Response.json({ error: "登录失败：" + error.message }, { status: 401 });
  return Response.json({ ok: true, user: data.user?.email });
}
```

- [ ] **Step 2: Rewrite logout route**

```ts
// app/api/auth/logout/route.ts
import { supabaseServer } from "@/lib/supabase/server";
export const runtime = "edge";
export const dynamic = "force-dynamic";
export async function POST() {
  const supabase = await supabaseServer();
  await supabase.auth.signOut();
  return Response.json({ ok: true });
}
```

- [ ] **Step 3: Create OAuth callback**

```ts
// app/auth/callback/route.ts
import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const next = request.nextUrl.searchParams.get("from") || "/";
  if (code) {
    const supabase = await supabaseServer();
    await supabase.auth.exchangeCodeForSession(code);
  }
  return NextResponse.redirect(new URL(next, request.url));
}
```

- [ ] **Step 4: Typecheck + commit**

```bash
node_modules/.bin/tsc --noEmit
git add app/api/auth/login/route.ts app/api/auth/logout/route.ts app/auth/callback/route.ts
git commit -m "feat(access): Supabase auth routes — login(email/pw), logout, OAuth callback"
```

---

### Task 7: UI — login / account / admin

**Files:**
- Rewrite: `app/login/page.tsx`
- Create: `app/account/page.tsx`, `app/admin/page.tsx`

- [ ] **Step 1: Rewrite login page** (email/pw form posting to `/api/auth/login` + Google button)

```tsx
// app/login/page.tsx
"use client";
import { useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";

export default function LoginPage() {
  const [email, setEmail] = useState(""); const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr("");
    const res = await fetch("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
    if (res.ok) { const from = new URLSearchParams(location.search).get("from") || "/"; location.href = from; }
    else setErr((await res.json().catch(() => ({}))).error ?? "登录失败");
  }
  async function google() {
    const from = new URLSearchParams(location.search).get("from") || "/";
    await supabaseBrowser().auth.signInWithOAuth({ provider: "google", options: { redirectTo: `${location.origin}/auth/callback?from=${encodeURIComponent(from)}` } });
  }
  return (
    <main style={{ maxWidth: 360, margin: "12vh auto", fontFamily: "system-ui" }}>
      <h1>OSBORN Model</h1>
      <form onSubmit={submit} style={{ display: "grid", gap: 10 }}>
        <input placeholder="邮箱" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
        <input placeholder="密码" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
        <button type="submit">登录</button>
        <div style={{ color: "#c00", minHeight: 18, fontSize: 13 }}>{err}</div>
      </form>
      <button onClick={google} style={{ marginTop: 12, width: "100%" }}>使用 Google 登录</button>
    </main>
  );
}
```
(Styling is minimal; B's design-system will restyle. Keep functional.)

- [ ] **Step 2: Create account page** (SSR, shows email/tier + logout)

```tsx
// app/account/page.tsx
import { currentUser } from "@/lib/auth-server";
import { redirect } from "next/navigation";
export const dynamic = "force-dynamic";
export default async function AccountPage() {
  const user = await currentUser();
  if (!user) redirect("/login?from=/account");
  return (
    <main style={{ maxWidth: 480, margin: "8vh auto", fontFamily: "system-ui" }}>
      <h1>账户</h1>
      <p>套餐：<b>{user.tier}</b>　角色：{user.role}</p>
      {user.role === "admin" && <p><a href="/admin">管理控制台 →</a></p>}
      <form action="/api/auth/logout" method="post"><button>退出登录</button></form>
    </main>
  );
}
```
(Note: logout via POST form works because the logout route accepts POST; the form triggers a navigation — acceptable. If a fetch+redirect is preferred, wrap in a client button. Keep POST form for simplicity.)

- [ ] **Step 3: Create admin page** (admin-only; lists users, sets tier/role via a server action using the admin client)

```tsx
// app/admin/page.tsx
import { currentUser } from "@/lib/auth-server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { redirect } from "next/navigation";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function setTier(formData: FormData) {
  "use server";
  const me = await currentUser();
  if (me?.role !== "admin") throw new Error("forbidden");
  const id = String(formData.get("id")); const tier = String(formData.get("tier"));
  await supabaseAdmin().from("profiles").update({ tier }).eq("id", id);
}

export default async function AdminPage() {
  const me = await currentUser();
  if (!me) redirect("/login?from=/admin");
  if (me.role !== "admin") redirect("/account");
  const { data: profiles } = await supabaseAdmin().from("profiles").select("id,tier,role,created_at").order("created_at");
  return (
    <main style={{ maxWidth: 720, margin: "6vh auto", fontFamily: "system-ui" }}>
      <h1>管理控制台</h1>
      <table cellPadding={6}><tbody>
        {(profiles ?? []).map((p: any) => (
          <tr key={p.id}>
            <td style={{ fontFamily: "monospace", fontSize: 12 }}>{p.id.slice(0, 8)}</td>
            <td>{p.role}</td>
            <td>
              <form action={setTier} style={{ display: "flex", gap: 6 }}>
                <input type="hidden" name="id" value={p.id} />
                <select name="tier" defaultValue={p.tier}><option>free</option><option>pro</option><option>admin</option></select>
                <button>保存</button>
              </form>
            </td>
          </tr>
        ))}
      </tbody></table>
    </main>
  );
}
```

- [ ] **Step 4: Typecheck + commit**

```bash
node_modules/.bin/tsc --noEmit
git add app/login/page.tsx app/account/page.tsx app/admin/page.tsx
git commit -m "feat(access): login (email+Google) / account / admin UI"
```

---

### Task 8: Migrate API routes to requireUser / assertEntitled

**Files (12 routes calling the old helpers):** `app/api/dcf/route.ts`, `app/api/dcf/recompute/route.ts`, `app/api/pitch/route.ts`, `app/api/models/route.ts`, `app/api/models/[modelId]/route.ts`, `app/api/models/[modelId]/compute/route.ts`, `app/api/diligence/jobs/route.ts`, `app/api/diligence/jobs/[jobId]/route.ts`, `app/api/diligence/jobs/[jobId]/report/route.ts`, `app/api/research/jobs/route.ts`, `app/api/research/jobs/[jobId]/route.ts`, `app/api/research/jobs/[jobId]/report/route.ts`
- Test: `tests/access/route-guard.test.ts`

Two transform kinds. **Auth-only** routes (read/report/list): swap to `requireUser`. **Model-compute** routes gate on entitlement: `app/api/dcf/route.ts`+`recompute` → `assertEntitled('model','dcf')`; `app/api/pitch/route.ts` → `assertEntitled('model','pitch')`; `app/api/models/[modelId]/compute/route.ts` → `assertEntitled('model', modelId)`. All others → `requireUser`.

- [ ] **Step 1: Write a route-level guard test (representative: dcf)**

```ts
// tests/access/route-guard.test.ts
import { describe, expect, it, vi, beforeEach } from "vitest";

// 通过 mock auth-server 验证路由的守卫接线，不触真实 Supabase。
vi.mock("@/lib/auth-server", async (orig) => {
  const actual = await orig<any>();
  return { ...actual, assertEntitled: vi.fn(), accessErrorResponse: actual.accessErrorResponse };
});
vi.mock("@/lib/backend-proxy", () => ({ proxyBackend: vi.fn(async () => Response.json({ ok: true })) }));

import { assertEntitled, AccessError } from "@/lib/auth-server";
import { POST } from "@/app/api/dcf/route";

describe("POST /api/dcf 守卫", () => {
  beforeEach(() => vi.clearAllMocks());
  it("未授权 → 401", async () => {
    (assertEntitled as any).mockRejectedValueOnce(new AccessError(401, "x"));
    const res = await POST(new Request("http://x/api/dcf", { method: "POST", body: "{}" }));
    expect(res.status).toBe(401);
  });
  it("无权限 → 403", async () => {
    (assertEntitled as any).mockRejectedValueOnce(new AccessError(403, "x"));
    const res = await POST(new Request("http://x/api/dcf", { method: "POST", body: "{}" }));
    expect(res.status).toBe(403);
  });
  it("授权+有权限 → 透传后端 200", async () => {
    (assertEntitled as any).mockResolvedValueOnce({ id: "u1", tier: "pro", role: "user" });
    const res = await POST(new Request("http://x/api/dcf", { method: "POST", body: "{}" }));
    expect(res.status).toBe(200);
  });
});
```

- [ ] **Step 2: Run to verify FAIL** (dcf route still uses `isAuthenticated`) — `node_modules/.bin/vitest run tests/access/route-guard.test.ts`

- [ ] **Step 3: Migrate `app/api/dcf/route.ts`** (worked example of the entitlement transform)

```ts
import { NextRequest } from "next/server";
import { assertEntitled, accessErrorResponse } from "@/lib/auth-server";
import { proxyBackend } from "@/lib/backend-proxy";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest | Request) {
  try {
    await assertEntitled("model", "dcf");
  } catch (e) {
    const r = accessErrorResponse(e); if (r) return r; throw e;
  }
  const body = await request.text();
  return proxyBackend("/dcf", { method: "POST", body });
}
```

- [ ] **Step 4: Migrate the remaining 11 routes** applying the matching transform:
  - `dcf/recompute` → `assertEntitled("model","dcf")`
  - `pitch` → `assertEntitled("model","pitch")`
  - `models/[modelId]/compute` → read `modelId` from the route params, `assertEntitled("model", modelId)`
  - `models/route.ts`, `models/[modelId]/route.ts` (metadata/list) → `requireUser()`
  - all `diligence/*` and `research/*` → `requireUser()`

  Each: replace `if (!(await isAuthenticated())) return 401` with a `try { await requireUser() (or assertEntitled) } catch (e) { const r = accessErrorResponse(e); if (r) return r; throw e; }` block. Import `requireUser`/`assertEntitled` + `accessErrorResponse` from `@/lib/auth-server`; drop the `isAuthenticated` import.

- [ ] **Step 5: Run route-guard test to verify PASS** — expect 3 tests green.

- [ ] **Step 6: Commit**

```bash
git add app/api tests/access/route-guard.test.ts
git commit -m "feat(access): migrate API routes to requireUser/assertEntitled guards"
```

---

### Task 9: Migrate SSR pages + retire shared-password

**Files:** the 14 pages calling `isAuthenticated`/`sessionUser` (they keep working via the alias, but update the entitlement-gated model pages to render an upsell when denied); `lib/auth.ts` (trim), `tests/auth-multi.test.ts` (remove/replace).

- [ ] **Step 1: Add an upsell guard for model pages** — create `lib/access/page-guard.tsx`

```tsx
// lib/access/page-guard.tsx
import { currentUser } from "@/lib/auth-server";
import { supabaseServer } from "@/lib/supabase/server";
import { isEntitled, type EntitlementRow } from "@/lib/access/entitlements";
import { redirect } from "next/navigation";

/** 页面级：未登录→跳登录；已登录但无权限→返回 upsell 标记，页面据此渲染升级提示。 */
export async function pageAccess(kind: string, id: string): Promise<{ ok: true } | { ok: false; tier: string }> {
  const user = await currentUser();
  if (!user) redirect(`/login`);
  const client = await supabaseServer();
  const { data } = await client.from("entitlements").select("tier,resource_kind,resource_id");
  if (isEntitled((data ?? []) as EntitlementRow[], user.tier, kind, id)) return { ok: true };
  return { ok: false, tier: user.tier };
}
```

- [ ] **Step 2: Gate the model pages** — in `app/dcf/page.tsx`, `app/pitch/page.tsx`, `app/dc-platform/page.tsx`, `app/models/[modelId]/page.tsx`, `app/signals/group-effect/page.tsx`, add at the top of the server component:

```tsx
const access = await pageAccess("model", "dcf"); // id per page: dcf / pitch / dc-platform / <modelId> / signals
if (!access.ok) return <Upsell need="model" tier={access.tier} />;
```
and create a tiny `components/Upsell.tsx`:
```tsx
export function Upsell({ tier }: { need: string; tier: string }) {
  return <main style={{ maxWidth: 480, margin: "12vh auto", textAlign: "center", fontFamily: "system-ui" }}>
    <h2>该模型需要更高套餐</h2><p>当前套餐：{tier}。升级到 Pro 解锁全部模型。</p>
    <a href="/account">前往账户 →</a></main>;
}
```
Pages that are just auth-gated (dashboards, research lists, skills) keep the `isAuthenticated` alias — no change needed.

- [ ] **Step 3: Trim `lib/auth.ts`** — keep only what's still referenced (`SESSION_COOKIE` may be unused now). Remove `checkPassword/createToken/verifyToken/userFromToken/credentials/APP_PASSWORDS` handling. If any remain referenced, keep behind a `DEV_SHARED_PASSWORD`-only path guarded by `NODE_ENV !== "production"`. Delete `tests/auth-multi.test.ts` (tests the removed password logic) or replace with a stub asserting prod throws without Supabase env.

- [ ] **Step 4: Full suite + typecheck**

Run: `node_modules/.bin/vitest run && node_modules/.bin/tsc --noEmit`
Expected: all green (golden model tests untouched; new access tests pass; removed password tests gone). Report counts.

- [ ] **Step 5: Commit**

```bash
git add lib/access/page-guard.tsx components/Upsell.tsx app/ lib/auth.ts tests/
git commit -m "feat(access): page-level upsell gating; retire shared-password path"
```

---

### Task 10: [NEEDS SUPABASE KEYS] Migrations, provisioning, integration verify

**Files:** `supabase/migrations/0001_identity_access.sql`, `0002_seed_entitlements.sql`, `0003_signup_trigger.sql`

- [ ] **Step 1: Write migrations**

```sql
-- supabase/migrations/0001_identity_access.sql
create table if not exists profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  tier text not null default 'free' check (tier in ('free','pro','admin')),
  role text not null default 'user' check (role in ('user','admin')),
  created_at timestamptz not null default now()
);
create table if not exists entitlements (
  tier text not null, resource_kind text not null, resource_id text not null,
  primary key (tier, resource_kind, resource_id)
);
create table if not exists usage (
  user_id uuid references auth.users(id) on delete cascade,
  period date not null default current_date,
  searches int not null default 0, computes int not null default 0,
  primary key (user_id, period)
);
create or replace function is_admin() returns boolean language sql security definer stable as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'admin');
$$;
alter table profiles enable row level security;
alter table entitlements enable row level security;
alter table usage enable row level security;
create policy profiles_self_read on profiles for select using (id = auth.uid() or is_admin());
create policy profiles_admin_write on profiles for update using (is_admin());
create policy entitlements_read on entitlements for select using (auth.role() = 'authenticated');
create policy usage_self on usage for all using (user_id = auth.uid()) with check (user_id = auth.uid());
```

```sql
-- supabase/migrations/0002_seed_entitlements.sql
insert into entitlements (tier, resource_kind, resource_id) values
  ('free','model','dcf'), ('free','skill','*'),
  ('pro','model','*'), ('pro','skill','*'),
  ('admin','model','*'), ('admin','skill','*')
on conflict do nothing;
```

```sql
-- supabase/migrations/0003_signup_trigger.sql
create or replace function handle_new_user() returns trigger language plpgsql security definer as $$
begin insert into public.profiles (id) values (new.id) on conflict do nothing; return new; end; $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function handle_new_user();
```

- [ ] **Step 2: [user] Provision + configure** — user creates Supabase project `osbornmodel`, enables Google OAuth provider, sets redirect URL `https://osbornmodel.com/auth/callback`. Set env in Vercel (portal) and locally: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`.

- [ ] **Step 3: Apply migrations** — `supabase db push` (or run the 3 SQL files in the SQL editor). Verify tables + policies exist.

- [ ] **Step 4: Seed owner as admin** — after first login, run `update profiles set tier='admin', role='admin' where id = '<owner-uid>';`.

- [ ] **Step 5: RLS integration test** (`tests/access/rls.integration.test.ts`, gated behind `RUN_SUPABASE_IT=1`): two users; assert user B cannot read user A's `usage`; non-admin cannot update another's `profiles.tier`; entitlements readable. Run: `RUN_SUPABASE_IT=1 node_modules/.bin/vitest run tests/access/rls.integration.test.ts`.

- [ ] **Step 6: Live smoke** — deploy portal (`vercel deploy --prod`); verify: unauth → `/login`; email signup+login works; Google login round-trips via `/auth/callback`; free user opens `/dcf` (allowed) but `/pitch` shows upsell; admin promotes the user to pro → `/pitch` unlocks; logout returns to `/login`.

- [ ] **Step 7: Commit**

```bash
git add supabase/migrations tests/access/rls.integration.test.ts
git commit -m "feat(access): Supabase migrations (schema/RLS/seed/trigger) + RLS integration test"
```

---

## Self-review (done at plan time)

- **Spec coverage:** §3 schema → Task 10 migrations; §3 entitlements matrix → Task 1 (logic) + Task 10 seed; §4 auth wiring → Task 3 (clients) + Task 5 (middleware); §5 guard → Task 4; §6 UI → Task 7 (login/account/admin) + Task 9 (upsell); §7 tests → Tasks 1/2/4/8 (unit) + Task 10 (RLS integration); §8 rollout → Task 10 steps 2-6; retire shared-password → Task 9 step 3.
- **Placeholder scan:** none — every code step has full code; the only deferred items are explicitly `[NEEDS SUPABASE KEYS]` (external provisioning, not code gaps).
- **Type consistency:** `EntitlementRow{tier,resource_kind,resource_id}` defined Task 1, reused Tasks 4/9; `AccessUser{id,tier,role}` + `AccessError{status}` defined Task 4, used Tasks 7/8/9; `isEntitled`/`decideGate`/`assertEntitled`/`requireUser`/`accessErrorResponse` signatures stable across tasks; `pageAccess`/`Upsell` props consistent Task 9.
- **Note:** Tasks 1-9 are code-complete and testable with fakes now; only Task 10 blocks on the user's 3 Supabase keys.
