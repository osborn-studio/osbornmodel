import { describe, expect, it } from "vitest";
import { listAllHistoryWith } from "@/lib/access/policy-service";
import { fakeAdminStore } from "./fake-supabase";

// 全量操作记录（owner 决策 2026-07-12）：admin-only、读必审计、邮箱归属。hermetic。

const ADMIN = { userId: "root", role: "admin" as const };
const OWNER = { userId: "o1", role: "owner" as const };

const MEMS = [
  { id: "m1", user_id: "root", kind: "model_run", title: "茅台·dcf", created_at: "2026-07-10T01:00:00Z" },
  { id: "m2", user_id: "o1", kind: "search", title: "隆基绿能 年报", created_at: "2026-07-11T02:00:00Z" },
  { id: "m3", user_id: "o1", kind: "model_run", title: "宁德时代·dcf", created_at: "2026-07-12T03:00:00Z" },
];

function authAdminWith(users: Array<{ id: string; email: string }>) {
  return {
    async listUsers() {
      return { data: { users }, error: null };
    },
  };
}

describe("listAllHistory（admin 全量操作记录）", () => {
  it("admin：跨用户全量、按时间倒序、逐条带邮箱归属、写一条审计", async () => {
    const store = fakeAdminStore({ memory_items: [...MEMS] });
    const items = await listAllHistoryWith(
      store.client,
      authAdminWith([
        { id: "root", email: "osbornhello@gmail.com" },
        { id: "o1", email: "gilberthello@gmail.com" },
      ]),
      ADMIN,
      null,
      "cid-h",
    );
    expect(items.map((i) => i.id)).toEqual(["m3", "m2", "m1"]);
    expect(items[0].user_email).toBe("gilberthello@gmail.com");
    expect(items[2].user_email).toBe("osbornhello@gmail.com");
    const evt = store.tables.admin_audit_events.find((e) => e.event_type === "owner_data_read")!;
    expect(evt.actor).toBe("root");
    expect(evt.purpose_code).toBe("history_browse_all");
    expect(evt.detail.count).toBe(3);
  });

  it("q 过滤：title 大小写不敏感子串", async () => {
    const store = fakeAdminStore({ memory_items: [...MEMS] });
    const items = await listAllHistoryWith(store.client, authAdminWith([]), ADMIN, "dcf");
    expect(items.map((i) => i.id).sort()).toEqual(["m1", "m3"]);
  });

  it("非 admin ⇒ 403，无读取无审计", async () => {
    const store = fakeAdminStore({ memory_items: [...MEMS] });
    await expect(listAllHistoryWith(store.client, authAdminWith([]), OWNER)).rejects.toMatchObject({ status: 403 });
    expect(store.tables.admin_audit_events).toHaveLength(0);
  });

  it("审计写失败 ⇒ 拒绝返回数据（读必审计 fail-closed）", async () => {
    const store = fakeAdminStore({ memory_items: [...MEMS] });
    store.breakAudit();
    await expect(listAllHistoryWith(store.client, authAdminWith([]), ADMIN)).rejects.toMatchObject({ code: "AUDIT_WRITE_FAILED" });
  });

  it("邮箱映射失败不阻断：user_email=null，仍返回数据并审计", async () => {
    const store = fakeAdminStore({ memory_items: [MEMS[0]] });
    const failing = { async listUsers(): Promise<any> { throw new Error("gotrue down"); } };
    const items = await listAllHistoryWith(store.client, failing, ADMIN);
    expect(items).toHaveLength(1);
    expect(items[0].user_email).toBeNull();
    expect(store.tables.admin_audit_events).toHaveLength(1);
  });
});
