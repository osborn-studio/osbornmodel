// WP-2F 客户端契约测试：公共 action 集合、固定熔断顺序、载荷构造、
// 下游移交映射 —— 与已验收内核/HTTP 契约逐字对齐（此处允许 import 内核作对照）。
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import {
  BREAKER_LABELS,
  BREAKER_ORDER,
  BUFFETT_INPUT_SCHEMA_VERSION,
  type BuffettRunState,
} from "@/lib/workflows/buffett-system-flow/definition";
import { BUFFETT_PUBLIC_ACTIONS } from "@/lib/workflows/buffett-system-flow/http";
import {
  BREAKER_UI_LABELS,
  BREAKER_UI_ORDER,
  BUFFETT_UI_INPUT_SCHEMA_VERSION,
  BUFFETT_UI_PUBLIC_ACTIONS,
  buildCreateRunPayload,
  buildTransitionPayload,
  childHandoffHref,
  isLowercaseUuid,
  isRevisionConflict,
  newIdempotencyKey,
  nextBreakerToRecord,
  type BuffettRunView,
  type DownstreamSkillLink,
} from "@/components/playground/buffett-system-flow/contract";
import { getPlayground, listPlaygrounds } from "@/lib/playground/registry";

// 编译期结构兼容：服务端 BuffettRunState 必须能被客户端视图无损消费
// （视图是渲染所需子集 + transitions 展示放宽为 string）。
const _compat: BuffettRunView = null as unknown as BuffettRunState;

const RUN_ID = "10000000-0000-4000-8000-00000000000a";
const CHILD_A = "20000000-0000-4000-8000-00000000000b";
const CHILD_B = "30000000-0000-4000-8000-00000000000c";
const CHILD_C = "40000000-0000-4000-8000-00000000000d";
const CHILD_FAILED = "50000000-0000-4000-8000-00000000000e";

const DOWNSTREAM: DownstreamSkillLink[] = [
  { skillId: "equity.valuation-model-core", label: "估值模型核心", href: "/models/valuation-model-core" },
  { skillId: "equity.cxmt-double-band", label: "CXMT 双带", href: "/models/cxmt-double-band" },
  { skillId: "equity.blth-dcf", label: "BLTH DCF", href: "/models/blth-dcf" },
];

function baseState(): BuffettRunView {
  return {
    resultKind: "workflow-state",
    runId: RUN_ID,
    revision: 3,
    version: {
      skillVersion: "0.1.0", engineVersion: "0.1.0",
      inputSchemaVersion: "1.0.0", outputSchemaVersion: "1.0.0", releaseDigest: "sha256:x",
    },
    phase: "P4",
    inputSchemaVersion: "1.0.0",
    subject: { entityId: "E1", entityName: "示例", valuationDate: "2026-06-30", currency: "USD" },
    subjectComplete: true,
    researchObjective: "目标",
    researchScope: "范围",
    knownLimitations: [],
    gates: [
      { gate: "G2", status: "pass", items: [] },
      { gate: "G3", status: "not-run", items: [] },
    ],
    evidence: [],
    recommendedSkillIds: [],
    selectedSkillIds: [],
    childRuns: [],
    childRunIds: [],
    breakers: [],
    limitations: [],
    overrides: [],
    reportStatus: "pending",
    blockers: [],
    transitions: [],
  };
}

describe("客户端公共契约 — action/顺序/标签", () => {
  it("视图类型与服务端状态结构兼容（编译期断言的运行时占位）", () => {
    expect(_compat).toBeNull();
  });

  it("公共 action 字符串与 HTTP 契约层逐字一致", () => {
    expect([...BUFFETT_UI_PUBLIC_ACTIONS].sort()).toEqual([...BUFFETT_PUBLIC_ACTIONS].sort());
  });

  it("固定熔断顺序与内核 BREAKER_ORDER 完全一致（T4,T1,T2,T3,T5,T6,T7,T8）", () => {
    expect([...BREAKER_UI_ORDER]).toEqual([...BREAKER_ORDER]);
    expect([...BREAKER_UI_ORDER]).toEqual(["T4", "T1", "T2", "T3", "T5", "T6", "T7", "T8"]);
    expect(BREAKER_UI_LABELS).toEqual(BREAKER_LABELS);
  });

  it("inputSchemaVersion 与已验收版本一致", () => {
    expect(BUFFETT_UI_INPUT_SCHEMA_VERSION).toBe(BUFFETT_INPUT_SCHEMA_VERSION);
  });
});

describe("载荷构造 — 扁平公共契约", () => {
  it("创建载荷只含白名单键，绝不含 runId/身份字段", () => {
    const payload = buildCreateRunPayload({
      idempotencyKey: "ui-abc",
      subject: { entityId: "E1", entityName: "n", valuationDate: "2026-06-30", currency: "USD" },
      evidence: [],
      researchObjective: "o",
      researchScope: "s",
      knownLimitations: ["l"],
    });
    expect(Object.keys(payload).sort()).toEqual([
      "evidence", "idempotencyKey", "inputSchemaVersion",
      "knownLimitations", "researchObjective", "researchScope", "subject",
    ]);
    const serialized = JSON.stringify(payload);
    for (const forbidden of ["runId", "userId", "ownerId", "operator"]) {
      expect(serialized).not.toContain(`"${forbidden}"`);
    }
  });

  it("转移载荷：基座字段 + 白名单字段；注入键被防御性过滤", () => {
    const payload = buildTransitionPayload({
      idempotencyKey: "ui-abc",
      expectedRevision: 7,
      action: "RECORD_BREAKER",
      fields: { breakerId: "T4", status: "pass", note: "n", runId: "inject", operator: "inject" },
    });
    expect(payload).toEqual({
      idempotencyKey: "ui-abc",
      expectedRevision: 7,
      action: "RECORD_BREAKER",
      breakerId: "T4",
      status: "pass",
      note: "n",
    });
  });

  it("每个 action 的字段白名单映射正确", () => {
    expect(buildTransitionPayload({ idempotencyKey: "k", expectedRevision: 0, action: "COMPLETE_IDENTITY", fields: { skillIds: ["x"] } }))
      .toEqual({ idempotencyKey: "k", expectedRevision: 0, action: "COMPLETE_IDENTITY" });
    expect(buildTransitionPayload({ idempotencyKey: "k", expectedRevision: 1, action: "SELECT_SKILLS", fields: { skillIds: ["equity.blth-dcf"] } }))
      .toEqual({ idempotencyKey: "k", expectedRevision: 1, action: "SELECT_SKILLS", skillIds: ["equity.blth-dcf"] });
    expect(buildTransitionPayload({ idempotencyKey: "k", expectedRevision: 2, action: "OVERRIDE_G3", fields: { reason: "r", timestamp: "2026-08-21T00:00:00Z", remainingRisks: ["a"] } }))
      .toEqual({ idempotencyKey: "k", expectedRevision: 2, action: "OVERRIDE_G3", reason: "r", timestamp: "2026-08-21T00:00:00Z", remainingRisks: ["a"] });
  });

  it("幂等键由 randomUUID 派生且满足 [A-Za-z0-9._:-]{8,128}", () => {
    const key = newIdempotencyKey();
    expect(key).toMatch(/^[A-Za-z0-9._:-]{8,128}$/);
    expect(newIdempotencyKey()).not.toBe(key);
  });
});

describe("下游移交映射 — registry 驱动", () => {
  it("三条合法映射与 registry 路由逐一相等", () => {
    const expected: Array<[string, string]> = [
      ["equity.valuation-model-core", "/models/valuation-model-core"],
      ["equity.cxmt-double-band", "/models/cxmt-double-band"],
      ["equity.blth-dcf", "/models/blth-dcf"],
    ];
    for (const [skillId, route] of expected) {
      const def = listPlaygrounds().find((d) => d.skillId === skillId);
      expect(def?.route).toBe(route);
      expect(def?.kind).toBe("model");
    }
    expect(getPlayground("investment.buffett-system-flow")?.route).toBe("/playground/buffett-system-flow");
  });

  it("created/running/succeeded 子运行生成带规范 query 的链接", () => {
    const state = baseState();
    for (const [child, skill, route] of [
      [CHILD_A, "equity.valuation-model-core", "/models/valuation-model-core"],
      [CHILD_B, "equity.cxmt-double-band", "/models/cxmt-double-band"],
      [CHILD_C, "equity.blth-dcf", "/models/blth-dcf"],
    ] as const) {
      const href = childHandoffHref(DOWNSTREAM, state, {
        childRunId: child, skillId: skill, mode: "final", status: "succeeded", checks: [],
      });
      expect(href).toBe(`${route}?parentWorkflowRunId=${RUN_ID}&workflowChildRunId=${child}`);
    }
    expect(childHandoffHref(DOWNSTREAM, state, { childRunId: CHILD_A, skillId: "equity.cxmt-double-band", mode: "draft", status: "created", checks: [] })).toContain("workflowChildRunId=");
    expect(childHandoffHref(DOWNSTREAM, state, { childRunId: CHILD_A, skillId: "equity.cxmt-double-band", mode: "sandbox", status: "running", checks: [] })).toContain("parentWorkflowRunId=");
  });

  it("failed 子运行不做持久移交；畸形 UUID 一律不生成链接", () => {
    const state = baseState();
    expect(childHandoffHref(DOWNSTREAM, state, { childRunId: CHILD_FAILED, skillId: "equity.blth-dcf", mode: "final", status: "failed", checks: [] })).toBeNull();
    expect(childHandoffHref(DOWNSTREAM, state, { childRunId: "NOT-A-UUID", skillId: "equity.blth-dcf", mode: "final", status: "succeeded", checks: [] })).toBeNull();
    const badParent = { ...state, runId: "NOT-A-UUID" };
    expect(childHandoffHref(DOWNSTREAM, badParent, { childRunId: CHILD_A, skillId: "equity.blth-dcf", mode: "final", status: "succeeded", checks: [] })).toBeNull();
  });
});

describe("顺序录制与错误视图", () => {
  it("nextBreakerToRecord 返回固定顺序中首个未记录项", () => {
    expect(nextBreakerToRecord(baseState())).toBe("T4");
    expect(nextBreakerToRecord({ ...baseState(), breakers: [{ breakerId: "T4", status: "pass" }] })).toBe("T1");
    const all = BREAKER_UI_ORDER.map((id) => ({ breakerId: id, status: "pass" as const }));
    expect(nextBreakerToRecord({ ...baseState(), breakers: all })).toBeNull();
  });

  it("isLowercaseUuid / isRevisionConflict", () => {
    expect(isLowercaseUuid(CHILD_A)).toBe(true);
    expect(isLowercaseUuid(CHILD_A.toUpperCase())).toBe(false);
    expect(isRevisionConflict({ status: 409, code: "WORKFLOW_REVISION_CONFLICT", message: "m" })).toBe(true);
    expect(isRevisionConflict({ status: 409, code: "TRANSITION_IDEMPOTENCY_CONFLICT", message: "m" })).toBe(false);
    expect(isRevisionConflict({ status: 503, code: "STORE_UNAVAILABLE", message: "m" })).toBe(false);
  });
});

describe("客户端模块边界 — 零 workflow core / server 依赖", () => {
  const dir = join(process.cwd(), "components/playground/buffett-system-flow");

  it("客户端文件不 import workflow 内核 / engine registry / supabase / server-only", () => {
    for (const file of readdirSync(dir)) {
      const source = readFileSync(join(dir, file), "utf8");
      for (const line of source.split("\n")) {
        const match = line.match(/^\s*import\s[^"';']*["']([^"']+)["']/);
        if (!match) continue;
        const spec = match[1];
        expect(
          /@\/lib\/workflows|@\/lib\/engine|supabase|server-only|@\/lib\/auth|@\/lib\/access|@\/app\//.test(spec),
          `${file} 非法 import：${spec}`,
        ).toBe(false);
      }
    }
  });
});
