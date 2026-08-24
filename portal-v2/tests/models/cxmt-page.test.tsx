// WP-27：/models/cxmt-double-band 路由测试（静态段优先于 /models/[modelId]）。
// 私有模型授权走 pageModelAccess（skill-first，默认拒绝）；权限失败渲染 Upsell。
// 服务端预算初始结果（黄金锚点），版本元数据缺席时展示层回落引擎常量。

import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactElement } from "react";

vi.mock("@/lib/access/page-guard", () => ({
  pageAccess: vi.fn(async () => ({ ok: true, tier: "pro" })),
  pageModelAccess: vi.fn(async () => ({ ok: true, tier: "pro" })),
}));
vi.mock("next/navigation", () => ({ notFound: vi.fn(() => { throw new Error("notFound"); }), useSearchParams: () => null }));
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

import Page from "@/app/models/cxmt-double-band/page";
import { pageModelAccess } from "@/lib/access/page-guard";

async function renderPage(): Promise<string> {
  const element = (await Page()) as ReactElement;
  return renderToStaticMarkup(element);
}

describe("/models/cxmt-double-band 页面", () => {
  it("授权通过时渲染共享外壳与双区间工作台（skill 身份 + 输入分组）", async () => {
    const html = await renderPage();
    expect(html).toContain("equity.cxmt-double-band");
    expect(html).toContain("长鑫存储 双区间估值");
    expect(html).toContain("Skill 版本");
    expect(html).toContain("周期路径（DCF_Valuation）");
    expect(html).toContain("范式路径（Paradigm_Band）");
    expect(html).toContain("共享资本结构");
  });

  it("服务端预算初始结果：两条路径锚点与 ordered-envelope-v1 区间直接渲染", async () => {
    const html = await renderPage();
    expect(html).toContain("18.893");
    expect(html).toContain("24.211");
    expect(html).toContain("ordered-envelope-v1");
  });

  it("版本展示 1.0.0（WP-29 发布行已登记，registry 单一来源）", async () => {
    const html = await renderPage();
    expect(html).toContain("1.0.0");
  });

  it("源警告（源 BS / WACC 带外）与免责声明可见", async () => {
    const html = await renderPage();
    expect(html).toContain("源警告");
    expect(html).toContain("source.cxmt_main_bs_balance");
    expect(html).toContain("不构成投资建议");
  });

  it("provenance 源文件 sha256 可见", async () => {
    const html = await renderPage();
    expect(html).toContain("cxmt-financial-model-v7.4.xlsx");
    expect(html).toContain("56077620224279fb9e398368f5253401cc02de07e866ec259a9603317230968f");
  });

  it("服务端不向浏览器泄漏 compute 函数（仅元数据）", async () => {
    const html = await renderPage();
    expect(html).not.toContain("computeCxmtDoubleBand");
    expect(html).not.toContain("computeCxmtWorkbench");
  });

  it("无权限时渲染 Upsell（私有模型默认拒绝）", async () => {
    const guard = vi.mocked(pageModelAccess);
    guard.mockResolvedValueOnce({ ok: false, tier: "free" } as never);
    const html = await renderPage();
    expect(html).not.toContain("ordered-envelope-v1");
  });

  it("共享资本结构渲染回显原值（含现价 52.95），无算术推导标签", async () => {
    const html = await renderPage();
    expect(html).toContain("现价");
    expect(html).toContain("52.95");
    expect(html).toContain("净负债");
    expect(html).toContain("总股本");
    // 单位/币种/折现惯例来自 workbenchContext 回显。
    expect(html).toContain("CNY");
    expect(html).toContain("mid-year");
    expect(html).not.toContain("EV−股权价值");
    expect(html).not.toContain("股权价值/每股");
  });

  it("渲染输出零历史陈旧锚点；限制区展示通用排除说明与活值", async () => {
    const html = await renderPage();
    for (const anchor of ["16.3", "24.01", "33.16"]) {
      expect(html).not.toContain(anchor);
    }
    // 通用排除说明（限制 tab 内容懒渲染，投影断言见适配器套件；静态可见的
    // 是区间卡上的通用排除文案，同样不含任何历史数字）。
    expect(html).toContain("历史公式版本锚点已排除");
    // 当前输出只展示两条路径活值与区间。
    expect(html).toContain("18.893");
    expect(html).toContain("24.211");
  });
});
