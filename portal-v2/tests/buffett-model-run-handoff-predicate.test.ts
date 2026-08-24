// WP-2E handoff 触发器纯谓词 harness：逐分支镜像 0016 迁移中
// model_run_workflow_handoff_derive() 的判定逻辑，并按 PostgreSQL 的
// NULL / IS DISTINCT FROM 三值语义执行完整的行为矩阵：
//   no-key legacy / forged insert / forged update / clear-both /
//   one-column change / valid new derivation / linked & unlinked replay /
//   unrelated update / owner A-B / child & skill mismatch。
// 本地没有本仓库专属的 Postgres/Supabase 测试 harness（运行中的容器属于
// 其他项目），因此该 harness 独立可执行，并与 SQL 分支静态绑定
// （见文件末尾的结构断言）——SQL 改动而 harness 未同步会 fail-closed。

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

type Uuid = string;

interface ModelRunRow {
  context: Record<string, unknown> | null;
  skill_id: string | null;
  user_id: Uuid;
  runtime_kind: string | null;
  parent_run_id: Uuid | null;
  parent_workflow_run_id: Uuid | null;
  workflow_child_run_id: Uuid | null;
  replay_of_run_id: Uuid | null;
}

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type JsonObject = { [key: string]: Json };

interface ChildRun {
  childRunId?: string | null;
  skillId?: string | null;
  status?: string | null;
}

interface WorkflowRun {
  id: Uuid;
  user_id: Uuid;
  workflow_id: string;
  skill_id: string;
  /** 镜像 workflow_runs.state jsonb：可为 JSON null；键可缺失/为任意 JSON 类型。 */
  state: { selectedSkillIds?: Json; childRuns?: Json } | null;
}

/** jsonb_typeof：键缺失（SQL NULL）→ null；其余返回 JSON 类型名。 */
function jsonbTypeof(v: Json | undefined): "object" | "array" | "string" | "number" | "boolean" | "null" | null {
  if (v === undefined) return null;
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  if (typeof v === "object") return "object";
  return typeof v as "string" | "number" | "boolean";
}

/** `COALESCE(x, false)`：三值布尔只有显式 true 才通过（NULL 失闭为 false）。 */
function coalesceFalse(b: boolean | null): boolean {
  return b === true;
}

/** `c -> 'key'`：元素必须是 object，否则 SQL NULL（键缺失 → SQL NULL）。 */
function jsonbGet(el: Json, key: string): Json | undefined {
  if (typeof el !== "object" || el === null || Array.isArray(el)) return undefined;
  const v = (el as JsonObject)[key];
  return v === undefined ? undefined : v;
}

/**
 * `c ->> 'key'`：忠实镜像 PostgreSQL 的文本强转 —— object/array 值与
 * 元素非 object 时为 SQL NULL；string 原样；boolean → 'true'/'false'；
 * number → 其 JSON 数字文本（1 → '1'，1.5 → '1.5'）。正是这个强转使得
 * JSON boolean skillId true 会与 skill_id = 'true' 比较相等，因此 SQL 在
 * 任何文本比较前都用 jsonb_typeof(...) = 'string' 守卫（见下方元素级守卫）。
 */
function jsonbText(el: Json, key: string): string | null {
  if (typeof el !== "object" || el === null || Array.isArray(el)) return null;
  const v = (el as JsonObject)[key];
  if (v === undefined || v === null) return null;
  if (typeof v === "string") return v;
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "number") return String(v);
  return null; // object / array
}

/** 模拟 model_runs 全表（按 id），供 replay 继承查询。 */
type ModelRuns = Map<Uuid, ModelRunRow>;
/** 模拟 workflow_runs 全表（按 id）。 */
type WorkflowRuns = Map<Uuid, WorkflowRun>;

interface World {
  modelRuns: ModelRuns;
  workflowRuns: WorkflowRuns;
}

/** PostgreSQL NULL 语义下的 `a IS DISTINCT FROM b`。 */
function isDistinctFrom<T>(a: T | null, b: T | null): boolean {
  if (a === null && b === null) return false;
  if (a === null || b === null) return true;
  return a !== b;
}

/** `context ->> 'key'` + `nullif(..., '')`：缺失键或空串 → NULL。 */
function contextText(context: Record<string, unknown> | null, key: string): string | null {
  if (context === null) return null;
  const v = context[key];
  if (v === undefined || v === null) return null;
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return s === "" ? null : s;
}

const CANONICAL_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** 显式允许的 child 状态枚举（镜像 SQL `IN ('created','running','succeeded')`）。 */
const ALLOWED_CHILD_STATUSES: readonly string[] = ["created", "running", "succeeded"];

export type TriggerOutcome =
  | { ok: true; parent_workflow_run_id: Uuid | null; workflow_child_run_id: Uuid | null }
  | { ok: false; message: string; errcode: string };

/** 镜像 0016 触发器函数的判定（INSERT / UPDATE OF 七列）。 */
export function simulateHandoffTrigger(
  world: World,
  op: "INSERT" | "UPDATE",
  newRow: ModelRunRow,
  oldRow: ModelRunRow | null,
): TriggerOutcome {
  const reject = (): TriggerOutcome => ({
    ok: false,
    message: "RUN_HANDOFF_INVALID: linkage rejected",
    errcode: "42501",
  });

  // declare 块：所有变量显式 := null（不依赖隐式初始化）。
  let v_parent_key: string | null = null;
  let v_child_key: string | null = null;
  let v_parent_id: Uuid | null = null;
  let v_child_id: Uuid | null = null;
  let v_skill_id: string | null = null;

  v_parent_key = contextText(newRow.context, "parentWorkflowRunId");
  v_child_key = contextText(newRow.context, "workflowChildRunId");

  if (op === "UPDATE" && oldRow) {
    // 派生列对 caller 不可变：任何直接改动（含清空两列）先拒绝。
    if (
      isDistinctFrom(newRow.parent_workflow_run_id, oldRow.parent_workflow_run_id) ||
      isDistinctFrom(newRow.workflow_child_run_id, oldRow.workflow_child_run_id)
    ) {
      return reject();
    }
  }

  if (v_parent_key === null && v_child_key === null) {
    if (op === "INSERT") {
      // 无键：任何非空 caller 供给派生列 = 伪造直写 → 拒绝（绝不静默抹除）。
      if (newRow.parent_workflow_run_id !== null || newRow.workflow_child_run_id !== null) {
        return reject();
      }
      if (newRow.replay_of_run_id !== null) {
        const orig = world.modelRuns.get(newRow.replay_of_run_id);
        if (orig && orig.user_id === newRow.user_id) {
          v_parent_id = orig.parent_workflow_run_id;
          v_child_id = orig.workflow_child_run_id;
          v_skill_id = orig.skill_id;
        }
      }
      if (v_parent_id === null && v_child_id === null) {
        return { ok: true, parent_workflow_run_id: null, workflow_child_run_id: null };
      }
    } else if (oldRow) {
      // UPDATE 无键：无推导输入。未链路行保持双 null；已链路行丢了键 → 无法
      // 重派生存量不可变链路 = unlink 尝试 → 拒绝（v1 无迁移路径）。
      if (oldRow.parent_workflow_run_id === null && oldRow.workflow_child_run_id === null) {
        return { ok: true, parent_workflow_run_id: null, workflow_child_run_id: null };
      }
      return reject();
    }
  } else {
    // 成对 canonical（小写）UUID。
    if (
      v_parent_key === null ||
      v_child_key === null ||
      !CANONICAL_UUID.test(v_parent_key) ||
      !CANONICAL_UUID.test(v_child_key)
    ) {
      return reject();
    }
    v_parent_id = v_parent_key;
    v_child_id = v_child_key;
    v_skill_id = newRow.skill_id;
  }

  // 共享校验。
  if (isDistinctFrom(newRow.runtime_kind, "model")) return reject();
  if (v_skill_id === null) return reject();
  if (newRow.parent_run_id !== null) return reject();

  // owner-scoped 的 Buffett 工作流解析。
  const wf = v_parent_id === null ? undefined : world.workflowRuns.get(v_parent_id);
  if (
    !wf ||
    wf.user_id !== newRow.user_id ||
    wf.workflow_id !== "buffett-system-flow" ||
    wf.skill_id !== "investment.buffett-system-flow"
  ) {
    return reject();
  }
  // JSON 类型守卫（jsonb_typeof(...) IS DISTINCT FROM 'array'）：缺失/JSON
  // null/非数组（object 等）一律同一 generic 拒绝 —— 任何 coalesce-to-'[]'
  // 归一化都不允许掩盖畸形 state。
  const selectedRaw: Json | undefined = wf.state === null ? undefined : (wf.state["selectedSkillIds"] as Json | undefined);
  const childRunsRaw: Json | undefined = wf.state === null ? undefined : (wf.state["childRuns"] as Json | undefined);
  if (jsonbTypeof(selectedRaw) !== "array" || jsonbTypeof(childRunsRaw) !== "array") return reject();
  // COALESCE((v_state -> 'selectedSkillIds') ? v_skill_id, false) 失闭成员判定。
  if (!coalesceFalse((selectedRaw as Json[]).includes(v_skill_id as Json))) return reject();

  const children = childRunsRaw as Json[];
  // 元素级类型守卫（镜像 SQL `jsonb_typeof(c) is distinct from 'object'` +
  // 三个字段 `= 'string'`）：`->>` 会把 boolean/number 强转成文本，必须在
  // 任何文本比较前失闭 —— 标量条目与缺失/null/boolean/number/object/array
  // 字段一律同一 generic 拒绝，可强转的畸形记录无法进入，exactly-one
  // 计数只统计结构合法的 string childRunId 匹配。
  for (const c of children) {
    if (jsonbTypeof(c) !== "object") return reject();
    if (
      jsonbTypeof(jsonbGet(c, "childRunId")) !== "string" ||
      jsonbTypeof(jsonbGet(c, "skillId")) !== "string" ||
      jsonbTypeof(jsonbGet(c, "status")) !== "string"
    ) {
      return reject();
    }
  }
  if (children.filter((c) => jsonbText(c, "childRunId") === v_child_id).length !== 1) return reject();
  // 精确非空字符串匹配 + 显式状态枚举：missing/null/unknown/failed 全拒绝。
  if (
    !children.some(
      (c) =>
        jsonbText(c, "childRunId") === v_child_id &&
        jsonbText(c, "skillId") === v_skill_id &&
        ALLOWED_CHILD_STATUSES.includes(jsonbText(c, "status") ?? "__missing__"),
    )
  ) {
    return reject();
  }

  if (op === "INSERT") {
    // 带键：caller 值仅在与派生完全一致时被接受。
    if (
      newRow.parent_workflow_run_id !== null &&
      isDistinctFrom(newRow.parent_workflow_run_id, v_parent_id)
    ) {
      return reject();
    }
    if (
      newRow.workflow_child_run_id !== null &&
      isDistinctFrom(newRow.workflow_child_run_id, v_child_id)
    ) {
      return reject();
    }
  } else if (oldRow) {
    // UPDATE：重派生必须精确复现存量链路（unlink/reparent/child-swap 拒绝）。
    if (
      isDistinctFrom(v_parent_id, oldRow.parent_workflow_run_id) ||
      isDistinctFrom(v_child_id, oldRow.workflow_child_run_id)
    ) {
      return reject();
    }
  }

  return { ok: true, parent_workflow_run_id: v_parent_id, workflow_child_run_id: v_child_id };
}

// ─── fixture ────────────────────────────────────────────────────────────────

const OWNER_A = "11111111-1111-1111-1111-111111111111";
const OWNER_B = "22222222-2222-2222-2222-222222222222";
const WF_A = "aaaaaaaa-0000-0000-0000-000000000001";
const CHILD_A = "cccccccc-0000-0000-0000-000000000001";
const CHILD_OTHER = "cccccccc-0000-0000-0000-000000000002";
const RUN_MODEL = "model-investment-uw";
const ORIG_RUN = "dddddddd-0000-0000-0000-000000000001";

function buffettWorkflow(overrides: Partial<WorkflowRun> = {}): WorkflowRun {
  return {
    id: WF_A,
    user_id: OWNER_A,
    workflow_id: "buffett-system-flow",
    skill_id: "investment.buffett-system-flow",
    state: {
      selectedSkillIds: [RUN_MODEL],
      childRuns: [{ childRunId: CHILD_A, skillId: RUN_MODEL, status: "succeeded" }],
    },
    ...overrides,
  };
}

function linkedContext(): Record<string, unknown> {
  return { parentWorkflowRunId: WF_A, workflowChildRunId: CHILD_A };
}

function baseRun(overrides: Partial<ModelRunRow> = {}): ModelRunRow {
  return {
    context: {},
    skill_id: RUN_MODEL,
    user_id: OWNER_A,
    runtime_kind: "model",
    parent_run_id: null,
    parent_workflow_run_id: null,
    workflow_child_run_id: null,
    replay_of_run_id: null,
    ...overrides,
  };
}

function makeWorld(wf?: WorkflowRuns, orig?: ModelRunRow): World {
  const modelRuns: ModelRuns = new Map();
  if (orig) modelRuns.set(ORIG_RUN, orig);
  return { modelRuns, workflowRuns: wf ?? new Map([[WF_A, buffettWorkflow()]]) };
}

function expectReject(outcome: TriggerOutcome): void {
  expect(outcome.ok).toBe(false);
  if (!outcome.ok) {
    // 唯一的 generic 错误：message/errcode 与 SQL 完全一致，不可区分。
    expect(outcome.message).toBe("RUN_HANDOFF_INVALID: linkage rejected");
    expect(outcome.errcode).toBe("42501");
  }
}

// ─── 行为矩阵 ────────────────────────────────────────────────────────────────

describe("handoff 触发器谓词矩阵（镜像 0016 SQL 分支）", () => {
  it("no-key legacy 插入：双 null 供给 → 双 null 通过", () => {
    const out = simulateHandoffTrigger(makeWorld(), "INSERT", baseRun(), null);
    expect(out).toEqual({ ok: true, parent_workflow_run_id: null, workflow_child_run_id: null });
  });

  it("forged insert（无键 + 非空派生列）：拒绝而非静默抹除（父列 / 子列 / 双列）", () => {
    const world = makeWorld();
    expectReject(simulateHandoffTrigger(world, "INSERT", baseRun({ parent_workflow_run_id: WF_A }), null));
    expectReject(simulateHandoffTrigger(world, "INSERT", baseRun({ workflow_child_run_id: CHILD_A }), null));
    expectReject(
      simulateHandoffTrigger(world, "INSERT", baseRun({ parent_workflow_run_id: WF_A, workflow_child_run_id: CHILD_A }), null),
    );
  });

  it("valid new derivation（带键 + caller 派生列双 null）：从派生填充", () => {
    const out = simulateHandoffTrigger(makeWorld(), "INSERT", baseRun({ context: linkedContext() }), null);
    expect(out).toEqual({ ok: true, parent_workflow_run_id: WF_A, workflow_child_run_id: CHILD_A });
  });

  it("带键 + caller 值与派生完全一致：接受；任一列不一致：拒绝", () => {
    const world = makeWorld();
    const exact = baseRun({ context: linkedContext(), parent_workflow_run_id: WF_A, workflow_child_run_id: CHILD_A });
    expect(simulateHandoffTrigger(world, "INSERT", exact, null)).toEqual({
      ok: true,
      parent_workflow_run_id: WF_A,
      workflow_child_run_id: CHILD_A,
    });
    expectReject(
      simulateHandoffTrigger(world, "INSERT", baseRun({ context: linkedContext(), parent_workflow_run_id: WF_A, workflow_child_run_id: CHILD_OTHER }), null),
    );
    expectReject(
      simulateHandoffTrigger(world, "INSERT", baseRun({ context: linkedContext(), workflow_child_run_id: CHILD_OTHER }), null),
    );
  });

  it("linked replay（无键 + 原 run 带链路 + owner 同域）：继承并保留精确 parent/child", () => {
    const orig = baseRun({
      context: linkedContext(),
      parent_workflow_run_id: WF_A,
      workflow_child_run_id: CHILD_A,
    });
    const world = makeWorld(undefined, orig);
    const replay = baseRun({ replay_of_run_id: ORIG_RUN, skill_id: null });
    const out = simulateHandoffTrigger(world, "INSERT", replay, null);
    expect(out).toEqual({ ok: true, parent_workflow_run_id: WF_A, workflow_child_run_id: CHILD_A });
  });

  it("unlinked replay（原 run 无链路）：保持双 null", () => {
    const world = makeWorld(undefined, baseRun());
    const out = simulateHandoffTrigger(world, "INSERT", baseRun({ replay_of_run_id: ORIG_RUN }), null);
    expect(out).toEqual({ ok: true, parent_workflow_run_id: null, workflow_child_run_id: null });
  });

  it("跨 owner replay（原 run 属 owner B）：继承不到任何链路，保持双 null", () => {
    const origB = baseRun({
      user_id: OWNER_B,
      context: linkedContext(),
      parent_workflow_run_id: WF_A,
      workflow_child_run_id: CHILD_A,
    });
    const world = makeWorld(undefined, origB);
    const out = simulateHandoffTrigger(world, "INSERT", baseRun({ replay_of_run_id: ORIG_RUN }), null);
    expect(out).toEqual({ ok: true, parent_workflow_run_id: null, workflow_child_run_id: null });
  });

  it("owner A/B：跨 owner 的 workflow 解析不可区分（同 id 不同 owner → 同一 generic 拒绝）", () => {
    const world = makeWorld(new Map([[WF_A, buffettWorkflow({ user_id: OWNER_B })]]));
    const out = simulateHandoffTrigger(world, "INSERT", baseRun({ context: linkedContext(), user_id: OWNER_A }), null);
    expectReject(out);
  });

  it("child/skill mismatch：childRuns 无此 child、skillId 不一致、status=failed 均拒绝", () => {
    const noChild = makeWorld(new Map([[WF_A, buffettWorkflow({ state: { selectedSkillIds: [RUN_MODEL], childRuns: [] } })]]));
    expectReject(simulateHandoffTrigger(noChild, "INSERT", baseRun({ context: linkedContext() }), null));

    const dupChild = makeWorld(
      new Map([
        [
          WF_A,
          buffettWorkflow({
            state: {
              selectedSkillIds: [RUN_MODEL],
              childRuns: [
                { childRunId: CHILD_A, skillId: RUN_MODEL, status: "succeeded" },
                { childRunId: CHILD_A, skillId: RUN_MODEL, status: "succeeded" },
              ],
            },
          }),
        ],
      ]),
    );
    expectReject(simulateHandoffTrigger(dupChild, "INSERT", baseRun({ context: linkedContext() }), null));

    const wrongSkill = makeWorld(
      new Map([[WF_A, buffettWorkflow({ state: { selectedSkillIds: [RUN_MODEL], childRuns: [{ childRunId: CHILD_A, skillId: "other.skill", status: "succeeded" }] } })]]),
    );
    expectReject(simulateHandoffTrigger(wrongSkill, "INSERT", baseRun({ context: linkedContext() }), null));

    const failed = makeWorld(
      new Map([[WF_A, buffettWorkflow({ state: { selectedSkillIds: [RUN_MODEL], childRuns: [{ childRunId: CHILD_A, skillId: RUN_MODEL, status: "failed" }] } })]]),
    );
    expectReject(simulateHandoffTrigger(failed, "INSERT", baseRun({ context: linkedContext() }), null));

    const notSelected = makeWorld(
      new Map([[WF_A, buffettWorkflow({ state: { selectedSkillIds: [], childRuns: [{ childRunId: CHILD_A, skillId: RUN_MODEL, status: "succeeded" }] } })]]),
    );
    expectReject(simulateHandoffTrigger(notSelected, "INSERT", baseRun({ context: linkedContext() }), null));
  });

  // ─── PostgreSQL 三值逻辑 / JSON 类型语义（reviewer counterexample 矩阵） ────

  it("selectedSkillIds 缺失 / JSON null / object：同一 generic 拒绝（NOT NULL 落空不可穿透）", () => {
    for (const bad of [undefined, null, { [RUN_MODEL]: true }] as Json[]) {
      const state: WorkflowRun["state"] =
        bad === undefined
          ? { childRuns: [{ childRunId: CHILD_A, skillId: RUN_MODEL, status: "succeeded" }] }
          : { selectedSkillIds: bad, childRuns: [{ childRunId: CHILD_A, skillId: RUN_MODEL, status: "succeeded" }] };
      const world = makeWorld(new Map([[WF_A, buffettWorkflow({ state })]]));
      expectReject(simulateHandoffTrigger(world, "INSERT", baseRun({ context: linkedContext() }), null));
    }
  });

  it("childRuns 缺失 / JSON null / object：同一 generic 拒绝（不再 coalesce 成 []）", () => {
    for (const bad of [undefined, null, { [CHILD_A]: "x" }] as Json[]) {
      const state: WorkflowRun["state"] =
        bad === undefined
          ? { selectedSkillIds: [RUN_MODEL] }
          : { selectedSkillIds: [RUN_MODEL], childRuns: bad };
      const world = makeWorld(new Map([[WF_A, buffettWorkflow({ state })]]));
      expectReject(simulateHandoffTrigger(world, "INSERT", baseRun({ context: linkedContext() }), null));
    }
  });

  it("state 本身为 JSON null：jsonb_typeof(NULL) IS DISTINCT FROM 'array' → 拒绝", () => {
    const world = makeWorld(new Map([[WF_A, buffettWorkflow({ state: null })]]));
    expectReject(simulateHandoffTrigger(world, "INSERT", baseRun({ context: linkedContext() }), null));
  });

  it("child status 缺失 / null / 未知串 / failed：全部拒绝（显式枚举而非 ≠ failed）", () => {
    for (const bad of [undefined, null, "unknown", "failed"] as (string | null | undefined)[]) {
      const entry: Json =
        bad === undefined
          ? { childRunId: CHILD_A, skillId: RUN_MODEL }
          : { childRunId: CHILD_A, skillId: RUN_MODEL, status: bad };
      const world = makeWorld(
        new Map([[WF_A, buffettWorkflow({ state: { selectedSkillIds: [RUN_MODEL], childRuns: [entry] } })]]),
      );
      expectReject(simulateHandoffTrigger(world, "INSERT", baseRun({ context: linkedContext() }), null));
    }
  });

  it("child 缺 skillId / 缺 childRunId（或为 null）：精确非空字符串匹配失败 → 拒绝", () => {
    const noSkill = makeWorld(
      new Map([[WF_A, buffettWorkflow({ state: { selectedSkillIds: [RUN_MODEL], childRuns: [{ childRunId: CHILD_A, status: "succeeded" }] } })]]),
    );
    expectReject(simulateHandoffTrigger(noSkill, "INSERT", baseRun({ context: linkedContext() }), null));

    const nullSkill = makeWorld(
      new Map([[WF_A, buffettWorkflow({ state: { selectedSkillIds: [RUN_MODEL], childRuns: [{ childRunId: CHILD_A, skillId: null, status: "succeeded" }] } })]]),
    );
    expectReject(simulateHandoffTrigger(nullSkill, "INSERT", baseRun({ context: linkedContext() }), null));

    const noChildId = makeWorld(
      new Map([[WF_A, buffettWorkflow({ state: { selectedSkillIds: [RUN_MODEL], childRuns: [{ skillId: RUN_MODEL, status: "succeeded" }] } })]]),
    );
    expectReject(simulateHandoffTrigger(noChildId, "INSERT", baseRun({ context: linkedContext() }), null));

    const nullChildId = makeWorld(
      new Map([[WF_A, buffettWorkflow({ state: { selectedSkillIds: [RUN_MODEL], childRuns: [{ childRunId: null, skillId: RUN_MODEL, status: "succeeded" }] } })]]),
    );
    expectReject(simulateHandoffTrigger(nullChildId, "INSERT", baseRun({ context: linkedContext() }), null));
  });

  it("`->>` 文本强转对照矩阵：boolean/number 字段在旧语义下本会匹配，现被元素级守卫拒绝", () => {
    // skillId 为 JSON boolean true，模型 run 的 skill_id = 'true'：
    // PostgreSQL `c ->> 'skillId'` 强转成 'true'，旧 SQL（无类型守卫）会
    // 比较相等并接受 —— 本 harness 的 jsonbText 现在忠实复现该强转
    // （返回 'true'），但元素级 jsonb_typeof 守卫在其之前失闭拒绝。
    const coercedSkill = makeWorld(
      new Map([
        [
          WF_A,
          buffettWorkflow({
            state: {
              selectedSkillIds: ["true"],
              childRuns: [{ childRunId: CHILD_A, skillId: true, status: "succeeded" } as unknown as Json],
            },
          }),
        ],
      ]),
    );
    expectReject(
      simulateHandoffTrigger(coercedSkill, "INSERT", baseRun({ context: linkedContext(), skill_id: "true" }), null),
    );
    // 证明强转确实存在：若无守卫，jsonbText 会把 true 变成 'true' 与 skill_id 相等。
    expect(jsonbText({ childRunId: CHILD_A, skillId: true } as unknown as Json, "skillId")).toBe("true");
    expect(jsonbText({ n: 1 } as Json, "n")).toBe("1");

    // number skillId（1 与 skill_id='1'）同样强转匹配过，现拒绝。
    const numericSkill = makeWorld(
      new Map([
        [
          WF_A,
          buffettWorkflow({
            state: {
              selectedSkillIds: ["1"],
              childRuns: [{ childRunId: CHILD_A, skillId: 1, status: "succeeded" } as unknown as Json],
            },
          }),
        ],
      ]),
    );
    expectReject(
      simulateHandoffTrigger(numericSkill, "INSERT", baseRun({ context: linkedContext(), skill_id: "1" }), null),
    );

    // boolean status（强转成 'true'，不在允许枚举内）→ 拒绝。
    const booleanStatus = makeWorld(
      new Map([
        [
          WF_A,
          buffettWorkflow({
            state: {
              selectedSkillIds: [RUN_MODEL],
              childRuns: [{ childRunId: CHILD_A, skillId: RUN_MODEL, status: true } as unknown as Json],
            },
          }),
        ],
      ]),
    );
    expectReject(simulateHandoffTrigger(booleanStatus, "INSERT", baseRun({ context: linkedContext() }), null));

    // boolean childRunId：元素级守卫直接拒绝（exactly-one 计数也数不中）。
    const coercedChildId = makeWorld(
      new Map([
        [
          WF_A,
          buffettWorkflow({
            state: {
              selectedSkillIds: [RUN_MODEL],
              childRuns: [{ childRunId: true, skillId: RUN_MODEL, status: "succeeded" } as unknown as Json],
            },
          }),
        ],
      ]),
    );
    expectReject(simulateHandoffTrigger(coercedChildId, "INSERT", baseRun({ context: linkedContext() }), null));
  });

  it("childRuns 标量条目（string/number/boolean/null 元素）：同一 generic 拒绝（不泄漏非 generic 错误）", () => {
    for (const scalar of ["x", 1, true, null] as Json[]) {
      const world = makeWorld(
        new Map([
          [
            WF_A,
            buffettWorkflow({
              state: {
                selectedSkillIds: [RUN_MODEL],
                childRuns: [
                  { childRunId: CHILD_A, skillId: RUN_MODEL, status: "succeeded" },
                  scalar,
                ],
              },
            }),
          ],
        ]),
      );
      expectReject(simulateHandoffTrigger(world, "INSERT", baseRun({ context: linkedContext() }), null));
    }
  });

  it("合法 string 字段（含布尔形字符串 skill_id='true'）：守卫后照常通过", () => {
    const world = makeWorld(
      new Map([
        [
          WF_A,
          buffettWorkflow({
            state: {
              selectedSkillIds: ["true"],
              childRuns: [{ childRunId: CHILD_A, skillId: "true", status: "succeeded" }],
            },
          }),
        ],
      ]),
    );
    const out = simulateHandoffTrigger(world, "INSERT", baseRun({ context: linkedContext(), skill_id: "true" }), null);
    expect(out).toEqual({ ok: true, parent_workflow_run_id: WF_A, workflow_child_run_id: CHILD_A });
  });

  it("三种允许状态 created / running / succeeded：全部通过", () => {
    for (const status of ["created", "running", "succeeded"]) {
      const world = makeWorld(
        new Map([[WF_A, buffettWorkflow({ state: { selectedSkillIds: [RUN_MODEL], childRuns: [{ childRunId: CHILD_A, skillId: RUN_MODEL, status }] } })]]),
      );
      const out = simulateHandoffTrigger(world, "INSERT", baseRun({ context: linkedContext() }), null);
      expect(out).toEqual({ ok: true, parent_workflow_run_id: WF_A, workflow_child_run_id: CHILD_A });
    }
  });

  it("unrelated update：派生列与推导输入未变 → 链路原样保留（不触发、不改动）", () => {    const oldRow = baseRun({ context: linkedContext(), parent_workflow_run_id: WF_A, workflow_child_run_id: CHILD_A });
    const out = simulateHandoffTrigger(makeWorld(), "UPDATE", { ...oldRow }, oldRow);
    expect(out).toEqual({ ok: true, parent_workflow_run_id: WF_A, workflow_child_run_id: CHILD_A });
  });

  it("forged update（直接改派生列）：改父列 / 改子列 / reparent / child-swap 均拒绝", () => {
    const oldRow = baseRun({ context: linkedContext(), parent_workflow_run_id: WF_A, workflow_child_run_id: CHILD_A });
    const world = makeWorld();
    expectReject(simulateHandoffTrigger(world, "UPDATE", { ...oldRow, parent_workflow_run_id: null }, oldRow));
    expectReject(simulateHandoffTrigger(world, "UPDATE", { ...oldRow, workflow_child_run_id: CHILD_OTHER }, oldRow));
    expectReject(simulateHandoffTrigger(world, "UPDATE", { ...oldRow, parent_workflow_run_id: WF_A, workflow_child_run_id: CHILD_OTHER }, oldRow));
  });

  it("clear-both（UPDATE 同时清空两派生列）：拒绝（含未触发直接清空的行）", () => {
    const oldRow = baseRun({ context: linkedContext(), parent_workflow_run_id: WF_A, workflow_child_run_id: CHILD_A });
    expectReject(
      simulateHandoffTrigger(makeWorld(), "UPDATE", { ...oldRow, parent_workflow_run_id: null, workflow_child_run_id: null }, oldRow),
    );
    // 只清一列同样拒绝。
    expectReject(simulateHandoffTrigger(makeWorld(), "UPDATE", { ...oldRow, workflow_child_run_id: null }, oldRow));
  });

  it("one-column change（UPDATE 只改 context 等推导输入、派生列不动）：链路复现则保留", () => {
    const oldRow = baseRun({ context: linkedContext(), parent_workflow_run_id: WF_A, workflow_child_run_id: CHILD_A });
    // context 增加无关键（保留键）→ 仍派生出同一链路 → 通过。
    const out = simulateHandoffTrigger(
      makeWorld(),
      "UPDATE",
      { ...oldRow, context: { ...linkedContext(), note: "x" } },
      oldRow,
    );
    expect(out).toEqual({ ok: true, parent_workflow_run_id: WF_A, workflow_child_run_id: CHILD_A });
  });

  it("UPDATE 试图改链路本身：清键（unlink）/ 换 parent / 换 child 全部拒绝", () => {
    const oldRow = baseRun({ context: linkedContext(), parent_workflow_run_id: WF_A, workflow_child_run_id: CHILD_A });
    const world = makeWorld();
    // unlink：清掉两个保留键。
    expectReject(simulateHandoffTrigger(world, "UPDATE", { ...oldRow, context: {} }, oldRow));
    // 换 child（上下文键换成另一 child，即使该 child 有效也不行 —— 无迁移路径）。
    expectReject(
      simulateHandoffTrigger(world, "UPDATE", { ...oldRow, context: { parentWorkflowRunId: WF_A, workflowChildRunId: CHILD_OTHER } }, oldRow),
    );
    // 无链路行试图在 UPDATE 时凭空建链（无键 → 有键）也拒绝。
    const unlinked = baseRun();
    expectReject(simulateHandoffTrigger(world, "UPDATE", { ...unlinked, context: linkedContext() }, unlinked));
  });

  it("runtime_kind / parent_run_id / skill 缺失 / 非法 UUID：同一 generic 拒绝", () => {
    const world = makeWorld();
    expectReject(simulateHandoffTrigger(world, "INSERT", baseRun({ context: linkedContext(), runtime_kind: "workflow" }), null));
    expectReject(simulateHandoffTrigger(world, "INSERT", baseRun({ context: linkedContext(), parent_run_id: "eeeeeeee-0000-0000-0000-000000000001" }), null));
    expectReject(simulateHandoffTrigger(world, "INSERT", baseRun({ context: linkedContext(), skill_id: null }), null));
    expectReject(
      simulateHandoffTrigger(world, "INSERT", baseRun({ context: { parentWorkflowRunId: WF_A.toUpperCase(), workflowChildRunId: CHILD_A } }), null),
    );
    expectReject(
      simulateHandoffTrigger(world, "INSERT", baseRun({ context: { parentWorkflowRunId: WF_A } }), null),
    );
    expectReject(
      simulateHandoffTrigger(world, "INSERT", baseRun({ context: { parentWorkflowRunId: "", workflowChildRunId: CHILD_A } }), null),
    );
  });
});

// ─── SQL ↔ harness 绑定断言（结构性 fail-closed） ───────────────────────────

describe("谓词 harness 与 0016 SQL 分支静态绑定", () => {
  const sql = readFileSync(
    resolve(__dirname, "../supabase/migrations/0016_buffett_model_run_handoff.sql"),
    "utf8",
  );
  const harness = readFileSync(resolve(__filename), "utf8");

  it("SQL 触发器列清单与 harness 支持的 UPDATE 输入一致（七列）", () => {
    expect(sql).toMatch(
      /before insert or update of context, skill_id, user_id, runtime_kind, parent_run_id, parent_workflow_run_id, workflow_child_run_id on public\.model_runs/i,
    );
  });

  it("SQL 中的关键守卫在 harness 中都有镜像分支（抽查成对文本）", () => {
    const pairs: Array<[RegExp, RegExp]> = [
      [
        /if NEW\.parent_workflow_run_id is not null\s+or NEW\.workflow_child_run_id is not null then/i,
        /newRow\.parent_workflow_run_id !== null \|\| newRow\.workflow_child_run_id !== null/,
      ],
      [
        /if NEW\.parent_workflow_run_id is distinct from OLD\.parent_workflow_run_id\s+or NEW\.workflow_child_run_id is distinct from OLD\.workflow_child_run_id then/i,
        /isDistinctFrom\(newRow\.parent_workflow_run_id, oldRow\.parent_workflow_run_id\) \|\|\s*\n?\s*isDistinctFrom\(newRow\.workflow_child_run_id, oldRow\.workflow_child_run_id\)/,
      ],
      [
        /if v_parent_id is distinct from OLD\.parent_workflow_run_id\s+or v_child_id is distinct from OLD\.workflow_child_run_id then/i,
        /isDistinctFrom\(v_parent_id, oldRow\.parent_workflow_run_id\) \|\|\s*\n?\s*isDistinctFrom\(v_child_id, oldRow\.workflow_child_run_id\)/,
      ],
      [
        /where r\.id = NEW\.replay_of_run_id\s+and r\.user_id = NEW\.user_id/i,
        /orig\.user_id === newRow\.user_id/,
      ],
      [
        /if jsonb_typeof\(v_state -> 'selectedSkillIds'\) is distinct from 'array'\s+or jsonb_typeof\(v_state -> 'childRuns'\) is distinct from 'array' then/i,
        /jsonbTypeof\(selectedRaw\) !== "array" \|\| jsonbTypeof\(childRunsRaw\) !== "array"/,
      ],
      [
        /if not coalesce\(\(v_state -> 'selectedSkillIds'\) \? v_skill_id, false\) then/i,
        /coalesceFalse\(\(selectedRaw as Json\[\]\)\.includes\(v_skill_id as Json\)\)/,
      ],
      [
        /where jsonb_typeof\(c\) is distinct from 'object'\s+or jsonb_typeof\(c -> 'childRunId'\) is distinct from 'string'\s+or jsonb_typeof\(c -> 'skillId'\) is distinct from 'string'\s+or jsonb_typeof\(c -> 'status'\) is distinct from 'string'/i,
        /jsonbTypeof\(c\) !== "object"[\s\S]*?jsonbTypeof\(jsonbGet\(c, "childRunId"\)\) !== "string" \|\|[\s\S]*?jsonbTypeof\(jsonbGet\(c, "skillId"\)\) !== "string" \|\|[\s\S]*?jsonbTypeof\(jsonbGet\(c, "status"\)\) !== "string"/,
      ],
      [
        /and c ->> 'status' in \('created','running','succeeded'\)/i,
        /ALLOWED_CHILD_STATUSES\.includes\(jsonbText\(c, "status"\) \?\? "__missing__"\)/,
      ],
    ];
    for (const [sqlRe, harnessRe] of pairs) {
      expect(sql).toMatch(sqlRe);
      expect(harness).toMatch(harnessRe);
    }
    // 无任何宽泛归一化掩盖畸形 state：SQL 不得把缺失/null 的 childRuns
    // coalesce 成 '[]'，harness 不得用 `?? []` 兜底。
    expect(sql).not.toMatch(/coalesce\(v_state\s*->\s*'childRuns'/i);
    expect(sql).not.toMatch(/coalesce\(v_state\s*->\s*'selectedSkillIds'/i);
    expect(harness).not.toMatch(/childRuns\s*\?\?\s*\[\]/);
    expect(harness).not.toMatch(/selectedSkillIds\s*\?\?\s*\[\]/);
  });
});
