// @vitest-environment jsdom
// WP-2F 组件契约测试：BuffettFlowWorkbench（注入 mock 服务端状态与错误，
// 含 409 冲突与 503 存储不可用）。只验证浏览器↔HTTP 边界，不触碰内核。
import { beforeEach, describe, expect, it, vi } from "vitest";
import { StrictMode, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import BuffettFlowWorkbench from "@/components/playground/buffett-system-flow/BuffettFlowWorkbench";
import type { BuffettRunView, DownstreamSkillLink } from "@/components/playground/buffett-system-flow/contract";

const RUN_ID = "10000000-0000-4000-8000-00000000000a";
const CHILD_A = "20000000-0000-4000-8000-00000000000b";
const CHILD_B = "30000000-0000-4000-8000-00000000000c";
const CHILD_C = "40000000-0000-4000-8000-00000000000d";
const CHILD_FAILED = "50000000-0000-4000-8000-00000000000e";

const VERSION = {
  skillVersion: "0.1.0", engineVersion: "0.1.0",
  inputSchemaVersion: "1.0.0", outputSchemaVersion: "1.0.0", releaseDigest: "sha256:x",
};

const DOWNSTREAM: DownstreamSkillLink[] = [
  { skillId: "equity.valuation-model-core", label: "估值模型核心", href: "/models/valuation-model-core" },
  { skillId: "equity.cxmt-double-band", label: "CXMT 双带", href: "/models/cxmt-double-band" },
  { skillId: "equity.blth-dcf", label: "BLTH DCF", href: "/models/blth-dcf" },
];

function makeState(overrides: Partial<BuffettRunView> = {}): BuffettRunView {
  return {
    resultKind: "workflow-state",
    runId: RUN_ID,
    revision: 5,
    version: VERSION,
    phase: "P4",
    inputSchemaVersion: "1.0.0",
    subject: { entityId: "E1", entityName: "示例公司", valuationDate: "2026-06-30", currency: "USD", unit: "million" },
    subjectComplete: true,
    researchObjective: "研究目标文本",
    researchScope: "研究范围文本",
    knownLimitations: ["已知局限 A"],
    gates: [
      { gate: "G2", status: "pass", items: [] },
      { gate: "G3", status: "fail", items: [
        { id: "g3-1", scope: "run", severity: "error", status: "fail", message: "存在失败熔断器", blocking: true },
      ] },
    ],
    evidence: [
      { id: "ev-1", claim: "营收增速", value: 12.5, unit: "%", period: "FY2025", entityScope: "consolidated", epistemicStatus: "fact", sourceId: "ar-2025", confidence: "high" },
    ],
    recommendedSkillIds: [],
    selectedSkillIds: ["equity.blth-dcf"],
    childRuns: [
      { childRunId: CHILD_A, skillId: "equity.valuation-model-core", mode: "final", status: "succeeded", checks: [], terminalShare: 0.9 },
      { childRunId: CHILD_B, skillId: "equity.cxmt-double-band", mode: "sandbox", status: "running", checks: [] },
      { childRunId: CHILD_C, skillId: "equity.blth-dcf", mode: "draft", status: "created", checks: [] },
      { childRunId: CHILD_FAILED, skillId: "equity.blth-dcf", mode: "final", status: "failed", checks: [
        { id: "c-1", scope: "engine", severity: "error", status: "fail", message: "引擎检查失败", blocking: true },
      ] },
    ],
    childRunIds: [CHILD_A, CHILD_B, CHILD_C, CHILD_FAILED],
    breakers: [{ breakerId: "T4", status: "pass", note: "首项已记录" }],
    limitations: ["已记录局限 1"],
    overrides: [],
    reportStatus: "blocked",
    blockers: [{ code: "G3_FAILED", message: "G3 未通过" }],
    transitions: [
      { sequence: 1, revision: 1, actionType: "create", fromPhase: "P0", toPhase: "P0" },
      { sequence: 2, revision: 2, actionType: "evaluate-gate-g2", fromPhase: "P1", toPhase: "P2" },
    ],
    ...overrides,
  };
}

interface Call { url: string; init: RequestInit }

let calls: Call[];
let fetchMock: ReturnType<typeof vi.fn>;

function jsonResponse(body: unknown, status = 200): Response {
  return { ok: status < 400, status, json: async () => body } as unknown as Response;
}

function errorBody(status: number, code: string, correlationId: string, retriable: boolean) {
  return { code, error: `${code} 消息`, correlationId, retriable };
}

async function mount(): Promise<HTMLDivElement> {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root: Root = createRoot(host);
  await act(async () => {
    root.render(
      <StrictMode>
        <BuffettFlowWorkbench version={VERSION} downstream={DOWNSTREAM} />
      </StrictMode>,
    );
  });
  return host;
}

async function submitCreate(host: HTMLDivElement): Promise<void> {
  const form = host.querySelector("form");
  expect(form).not.toBeNull();
  await act(async () => {
    form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
  await act(async () => {});
}

function clickButton(host: HTMLDivElement, text: string): void {
  const button = [...host.querySelectorAll("button")].find((b) => b.textContent?.includes(text));
  expect(button, `button containing "${text}"`).toBeDefined();
  act(() => {
    button!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

beforeEach(() => {
  document.body.innerHTML = "";
  calls = [];
  fetchMock = vi.fn(async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return jsonResponse({ state: makeState(), runId: RUN_ID, revision: 6, deduplicated: false });
  });
  vi.stubGlobal("fetch", fetchMock as unknown as typeof fetch);
});

describe("创建载荷与请求语义", () => {
  it("创建：扁平白名单载荷、same-origin、no-store；无 runId/身份/本地路径", async () => {
    const host = await mount();
    await submitCreate(host);
    expect(calls).toHaveLength(1);
    const { url, init } = calls[0];
    expect(url).toBe("/api/workflows/buffett-system-flow/runs");
    expect(init.method).toBe("POST");
    expect(init.credentials).toBe("same-origin");
    expect(init.cache).toBe("no-store");
    const body = JSON.parse(String(init.body));
    expect(Object.keys(body).sort()).toEqual([
      "evidence", "idempotencyKey", "inputSchemaVersion",
      "knownLimitations", "researchObjective", "researchScope", "subject",
    ]);
    expect(body.inputSchemaVersion).toBe("1.0.0");
    expect(body.subject).toMatchObject({ entityId: "EXAMPLE-0001", valuationDate: "2026-06-30", currency: "USD" });
    expect(body.evidence[0]).toMatchObject({ id: "ev-example-1", epistemicStatus: "fact", confidence: "medium" });
    expect(body.evidence[0].value).toBe(12.5);
    const serialized = JSON.stringify(body);
    for (const forbidden of ["runId", "userId", "ownerId", "operator", "/Users/", "file://", "SUPABASE", "service_role"]) {
      expect(serialized).not.toContain(forbidden);
    }
    expect(body.idempotencyKey).toMatch(/^[A-Za-z0-9._:-]{8,128}$/);
  });

  it("创建后精确渲染服务端状态（runId/revision/阶段/门禁/证据/阻断）", async () => {
    const host = await mount();
    await submitCreate(host);
    expect(host.textContent).toContain(RUN_ID);
    expect(host.querySelector('[data-testid="revision"]')?.textContent).toBe("5");
    expect(host.textContent).toContain("已记录 2 次转移");
    expect(host.textContent).toContain("已阻断"); // reportStatus=blocked
    expect(host.textContent).toContain("存在失败熔断器"); // G3 失败检查项
    expect(host.textContent).toContain("G3_FAILED"); // blockers
    expect(host.textContent).toContain("营收增速"); // EvidenceTable
    expect(host.querySelector('[aria-current="step"]')?.textContent).toContain("P4");
  });
});

describe("转移：动作映射与 revision 语义", () => {
  it("PASS_G2 使用服务端最新 revision 的 expectedRevision，并用返回 state 精确刷新", async () => {
    const host = await mount();
    await submitCreate(host);
    clickButton(host, "请求评估 G2");
    await act(async () => {});
    expect(calls).toHaveLength(2);
    const { url, init } = calls[1];
    expect(url).toBe(`/api/workflows/buffett-system-flow/runs/${RUN_ID}/transitions`);
    const body = JSON.parse(String(init.body));
    expect(body).toEqual({
      idempotencyKey: expect.any(String),
      expectedRevision: 5,
      action: "PASS_G2",
    });
  });

  it("不自动通过：初始渲染后未发生任何转移请求，门禁均显示未执行/服务端状态", async () => {
    const host = await mount();
    await submitCreate(host);
    expect(calls).toHaveLength(1); // 仅创建
    const gate = host.querySelector('[data-testid="gate-G3"]');
    expect(gate?.textContent).toContain("未通过"); // 服务端 fail 的如实呈现
  });

  it("熔断器按固定顺序只开放下一项录制，其余项无录制控件", async () => {
    const host = await mount();
    await submitCreate(host);
    const breakers = host.querySelector('[data-testid="breakers"]')!;
    const order = [...breakers.querySelectorAll(":scope > li")].map(
      (li) => li.querySelector(".num")?.textContent ?? "",
    );
    expect(order).toEqual(["T4", "T1", "T2", "T3", "T5", "T6", "T7", "T8"]);
    const recordControls = [...breakers.querySelectorAll("button")].filter((b) =>
      b.textContent?.includes("RECORD_BREAKER"),
    );
    expect(recordControls).toHaveLength(1);
    expect(recordControls[0].textContent).toContain("T1"); // T4 已记录 → 下一项 T1
  });

  it("RECORD_BREAKER 提交 breakerId/status/note", async () => {
    const host = await mount();
    await submitCreate(host);
    clickButton(host, "记录 T1");
    await act(async () => {});
    const body = JSON.parse(String(calls[1].init.body));
    expect(body.action).toBe("RECORD_BREAKER");
    expect(body.breakerId).toBe("T1");
    expect(body.status).toBe("pass");
    expect(body).not.toHaveProperty("note"); // 空备注省略
  });
});

describe("错误显示与 409 安全刷新", () => {
  it("503 STORE_UNAVAILABLE：显示 code/correlationId/retriable", async () => {
    fetchMock.mockImplementation(async (_url: string | URL, init?: RequestInit) => {
      calls.push({ url: String(_url), init: init ?? {} });
      return jsonResponse(errorBody(503, "STORE_UNAVAILABLE", "corr-503-abcdef", true), 503);
    });
    const host = await mount();
    await submitCreate(host);
    const alert = host.querySelector('[role="alert"]');
    expect(alert).not.toBeNull();
    expect(alert!.textContent).toContain("503");
    expect(alert!.textContent).toContain("STORE_UNAVAILABLE");
    expect(alert!.textContent).toContain("可重试");
    expect(host.querySelector('[data-testid="correlation-id"]')?.textContent).toBe("corr-503-abcdef");
  });

  it("401/403/422/429 均进入错误区域（脱敏呈现）", async () => {
    for (const [status, code, retriable] of [
      [401, "UNAUTHENTICATED", false],
      [403, "NOT_ENTITLED", false],
      [422, "INVALID_ACTION", false],
      [429, "RATE_LIMITED", true],
    ] as const) {
      fetchMock.mockImplementation(async (_url: string | URL, init?: RequestInit) => {
      calls.push({ url: String(_url), init: init ?? {} });
      return jsonResponse(errorBody(status, code, `corr-${status}`, retriable), status);
    });
      const host = await mount();
      await submitCreate(host);
      const alert = host.querySelector('[role="alert"]');
      expect(alert?.textContent).toContain(String(status));
      expect(alert?.textContent).toContain(code);
      document.body.innerHTML = "";
    }
  });

  it("409 revision 冲突：提供安全 GET 刷新；刷新不重放任何转移动作", async () => {
    // 1) 创建成功 → state.revision = 5（mock 默认）
    const host = await mount();
    await submitCreate(host);
    // 2) 转移返回 409 冲突
    fetchMock.mockImplementation(async (url: string | URL, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} });
      return jsonResponse(errorBody(409, "WORKFLOW_REVISION_CONFLICT", "corr-409", false), 409);
    });
    clickButton(host, "请求评估 G2");
    await act(async () => {});
    const alert = host.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain("WORKFLOW_REVISION_CONFLICT");
    expect(alert?.textContent).toContain("修订版本冲突");
    // 3) 安全刷新：GET，返回真实 envelope { state, runId, revision }（revision 9），不产生新的 POST。
    //    旧实现把整个 envelope 当 state 用，会显示 revision 9 之外的错误数据 / 直接渲染 envelope；
    //    现在只有解码后 state.revision=9 才会显示为 9。
    fetchMock.mockImplementation(async (url: string | URL, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} });
      expect(String(url).endsWith("/transitions")).toBe(false);
      return jsonResponse({ state: { ...makeState(), revision: 9 }, runId: RUN_ID, revision: 9 });
    });
    clickButton(host, "安全刷新状态");
    await act(async () => {});
    expect(calls).toHaveLength(3);
    expect(calls[2].init.method ?? "GET").toBe("GET");
    expect(calls[2].url).toBe(`/api/workflows/buffett-system-flow/runs/${RUN_ID}`);
    expect(host.querySelector('[data-testid="revision"]')?.textContent).toBe("9");
  });
});

describe("ATTACH_CHILD_RUN checks 编辑器", () => {
  function setValue(host: HTMLDivElement, id: string, value: string): void {
    const control = host.querySelector(`#${id}`) as HTMLInputElement | HTMLSelectElement | null;
    expect(control, `#${id}`).not.toBeNull();
    const el: HTMLInputElement | HTMLSelectElement = control!;
    act(() => {
      if (el instanceof HTMLSelectElement) {
        const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!;
        setter.call(el, value);
        el.dispatchEvent(new Event("change", { bubbles: true }));
      } else if (el.type === "checkbox") {
        if ((value === "true") !== el.checked) el.click();
      } else {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
        setter.call(el, value);
        el.dispatchEvent(new Event("input", { bubbles: true }));
      }
    });
  }

  async function addCheckRow(host: HTMLDivElement): Promise<void> {
    clickButton(host, "添加检查行");
    await act(async () => {});
  }

  it("录入一条真实检查：提交精确 ATTACH 载荷（checks/expectedRevision/幂等键）", async () => {
    const host = await mount();
    await submitCreate(host);
    setValue(host, "attach-child", CHILD_B);
    setValue(host, "attach-status", "succeeded");
    setValue(host, "attach-terminal-share", "0.75");
    await addCheckRow(host);
    setValue(host, "check-0-id", "chk-engine-1");
    setValue(host, "check-0-scope", "engine");
    setValue(host, "check-0-severity", "warning");
    setValue(host, "check-0-status", "fail");
    setValue(host, "check-0-message", "引擎输出超出容差");
    setValue(host, "check-0-blocking", "true");
    setValue(host, "check-0-observed", "1.25");
    setValue(host, "check-0-expected", "1.5");
    setValue(host, "check-0-tolerance", "0.2");
    clickButton(host, "回填子运行");
    await act(async () => {});
    expect(calls).toHaveLength(2);
    const { url, init } = calls[1];
    expect(url).toBe(`/api/workflows/buffett-system-flow/runs/${RUN_ID}/transitions`);
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({
      idempotencyKey: expect.any(String),
      expectedRevision: 5,
      action: "ATTACH_CHILD_RUN",
      childRunId: CHILD_B,
      status: "succeeded",
      checks: [
        {
          id: "chk-engine-1",
          scope: "engine",
          severity: "warning",
          status: "fail",
          observed: 1.25,
          expected: 1.5,
          tolerance: 0.2,
          message: "引擎输出超出容差",
          blocking: true,
        },
      ],
      terminalShare: 0.75,
    });
    expect(String(init.body)).toMatch(/"idempotencyKey":"ui-/);
  });

  it("零条检查：省略 checks 字段（不代填、不提交空数组）", async () => {
    const host = await mount();
    await submitCreate(host);
    setValue(host, "attach-child", CHILD_A);
    clickButton(host, "回填子运行");
    await act(async () => {});
    expect(calls).toHaveLength(2);
    const body = JSON.parse(String(calls[1].init.body));
    expect(body).toEqual({
      idempotencyKey: expect.any(String),
      expectedRevision: 5,
      action: "ATTACH_CHILD_RUN",
      childRunId: CHILD_A,
      status: "succeeded",
      terminalShare: 0.8,
    });
    expect(body).not.toHaveProperty("checks");
  });

  it("非法检查输入：显示实时错误且不发起任何 fetch", async () => {
    const host = await mount();
    await submitCreate(host);
    setValue(host, "attach-child", CHILD_B);
    await addCheckRow(host);
    setValue(host, "check-0-id", "chk-bad");
    // message 留空 → 非法
    clickButton(host, "回填子运行");
    await act(async () => {});
    const error = host.querySelector('[data-testid="attach-checks-error"]');
    expect(error?.textContent).toContain("message 不能为空");
    expect(calls).toHaveLength(1); // 仅创建，无 ATTACH fetch
    setValue(host, "check-0-message", "有效消息");
    setValue(host, "check-0-tolerance", "abc"); // tolerance 非数字 → 非法
    clickButton(host, "回填子运行");
    await act(async () => {});
    expect(host.querySelector('[data-testid="attach-checks-error"]')?.textContent).toContain("tolerance");
    expect(calls).toHaveLength(1);
  });
});

describe("GET envelope fail-closed", () => {
  it("安全刷新收到非 envelope（裸 state）响应：拒绝采用并显示 INVALID_RESPONSE，不重放动作", async () => {
    const host = await mount();
    await submitCreate(host);
    fetchMock.mockImplementation(async (url: string | URL, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} });
      // 旧 bug 的形状：整个响应被当作 state —— 现在必须 fail closed
      return jsonResponse({ ...makeState(), revision: 9 });
    });
    clickButton(host, "刷新状态（GET）");
    await act(async () => {});
    expect(calls).toHaveLength(2);
    const alert = host.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain("INVALID_RESPONSE");
    // 本地 revision 保持 5（未采用畸形响应）
    expect(host.querySelector('[data-testid="revision"]')?.textContent).toBe("5");
  });
});

describe("子运行移交链接", () => {
  it("三条合法下游的 created/running/succeeded 子运行均有规范链接；failed 无链接", async () => {
    const host = await mount();
    await submitCreate(host);
    const links = [...host.querySelectorAll('[data-testid="child-handoff-link"]')] as HTMLAnchorElement[];
    expect(links).toHaveLength(3);
    expect(links.map((a) => a.getAttribute("href"))).toEqual([
      `/models/valuation-model-core?parentWorkflowRunId=${RUN_ID}&workflowChildRunId=${CHILD_A}`,
      `/models/cxmt-double-band?parentWorkflowRunId=${RUN_ID}&workflowChildRunId=${CHILD_B}`,
      `/models/blth-dcf?parentWorkflowRunId=${RUN_ID}&workflowChildRunId=${CHILD_C}`,
    ]);
    expect(host.textContent).toContain("失败子运行不提供持久移交");
    // 失败子运行的检查项如实呈现
    expect(host.textContent).toContain("引擎检查失败");
  });
});

describe("可访问性与安全", () => {
  it("所有 input/select/textarea 均有显式 label 关联", async () => {
    const host = await mount();
    const controls = [...host.querySelectorAll("input:not([type=checkbox]), select, textarea")];
    expect(controls.length).toBeGreaterThan(5);
    for (const control of controls) {
      const id = control.getAttribute("id");
      expect(id, `control without id: ${control.outerHTML}`).toBeTruthy();
      expect(host.querySelector(`label[for="${id}"]`), `missing label for ${id}`).not.toBeNull();
    }
  });

  it("存在 live 状态区域与 alert 区域语义", async () => {
    const host = await mount();
    expect(host.querySelector('[role="status"][aria-live="polite"]')).not.toBeNull();
    await submitCreate(host);
    expect(host.querySelector('[aria-label="P0 至 P5 阶段"]')).not.toBeNull();
  });

  it("渲染输出不含本地路径/密钥类内容", async () => {
    const host = await mount();
    await submitCreate(host);
    const text = host.textContent ?? "";
    expect(text).not.toMatch(/\/Users\/|file:\/\/|SUPABASE_SERVICE|service_role|sk-/);
  });
});
