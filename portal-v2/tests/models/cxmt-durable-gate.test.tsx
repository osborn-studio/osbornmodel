// @vitest-environment jsdom
// WP-29：cxmt-double-band@1.0.0 发布后的 durable 门控（页面）。
//  - active release 存在（1.0.0）且 RUN_PERSISTENCE_ENABLED=true → 页面
//    durableRunsEnabled=true（门控表达式 release && flag 自动启用）；
//  - flag 关闭 → false；
//  - mocked no-active-release（发布行被撤销的回归场景）→ 即使 flag=true 也
//    强制 false（fail-closed：绝不把 durable run 交给 MODEL_VERSION_UNAVAILABLE）。

import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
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
vi.mock("@/components/models/cxmt/CxmtWorkbench", () => ({
  default: (props: { durableRunsEnabled: boolean }) => (
    <div data-testid="cxmt-workbench" data-durable={String(props.durableRunsEnabled)} />
  ),
}));
vi.mock("@/lib/auth-server", async (o) => {
  const a = await o<any>();
  return {
    ...a,
    currentUser: vi.fn(async () => ({ id: "u1", tier: "pro", role: "user" })),
  };
});
// 可控的 no-active-release 模拟（页面与 registry 都经此模块读取发布行）。
const { SUPPRESS_CXMT_RELEASE } = vi.hoisted(() => ({ SUPPRESS_CXMT_RELEASE: { value: false } }));
vi.mock("@/lib/engine/versions", async (o) => {
  const a = await o<any>();
  return {
    ...a,
    getActiveRelease: vi.fn((modelId: string) =>
      modelId === "cxmt-double-band" && SUPPRESS_CXMT_RELEASE.value
        ? undefined
        : a.getActiveRelease(modelId)),
  };
});

import Page from "@/app/models/cxmt-double-band/page";
import { getActiveRelease } from "@/lib/engine/versions";

async function renderPage(): Promise<string> {
  const element = (await Page()) as ReactElement;
  return renderToStaticMarkup(element);
}

describe("cxmt durable 门控 — 页面（1.0.0 已发布）", () => {
  beforeEach(() => {
    SUPPRESS_CXMT_RELEASE.value = false;
    process.env.RUN_PERSISTENCE_ENABLED = "true";
  });
  afterEach(() => {
    delete process.env.RUN_PERSISTENCE_ENABLED;
    SUPPRESS_CXMT_RELEASE.value = false;
  });

  it("active release=1.0.0 且 flag=true → durableRunsEnabled=true", async () => {
    expect(getActiveRelease("cxmt-double-band")!.version).toBe("1.0.0");
    const html = await renderPage();
    expect(html).toContain('data-durable="true"');
  });

  it("flag 关闭 → false", async () => {
    process.env.RUN_PERSISTENCE_ENABLED = "false";
    const html = await renderPage();
    expect(html).toContain('data-durable="false"');
  });

  it("mocked no-active-release：即使 flag=true 也强制 durableRunsEnabled=false（fail-closed 回归证明）", async () => {
    SUPPRESS_CXMT_RELEASE.value = true;
    expect(getActiveRelease("cxmt-double-band")).toBeUndefined();
    const html = await renderPage();
    expect(html).toContain('data-durable="false"');
  });
});
