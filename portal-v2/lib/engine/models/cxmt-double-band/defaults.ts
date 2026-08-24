/**
 * WP-25 黄金默认输入与源审计元数据。
 *
 * 数值全部来自 WP-24 characterization 的 canonical fixture
 * （catalog-publish/skills/equity/cxmt-double-band/tests/fixtures/cxmt-double-band.golden.json，
 * 源 workbook sha256 见 provenance）。本文件只转录数值，不嵌入任何源文档。
 * tests/fixtures/cxmt-double-band.golden.json 保存同一 fixture 的完整副本（逐字不变），
 * 引擎黄金测试以该副本为期望值（容差 ≤1e-6，绝对）。
 *
 * 证据归一化：fixture 的 normalized_inputs 把 WACC/g 放在 shared 命名空间
 * （0.167512 / 0.025）。运行时契约是路径本地折现，因此默认值把这组数值
 * 逐位复制进 cycle.wacc/g 与 paradigm.wacc/g；shared 只保留身份/资本结构。
 *
 * 所有导出的模板对象经 deepFreeze 冻结：compute 结果绝不以可变引用方式
 * 插入这些导出对象——需要嵌入时一律走 deepCloneTemplate 取独立副本。
 */
import type { CxmtAuditCheck, CxmtInputs, CxmtProvenance } from "./definition";

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object") {
    for (const v of Object.values(value as Record<string, unknown>)) deepFreeze(v);
    Object.freeze(value as object);
  }
  return value;
}

/** 对冻结模板取逐层独立副本（数组/普通对象），供安全嵌入结果。 */
export function deepCloneTemplate<T>(value: T): T {
  if (Array.isArray(value)) return value.map((v) => deepCloneTemplate(v)) as unknown as T;
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = deepCloneTemplate(v);
    return out as unknown as T;
  }
  return value;
}

export const CXMT_DEFAULT_INPUTS: CxmtInputs = deepFreeze({
  currency: "CNY",
  unit_flow: "亿元",
  unit_shares: "亿股",
  unit_per_share: "元/股",
  periods: [
    "FY2026E", "FY2027E", "FY2028E", "FY2029E", "FY2030E",
    "FY2031E", "FY2032E", "FY2033E", "FY2034E", "FY2035E",
  ],
  discount_convention: "mid-year",
  shared: {
    netDebt: 944.79,
    shares: 668.81,
    currentPrice: 52.95,
  },
  cycle: {
    fcff: [
      -348.222, 1211.197693926, 2637.11361186762, 3929.48751202347, 2999.70698083883,
      1796.75268758602, 1420.50691141046, 2198.45769543685, 3310.08935507719, 4512.49007007994,
    ],
    terminalNormalizedFcff: 2273.66463853848,
    wacc: 0.167512,
    g: 0.025,
  },
  paradigm: {
    revenue: [
      2798.25768, 3956.856500986667, 5949.922288128001, 5637.181441052159, 6580.494356099999,
      7594.790283755999, 9153.939664674872, 11234.48552963611, 13242.22985926409, 15495.31579277204,
    ],
    grossMargin: [
      0.7494512370997942, 0.7949281203911078, 0.8342707766171102, 0.8206763414357436,
      0.8522907326713268, 0.8728138679397097, 0.8786194752530669, 0.8871480499346848,
      0.8924531581813862, 0.8992847631586853,
    ],
    opexRatio: 0.19,
    tax: [0, 0, 0.05, 0.12, 0.12, 0.12, 0.12, 0.12, 0.12, 0.12],
    da: [320, 360, 400, 420, 430, 440, 450, 440, 420, 400],
    capex: [400, 300, 280, 300, 320, 350, 380, 350, 320, 320],
    wcRatio: 0.039,
    terminalGrossMargin: 0.85,
    minorityInterestRatio: 0.5,
    wacc: 0.167512,
    g: 0.025,
  },
} satisfies CxmtInputs);

/** 默认输入的可变独立副本（调用方持有后可任意修改，不影响冻结模板与后续运行）。 */
export function cxCopyDefaultInputs(): CxmtInputs {
  return deepCloneTemplate(CXMT_DEFAULT_INPUTS);
}

/**
 * 源检查（source scope）从 WP-24 characterization 永久转录：
 * - source.cxmt_main_bs_balance：源主预测 BS 失败 → 非阻断 fail warning，
 *   直到新的源版本解决之前不得移除或改写为 pass；
 * - source.wacc_reasonability_band：源工作簿自身 10%–13% 带宽外的 WACC → 非阻断 fail warning；
 * - source.paradigm_status：范式状态 info/pass。
 * 引擎检查（engine scope）在 audit.ts 独立生成，二者永不互相转换。
 * 该模板被冻结；buildAudit 每次运行通过 deepCloneTemplate 取独立副本嵌入结果。
 */
export const CXMT_SOURCE_CHECKS: CxmtAuditCheck[] = deepFreeze([
  {
    id: "source.cxmt_main_bs_balance",
    scope: "source",
    severity: "warning",
    status: "fail",
    observed: "Checks!B15 aggregate_passed=false, first_forecast_delta=45418.792262375",
    message:
      "源主预测资产负债表未配平（Checks!B15=FALSE）；characterization 已将该失败作为非阻断 source warning 永久保留，直到有新源版本解决。复现缓存锚点验证的是移植正确性，不是该源勾稽。",
    blocking: false,
  },
  {
    id: "source.wacc_reasonability_band",
    scope: "source",
    severity: "warning",
    status: "fail",
    observed: "WACC 16.7512% outside the workbook's own 10%-13% band (Checks!B20 = FALSE)",
    message: "WACC 16.7512% 落在源工作簿自检的 10%–13% 合理带宽之外（Checks!B20=FALSE）；非阻断 source warning。",
    blocking: false,
  },
  {
    id: "source.paradigm_status",
    scope: "source",
    severity: "info",
    status: "pass",
    observed: "INITIAL; confirmation rule: 2027 ASP decline < 30% and long-term-contract share > 50%",
    message: "范式状态为 INITIAL；确认规则：2027 ASP 降幅 <30% 且长单占比 >50%。",
    blocking: false,
  },
] satisfies CxmtAuditCheck[]);

export const CXMT_KNOWN_LIMITS: string[] = deepFreeze([
  "Reproducing cached anchors validates the port, not the economic assumptions.",
  "Historical anchors 16.30 / 24.01 / 33.16 belong to earlier formula versions and must never mix with this band.",
  "Nike inputs are a separate USD SOTP case and never feed this CNY model.",
  "Source main-forecast balance-sheet check fails (source.cxmt_main_bs_balance); engine checks are independent and this source failure must never be converted to a pass.",
]);

export const CXMT_PROVENANCE: CxmtProvenance = deepFreeze({
  schema: "osborn.cxmt-double-band.characterization.v1",
  fixture_kind: "source-workbook-golden",
  sourceFiles: [
    { file: "cxmt-financial-model-v7.4.xlsx", sha256: "56077620224279fb9e398368f5253401cc02de07e866ec259a9603317230968f" },
    { file: "cxmt-assumption-logic-v2.1.docx", sha256: "0864570995d8c6919e86acba0640ccc0b60e749d9dcfa41eb13289adae498584" },
  ],
  canonicalLocation: "skills/equity/auditable-valuation-workbench/assets/source/",
  extractionScript: "scripts/characterize-cxmt.mjs",
  extractionVersion: "1.0.0",
});

/** 历史陈旧锚点：任何情况下不得混入或替换本带（fixture forbidden_stale_anchors）。 */
export const CXMT_FORBIDDEN_STALE_ANCHORS: number[] = deepFreeze([16.3, 24.01, 33.16]);
