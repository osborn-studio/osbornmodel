import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const sql = readFileSync(resolve(__dirname, "../../supabase/migrations/0017_usage_events.sql"), "utf8");

describe("0017 usage events migration", () => {
  it("creates a bounded, identity-owned activity ledger", () => {
    expect(sql).toMatch(/create table if not exists public\.usage_events/i);
    expect(sql).toMatch(/user_id\s+uuid\s+not null references auth\.users\(id\)/i);
    expect(sql).toMatch(/event_kind[\s\S]*page_view[\s\S]*feature_request/i);
    expect(sql).toMatch(/route[\s\S]*length\(route\)\s*<=\s*240/i);
  });

  it("uses RLS and explicit grants to isolate member rows", () => {
    expect(sql).toMatch(/alter table public\.usage_events enable row level security/i);
    expect(sql).toMatch(/revoke all on table public\.usage_events from anon, authenticated/i);
    expect(sql).toMatch(/grant select, insert on table public\.usage_events to authenticated/i);
    expect(sql).toMatch(/for insert[\s\S]*to authenticated[\s\S]*with check\s*\([\s\S]*auth\.uid\(\)[\s\S]*=\s*user_id/i);
    expect(sql).toMatch(/for select[\s\S]*to authenticated[\s\S]*user_id[\s\S]*auth\.uid\(\)[\s\S]*is_admin\(\)/i);
  });

  it("is append-only and stores no payload, query, IP or user-agent columns", () => {
    expect(sql).toMatch(/usage_events_append_only/i);
    expect(sql).toMatch(/before update or delete on public\.usage_events/i);
    expect(sql).not.toMatch(/\b(payload|query_string|ip_address|user_agent|request_body|response_body)\b/i);
  });

  it("provisions a member's complete non-admin access atomically and audits it", () => {
    expect(sql).toMatch(/function public\.policy_provision_member/i);
    expect(sql).toMatch(/role\s*=\s*'admin'/i);
    for (const resource of [
      "model_category', 'all-models",
      "app_category', 'all-apps",
      "skill', 'model.run",
      "skill', 'run.read_own",
      "skill', 'run.export_own",
      "model', 'valuation-model-core",
      "model', 'cxmt-double-band",
      "model', 'dc-platform",
      "model', 'signals",
      "skill', 'investment.buffett-system-flow",
    ]) {
      expect(sql).toContain(resource);
    }
    expect(sql).toMatch(/event_type[\s\S]*member_access_provisioned/i);
    expect(sql).toMatch(/revoke execute on function public\.policy_provision_member[\s\S]*from public, anon, authenticated/i);
    expect(sql).toMatch(/grant execute on function public\.policy_provision_member[\s\S]*to service_role/i);
  });
});
