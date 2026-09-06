import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { SupabaseBuffettWorkflowStore } from "@/lib/workflows/buffett-system-flow/supabase-store";
import { createBuffettWorkflowRun, transitionBuffettWorkflowRun } from "@/lib/workflows/buffett-system-flow/service";

describe.skipIf(process.env.CLOUD_DB_INTEGRATION !== "1")("real cloud Buffett RPC and RLS", () => {
  it("commits one transition, replays it and rejects a second user's read", async () => {
    const accounts = JSON.parse(readFileSync(process.env.CLOUD_PROBE_ACCOUNTS_FILE!, "utf8"));
    if (!accounts.every((a: { email: string }) => a.email.endsWith("@example.invalid"))) throw new Error("Synthetic accounts required");
    const [a, b] = accounts;
    const client = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
    const rpc = client.rpc.bind(client);
    client.rpc = (async (...args: Parameters<typeof client.rpc>) => {
      const result = await rpc(...args);
      // Database diagnostics only; never print args, credentials or run state.
      if (result.error) console.error(JSON.stringify({ operation: args[0], code: result.error.code, message: result.error.message }));
      return result;
    }) as unknown as typeof client.rpc;
    const store = new SupabaseBuffettWorkflowStore(client);
    const runId = randomUUID();
    const key = `cloud-db-proof:${randomUUID()}`;
    await createBuffettWorkflowRun({ store, ownerId: a.id, runId, idempotencyKey: key, rawCreateInput: {
      runId, idempotencyKey: key, inputSchemaVersion: "1.0.0",
      subject: { entityId: "SYNTHETIC-0001", entityName: "合成数据库验收公司", valuationDate: "2026-09-05", currency: "CNY", unit: "亿元" },
      evidence: [{ id: "synthetic-evidence-1", claim: "合成数据，仅用于系统验收", entityScope: "SYNTHETIC-0001", epistemicStatus: "fact", sourceId: "synthetic-fixture", period: "2026H1", confidence: "high" }], researchObjective: "合成验收", researchScope: "工作流运行路径", knownLimitations: ["非投资材料"],
    } });
    const command = { store, ownerId: a.id, runId, expectedRevision: 0, idempotencyKey: `cloud-transition:${randomUUID()}`, rawAction: { type: "complete-identity" } };
    const first = await transitionBuffettWorkflowRun(command);
    expect(first.state.revision).toBe(1);
    const replay = await transitionBuffettWorkflowRun(command);
    expect(replay.deduplicated).toBe(true);
    expect(replay.state).toEqual(first.state);
    const second = await transitionBuffettWorkflowRun({ ...command, expectedRevision: 1, idempotencyKey: `cloud-transition:${randomUUID()}`, rawAction: { type: "evaluate-gate", gate: "G2" } });
    expect(second.state.revision).toBe(2);
    const staleReplay = await transitionBuffettWorkflowRun(command);
    expect(staleReplay.deduplicated).toBe(true);
    expect(staleReplay.state).toEqual(first.state);
    const transitions = await client.from("workflow_transitions").select("run_id", { count: "exact", head: true }).eq("run_id", runId);
    expect(transitions.error).toBeNull(); expect(transitions.count).toBe(2);
    const raw = {
      p_user_id: a.id, p_run_id: runId, p_expected_revision: 2, p_next_revision: 3,
      p_idempotency_key: `raw-guard:${randomUUID()}`, p_payload_hash: "synthetic-guard",
      p_action: { type: "synthetic-guard" },
      p_resulting_state: { ...second.state, revision: 3 },
    };
    for (const [patch, code] of [
      [{ p_user_id: b.id }, "P0002"],
      [{ p_user_id: null }, "22023"],
      [{ p_expected_revision: -1 }, "22023"],
      [{ p_idempotency_key: "" }, "22023"],
      [{ p_expected_revision: 1, p_next_revision: 2 }, "PT409"],
      [{ p_next_revision: 4 }, "22023"],
      [{ p_resulting_state: { ...second.state, runId: randomUUID(), revision: 3 } }, "22023"],
      [{ p_resulting_state: { ...second.state, revision: 9 } }, "22023"],
      [{ p_idempotency_key: command.idempotencyKey, p_payload_hash: "different-payload" }, "23505"],
    ] as const) {
      console.info(`Cloud RPC guard: ${Object.keys(patch).join(",")} expects ${code}`);
      const rejected = await rpc("transition_buffett_workflow_run", { ...raw, ...patch });
      expect(rejected.error?.code).toBe(code);
    }
    // Hit the actual rate-limit rejection branch without consuming any member's quota.
    await client.from("run_api_rate_limits").delete().eq("user_id", b.id).eq("action", "replay");
    const rateArgs = { p_user_id: b.id, p_action: "replay", p_limit: 1, p_window_seconds: 1 };
    expect((await rpc("consume_run_api_rate_limit", rateArgs)).data).toBe(true);
    expect((await rpc("consume_run_api_rate_limit", rateArgs)).data).toBe(false);
    await new Promise(resolve => setTimeout(resolve, 1100));
    expect((await rpc("consume_run_api_rate_limit", rateArgs)).data).toBe(true);
    const foreign = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
    expect((await foreign.auth.signInWithPassword(b)).error).toBeNull();
    const foreignRead = await foreign.from("workflow_runs").select("id").eq("id", runId);
    expect(foreignRead.error).toBeNull(); expect(foreignRead.data).toEqual([]);
    expect((await foreign.rpc("transition_buffett_workflow_run", raw)).error?.code).toBe("42501");
  }, 180_000);
});
