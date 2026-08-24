// WP-27 复审修复：模型元数据路由的真实行为测试（元数据 IDOR）。
//  - GET /api/models/[modelId]：匿名 401 / 无权限 403，均不泄漏任何私有
//    defaults/description/output spec 字节；授权（skill grant 优先，兼容直接
//    model grant）→ 200 元数据。
//  - GET /api/models：同一访问上下文一次取数过滤列表（非逐模型查询）。
// 走真实 assertModelAccess / resolveModelAccess 判定核心，仅注入假 Supabase。

import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("@/lib/supabase/server", () => ({ supabaseServer: vi.fn() }));

import { supabaseServer } from "@/lib/supabase/server";
import { GET as getModelRoute } from "@/app/api/models/[modelId]/route";
import { GET as listModelsRoute } from "@/app/api/models/route";

function fakeClient(opts: {
  userId?: string | null;
  grants?: Record<string, unknown>[];
}) {
  const user = opts.userId ? { id: opts.userId } : null;
  return {
    auth: { getUser: async () => ({ data: { user }, error: null }) },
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
      // access_grants / resource_category_memberships：await 后直接读 data。
      const rows = table === "access_grants" ? (opts.grants ?? []) : [];
      return { select: () => Promise.resolve({ data: rows, error: null }) };
    },
  } as never;
}

function grant(kind: string, id: string, effect: "allow" | "deny") {
  return { subject_user_id: "u1", resource_kind: kind, resource_id: id, effect, expiry: null };
}

function install(opts: Parameters<typeof fakeClient>[0]) {
  vi.mocked(supabaseServer).mockResolvedValue(fakeClient(opts));
}

async function getDetail(modelId: string) {
  return getModelRoute(new Request(`http://x/api/models/${modelId}`), { params: Promise.resolve({ modelId }) });
}

beforeEach(() => vi.clearAllMocks());

describe("GET /api/models/[modelId] — Skill-first 元数据授权", () => {
  it("匿名 → 401，无任何元数据字节", async () => {
    install({ userId: null });
    const res = await getDetail("cxmt-double-band");
    expect(res.status).toBe(401);
    const text = JSON.stringify(await res.json());
    expect(text).not.toContain("cxmt");
    expect(text).not.toContain("description");
  });

  it("已登录无 grant（默认拒绝地板）→ 403，无元数据", async () => {
    install({ userId: "u1", grants: [] });
    const res = await getDetail("cxmt-double-band");
    expect(res.status).toBe(403);
    const text = JSON.stringify(await res.json());
    expect(text).not.toContain("ordered-envelope");
    expect(text).not.toContain("inputs");
  });

  it("skill grant（skill/equity.cxmt-double-band allow）→ 200 元数据", async () => {
    install({ userId: "u1", grants: [grant("skill", "equity.cxmt-double-band", "allow")] });
    const res = await getDetail("cxmt-double-band");
    expect(res.status).toBe(200);
    const json = (await res.json()) as { id: string; inputs: unknown[]; outputs: unknown[] };
    expect(json.id).toBe("cxmt-double-band");
    expect(json.inputs.length).toBeGreaterThan(0);
    expect(json.outputs.length).toBeGreaterThan(0);
  });

  it("直接 model grant（model/cxmt-double-band allow）→ 200", async () => {
    install({ userId: "u1", grants: [grant("model", "cxmt-double-band", "allow")] });
    const res = await getDetail("cxmt-double-band");
    expect(res.status).toBe(200);
  });

  it("deny 优先：skill allow + model deny → 403，无元数据", async () => {
    install({
      userId: "u1",
      grants: [grant("skill", "equity.cxmt-double-band", "allow"), grant("model", "cxmt-double-band", "deny")],
    });
    const res = await getDetail("cxmt-double-band");
    expect(res.status).toBe(403);
    const text = JSON.stringify(await res.json());
    expect(text).not.toContain("outputs");
  });

  it("其它模型授权不串位：blth skill grant 不能打开 cxmt → 403", async () => {
    install({ userId: "u1", grants: [grant("skill", "equity.blth-dcf", "allow")] });
    const res = await getDetail("cxmt-double-band");
    expect(res.status).toBe(403);
  });
});

describe("GET /api/models — 按访问权过滤 + 单次上下文取数", () => {
  it("匿名 → 401", async () => {
    install({ userId: null });
    const res = await listModelsRoute();
    expect(res.status).toBe(401);
  });

  it("无 grant → 空列表（cxmt 与其它模型均不可见）", async () => {
    install({ userId: "u1", grants: [] });
    const res = await listModelsRoute();
    expect(res.status).toBe(200);
    const json = (await res.json()) as { models: { id: string }[] };
    expect(json.models).toEqual([]);
  });

  it("cxmt skill grant → 列表含 cxmt-double-band 且不含未授权模型", async () => {
    install({ userId: "u1", grants: [grant("skill", "equity.cxmt-double-band", "allow")] });
    const res = await listModelsRoute();
    expect(res.status).toBe(200);
    const json = (await res.json()) as { models: { id: string; description: string }[] };
    expect(json.models.map((m) => m.id)).toEqual(["cxmt-double-band"]);
    expect(json.models[0].description).toContain("ordered-envelope-v1");
  });

  it("deny 覆盖 allow → 列表过滤掉该模型", async () => {
    install({
      userId: "u1",
      grants: [grant("skill", "equity.cxmt-double-band", "allow"), grant("model", "cxmt-double-band", "deny")],
    });
    const res = await listModelsRoute();
    expect(res.status).toBe(200);
    const json = (await res.json()) as { models: { id: string }[] };
    expect(json.models.map((m) => m.id)).not.toContain("cxmt-double-band");
  });

  it("一次请求只构造一个 client / 一次 grants 查询（无 N+1 逐模型取数）", async () => {
    install({ userId: "u1", grants: [grant("skill", "equity.cxmt-double-band", "allow")] });
    await listModelsRoute();
    expect(vi.mocked(supabaseServer)).toHaveBeenCalledTimes(1);
  });
});
