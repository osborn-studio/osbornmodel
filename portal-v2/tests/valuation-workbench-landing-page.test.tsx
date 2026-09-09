/**
 * WP-30/31/33：统一估值 landing 页面验收测试（mock 守卫与 shell 依赖，
 * renderToStaticMarkup 渲染）。覆盖：旧 profile 服务端重定向、Nike 示例隔离、
 * 恰好四张卡片渲染与锁定态、预警/组合 Skill 可见性、landing 不 import 计算
 * 引擎、除最近历史外无挂载 fetch。
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/access/page-guard", async (original) => {
  const actual = await original<typeof import("@/lib/access/page-guard")>();
  return { ...actual, pageValuationLandingAccess: vi.fn() };
});
vi.mock("@/lib/auth-server", async (original) => {
  const actual = await original<typeof import("@/lib/auth-server")>();
  return { ...actual, currentUser: vi.fn(async () => ({ id: "u1", tier: "free", role: "owner", status: "active" })) };
});
vi.mock("@/components/valuation-workbench/UnifiedRecentRuns", () => ({
  default: () => <div data-testid="unified-recent-runs">recent-runs</div>,
}));
// ModelShell 是 async server component（内部 await currentUser），静态渲染改为同步透传，
// 只测本页面的组装逻辑。
vi.mock("@/components/shell/ModelShell", () => ({
  ModelShell: (props: { children: React.ReactNode }) => <div>{props.children}</div>,
}));

import { pageValuationLandingAccess } from "@/lib/access/page-guard";
import ValuationWorkbenchPage from "@/app/valuation-workbench/page";
import {
  BUFFETT_SYSTEM_FLOW_SKILL_ID,
} from "@/lib/playground/registry";

const ALL = {
  "equity.valuation-model-core": true,
  "equity.cxmt-double-band": true,
  "equity.blth-dcf": true,
  [BUFFETT_SYSTEM_FLOW_SKILL_ID]: true,
};
const NONE = Object.fromEntries(Object.keys(ALL).map((k) => [k, false]));

const page = (profile?: string) =>
  ValuationWorkbenchPage({ searchParams: Promise.resolve(profile === undefined ? {} : { profile }) });

/** Next redirect() 抛出的 NEXT_REDIRECT 错误；digest 形如 NEXT_REDIRECT;replace;<url>;307; */
async function redirectTarget(profile?: string): Promise<string> {
  try {
    await page(profile);
  } catch (error) {
    const digest = (error as { digest?: string })?.digest;
    if (typeof digest === "string" && digest.startsWith("NEXT_REDIRECT")) {
      return digest.split(";")[2];
    }
    throw error;
  }
  throw new Error("expected NEXT_REDIRECT");
}

beforeEach(() => {
  vi.mocked(pageValuationLandingAccess).mockResolvedValue({ ok: true, tier: "free", cards: { ...ALL } });
});

describe("旧 profile 服务端重定向（守卫之前）", () => {
  it.each([
    ["generic-dcf", "/models/valuation-model-core"],
    ["generic", "/models/valuation-model-core"],
    ["valuation-model-core", "/models/valuation-model-core"],
    ["cxmt", "/models/cxmt-double-band"],
    ["cxmt-double-band", "/models/cxmt-double-band"],
    ["blth", "/models/blth-dcf"],
    ["blth-dcf", "/models/blth-dcf"],
    ["buffett", "/playground/buffett-system-flow"],
    ["buffett-system-flow", "/playground/buffett-system-flow"],
  ])("%s → %s", async (profile, target) => {
    await expect(redirectTarget(profile)).resolves.toBe(target);
  });

  it("重定向先于授权判定（未授权用户同样重定向）", async () => {
    vi.mocked(pageValuationLandingAccess).mockResolvedValue({ ok: false, tier: "free", cards: { ...NONE } });
    await expect(redirectTarget("buffett")).resolves.toBe("/playground/buffett-system-flow");
  });
});

describe("唯一估值发现入口", () => {
  it.each([undefined,"unknown"])("旧聚合页 %s 跳到统一目录", async profile => {
    await expect(redirectTarget(profile)).resolves.toBe('/?category=valuation');
  });
  it("有限示例仍需原有授权",async()=>{
    vi.mocked(pageValuationLandingAccess).mockResolvedValue({ok:false,tier:'free',cards:{...NONE}});
    expect(renderToStaticMarkup(await page('nike-china-sotp'))).toContain('需要授权');
  });
});

describe("Nike 示例隔离", () => {
  it("profile=nike-china-sotp 渲染标注的有限示例，而非原子卡片或自动计算", async () => {
    const html = renderToStaticMarkup(await page("nike-china-sotp"));
    expect(html).toContain("有限示例");
    expect(html).toContain("不是原子 Skill 卡片");
    expect(html).not.toContain("打开工作台");
    expect(html).not.toContain("recent-runs");
    expect(html).not.toMatch(/value=|defaultValue/); // 无输入、无自动计算
  });
});

describe("边界：landing 不是第五个计算引擎", () => {
  const pageSource = readFileSync(resolve(__dirname, "../app/valuation-workbench/page.tsx"), "utf8");
  const landingSource = readFileSync(resolve(__dirname, "../lib/valuation-workbench/landing.ts"), "utf8");

  it("页面与 landing 模块不 import 任何计算引擎/公式或 Buffett 内核", () => {
    for (const source of [pageSource, landingSource]) {
      expect(source).not.toMatch(/engine\/models|valuation-workbench\/engine|workflows\/buffett-system-flow\/(reducer|definition|service|store)/);
      expect(source).not.toMatch(/\bcompute\b/);
    }
  });

  it("页面源码除 UnifiedRecentRuns 外无 fetch", () => {
    expect(pageSource).not.toMatch(/\bfetch\(/);
  });
});
