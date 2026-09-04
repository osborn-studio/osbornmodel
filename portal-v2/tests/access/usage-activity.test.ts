import { describe, expect, it } from "vitest";
import {
  classifyFeatureRequest,
  isTrackablePage,
  normalizePageView,
} from "@/lib/activity";
import { listRecentUsageEventsWithEmailsWith } from "@/lib/access/policy-service";
import { fakeAdminStore } from "./fake-supabase";

const ADMIN = { userId: "root", role: "admin" as const };
const OWNER = { userId: "owner-1", role: "owner" as const };

function authAdminWith(users: Array<{ id: string; email: string }>) {
  return {
    async listUsers() {
      return { data: { users }, error: null };
    },
  };
}

describe("usage activity classification", () => {
  it("tracks protected product pages but excludes public and API paths", () => {
    expect(isTrackablePage("/")).toBe(true);
    expect(isTrackablePage("/models/msm")).toBe(true);
    expect(isTrackablePage("/login")).toBe(false);
    expect(isTrackablePage("/auth/callback")).toBe(false);
    expect(isTrackablePage("/api/models")).toBe(false);
  });

  it("accepts only a bounded pathname and never stores query strings", () => {
    expect(normalizePageView("/models/msm")).toEqual({
      event_kind: "page_view",
      route: "/models/msm",
      http_method: "GET",
      resource_type: "page",
      resource_id: "models/msm",
    });
    expect(() => normalizePageView("/search?q=private-company")).toThrow("INVALID_ACTIVITY_ROUTE");
    expect(() => normalizePageView("https://evil.example/path")).toThrow("INVALID_ACTIVITY_ROUTE");
  });

  it("classifies product API writes and excludes auth, admin and telemetry", () => {
    expect(classifyFeatureRequest("POST", "/api/models/msm/compute")).toEqual({
      event_kind: "feature_request",
      route: "/api/models/msm/compute",
      http_method: "POST",
      resource_type: "model",
      resource_id: "msm",
    });
    expect(classifyFeatureRequest("POST", "/api/review-analyzer")).toMatchObject({
      resource_type: "tool",
      resource_id: "review-analyzer",
    });
    expect(classifyFeatureRequest("GET", "/api/models")).toBeNull();
    expect(classifyFeatureRequest("POST", "/api/auth/login")).toBeNull();
    expect(classifyFeatureRequest("POST", "/api/admin/access/grant")).toBeNull();
    expect(classifyFeatureRequest("POST", "/api/activity")).toBeNull();
  });
});

describe("admin usage activity read", () => {
  const events = [
    {
      id: "evt-1",
      user_id: "owner-1",
      event_kind: "page_view",
      route: "/models/msm",
      http_method: "GET",
      resource_type: "page",
      resource_id: "models/msm",
      created_at: "2026-09-04T02:00:00Z",
    },
    {
      id: "evt-2",
      user_id: "root",
      event_kind: "feature_request",
      route: "/api/search",
      http_method: "POST",
      resource_type: "tool",
      resource_id: "search",
      created_at: "2026-09-04T03:00:00Z",
    },
  ];

  it("returns newest activity with email ownership and audits the read", async () => {
    const store = fakeAdminStore({ usage_events: [...events] });
    const rows = await listRecentUsageEventsWithEmailsWith(
      store.client,
      authAdminWith([
        { id: "root", email: "admin@example.com" },
        { id: "owner-1", email: "member@example.com" },
      ]),
      ADMIN,
      "member_activity_review",
      "cid-activity",
    );

    expect(rows.map((row) => row.id)).toEqual(["evt-2", "evt-1"]);
    expect(rows[1].user_email).toBe("member@example.com");
    expect(store.tables.admin_audit_events).toContainEqual(expect.objectContaining({
      event_type: "usage_activity_read",
      actor: "root",
      purpose_code: "member_activity_review",
    }));
  });

  it("denies cross-user activity to owners", async () => {
    const store = fakeAdminStore({ usage_events: [...events] });
    await expect(
      listRecentUsageEventsWithEmailsWith(store.client, authAdminWith([]), OWNER, "review"),
    ).rejects.toMatchObject({ status: 403 });
    expect(store.tables.admin_audit_events).toHaveLength(0);
  });

  it("fails closed when the admin read cannot be audited", async () => {
    const store = fakeAdminStore({ usage_events: [...events] });
    store.breakAudit();
    await expect(
      listRecentUsageEventsWithEmailsWith(store.client, authAdminWith([]), ADMIN, "review"),
    ).rejects.toMatchObject({ code: "AUDIT_WRITE_FAILED" });
  });
});
