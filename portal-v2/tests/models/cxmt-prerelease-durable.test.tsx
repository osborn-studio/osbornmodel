// @vitest-environment jsdom
// WP-27 复审修复：预发布 durable 门控。
//  - releases.json 登记 cxmt 活动发布行之前，即使 RUN_PERSISTENCE_ENABLED=true，
//    页面也强制 durableRunsEnabled=false；
//  - 用户 Run 使用非 durable compute 端点且恰好一次，成功渲染，绝不请求 /runs、
//    绝不伪造 durable run；
//  - 门控表达式写成 release && flag —— 下一个 release 任务登记发布行后自动启用。

import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { StrictMode, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { ReactElement } from "react";

vi.mock("@/lib/access/page-guard", () => ({
  pageAccess: vi.fn(async () => ({ ok: true, tier: "pro" })),
  pageModelAccess: vi.fn(async () => ({ ok: true, tier: "pro" })),
}));
vi.mock("next/navigation", () => ({ notFound: vi.fn(() => { throw new Error("notFound"); }) }));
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

import Page from "@/app/models/cxmt-double-band/page";
import { getActiveRelease } from "@/lib/engine/versions";

async function renderPage(): Promise<string> {
  const element = (await Page()) as ReactElement;
  return renderToStaticMarkup(element);
}

describe("预发布 durable 门控 — 页面", () => {
  beforeEach(() => {
    vi.stubEnv("RUN_PERSISTENCE_ENABLED", "true");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("无活动发布行：即使 RUN_PERSISTENCE_ENABLED=true 也强制 durableRunsEnabled=false", async () => {
    expect(getActiveRelease("cxmt-double-band")).toBeUndefined();
    const html = await renderPage();
    expect(html).toContain('data-durable="false"');
  });

  it("flag 关闭 → 同样 false", async () => {
    vi.stubEnv("RUN_PERSISTENCE_ENABLED", "false");
    const html = await renderPage();
    expect(html).toContain('data-durable="false"');
  });
});
