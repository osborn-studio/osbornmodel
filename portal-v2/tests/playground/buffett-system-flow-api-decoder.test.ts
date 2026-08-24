// WP-2F API 解码器契约测试：GET envelope { state, runId, revision } 严格解码、
// 畸形/不一致 fail closed；合法 envelope 精确返回其中的 state。
import { describe, expect, it, vi, beforeEach } from "vitest";
import { decodeBuffettGetResponse, fetchBuffettRun } from "@/components/playground/buffett-system-flow/api";
import type { BuffettErrorView } from "@/components/playground/buffett-system-flow/contract";
import type { BuffettRunView } from "@/components/playground/buffett-system-flow/contract";

const RUN_ID = "10000000-0000-4000-8000-00000000000a";

function makeState(overrides: Partial<BuffettRunView> = {}): BuffettRunView {
  return {
    resultKind: "workflow-state",
    runId: RUN_ID,
    revision: 7,
    version: {
      skillVersion: "0.1.0", engineVersion: "0.1.0",
      inputSchemaVersion: "1.0.0", outputSchemaVersion: "1.0.0", releaseDigest: "sha256:x",
    },
    phase: "P3",
    inputSchemaVersion: "1.0.0",
    subject: null,
    subjectComplete: false,
    researchObjective: "",
    researchScope: "",
    knownLimitations: [],
    gates: [],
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
    ...overrides,
  };
}

function expectInvalidResponse(fn: () => unknown): void {
  let thrown: unknown;
  try {
    fn();
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toMatchObject({ code: "INVALID_RESPONSE", retriable: false });
}

describe("decodeBuffettGetResponse", () => {
  it("合法 envelope：精确返回其中的 state（含 state.revision）", () => {
    const state = makeState();
    const result = decodeBuffettGetResponse(RUN_ID, { state, runId: RUN_ID, revision: 7 });
    expect(result).toBe(state);
    expect(result.revision).toBe(7);
    expect(result.runId).toBe(RUN_ID);
  });

  it.each([
    ["非对象（字符串）", "nope"],
    ["数组", [makeState()]],
    ["缺少 state", { runId: RUN_ID, revision: 7 }],
    ["state 为 null", { state: null, runId: RUN_ID, revision: 7 }],
    ["顶层 runId 缺失", { state: makeState(), revision: 7 }],
    ["顶层 runId 与请求不一致", { state: makeState(), runId: "99999999-0000-4000-8000-000000000009", revision: 7 }],
    ["state.runId 与请求不一致", { state: makeState({ runId: "99999999-0000-4000-8000-000000000009" }), runId: RUN_ID, revision: 7 }],
    ["顶层 revision 缺失", { state: makeState(), runId: RUN_ID }],
    ["顶层 revision 非整数", { state: makeState(), runId: RUN_ID, revision: 7.5 }],
    ["顶层 revision 与 state.revision 不一致", { state: makeState(), runId: RUN_ID, revision: 8 }],
  ])("畸形/不一致 envelope fail closed：%s", (_label, body) => {
    expectInvalidResponse(() => decodeBuffettGetResponse(RUN_ID, body));
  });
});

describe("fetchBuffettRun（网络边界）", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  function jsonResponse(body: unknown, status = 200): Response {
    return { ok: status < 400, status, json: async () => body } as unknown as Response;
  }

  it("200 合法 envelope：返回 state，而非整个 envelope", async () => {
    const state = makeState();
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ state, runId: RUN_ID, revision: 7 })));
    const result = await fetchBuffettRun(RUN_ID);
    expect(result).toBe(state);
    // 旧 bug（把 envelope 当 state）在此会得到 revision=7 但 runId 等字段全部错位/缺失
    expect(result).not.toHaveProperty("deduplicated");
  });

  it("200 畸形 envelope：抛 INVALID_RESPONSE（不静默采用）", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ ...makeState(), revision: 9 })));
    await expect(fetchBuffettRun(RUN_ID)).rejects.toMatchObject({
      status: 0,
      code: "INVALID_RESPONSE",
      retriable: false,
    } satisfies Partial<BuffettErrorView>);
  });

  it("非 2xx：解析为 BuffettErrorView envelope", async () => {
    vi.stubGlobal("fetch", vi.fn(async () =>
      jsonResponse({ code: "RUN_NOT_FOUND", error: "workflow run 不存在", correlationId: "corr-1", retriable: false }, 404),
    ));
    await expect(fetchBuffettRun(RUN_ID)).rejects.toMatchObject({
      status: 404,
      code: "RUN_NOT_FOUND",
      correlationId: "corr-1",
    });
  });
});
