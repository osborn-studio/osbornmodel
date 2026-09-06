import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
it("keeps trusted events append-only, owner-readable, and separate from browser usage", () => {
  const sql = readFileSync(resolve(__dirname, "../../supabase/migrations/0020_trial_run_events.sql"), "utf8");
  expect(sql).toContain("references public.model_runs(id)");
  expect(sql).toContain("enable row level security");
  expect(sql).toContain("revoke all on public.trial_run_events from anon, authenticated, service_role");
  expect(sql).toContain("grant select, insert on public.trial_run_events to service_role");
  expect(sql).toContain("r.user_id = auth.uid()");
  expect(sql).toContain("coalesce(payload->>'kind' = kind, false)");
  expect(sql).not.toMatch(/grant (?:insert|update|delete).* to authenticated/i);
  expect(sql).not.toContain("usage_events");
});
