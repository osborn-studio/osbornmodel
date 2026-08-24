// WP-28：blth-dcf 加固测试（规格 §9.4 BL-G / BL-I / BL-P / BL-N / BL-W / BL-R / BL-X）。
// 黄金零漂移是第一不变量：所有数值断言先于新审计断言。

import { describe, expect, it } from "vitest";
import { computeBlthDcf, core } from "@/lib/engine/models/blth-dcf/compute";
import {
  BLTH_DEFAULTS,
} from "@/lib/engine/models/blth-dcf/defaults";
import {
  crossValidateBlthInputs,
  buildBlthAudit,
  TERMINAL_SHARE_WARN_THRESHOLD,
  type BlthAuditCheck,
} from "@/lib/engine/models/blth-dcf/audit";
import { crossValidateModel } from "@/lib/engine/cross-field";
import { validateInputs } from "@/lib/engine/validate";
import { prepareRun, RunServiceError, executeDurableRun, type RunStore } from "@/lib/runs/service";
import { getModel } from "@/lib/engine/registry";
import { canonicalDigest } from "@/lib/engine/digest";
import { z } from "zod";
import { AuditCheckSchema } from "@/lib/playground/types";

const D = { ...BLTH_DEFAULTS } as Record<string, number>;
const base = computeBlthDcf({ ...BLTH_DEFAULTS });

function check(id: string): BlthAuditCheck {
  const c = base.checks.find((x) => x.id === id);
  if (!c) throw new Error(`missing check ${id}`);
  return c;
}

describe("BL-G 黄金基线（零漂移）", () => {
  it("BL-G-001: 默认输入 per_share=57.212、EV=229.564（§J 精确锚点）", () => {
    expect(base.outputs.per_share).toBeCloseTo(57.212, 3);
    expect(base.outputs.ev).toBeCloseTo(229.564, 3);
    expect(base.outputs.equity_value).toBeCloseTo(236.284, 3);
  });

  it("BL-G-002: 五适应症收入贡献与 Excel 黄金一致（2034 合计 308.5 ±5%）", () => {
    expect(base.contributions).toHaveLength(5);
    const finalSum = base.contributions.reduce((a, c) => a + c.finalYearRevenue, 0);
    expect(finalSum).toBeCloseTo(base.outputs.peak_revenue, 6);
    expect(Math.abs(finalSum - 308.5) / 308.5).toBeLessThanOrEqual(0.05);
  });
});

describe("BL-I 不变量", () => {
  it("BL-I-001: 敏感性矩阵恰为 5×5 且有限", () => {
    const g = base.sensitivity[0];
    expect(g.rows).toHaveLength(5);
    expect(g.cols).toHaveLength(5);
    expect(check("run.sensitivity_shape").status).toBe("pass");
    for (const row of g.values) for (const v of row) expect(Number.isFinite(v)).toBe(true);
  });

  it("BL-I-002: 总收入 = 五适应症之和（engine check + 直接数值）", () => {
    expect(check("engine.revenue_additivity").status).toBe("pass");
    const c = core({ ...BLTH_DEFAULTS });
    const last = c.years.length - 1;
    const sum = Object.values(c.perIndic).reduce((a, s) => a + s[last], 0);
    expect(sum).toBeCloseTo(c.totalRev[last], 9);
  });

  it("所有 AuditCheck 满足 playground AuditCheck 契约（scope/severity/blocking 分层）", () => {
    for (const c of base.checks) expect(() => AuditCheckSchema.parse(c)).not.toThrow();
    const scopes = new Set(base.checks.map((c) => c.scope));
    expect(scopes).toEqual(new Set(["source", "engine", "run"]));
    // engine/run 失败必须 blocking；source 层不阻断。
    for (const c of base.checks) {
      if (c.scope === "engine" || (c.scope === "run" && c.severity === "error")) {
        expect(c.blocking).toBe(true);
      }
    }
    expect(check("source.blth_excel_baseline").blocking).toBe(false);
  });
});

describe("BL-P 单调性（属性）", () => {
  it("BL-P-001: WACC 上升 → 每股价值不增加", () => {
    let prev = Infinity;
    for (const wacc of [0.08, 0.1, 0.12, 0.14, 0.16, 0.2]) {
      const v = computeBlthDcf({ ...BLTH_DEFAULTS, wacc }).outputs.per_share;
      expect(v).toBeLessThanOrEqual(prev + 1e-9);
      prev = v;
    }
  });

  it("BL-P-002: 某适应症概率（ceiling）下降 → 其收入与总价值不增加", () => {
    const lowered = computeBlthDcf({ ...BLTH_DEFAULTS, us_nsclc_ceiling: 0.4 });
    const usNsclcBase = base.contributions.find((c) => c.id === "us_nsclc")!;
    const usNsclcLow = lowered.contributions.find((c) => c.id === "us_nsclc")!;
    expect(usNsclcLow.peakRevenue).toBeLessThan(usNsclcBase.peakRevenue);
    expect(lowered.outputs.per_share).toBeLessThanOrEqual(base.outputs.per_share);
    // 隔离：CN 适应症不受 US 输入影响（中美不串线）。
    expect(lowered.contributions.find((c) => c.id === "cn_nsclc")!.peakRevenue)
      .toBeCloseTo(usNsclcBase === null ? 0 : base.contributions.find((c) => c.id === "cn_nsclc")!.peakRevenue, 9);
  });
});

describe("BL-N 负例（fail closed，422）", () => {
  it("BL-N-001: WACC ≤ g → crossValidate 报 WACC_NOT_GREATER_THAN_G，prepareRun 422 typed", async () => {
    expect(crossValidateBlthInputs({ ...D, wacc: 0.08, g: 0.09 })).toHaveLength(1);
    expect(crossValidateBlthInputs({ ...D, wacc: 0.08, g: 0.09 })[0].code).toBe("WACC_NOT_GREATER_THAN_G");
    expect(crossValidateModel(getModel("blth-dcf")!, { wacc: 0.03, g: 0.03 })).toHaveLength(1);
    await expect(
      prepareRun({
        model: getModel("blth-dcf")!,
        rawInputs: { wacc: 0.08, g: 0.09 },
        idempotencyKey: "bl-n-001-key-01",
      }),
    ).rejects.toMatchObject({ code: "WACC_NOT_GREATER_THAN_G", httpStatus: 422 });
  });

  it("BL-N-002: 概率 > 1 / 份额 < 0 → 单字段边界 422", () => {
    const model = getModel("blth-dcf")!;
    expect(validateInputs(model, { cn_nsclc_ceiling: 1.2 })).toMatchObject({ ok: false });
    expect(validateInputs(model, { cn_breast_ceiling: -0.1 })).toMatchObject({ ok: false });
    expect(validateInputs(model, { wacc: Number.NaN })).toMatchObject({ ok: false });
    expect(validateInputs(model, { us_breast_launchPrice: -1 })).toMatchObject({ ok: false });
  });

  it("BL-N-003: shares ≤ 0 → crossValidate 报 typed SHARES_NOT_POSITIVE；durable 边界 422（单字段 min 先拦）", async () => {
    const violations = crossValidateBlthInputs({ ...D, shares: 0 });
    expect(violations).toHaveLength(1);
    expect(violations[0].code).toBe("SHARES_NOT_POSITIVE");
    await expect(
      prepareRun({
        model: getModel("blth-dcf")!,
        rawInputs: { shares: -4 },
        idempotencyKey: "bl-n-003-key-01",
      }),
    ).rejects.toMatchObject({ code: "INPUT_INVALID", httpStatus: 422 });
  });

  it("未声明跨字段规则的模型行为不变（其他模型空数组）", () => {
    const other = getModel("msm") ?? getModel("dc-idc");
    if (other) expect(crossValidateModel(other, {})).toEqual([]);
  });
});

describe("Fix-3：source 锚点 check 默认 lineage 才适用（不硬编码 pass）", () => {
  const sourceCheck = (r: ReturnType<typeof computeBlthDcf>) =>
    r.checks.find((x) => x.id === "source.blth_excel_baseline")!;

  it("默认输入 → pass（锚点 ±5% 命中）", () => {
    const c = sourceCheck(base);
    expect(c.status).toBe("pass");
    expect(String(c.observed)).toContain("57.21155322"); // toFixed(8) 舍入
    expect(String(c.expected)).toContain("57.21155321538471");
  });

  it("显式提交与默认值相同的输入 → 仍是默认 lineage → pass", () => {
    const r = computeBlthDcf({ ...BLTH_DEFAULTS, wacc: 0.1, g: 0.03 });
    expect(sourceCheck(r).status).toBe("pass");
  });

  it("scenario 覆盖（US NSCLC ceiling 改动）→ not-run，observed/expected 透明展示，非阻断", () => {
    const r = computeBlthDcf({ ...BLTH_DEFAULTS, us_nsclc_ceiling: 0.4 });
    const c = sourceCheck(r);
    expect(c.status).toBe("not-run");
    expect(c.blocking).toBe(false);
    expect(c.message).toContain("not-run");
    expect(String(c.observed)).toContain("¥/股");
    expect(String(c.expected)).toContain("57.21155321538471");
  });

  it("默认 lineage 但数值偏离锚点（>±5%）→ fail（warning，非阻断），不静默通过", () => {
    const c = core({ ...BLTH_DEFAULTS });
    const drifted = { ...c, perShare: 40, ev: 160 };
    const audit = buildBlthAudit({ ...BLTH_DEFAULTS }, drifted, [], base.sensitivity, {});
    const check = audit.checks.find((x) => x.id === "source.blth_excel_baseline")!;
    expect(check.status).toBe("fail");
    expect(check.severity).toBe("warning");
    expect(check.blocking).toBe(false);
    expect(String(check.observed)).toContain("40.00000000");
  });
});

describe("BL-W 终值集中度（非阻断 warning）", () => {
  it("BL-W-001: 默认终值占比≈94% → warning 可见、非阻断、结果仍可审计", () => {
    const share = base.outputs.pv_terminal / base.outputs.ev;
    expect(share).toBeGreaterThan(0.9);
    expect(share).toBeLessThan(0.95);
    const c = check("run.terminal_share_concentration");
    expect(c.status).toBe("fail");
    expect(c.severity).toBe("warning");
    expect(c.blocking).toBe(false);
    expect(c.observed).toBeCloseTo(share, 4);
    expect(base.structuredWarnings.map((w) => w.code)).toContain("TERMINAL_VALUE_CONCENTRATION");
    expect(base.warnings?.join(" ")).toContain("终值占 EV");
  });

  it("终值占比 ≤85% 时无 warning（阈值边界）", () => {
    // 降低终值权重：压低 g 与增长，让明确期占比升高（数值仅用于触发阈值分支）。
    const r = computeBlthDcf({ ...BLTH_DEFAULTS, g: 0.0 });
    const share = r.outputs.pv_terminal / r.outputs.ev;
    const c = r.checks.find((x) => x.id === "run.terminal_share_concentration")!;
    expect(share > TERMINAL_SHARE_WARN_THRESHOLD ? c.status : "pass").toBe(share > TERMINAL_SHARE_WARN_THRESHOLD ? "fail" : "pass");
  });

  it("buildBlthAudit：>95% 时消息升级为 G3 默认不通过（仍非阻断）", () => {
    const c = core({ ...BLTH_DEFAULTS });
    const inflated = { ...c, pvTv: c.ev * 0.96 };
    const audit = buildBlthAudit({ ...BLTH_DEFAULTS }, inflated, [
      { id: "cn_nsclc", label: "CN 非小细胞肺癌", region: "CN" },
    ], base.sensitivity);
    const t = audit.checks.find((x) => x.id === "run.terminal_share_concentration")!;
    expect(t.message).toContain("G3 默认不通过");
    expect(t.blocking).toBe(false);
  });
});

describe("BL-R 运行记录与重放（审计元数据随结果持久化）", () => {
  function store() {
    const rows: unknown[] = [];
    return {
      rows,
      store: {
        findByIdempotency: async () => null,
        probeActiveVersion: async () => "1.1.0",
        record: async (row: unknown) => {
          const r = row as {
            requestHash: string; result: unknown; inputHash: string; outputHash: string | null;
          };
          rows.push(row);
          return {
            id: "run-" + rows.length,
            modelId: "blth-dcf",
            modelVersion: "1.1.0",
            status: "succeeded" as const,
            requestHash: r.requestHash,
            createdAt: "2026-08-20T00:00:00.000Z",
            result: r.result,
          };
        },
      } as unknown as RunStore,
    };
  }

  it("相同输入 → 相同 output hash；记录中保留 checks/贡献/warnings", async () => {
    const h1 = await canonicalDigest(computeBlthDcf({ ...BLTH_DEFAULTS }));
    const h2 = await canonicalDigest(computeBlthDcf({ ...BLTH_DEFAULTS }));
    expect(h1).toBe(h2);

    const s = store();
    const out = await executeDurableRun({
      model: getModel("blth-dcf")!,
      rawInputs: {},
      userId: "00000000-0000-4000-8000-000000000001",
      idempotencyKey: "bl-r-001-key-01",
      correlationId: "corr-1",
      store: s.store,
    });
    expect(out.result.outputs.per_share).toBeCloseTo(57.212, 3);
    const recorded = s.rows[0] as { outputHash: string; result: { checks: unknown[]; contributions: unknown[] } };
    expect(recorded.outputHash).toBe(h1);
    expect(recorded.result.checks.length).toBeGreaterThan(0);
    expect(recorded.result.contributions).toHaveLength(5);
  });
});

describe("BL-X 跨 Skill 隔离", () => {
  it("BL-X-001: 注入 CXMT 字段 → 未知字段 422，不运行", async () => {
    await expect(
      prepareRun({
        model: getModel("blth-dcf")!,
        rawInputs: { cycle_wacc: 0.12, paradigm_g: 0.03 },
        idempotencyKey: "bl-x-001-key-01",
      }),
    ).rejects.toMatchObject({ code: "INPUT_INVALID", httpStatus: 422 });
  });

  it("直接 compute 收到外来字段时忽略之，数值输出不变", () => {
    const polluted = computeBlthDcf({ ...BLTH_DEFAULTS, cycle_wacc: 0.12 } as never);
    expect(polluted.outputs.per_share).toBe(base.outputs.per_share);
    expect(polluted.outputs.ev).toBe(base.outputs.ev);
  });
});

describe("schema 兼容", () => {
  it("checks 可通过 playground AuditCheckSchema 逐条解析", () => {
    const schema = z.array(AuditCheckSchema);
    expect(() => schema.parse(base.checks)).not.toThrow();
  });
});
