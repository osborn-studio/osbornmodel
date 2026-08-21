// WP-2F 路由访问契约测试：/playground/buffett-system-flow 页面。
// pageAccess("skill", "investment.buffett-system-flow") 语义：
// 未登录 → 服务端 redirect("/login")；已登录无权限 → Upsell；
// 有权限且开关开启 → 渲染 workbench（含三条 registry 驱动的下游映射）。
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactElement } from "react";

type AccessResult = { ok: true } | { ok: false; tier: string };
const pageAccessMock = vi.fn<(...args: unknown[]) => Promise<AccessResult>>();
let capturedAccessArgs: unknown[] = [];

vi.mock("@/lib/access/page-guard", () => ({
  pageAccess: (...args: unknown[]) => {
    capturedAccessArgs = args;
    return pageAccessMock(...args);
  },
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
  notFound: () => {
    throw new Error("notFound");
  },
}));

import Page from "@/app/playground/buffett-system-flow/page";

async function renderPage(): Promise<string> {
  const element = (await Page()) as ReactElement;
  return renderToStaticMarkup(element);
}

beforeEach(() => {
  pageAccessMock.mockReset();
  process.env.BUFFETT_WORKFLOW_ENABLED = "true";
});

describe("/playground/buffett-system-flow 路由契约", () => {
  it("未登录：pageAccess 内部触发 redirect('/login')（mock 下 pageAccess 直接抛出跳转语义）", async () => {
    pageAccessMock.mockImplementation(async () => {
      throw new Error("REDIRECT:/login");
    });
    await expect(renderPage()).rejects.toThrow("REDIRECT:/login");
  });

  it("已登录无权限：渲染 Upsell（升级提示，不渲染工作台）", async () => {
    pageAccessMock.mockResolvedValue({ ok: false, tier: "free" });
    const html = await renderPage();
    expect(html).toContain("该模型需要更高套餐");
    expect(html).not.toContain("Buffett 工作流推演台");
  });

  it("有权限且开关开启：以 pageAccess('skill', 'investment.buffett-system-flow') 守卫并渲染共享外壳与三条下游映射", async () => {
    pageAccessMock.mockResolvedValue({ ok: true });
    const html = await renderPage();
    expect(capturedAccessArgs).toEqual(["skill", "investment.buffett-system-flow"]);
    expect(html).toContain("investment.buffett-system-flow");
    expect(html).toContain("Buffett 工作流推演台");
    // 下游映射（registry 驱动的三条移交链接）由 contract/workbench 测试覆盖；
    // 页面测试断言其仍为服务端组件：不泄漏任何 compute/内核符号
    expect(html).not.toContain("function core(");
  });

  it("开关关闭（fail-closed）：渲染未开放提示", async () => {
    pageAccessMock.mockResolvedValue({ ok: true });
    process.env.BUFFETT_WORKFLOW_ENABLED = "false";
    const html = await renderPage();
    expect(html).toContain("Buffett 工作流暂未开放");
    expect(html).not.toContain("Buffett 工作流推演台");
    delete process.env.BUFFETT_WORKFLOW_ENABLED;
  });
});
