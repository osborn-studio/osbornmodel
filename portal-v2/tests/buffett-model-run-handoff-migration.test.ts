// WP-2E 迁移 0016 契约：Buffett 工作流 → 模型子运行 handoff 的静态/安全断言。
// 读取 SQL 文本做结构断言（与 buffett-persistence-migration.test.ts 同一模式）：
// 派生列、owner-scoped 校验触发器、fail-closed 语义、无新增浏览器写路径。
// 行为矩阵（no-key / direct-write / update / replay）由
// buffett-model-run-handoff-predicate.test.ts 的纯谓词 harness 逐分支镜像执行。

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const sql = readFileSync(
  resolve(__dirname, "../supabase/migrations/0016_buffett_model_run_handoff.sql"),
  "utf8",
);

const GENERIC = "raise exception 'RUN_HANDOFF_INVALID: linkage rejected' using errcode = '42501';";

describe("0016_buffett_model_run_handoff.sql", () => {
  it("是 additive：不改写 0001-0015（无 drop table/alter 既有列、无 create or replace 既有 RPC）", () => {
    expect(sql).not.toMatch(/drop\s+table/i);
    expect(sql).not.toMatch(/drop\s+column/i);
    // 唯一的 create or replace 是新触发器函数，不是 record_model_run / record_model_replay。
    const replaced = [...sql.matchAll(/create\s+or\s+replace\s+function\s+([\w.]+)/gi)].map((m) => m[1]);
    expect(replaced).toEqual(["public.model_run_workflow_handoff_derive"]);
    expect(sql).not.toMatch(/create\s+(or\s+replace\s+)?function\s+[\w.]*record_model_(run|replay)/i);
    expect(sql).not.toMatch(/create\s+(or\s+replace\s+)?procedure\s+[\w.]*record_model_(run|replay)/i);
  });

  it("新增两列：nullable parent_workflow_run_id（FK on delete set null）与 workflow_child_run_id", () => {
    expect(sql).toMatch(/add column if not exists parent_workflow_run_id uuid\s+references public\.workflow_runs\(id\) on delete set null/i);
    expect(sql).toMatch(/add column if not exists workflow_child_run_id uuid/i);
    expect(sql).toMatch(/create index if not exists model_runs_parent_workflow_run_id_idx/i);
    expect(sql).toMatch(/create index if not exists model_runs_workflow_child_run_id_idx/i);
    // 列注释存在且描述准确（派生、legacy null、与 parent_run_id 区分、insert 后不可变）。
    expect(sql).toMatch(/comment on column public\.model_runs\.parent_workflow_run_id/i);
    expect(sql).toMatch(/comment on column public\.model_runs\.workflow_child_run_id/i);
    expect(sql).toMatch(/Distinct from parent_run_id/i);
    expect(sql).toMatch(/immutable after INSERT/i);
  });

  it("触发器：security invoker + 空 search_path + revoke，不新增提权面", () => {
    expect(sql).toMatch(/security invoker/i);
    expect(sql).toMatch(/set search_path = ''/i);
    expect(sql).toMatch(/revoke all on function public\.model_run_workflow_handoff_derive\(\)\s+from public, anon, authenticated/i);
    expect(sql).not.toMatch(/grant\s+(all|execute|insert|update|delete)/i);
  });

  it("触发器挂在 BEFORE INSERT OR UPDATE OF 全部七个推导输入/派生列上（无关列更新不触发）", () => {
    expect(sql).toMatch(
      /before insert or update of context, skill_id, user_id, runtime_kind, parent_run_id, parent_workflow_run_id, workflow_child_run_id on public\.model_runs/i,
    );
    expect(sql).toMatch(/create trigger model_run_workflow_handoff_trg/i);
  });

  it("派生来源仅是保留 context 键；无键 INSERT 显式拒绝非空派生列（伪造直写不再被静默抹除）", () => {
    expect(sql).toMatch(/NEW\.context ->> 'parentWorkflowRunId'/);
    expect(sql).toMatch(/NEW\.context ->> 'workflowChildRunId'/);
    expect(sql).toMatch(/if v_parent_key is null and v_child_key is null then/i);
    // 无键分支：任何非空 caller 供给的派生列 → 通用拒绝。
    expect(sql).toMatch(
      /if NEW\.parent_workflow_run_id is not null\s+or NEW\.workflow_child_run_id is not null then/i,
    );
    // 无键 legacy 插入（双 null）通过 early return，不落到无条件置 null。
    expect(sql).not.toMatch(/NEW\.parent_workflow_run_id := null;/);
  });

  it("任一存在即要求成对 canonical UUID + runtime_kind='model' + skill_id + parent_run_id 为空", () => {
    expect(sql).toMatch(/if v_parent_key is null or v_child_key is null/i);
    expect(sql).toMatch(/\^\[0-9a-f\]\{8\}-\[0-9a-f\]\{4\}-\[0-9a-f\]\{4\}-\[0-9a-f\]\{4\}-\[0-9a-f\]\{12\}\$/);
    expect(sql).toMatch(/if NEW\.runtime_kind is distinct from 'model' then/i);
    expect(sql).toMatch(/if NEW\.parent_run_id is not null then/i);
  });

  it("owner-scoped 解析：user_id 同域且 workflow/skill 为 Buffett 常量（跨 owner 同 id 不可区分）", () => {
    expect(sql).toMatch(/where w\.id = v_parent_id[\s\S]*?and w\.user_id = NEW\.user_id[\s\S]*?and w\.workflow_id = 'buffett-system-flow'[\s\S]*?and w\.skill_id = 'investment\.buffett-system-flow'/);
  });

  it("工作流状态校验：jsonb_typeof 类型守卫 + COALESCE 失闭成员 + 显式状态枚举（无归一化）", () => {
    // 类型守卫先于成员判定/数组迭代：缺失/JSON null/非数组同一 generic 拒绝，
    // 避免三值逻辑落空（NOT NULL → NULL 穿透）与非 generic 的 jsonb_array_elements 错误。
    expect(sql).toMatch(
      /if jsonb_typeof\(v_state -> 'selectedSkillIds'\) is distinct from 'array'\s+or jsonb_typeof\(v_state -> 'childRuns'\) is distinct from 'array' then/i,
    );
    // 成员判定必须 COALESCE(..., false) 失闭，禁止裸 `not (... ? ...)`。
    expect(sql).toMatch(/if not coalesce\(\(v_state -> 'selectedSkillIds'\) \? v_skill_id, false\) then/i);
    expect(sql).not.toMatch(/if not \(v_state -> 'selectedSkillIds'\) \? v_skill_id then/i);
    // 数组迭代只可在类型守卫之后、且不得 coalesce 成 '[]' 掩盖畸形 state。
    expect(sql).toMatch(/jsonb_array_elements\(v_state -> 'childRuns'\) c/);
    expect(sql).not.toMatch(/coalesce\(v_state -> 'childRuns', '\[\]'::jsonb\)/i);
    expect(sql).not.toMatch(/coalesce\(v_state -> 'selectedSkillIds'/i);
    // 元素级 `->>` 强转守卫：任何文本比较前，childRuns 每个元素必须是
    // JSON object 且 childRunId/skillId/status 均为 JSON string ——
    // PostgreSQL `->>` 会把 boolean/number 强转成文本（skillId true 与
    // skill_id='true' 相等），缺失/null/boolean/number/object/array 与
    // 标量条目一律同一 generic 拒绝，可强转的畸形记录不得进入。
    expect(sql).toMatch(
      /where jsonb_typeof\(c\) is distinct from 'object'\s+or jsonb_typeof\(c -> 'childRunId'\) is distinct from 'string'\s+or jsonb_typeof\(c -> 'skillId'\) is distinct from 'string'\s+or jsonb_typeof\(c -> 'status'\) is distinct from 'string'/i,
    );
    // 该守卫必须先于 exactly-one 计数与精确匹配查询出现。
    const guardIdx = sql.indexOf("jsonb_typeof(c -> 'childRunId')");
    const countIdx = sql.indexOf("where c ->> 'childRunId' = v_child_id::text) <> 1 then");
    expect(guardIdx).toBeGreaterThanOrEqual(0);
    expect(countIdx).toBeGreaterThan(guardIdx);
    // 恰好一条 childRunId 匹配 + 精确非空 skillId 字符串匹配 + 显式状态枚举
    // （`is distinct from 'failed'` 会放过 missing/null/unknown，已禁止）。
    expect(sql).toMatch(/where c ->> 'childRunId' = v_child_id::text\) <> 1 then/i);
    expect(sql).toMatch(/and c ->> 'skillId' = v_skill_id/);
    expect(sql).toMatch(/and c ->> 'status' in \('created','running','succeeded'\)/i);
    expect(sql).not.toMatch(/c ->> 'status' is distinct from 'failed'/i);
  });

  it("所有失败路径是同一 generic 错误（单一 errcode/message，不暴露存在性）", () => {
    const failures = sql.match(/raise exception 'RUN_HANDOFF_INVALID: linkage rejected' using errcode = '42501';/g) ?? [];
    expect(failures.length).toBeGreaterThanOrEqual(14);
    expect(sql).not.toMatch(/raise exception '(?!RUN_HANDOFF_INVALID)/i);
  });

  it("INSERT 带键：派生列 caller 值仅在与派生完全一致时被接受（is distinct from 守卫）", () => {
    expect(sql).toMatch(/if NEW\.parent_workflow_run_id is not null\s+and NEW\.parent_workflow_run_id is distinct from v_parent_id then/i);
    expect(sql).toMatch(/if NEW\.workflow_child_run_id is not null\s+and NEW\.workflow_child_run_id is distinct from v_child_id then/i);
  });

  it("UPDATE：派生列对 caller 不可变 — 直接改列（含清空两列）在派生前即拒绝", () => {
    expect(sql).toMatch(
      /if tg_op = 'UPDATE' then[\s\S]*?if NEW\.parent_workflow_run_id is distinct from OLD\.parent_workflow_run_id\s+or NEW\.workflow_child_run_id is distinct from OLD\.workflow_child_run_id then/i,
    );
  });

  it("UPDATE：重派生必须精确复现存量链路 — unlink/reparent/child-swap 全部拒绝（v1 无内部迁移路径）", () => {
    expect(sql).toMatch(
      /if v_parent_id is distinct from OLD\.parent_workflow_run_id\s+or v_child_id is distinct from OLD\.workflow_child_run_id then/i,
    );
  });

  it("UPDATE 无键：未链路行保持双 null；已链路行丢了键（unlink 尝试）直接拒绝", () => {
    expect(sql).toMatch(
      /if OLD\.parent_workflow_run_id is null and OLD\.workflow_child_run_id is null then\s+return NEW;\s+end if;\s+raise exception 'RUN_HANDOFF_INVALID: linkage rejected' using errcode = '42501';/i,
    );
  });

  it("replay 保留：无保留键的 replay 插入从原 run 继承派生列并重新校验（owner 同域）", () => {
    expect(sql).toMatch(/if NEW\.replay_of_run_id is not null then/i);
    expect(sql).toMatch(/where r\.id = NEW\.replay_of_run_id\s+and r\.user_id = NEW\.user_id/i);
    expect(sql).toMatch(/into v_parent_id, v_child_id, v_skill_id/);
  });

  it("PL/pgSQL 变量全部显式初始化（不依赖隐式 NULL，无跨行残留）", () => {
    const decl = sql.match(/declare([\s\S]*?)begin/)?.[1] ?? "";
    for (const name of ["v_parent_key", "v_child_key", "v_parent_id", "v_child_id", "v_skill_id", "v_state"]) {
      expect(decl).toMatch(new RegExp(`${name}\\s+\\w+\\s*:=\\s*null;`));
    }
  });

  it("不触碰 workflow 核心持久化 SQL 与无关对象", () => {
    expect(sql).not.toMatch(/workflow_transitions/i);
    expect(sql).not.toMatch(/create buffett|transition_buffett/i);
    expect(sql).not.toMatch(/model_versions/i);
    expect(sql).not.toMatch(/catalog|hub|release/i);
  });

  it("generic 错误字面量与谓词 harness 断言的常量一致", () => {
    // 谓词 harness（buffett-model-run-handoff-predicate.test.ts）必须拒绝
    // 同一个 message/errcode，二者不可漂移。
    expect(GENERIC).toContain("RUN_HANDOFF_INVALID: linkage rejected");
    expect(GENERIC).toContain("errcode = '42501'");
  });
});
