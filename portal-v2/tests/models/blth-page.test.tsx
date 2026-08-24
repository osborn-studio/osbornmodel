// WP-2A：/models/blth-dcf 路由测试。
// 静态段优先于 /models/[modelId]：URL 不变，页面由专属 workbench 渲染；
// 权限失败仍走 Upsell（授权语义不变）。

import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactElement } from "react";

vi.mock("@/lib/access/page-guard", () => ({
  pageAccess: vi.fn(async () => ({ ok: true, tier: "pro" })),
  pageModelAccess: vi.fn(async () => ({ ok: true, tier: "pro" })),
}));
vi.mock("next/navigation", () => ({ notFound: vi.fn(() => { throw new Error("notFound"); }), useSearchParams: () => null }));
// ModelShell 是 async server component（内部 await currentUser），静态渲染改为同步透传，
// 只测本页面的组装逻辑。
vi.mock("@/components/shell/ModelShell", () => ({
  ModelShell: (props: { children: React.ReactNode }) => <div>{props.children}</div>,
}));
vi.mock("@/lib/auth-server", async (o) => {
  const a = await o<any>();
  return {
    ...a,
    currentUser: vi.fn(async () => ({ id: "u1", tier: "pro", role: "user" })),
    assertEntitled: vi.fn(async () => ({ id: "u1", tier: "pro", role: "user" })),
  };
});

import Page from "@/app/models/blth-dcf/page";

async function renderPage(): Promise<string> {
  const element = (await Page()) as ReactElement;
  return renderToStaticMarkup(element);
}

describe("/models/blth-dcf 页面", () => {
  it("授权通过时渲染共享外壳与审计工作台（保留通用表单/结果区）", async () => {
    const html = await renderPage();
    expect(html).toContain("equity.blth-dcf");
    expect(html).toContain("百利天恒 综合 DCF 估值");
    expect(html).toContain("Skill 版本");
    // 通用 workbench 输入分组仍在（功能不丢）
    expect(html).toContain("DCF 假设");
  });

  it("服务端不向浏览器 bundle 泄漏 compute 函数（仅元数据）", async () => {
    const html = await renderPage();
    expect(html).not.toContain("computeBlthDcf");
    expect(html).not.toContain("function core(");
  });
});
