// 复审修复：/models/blth-dcf 真实路由页面守卫回归测试。
// 不 mock @/lib/access/page-guard 与 @/lib/access/authz —— 页面真实调用
// pageModelAccess("blth-dcf") → resolveModelAccess（MODEL_AUTHZ Skill-first），
// 仅以假 Supabase 会话注入 grant。覆盖：skill-only allow 进入页面、直接
// model grant 兼容、skill deny 压过 model allow、无关 Skill 拒绝、
// 无 tier/通配符捷径、未登录 redirect、无权限渲染 Upsell。

import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactElement } from "react";

vi.mock("@/lib/supabase/server", () => ({ supabaseServer: vi.fn() }));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => { throw new Error("notFound"); }),
  redirect: vi.fn((to: string) => { throw new Error(`REDIRECT:${to}`); }),
  useSearchParams: () => null,
}));
// ModelShell 是 async server component（内部 await currentUser），静态渲染
// 改为同步透传，只测本页面的守卫与组装逻辑。
vi.mock("@/components/shell/ModelShell", () => ({
  ModelShell: (props: { children: React.ReactNode }) => <div>{props.children}</div>,
}));

import Page from "@/app/models/blth-dcf/page";
import { supabaseServer } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import type { AccessGrant } from "@/lib/access/authz";

// 与 valuation-landing-guard.test.ts 同构的假 Supabase 客户端：
// currentUser 走 auth.getUser + profiles；fetchAccessContext 直接 await
// select(cols) 返回 grant/membership 数据集。
function fakeClientWithContext(grants: AccessGrant[]) {
  const rows = (table: string) =>
    table === "access_grants"
      ? grants.map((g) => ({
          subject_user_id: g.subjectUserId ?? null,
          resource_kind: g.resourceKind,
          resource_id: g.resourceId,
          effect: g.effect,
          expiry: g.expiry ?? null,
        }))
      : [];
  return {
    auth: { getUser: async () => ({ data: { user: { id: "u1" } }, error: null }) },
    from(table: string) {
      if (table === "profiles") {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({ data: { tier: "free", role: "owner", status: "active" }, error: null }),
            }),
          }),
        };
      }
      return {
        select: async () => ({ data: rows(table), error: null }),
      };
    },
  } as any;
}

function withGrants(grants: AccessGrant[]) {
  vi.mocked(supabaseServer).mockImplementation(async () => fakeClientWithContext(grants) as never);
}

async function renderPage(): Promise<string> {
  const element = (await Page()) as ReactElement;
  return renderToStaticMarkup(element);
}

const SKILL = (id: string, effect: "allow" | "deny" = "allow"): AccessGrant =>
  ({ resourceKind: "skill", resourceId: id, effect });
const MODEL = (id: string, effect: "allow" | "deny" = "allow"): AccessGrant =>
  ({ resourceKind: "model", resourceId: id, effect });

describe("/models/blth-dcf 真实页面守卫（pageModelAccess → resolveModelAccess）", () => {
  it("未登录 → redirect /login（保留登录重定向语义）", async () => {
    vi.mocked(supabaseServer).mockImplementation(async () => ({
      auth: { getUser: async () => ({ data: { user: null }, error: null }) },
      from: () => { throw new Error("unreachable"); },
    }) as never);
    await expect(renderPage()).rejects.toThrow("REDIRECT:/login");
    expect(redirect).toHaveBeenCalledWith("/login");
  });

  it("skill-only allow（skill/equity.blth-dcf）进入页面：渲染工作台而非 Upsell", async () => {
    withGrants([SKILL("equity.blth-dcf")]);
    const html = await renderPage();
    expect(html).toContain("百利天恒 综合 DCF 估值");
    expect(html).not.toContain("该模型需要更高套餐");
  });

  it("直接 model/blth-dcf allow 仍进入页面（兼容既有 model grant）", async () => {
    withGrants([MODEL("blth-dcf")]);
    const html = await renderPage();
    expect(html).toContain("百利天恒 综合 DCF 估值");
    expect(html).not.toContain("该模型需要更高套餐");
  });

  it("skill deny 压过 model allow（deny 优先）→ Upsell", async () => {
    withGrants([
      MODEL("blth-dcf", "allow"),
      SKILL("equity.blth-dcf", "deny"),
    ]);
    const html = await renderPage();
    expect(html).toContain("该模型需要更高套餐");
    expect(html).toContain("当前套餐：free");
    expect(html).not.toContain("百利天恒 综合 DCF 估值");
  });

  it("无关 Skill allow 不能进入 BLTH 页面（grant 不串联）→ Upsell", async () => {
    withGrants([
      SKILL("equity.cxmt-double-band"),
      SKILL("equity.valuation-model-core"),
      SKILL("investment.buffett-system-flow"),
    ]);
    const html = await renderPage();
    expect(html).toContain("该模型需要更高套餐");
    expect(html).not.toContain("百利天恒 综合 DCF 估值");
  });

  it("无任何 grant（默认拒绝）→ Upsell", async () => {
    withGrants([]);
    const html = await renderPage();
    expect(html).toContain("该模型需要更高套餐");
  });

  it("无 tier/通配符捷径：高 tier profile 与 resource_id=* 均不进入页面", async () => {
    // tier=pro 仍无 grant → 拒绝（tier 判定已退役，不构成捷径）。
    vi.mocked(supabaseServer).mockImplementation(async () => {
      const client = fakeClientWithContext([]);
      return {
        ...client,
        from(table: string) {
          if (table === "profiles") {
            return {
              select: () => ({
                eq: () => ({
                  single: async () => ({ data: { tier: "pro", role: "owner", status: "active" }, error: null }),
                }),
              }),
            };
          }
          return client.from(table);
        },
      } as any;
    });
    let html = await renderPage();
    expect(html).toContain("该模型需要更高套餐");
    expect(html).toContain("当前套餐：pro");

    // 通配符 resource_id "*" 只字面匹配名为 "*" 的资源，不解锁 model kind。
    withGrants([MODEL("*"), SKILL("*")]);
    html = await renderPage();
    expect(html).toContain("该模型需要更高套餐");
    expect(html).not.toContain("百利天恒 综合 DCF 估值");
  });
});
