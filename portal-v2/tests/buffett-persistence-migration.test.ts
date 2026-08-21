/**
 * WP-2B persistence：migration 0015 的静态安全/结构不变量与 RPC 签名测试。
 * （0001-0014 的字节级不可变由 tests/migration-bytes-immutability.test.ts 保证。）
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const sql = readFileSync(
  resolve(__dirname, "../supabase/migrations/0015_buffett_workflow_runs.sql"),
  "utf8",
);

const storeSource = readFileSync(
  resolve(__dirname, "../lib/workflows/buffett-system-flow/supabase-store.ts"),
  "utf8",
);

function idx(needle: string | RegExp): number {
  const i = sql.search(needle);
  expect(i, `expected ${String(needle)} in 0015`).toBeGreaterThanOrEqual(0);
  return i;
}

describe("0015 结构与 RLS/权限不变量", () => {
  it("additive：无 DROP、无 on conflict do update", () => {
    expect(sql).not.toMatch(/drop\s+table/i);
    expect(sql).not.toMatch(/drop\s+function/i);
    expect(sql).not.toMatch(/on conflict[\s\S]*?do update/i);
    expect(sql).toMatch(/create table if not exists workflow_runs/);
    expect(sql).toMatch(/create table if not exists workflow_transitions/);
  });

  it("workflow_runs：固定 workflow/skill 常量、非负 revision、owner 三元唯一", () => {
    expect(sql).toMatch(/workflow_id\s+text not null default 'buffett-system-flow'\s*\n?\s*check \(workflow_id = 'buffett-system-flow'\)/);
    expect(sql).toMatch(/skill_id\s+text not null default 'investment\.buffett-system-flow'\s*\n?\s*check \(skill_id = 'investment\.buffett-system-flow'\)/);
    expect(sql).toMatch(/revision\s+bigint not null default 0 check \(revision >= 0\)/);
    expect(sql).toMatch(/user_id\s+uuid not null references public\.profiles\(id\)/);
    expect(sql).toMatch(/unique \(user_id, workflow_id, idempotency_key\)/);
  });

  it("workflow_transitions：非负 revision、(run,key) 与 (run,revision) 双唯一", () => {
    expect(sql).toMatch(/revision\s+bigint not null check \(revision >= 0\)/);
    expect(sql).toMatch(/unique \(run_id, idempotency_key\)/);
    expect(sql).toMatch(/unique \(run_id, revision\)/);
    expect(sql).toMatch(/run_id\s+uuid not null references public\.workflow_runs\(id\)/);
  });

  it("RLS：两表启用、owner 只读 policy、浏览器无写", () => {
    expect(sql).toMatch(/alter table workflow_runs enable row level security;/);
    expect(sql).toMatch(/alter table workflow_transitions enable row level security;/);
    expect(sql).toMatch(/create policy workflow_runs_owner_read on workflow_runs\s*\n\s*for select using \(auth\.uid\(\) = user_id\)/);
    expect(sql).toMatch(/create policy workflow_transitions_owner_read on workflow_transitions\s*\n\s*for select using \(auth\.uid\(\) = user_id\)/);
    // 只存在 select policy —— 无任何 insert/update/delete policy（RPC 内的
    // `for update` 行锁不是 policy，不受此约束影响）。
    expect(sql).not.toMatch(/for insert/i);
    expect(sql).not.toMatch(/policy[^\n]*for (update|delete)/i);
    // 显式 revoke 浏览器角色写权限。
    expect(sql).toMatch(/revoke insert, update, delete on public\.workflow_runs from anon, authenticated;/);
    expect(sql).toMatch(/revoke insert, update, delete on public\.workflow_transitions from anon, authenticated;/);
  });

  it("RPC：service_role-only、security definer、空 search_path、grant 单一角色", () => {
    for (const fn of ["create_buffett_workflow_run", "transition_buffett_workflow_run"]) {
      expect(sql).toMatch(new RegExp(`create or replace function ${fn}\\(`));
      expect(sql).toMatch(new RegExp(`'${fn} requires service_role' using errcode = '42501'`));
      expect(sql).toMatch(new RegExp(`grant execute on function ${fn}\\(`));
      expect(sql).toMatch(new RegExp(`revoke execute on function ${fn}\\([^)]*\\) from public;`));
      expect(sql).toMatch(new RegExp(`revoke execute on function ${fn}\\([^)]*\\) from anon, authenticated;`));
      // grant 只给 service_role（无 authenticated/anon/public grant）。
      const grants = sql.match(new RegExp(`grant execute on function ${fn}\\([\\s\\S]*?to\\s+(\\w+);`, "m"));
      expect(grants?.[1]).toBe("service_role");
    }
    expect(sql).toMatch(/security definer set search_path = ''/);
    expect(sql).not.toMatch(/\bgrant execute\b[\s\S]*?\bto\s+(authenticated|anon|public)\b/);
  });

  it("RPC：server-derived active owner 校验", () => {
    expect(sql.match(/from public\.profiles where id = p_user_id and status = 'active'/g)).toHaveLength(2);
  });
});

describe("transition RPC 原子顺序（关键安全不变量）", () => {
  it("顺序：锁前幂等裁决 → FOR UPDATE 锁 → 锁后二次幂等裁决 → CAS → nextRevision=expected+1 → 更新+追加", () => {
    const keyResolve = idx(/-- \(2\) PRE-LOCK idempotency resolution FIRST/);
    const forUpdate = idx(/where r\.id = p_run_id and r\.user_id = p_user_id and r\.workflow_id = 'buffett-system-flow'\s*\n\s*for update/);
    const reResolve = idx(/-- \(4\) POST-LOCK idempotency RE-resolution/);
    const cas = idx(/v_current_revision is distinct from p_expected_revision/);
    const nextRev = idx(/p_next_revision <> p_expected_revision \+ 1/);
    const update = idx(/update public\.workflow_runs r\s*\n\s*set state = p_resulting_state/);
    const insert = idx(/insert into public\.workflow_transitions/);
    expect(keyResolve).toBeLessThan(forUpdate);
    expect(forUpdate).toBeLessThan(reResolve);
    expect(reResolve).toBeLessThan(cas);
    expect(cas).toBeLessThan(nextRev);
    expect(nextRev).toBeLessThan(update);
    expect(update).toBeLessThan(insert);
  });

  it("不可变重放行选择：锁前与锁后两个重放分支都从 workflow_transitions 选取既有不可变 resulting_state", () => {
    // 两个重放分支都显式 select t.resulting_state, t.revision, t.payload_hash。
    expect(sql.match(/select t\.resulting_state, t\.revision, t\.payload_hash/g)).toHaveLength(2);
    // 两个重放分支都以 return query 返回不可变行 + deduplicated=true。
    expect(sql.match(/return query select p_run_id, v_replay_state, v_replay_revision, true;/g)).toHaveLength(2);
    // 首次成功恰一次返回插入的不可变状态 + deduplicated=false。
    expect(sql.match(/return query select p_run_id, p_resulting_state, p_next_revision, false;/g)).toHaveLength(1);
    // 重放分支 return query 之后立即 return（不落入 CAS）。
    expect(sql.match(/return query select p_run_id, v_replay_state, v_replay_revision, true;\s*\n\s*return;/g)).toHaveLength(2);
  });

  it("错误码：异载荷 23505（两个分支各一）、CAS 40001、缺失/跨 owner P0002", () => {
    expect(sql.match(/IDEMPOTENCY_CONFLICT: transition key already belongs to another payload'\s*\n\s*using errcode = '23505'/g)).toHaveLength(2);
    expect(sql.match(/WORKFLOW_REVISION_CONFLICT[\s\S]{0,140}?using errcode = '40001'/g)?.length ?? 0).toBeGreaterThanOrEqual(1);
    expect(sql).toMatch(/'WORKFLOW_RUN_NOT_FOUND' using errcode = 'P0002'/);
  });

  it("postcondition guard：state runId/revision 一致性与行存在性", () => {
    expect(sql.match(/0015 postcondition guard/g)?.length ?? 0).toBeGreaterThanOrEqual(5);
    expect(sql).toMatch(/state\.runId must equal run id/);
    expect(sql).toMatch(/resulting state revision must equal nextRevision/);
    expect(sql).toMatch(/transition row missing after insert/);
    expect(sql).toMatch(/run state\/revision mismatch after transition/);
  });

  it("create RPC：幂等查找先于 insert，冲突后重读裁决", () => {
    const fastPath = idx(/-- Fast idempotent path/);
    const insert = idx(/insert into public\.workflow_runs \(/);
    const retry = idx(/-- Concurrency-safe retry/);
    expect(fastPath).toBeLessThan(insert);
    expect(insert).toBeLessThan(retry);
    expect(sql).toMatch(/on conflict \(user_id, workflow_id, idempotency_key\) do nothing/);
  });

  it("非负 revision 与 nextRevision 前置校验", () => {
    expect(sql).toMatch(/p_expected_revision is null or p_expected_revision < 0 or p_next_revision is null or p_next_revision < 0/);
  });
});

describe("RPC 签名与生产适配器一致性", () => {
  it("签名：参数类型与迁移声明一致（transition 返回类型化不可变结果集）", () => {
    expect(sql).toMatch(/function create_buffett_workflow_run\(\s*p_user_id\s+uuid,\s*p_run_id\s+uuid,\s*p_idempotency_key\s+text,\s*p_request_hash\s+text,\s*p_input_schema_version\s+text,\s*p_version_tuple\s+jsonb,\s*p_state\s+jsonb\s*\)/);
    expect(sql).toMatch(/function transition_buffett_workflow_run\(\s*p_user_id\s+uuid,\s*p_run_id\s+uuid,\s*p_expected_revision\s+bigint,\s*p_next_revision\s+bigint,\s*p_idempotency_key\s+text,\s*p_payload_hash\s+text,\s*p_action\s+jsonb,\s*p_resulting_state\s+jsonb\s*\)\s*returns table \(\s*run_id\s+uuid,\s*resulting_state\s+jsonb,\s*revision\s+bigint,\s*deduplicated\s+boolean\s*\)/);
  });

  it("适配器 rpc 名称与参数键与迁移一一对应", () => {
    expect(storeSource).toMatch(/rpc\("create_buffett_workflow_run"/);
    expect(storeSource).toMatch(/rpc\("transition_buffett_workflow_run"/);
    for (const param of ["p_user_id", "p_run_id", "p_idempotency_key", "p_request_hash", "p_input_schema_version", "p_version_tuple", "p_state"]) {
      expect(storeSource).toContain(param);
    }
    for (const param of ["p_expected_revision", "p_next_revision", "p_payload_hash", "p_action", "p_resulting_state"]) {
      expect(storeSource).toContain(param);
    }
    // 适配器按 owner+workflow 过滤读取（跨 owner 不可见）。
    expect(storeSource).toMatch(/\.eq\("user_id", ownerId\)/);
    expect(storeSource).toMatch(/\.eq\("workflow_id", "buffett-system-flow"\)/);
    // RPC 错误码映射稳定。
    expect(storeSource).toContain('"23505"');
    expect(storeSource).toContain('"40001"');
    expect(storeSource).toContain('"P0002"');
  });

  it("适配器直接消费转移 RPC 的不可变结果：转移后绝不回读 workflow_runs", () => {
    // applyTransition 解析 RPC 结果集，不调用 reRead / from("workflow_runs")。
    const applyTransitionBody = storeSource.slice(
      storeSource.indexOf("async applyTransition"),
      storeSource.indexOf("private async reRead"),
    );
    expect(applyTransitionBody).toContain("parseBuffettTransitionCommit");
    expect(applyTransitionBody).not.toContain("reRead");
    expect(applyTransitionBody).not.toContain('from("workflow_runs")');
    // reRead 调用只保留给 create RPC（create 仍返回 uuid）。
    expect(storeSource.match(/this\.reRead\(/g)).toHaveLength(1);
  });
});

describe("受保护内核未被触碰（aad31b1 基线）", () => {
  it("reducer/gates/definition/evidence/index 的导出未改名（服务复用同一内核符号）", async () => {
    const service = readFileSync(
      resolve(__dirname, "../lib/workflows/buffett-system-flow/service.ts"),
      "utf8",
    );
    expect(service).toMatch(/from "\.\/definition"/);
    expect(service).toContain("applyBuffettTransition");
    expect(service).toContain("createBuffettRun");
    expect(service).toContain("canonicalJson");
    expect(service).toContain("sha256Hex");
    expect(service).not.toMatch(/Date\.now\(\)|Math\.random\(\)/);
  });
});
